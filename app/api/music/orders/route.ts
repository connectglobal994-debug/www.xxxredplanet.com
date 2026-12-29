import type {NextRequest} from 'next/server';
import {getAuthenticatedUserId} from '@/lib/supabaseUser';
import {supabaseAdmin} from '@/lib/supabaseAdmin';
import {parseOrder,studioId,type StudioOrder,type Manifest} from '@/lib/studioOrder';
import {getStripeTestConfig,stripeJson as reply} from '@/lib/stripeSandbox';
import {TEST_DB_HOST} from '@/lib/stripeSandboxRules';

export const runtime='nodejs';
export const dynamic='force-dynamic';
type Saved=StudioOrder & {manifest:Manifest};
const fields='id,pack,cents,status,created_at,manifest,advance,redeemed_by';
const table='rp_studio_orders';
const disabled=()=>reply({error:'The Studio is unavailable. Keep your selection and try again.'},503);
const requestOptions=()=>({signal:AbortSignal.timeout(14000)});
const preview=()=>process.env.VERCEL_ENV==='preview'&&process.env.SUPABASE_URL?.replace(/\/$/,'')==='https://'+TEST_DB_HOST;
async function profile(user:string){
  const r=await supabaseAdmin<{artist_name:string}[]>('artist_profiles?select=artist_name&owner_user_id=eq.'+user+'&limit=1',requestOptions());
  return r[0]?.artist_name??null;
}
export async function GET(req:NextRequest){
  const user=await getAuthenticatedUserId(req);
  if(!user)return reply({error:'Sign in to open your studio.'},401);
  if(!preview())return disabled();
  try{
    const [recent,credits,artist]=await Promise.all([
      supabaseAdmin<Saved[]>(table+'?select='+fields+'&user_id=eq.'+user+'&order=created_at.desc&limit=50',requestOptions()),
      supabaseAdmin<Saved[]>(table+'?select='+fields+'&user_id=eq.'+user+'&advance=eq.true&redeemed_by=is.null&status=in.(draft,checkout,pending,test_paid)',requestOptions()),
      profile(user)
    ]);
    const orders=[...new Map([...credits,...recent].map(o=>[o.id,o])).values()];
    const config=getStripeTestConfig(req.nextUrl.origin);
    return reply({artist,preview:true,checkout:!!config&&config.allowed.includes(user)&&config.siteOrigin===req.nextUrl.origin,
      orders:orders.map(({id,pack,cents,status,created_at,manifest,advance,redeemed_by})=>({id,pack,cents,status,created_at,advance,used:!!redeemed_by,
        titles:manifest.albums.map(a=>a.title),songs:manifest.albums.reduce((n,a)=>n+a.tracks.length,0)}))});
  }catch{return disabled();}
}

export async function POST(req:NextRequest){
  if(!preview())return disabled();
  if(req.headers.get('origin')!==req.nextUrl.origin||req.headers.get('sec-fetch-site')==='cross-site')return reply({error:'Open the studio on this site.'},403);
  const user=await getAuthenticatedUserId(req);
  if(!user)return reply({error:'Sign in again to continue.'},401);
  if(!req.headers.get('content-type')?.startsWith('application/json')||Number(req.headers.get('content-length'))>65536)return reply({error:'Check your release details.'},400);
  const reader=req.body?.getReader();
  if(!reader)return reply({error:'Missing release.'},400);
  const buffer=new Uint8Array(65536);
  let used=0,data;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if(used+value.byteLength>buffer.length){await reader.cancel();return reply({error:'Release details too large.'},413);}
      buffer.set(value,used);used+=value.byteLength;
    }
    data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,used)));
  }catch{return reply({error:'Invalid release.'},400);}
  finally{reader.releaseLock();}
  if(!data||!studioId(data.id))return reply({error:'Choose a valid release.'},400);
  try{
    if(data.action==='discard'){
      if(Object.keys(data).length!==2)return reply({error:'Invalid action.'},400);
      const where=table+'?id=eq.'+data.id+'&user_id=eq.'+user+'&advance=eq.false&status=eq.draft&session_id=is.null&select='+fields;
      const rows=await supabaseAdmin<Saved[]>(where,{...requestOptions(),method:'DELETE',headers:{Prefer:'return=representation'}});
      const order=rows[0];
      if(!order)return reply({error:'Draft unavailable or already sent. Refresh the studio.'},409);
      const paths=order.manifest.albums.flatMap(a=>[...a.tracks.map(t=>t.path),...(a.art?[a.art]:[])]);
      return reply({removed:true,paths});
    }
    let manifest:Manifest;
    try{manifest=parseOrder(data,user);}catch(e){return reply({error:e instanceof Error?e.message:'Invalid release.'},400);}
    const existing=await profile(user);
    if(existing&&existing!==manifest.artist)return reply({error:'Use the artist name on your profile. Refresh and try again.'},409);
    const saved=await supabaseAdmin<string>('rpc/rp_stage_studio',{method:'POST',...requestOptions(),
      body:JSON.stringify({p_user:user,p_manifest:manifest})});
    if(saved!==manifest.id)return disabled();
    return reply({id:saved,cents:manifest.cents,status:'draft'},201);
  }catch{return reply({error:'Could not confirm this change. Refresh your drafts before retrying. Check file formats and the 20-draft limit.'},409);}
}
