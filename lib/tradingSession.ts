// The risk desk and account panel can mount together. Share only the in-flight
// cookie refresh, never user data, across requests from this browser tab.
let pending:Promise<void>|undefined;
export function restoreTradingSession(){
  if(!pending) pending=fetch('/api/account/session',{cache:'no-store',signal:AbortSignal.timeout(12000)})
    .then(()=>undefined,()=>undefined).finally(()=>{pending=undefined;});
  return pending;
}
