import type {NextRequest} from 'next/server';
import {getAuthenticatedUserId} from '@/lib/supabaseUser';
import {getStripeTestConfig,stripeJson} from '@/lib/stripeSandbox';
import {isUUID,record} from '@/lib/stripeSandboxRules';
import {studioId,PACKS} from '@/lib/studioOrder';
import {startStudioCheckout,buyCredit,redeemCredit,verifyStudio} from '@/lib/studioCheckout';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function POST(req:NextRequest){
  const config=getStripeTestConfig(req.nextUrl.origin);
  if(!config)return stripeJson({error:'Studio test checkout is unavailable.'},503);
  if(req.headers.get('origin')!==config.siteOrigin||new URL(req.url).origin!==config.siteOrigin||
    req.headers.get('sec-fetch-site')==='cross-site')return stripeJson({error:'Unapproved checkout origin.'},403);
  const user=await getAuthenticatedUserId(req);
  if(!isUUID(user)||!config.allowed.includes(user))return stripeJson({error:'Approved test account required.'},403);
  if(!req.headers.get('content-type')?.startsWith('application/json')||Number(req.headers.get('content-length'))>512)
    return stripeJson({error:'Invalid checkout request.'},400);
  const body=record(await req.json().catch(()=>null));
  if(Object.keys(body).length!==1)return stripeJson({error:'Choose one saved release.'},400);
  try{
    if(typeof body.advance==='string'&&Object.hasOwn(PACKS,body.advance))return await buyCredit(config,user,body.advance);
    if(studioId(body.verify))return await verifyStudio(config.secret,body.verify,user);
    if(studioId(body.redeem))return await redeemCredit(config.secret,body.redeem,user);
    if(studioId(body.id))return await startStudioCheckout(config,body.id,user);
    return stripeJson({error:'Choose a package or saved release.'},400);
  }catch{
    return stripeJson({error:'Could not verify this test checkout. Retry the same release.'},502);
  }
}
