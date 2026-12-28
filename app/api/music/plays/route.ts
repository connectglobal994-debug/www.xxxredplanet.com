import type { NextRequest } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/supabaseUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { isMusicUUID } from '@/lib/musicLibrary';

export const runtime='nodejs';
export const dynamic='force-dynamic';

const empty=(status:number)=>new Response(null,{status,headers:{'Cache-Control':'private, no-store'}});

// The UI waits for 30 seconds of ordinary playback. This endpoint records
// advisory activity only. The database checks visibility and deduplicates daily.
export async function POST(request: NextRequest) {
  if(request.headers.get('origin')!==new URL(request.url).origin ||
     request.headers.get('sec-fetch-site')==='cross-site') return empty(403);
  if(request.headers.get('content-type')?.split(';')[0]?.trim()!=='application/json' ||
     Number(request.headers.get('content-length'))>256 || !request.body) return empty(400);
  const reader=request.body.getReader(),buf=new Uint8Array(256);
  let length=0,data:Record<string,unknown>;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      if(length+value.length>buf.length){await reader.cancel();return empty(400);}
      buf.set(value,length);length+=value.length;
    }
    data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,length)));
  }catch{return empty(400);}
  finally{reader.releaseLock();}
  if(!data || !isMusicUUID(data.trackId) || Object.keys(data).length!==1) return empty(400);
  const listener=await getAuthenticatedUserId(request);
  if(!isMusicUUID(listener)) return empty(401);
  try {
    await supabaseAdmin('rpc/rp_music_play',{method:'POST',signal:AbortSignal.timeout(4500),
      body:JSON.stringify({p_listener:listener,p_track:data.trackId})});
    return empty(204);
  } catch {return empty(503);}
}
