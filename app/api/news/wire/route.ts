import {NextResponse} from 'next/server';
import {WIRE_CONFIG,noaaItems,nasaItems,type WireSource,type WireFeed} from '@/lib/rnnWire';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const MAX_BYTES=1024*1024;
async function boundedJson(response:Response):Promise<unknown>{
  if(!response.ok||!response.body)throw Error('Feed unavailable');
  const reader=response.body.getReader();const chunks:Uint8Array[]=[];let bytes=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;if(value){bytes+=value.byteLength;if(bytes>MAX_BYTES){await reader.cancel();throw Error('Feed size limit');}chunks.push(value);}}
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }finally{reader.releaseLock();}
}
async function readFeed(source:WireSource,now:number):Promise<WireFeed>{
  const checkedAt=new Date(now).toISOString();
  try{
    const response=await fetch(WIRE_CONFIG[source].url,{redirect:'error',headers:{Accept:'application/json'},next:{revalidate:300},signal:AbortSignal.timeout(7000)});
    const raw=await boundedJson(response);
    return {source,status:'available',checkedAt,items:source==='noaa'?noaaItems(raw,now):nasaItems(raw,now)};
  }catch{return {source,status:'unavailable',checkedAt,items:[]};}
}
export async function GET(){
  const now=Date.now();
  const feeds=await Promise.all([readFeed('noaa',now),readFeed('nasa',now)]);
  return NextResponse.json({feeds},{headers:{'Cache-Control':'public, s-maxage=300, stale-while-revalidate=60'}});
}
