import {NextRequest} from 'next/server';
import {getAuthenticatedUserId} from '@/lib/supabaseUser';
import {stripeJson,getStripeTestConfig,attemptByUser} from '@/lib/stripeSandbox';
import {verifyTestMembership} from '@/lib/testMembership';
export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(req:NextRequest){
  const user=await getAuthenticatedUserId(req);
  const config=getStripeTestConfig(req.nextUrl.origin);
  const base={authenticated:!!user,configured:!!config,eligible:false,testMode:true,attempt:null,testAccess:null};
  if(!user||!config||req.nextUrl.origin!==config.siteOrigin||!config.allowed.includes(user))return stripeJson(base);
  try{
    const a=await attemptByUser(user);
    if(!a)return stripeJson({...base,eligible:true});
    if(a.user_id!==user||config.prices[a.plan_code]!==a.price_id)throw new Error('Mismatched test checkout');
    const {status,testAccess}=await verifyTestMembership(config.secret,a,config.siteOrigin);
    return stripeJson({...base,eligible:true,attempt:{plan:a.plan_code,status,hasSession:!!a.session_id},testAccess});
  }catch{
    return stripeJson({...base,error:'Could not verify your test payment. Check again before retrying checkout.'},503);
  }
}
