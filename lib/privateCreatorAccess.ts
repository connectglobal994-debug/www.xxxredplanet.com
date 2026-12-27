import {NextRequest,NextResponse} from 'next/server';
import {getAuthenticatedUserId} from '@/lib/supabaseUser';
import {isPublicSupabaseKey} from '@/lib/publicSupabaseKey';
import {CREATOR_UUID} from '@/lib/creatorProjects';

export function privateReply(body:unknown,status=200){
  return NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}});
}
export function sameOrigin(request:NextRequest){
  const origin=request.headers.get('origin');
  return request.headers.get('sec-fetch-site')!=='cross-site'&&(!origin||origin===new URL(request.url).origin);
}
export async function creatorAccess(request:NextRequest){
  const url=process.env.SUPABASE_URL?.replace(/\/$/,'');
  const key=process.env.SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_PUBLIC_KEY||process.env.SUPABASE_ANON_KEY;
  const token=request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]??request.cookies.get('rp_access_token')?.value;
  if(!token||!url||!key||!isPublicSupabaseKey(key))return null;
  const owner=await getAuthenticatedUserId(request);
  if(!owner||!CREATOR_UUID.test(owner))return null;
  const call=(path:string,init:RequestInit={})=>{
    const headers=new Headers(init.headers);
    headers.set('apikey',key);
    headers.set('Authorization','Bearer '+token);
    if(init.body)headers.set('Content-Type','application/json');
    return fetch(url+path,{...init,headers,cache:'no-store',signal:AbortSignal.timeout(12000)});
  };
  return {owner,url,call};
}
