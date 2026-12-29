import {NextResponse,type NextRequest} from 'next/server';
import {getAuthenticatedUserId} from '@/lib/supabaseUser';
import {supabaseAdmin} from '@/lib/supabaseAdmin';
import {privateHeaders,sameOrigin} from '@/lib/workspaceData';
import {DEVELOPMENT_DATABASE_HOST} from '../../../../lib/deploymentDatabase.mjs';
import {creditChange,creditId,creditSelection,type CreditPage,type PublicMusicCredit} from '@/lib/musicCredits';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
const preview=()=>process.env.VERCEL_ENV==='preview'&&process.env.SUPABASE_URL?.replace(/\/$/,'')==='https://'+DEVELOPMENT_DATABASE_HOST;
const unavailable=()=>reply({error:'Music credits are unavailable. Please try again later.'},503);
const invalid=()=>reply({error:'Choose a valid credit request.'},400);
const signIn=()=>reply({error:'Sign in to manage music credits.'},401);
const rpc=<T,>(name:string,data:unknown)=>supabaseAdmin<T>('rpc/'+name,{
  method:'POST',body:JSON.stringify(data),signal:AbortSignal.timeout(10000),
});

export async function GET(req:NextRequest){
  if(!preview())return unavailable();
  const params=req.nextUrl.searchParams,view=params.get('view');
  try{
    if(view==='public'){
      const selection=creditSelection(params);
      if(!selection)return invalid();
      const rows=await rpc<PublicMusicCredit[]>('rp_public_music_credits',selection);
      return reply({credits:rows.map(({trackId,profileId,name,role,title,artist})=>({trackId,profileId,name,role,title,artist}))});
    }
    const user=await getAuthenticatedUserId(req);
    if(!creditId(user))return signIn();
    const order=params.get('order'),page=params.get('page')??'0';
    if((view!=='order'&&view!=='inbox')||(view==='order'?!creditId(order):order!==null)||!/^\d{1,5}$/.test(page))return invalid();
    const result=await rpc<CreditPage|null>('rp_get_music_credits',{p_user:user,p_order:order,p_page:Number(page)});
    if(!result)return reply({error:'Release unavailable.'},404);
    return reply({hasMore:result.hasMore,tracks:result.tracks.map(({id,title,album})=>({id,title,album})),
      credits:result.credits.map(({id,name,artist,title,role,status})=>({id,name,artist,title,role,status}))});
  }catch{return unavailable();}
}

async function limitedBody(req:NextRequest){
  if(req.headers.get('content-type')?.split(';')[0]?.trim()!=='application/json'||Number(req.headers.get('content-length'))>1024)return null;
  const reader=req.body?.getReader();
  if(!reader)return null;
  const buf=new Uint8Array(1024);
  let used=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if(used+value.length>buf.length){await reader.cancel();return null;}
      buf.set(value,used);
      used+=value.length;
    }
    return creditChange(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,used))));
  }catch{return null;}finally{reader.releaseLock();}
}

export async function POST(req:NextRequest){
  if(!preview())return unavailable();
  if(!sameOrigin(req))return reply({error:'Use the Red Planet site to manage credits.'},403);
  const user=await getAuthenticatedUserId(req);
  if(!creditId(user))return signIn();
  const change=await limitedBody(req);
  if(!change)return invalid();
  try{
    const id=await rpc<string|null>('rp_music_credit_action',{p_user:user,p_action:change.action,
      ...(change.action==='request'?{p_credit:null,p_order:change.order,p_track:change.track,p_profile:change.profile,p_role:change.role}:
        {p_credit:change.credit,p_order:null,p_track:null,p_profile:null,p_role:null})});
    if(!creditId(id))return reply({error:'This credit is no longer available or cannot be requested. Refresh and check the track and profile.'},409);
    return reply({id});
  }catch{return unavailable();}
}
