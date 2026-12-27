import { NextRequest } from 'next/server';
import { getVerifiedRedPlanetRoles } from '@/lib/roleAuthorization';
import { getStripeTestConfig, stripeJson, stripeRequest } from '@/lib/stripeSandbox';
import { approvedStripePrice, isId } from '@/lib/stripeSandboxRules';
import { approvedReviewPrice } from '@/lib/musicReviewRules';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const identity = await getVerifiedRedPlanetRoles(request);
  if (!identity) return stripeJson({error:'Sign in to check billing.'},401);
  if (!identity.roles.some(role => role==='administrator'||role==='platform_owner')) {
    return stripeJson({error:'Administrator access required.'},403);
  }
  const config = getStripeTestConfig();
  const status = {live:false, preview:process.env.VERCEL_ENV==='preview', configured:Boolean(config)};
  if (!config) return stripeJson({...status, checks:null});
  const review = process.env.STRIPE_TEST_PRICE_REVIEW;
  const loadPrice = (id:string) => stripeRequest(config.secret,'prices/'+encodeURIComponent(id));
  const check = async (action:()=>Promise<boolean>) => {
    try {return await action();} catch {return false;}
  };
  const monthly = (plan:keyof typeof config.prices) => check(async()=>{
    const id=config.prices[plan];
    return approvedStripePrice(await loadPrice(id),plan,id);
  });
  const [recommended,pro,feedback,storage,tax] = await Promise.all([
    monthly('basic_monthly'),monthly('pro_monthly'),
    check(async()=>isId(review,'price_') && approvedReviewPrice(await loadPrice(review),review)),
    check(async()=>{
      const tables=['rp_stripe_test_checkouts','rp_review_test_checkouts'];
      await Promise.all(tables.map(table=>supabaseAdmin(table+'?select=id&limit=0')));
      return true;
    }),
    check(async()=>(await stripeRequest(config.secret,'tax/settings')).status==='active')
  ]);
  return stripeJson({...status,checks:{recommended,pro,feedback,storage,tax}});
}
