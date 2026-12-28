import type {NextRequest} from 'next/server';
import {getAuthenticatedUserId} from '@/lib/supabaseUser';
import {getStripeTestConfig,stripeJson} from '@/lib/stripeSandbox';
import {isUUID,record} from '@/lib/stripeSandboxRules';
import {studioId} from '@/lib/studioOrder';
import {startStudioCheckout} from '@/lib/studioCheckout';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function POST(req:NextRequest){
  const config=getStripeTestConfig();
  if(!config)return stripeJson({error:'Studio test checkout is unavailable.'},503);
  if(req.headers.get('origin')!==config.siteOrigin||new URL(req.url).origin!==config.siteOrigin||
    req.headers.get('sec-fetch-site')==='cross-site')return stripeJson({error:'Unapproved checkout origin.'},403);
  const user=await getAuthenticatedUserId(req);
  if(!isUUID(user)||!config.allowed.includes(user))return stripeJson({error:'Approved test account required.'},403);
  const body=record(await req.json().catch(()=>null));
  if(!studioId(body.id)||Object.keys(body).length!==1)return stripeJson({error:'Choose one saved release.'},400);
  try{
    return await startStudioCheckout(config,body.id,user);
  }catch{
    return stripeJson({error:'Could not verify this test checkout. Retry the same release.'},502);
  }
}
