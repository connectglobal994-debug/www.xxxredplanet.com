import {NextRequest} from 'next/server';
import {getAuthenticatedUserId} from '@/lib/supabaseUser';
import {stripeJson,getStripeTestConfig,stripeRequest,reserveAttempt,linkSession} from '@/lib/stripeSandbox';
import {approvedStripePrice,testPlan,record,isId} from '@/lib/stripeSandboxRules';
import {openCheckout,verifyTestMembership} from '@/lib/testMembership';
import {PAID_PLANS} from '@/supabase/functions/_shared/membership-catalog';
export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function POST(req:NextRequest){
  const config=getStripeTestConfig(req.nextUrl.origin);
  if(!config)return stripeJson({error:'Stripe sandbox is not enabled'},503);
  if(req.nextUrl.origin!==config.siteOrigin||req.headers.get('origin')!==config.siteOrigin||req.headers.get('sec-fetch-site')==='cross-site')return stripeJson({error:'Unapproved checkout origin'},403);
  const user=await getAuthenticatedUserId(req);
  if(!user)return stripeJson({error:'Sign in before checkout'},401);
  if(!config.allowed.includes(user))return stripeJson({error:'Only approved test accounts can use sandbox checkout'},403);
  let plan;
  try{
    const raw=await req.text();
    const body=raw.length<=1024?record(JSON.parse(raw)):{};
    plan=Object.keys(body).length===1?testPlan(body.plan):null;
  }catch{return stripeJson({error:'Invalid request'},400);}
  if(!plan)return stripeJson({error:'Select a paid membership plan'},400);
  const catalog=PAID_PLANS.find(p=>p.code===plan);
  if(!catalog)return stripeJson({error:'Unknown plan'},400);
  const priceId=config.prices[plan];
  try{
    const price=await stripeRequest(config.secret,'prices/'+encodeURIComponent(priceId));
    if(!approvedStripePrice(price,plan,priceId)||price.unit_amount!==catalog.amount_minor)return stripeJson({error:'The Stripe test price does not match the approved USD membership catalog'},503);
    let a=await reserveAttempt(user,plan,priceId);
    if(!a||a.user_id!==user||config.prices[a.plan_code]!==a.price_id)return stripeJson({error:'Test checkout requires review.'},409);
    let verified=await verifyTestMembership(config.secret,a,config.siteOrigin);
    if(verified.status==='expired'||verified.status==='cancelled'){
      a=await reserveAttempt(user,plan,priceId,a.id);
      if(!a||a.user_id!==user||a.plan_code!==plan||a.price_id!==priceId)return stripeJson({error:'Another test checkout is in progress.'},409);
      verified=await verifyTestMembership(config.secret,a,config.siteOrigin);
    }
    if(a.plan_code!==plan||verified.status!=='reserved')return stripeJson({error:'A test membership or checkout already exists. Refresh billing to see its status.'},409);
    if(verified.redirect)return stripeJson({url:verified.redirect,testMode:true});
    if(a.session_id)return stripeJson({error:'The previous checkout needs review.'},409);
    const params=new URLSearchParams({
      mode:'subscription','line_items[0][price]':priceId,'line_items[0][quantity]':'1',
      'automatic_tax[enabled]':'true',client_reference_id:a.id,allow_promotion_codes:'false',
      success_url:config.siteOrigin+'/membership?stripe=returned',cancel_url:config.siteOrigin+'/membership?stripe=cancelled',
    });
    for(const [key,val] of Object.entries({rp_attempt_id:a.id,rp_user_id:user,rp_plan:plan,rp_price:priceId})){
      params.set('metadata['+key+']',val);
      params.set('subscription_data[metadata]['+key+']',val);
    }
    const session=await stripeRequest(config.secret,'checkout/sessions',params,'rp_test_checkout_'+a.id);
    const url=openCheckout(session,a,config.siteOrigin);
    if(!url||!isId(session.id,'cs_test_'))throw new Error('Unverified test checkout');
    await linkSession(a.id,session.id);
    return stripeJson({url,testMode:true});
  }catch{return stripeJson({error:'Stripe sandbox checkout could not be prepared. No live charge was requested.'},502);}
}
