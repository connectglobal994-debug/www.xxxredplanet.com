import type { NextRequest } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/supabaseUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { isMusicUUID } from '@/lib/musicLibrary';
import { PUBLIC_MUSIC, musicDeliveryUrl } from '@/lib/musicStorage';
import { isPublicSupabaseKey } from '@/lib/publicSupabaseKey';

export const runtime='nodejs';
export const dynamic='force-dynamic';

type FileRow={position_no:number;expected:number;title:string;delivery_path:string};
type Link={title:string;url:string};
const send=(status:number,files:Link[]=[])=>Response.json({files},{status,
  headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','Referrer-Policy':'no-referrer'}});

async function signDelivery(row: FileRow):Promise<Link> {
  const base=process.env.SUPABASE_URL?.replace(/\/$/,'');
  const key=process.env.SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_PUBLIC_KEY||process.env.SUPABASE_ANON_KEY;
  if(!base||!key||!isPublicSupabaseKey(key)) throw Error();
  // Use the public role here so Storage rechecks published visibility.
  const response=await fetch(base+'/storage/v1/object/sign/'+PUBLIC_MUSIC+'/'+row.delivery_path,{
    method:'POST',signal:AbortSignal.timeout(6500),cache:'no-store',
    headers:{apikey:key,'Content-Type':'application/json',...(!key.startsWith('sb_')?{Authorization:'Bearer '+key}:{})},
    body:JSON.stringify({expiresIn:120})});
  if(!response.ok) throw Error();
  const data=await response.json();
  const url=musicDeliveryUrl(base,row.delivery_path,'publish',data.signedURL??data.signedUrl);
  if(!url) throw Error();
  const delivery=new URL(url);
  delivery.searchParams.set('download','Red-Planet-'+row.position_no+'.'+row.delivery_path.split('.').pop());
  return {title:row.title,url:delivery.href};
}

export async function GET(request:NextRequest) {
  const params=new URL(request.url).searchParams;
  const album=params.get('albumId');
  if(!isMusicUUID(album)||params.size!==1) return send(400);
  const buyer=await getAuthenticatedUserId(request);
  if(!isMusicUUID(buyer)) return send(401);
  // No test purchase, preview or submission fee can authorize a download.
  if(process.env.VERCEL_ENV!=='production'||process.env.RP_STUDIO_DOWNLOADS_ENABLED!=='true')return send(403);
  try {
    const rows=await supabaseAdmin<FileRow[]>('rpc/rp_album_delivery',{
      method:'POST',signal:AbortSignal.timeout(5000),body:JSON.stringify({p_buyer:buyer,p_album:album})});
    if(!Array.isArray(rows)||!rows.length||rows.length>10||rows.some((row,i)=>
      row.expected!==rows.length || row.position_no!==i+1 || typeof row.title!=='string' ||
      !/^releases\/[0-9a-f-]{36}\.(mp3|wav|m4a|mp4|ogg|aac|flac|webm)$/.test(row.delivery_path))) return send(403);
    return send(200,await Promise.all(rows.map(signDelivery)));
  } catch {return send(503);}
}
