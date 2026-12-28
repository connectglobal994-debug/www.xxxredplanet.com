import { createHmac, timingSafeEqual } from 'node:crypto';
import { DEVELOPMENT_DATABASE_HOST, PRODUCTION_DATABASE_HOST } from './deploymentDatabase.mjs';

// Keep keys scoped to one deployment environment. No fallback to a service key.
export function tradingTargetReady() {
  const expected=process.env.VERCEL_ENV==='production' ? PRODUCTION_DATABASE_HOST : DEVELOPMENT_DATABASE_HOST;
  return process.env.SUPABASE_URL?.replace(/\/$/,'') === 'https://'+expected;
}
export function observerMaster() {
  const key=process.env.RP_OBSERVER_MASTER_KEY;
  return key && /^[a-f0-9]{64}$/i.test(key) ? key : null;
}
export function observerSecret(master:string, workspaceId:string, accountId:string, nonce:string) {
  return createHmac('sha256', Buffer.from(master,'hex'))
    .update(['rp-observer-v1',workspaceId,accountId,nonce].join('/')).digest('hex');
}
export function signedByObserver(raw:Uint8Array, signature:string, secret:string) {
  // V50 signs the exact bytes using the *text* of the 64-character secret.
  if (!/^[a-f0-9]{64}$/.test(signature)) return false;
  const expected=createHmac('sha256',secret).update(raw).digest();
  return timingSafeEqual(expected,Buffer.from(signature,'hex'));
}
export async function readSmallJson(request:Request, limit=4096) {
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()!=='application/json' ||
      Number(request.headers.get('content-length'))>limit || !request.body) return null;
  const reader=request.body.getReader();
  const bytes=new Uint8Array(limit);
  let used=0;
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      if(used+value.length>limit){await reader.cancel();return null;}
      bytes.set(value,used);used+=value.length;
    }
    const raw=bytes.subarray(0,used);
    const data:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
    return {raw,data};
  } catch {return null;}
  finally {reader.releaseLock();}
}

export function privateResponse(data:unknown,status=200) {
  return Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}});
}
