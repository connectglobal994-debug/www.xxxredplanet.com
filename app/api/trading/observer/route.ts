import {supabaseAdmin,hasSupabaseAdminConfig} from '@/lib/supabaseAdmin';
import {observerMaster,observerSecret,privateResponse,readSmallJson,signedByObserver,tradingTargetReady} from '@/lib/tradingObserver';
import {validateObserverEvent,isTradingId} from '@/lib/tradingTelemetryContract';

export const runtime='nodejs';
export const dynamic='force-dynamic';
type Binding={id:string;workspace_id:string;observer_nonce:string;observer_seq:number;
  trading_workspaces:{environment:string;bot_enabled:boolean}};
const denied=()=>privateResponse({error:'Observer authentication required.'},401);
const unavailable=()=>privateResponse({error:'Observer unavailable.'},503);

export async function POST(request:Request) {
  const master=observerMaster();
  if (!master || !tradingTargetReady() || !hasSupabaseAdminConfig()) return unavailable();
  const signature=request.headers.get('x-rp-signature')??'';
  if (!/^[0-9a-f]{64}$/.test(signature)) return denied();
  const body=await readSmallJson(request,1024);
  const event=body && validateObserverEvent(body.data);
  if (!body || !event) return privateResponse({error:'Invalid or stale observation.'},400);
  const {workspace_id,sequence,emitted_at}=event.telemetry;
  const replay=()=>privateResponse({error:'Observation superseded.'},409);
  try {
    const query=new URLSearchParams({workspace_id:'eq.'+workspace_id,observer_nonce:'not.is.null',
      select:'id,workspace_id,observer_nonce,observer_seq,trading_workspaces!inner(environment,bot_enabled)',limit:'2'});
    const rows=await supabaseAdmin<Binding[]>('rp_bot_accounts?'+query,{signal:AbortSignal.timeout(3500)});
    const row=rows[0];
    if (rows.length!==1 || !row || row.workspace_id!==workspace_id || !isTradingId(row.id) || !isTradingId(row.observer_nonce)
      || row.trading_workspaces?.environment!=='demo' || row.trading_workspaces.bot_enabled!==false
      || !signedByObserver(body.raw,signature,observerSecret(master,workspace_id,row.id,row.observer_nonce))) return denied();
    if (sequence<=row.observer_seq) return replay();
    // The conditional UPDATE serializes concurrent deliveries and rechecks pairing on revocation.
    const where=new URLSearchParams({id:'eq.'+row.id,workspace_id:'eq.'+workspace_id,observer_nonce:'eq.'+row.observer_nonce,
      observer_seq:'lt.'+sequence,select:'id'});
    const saved=await supabaseAdmin<{id:string}[]>('rp_bot_accounts?'+where,{
      method:'PATCH',headers:{Prefer:'return=representation'},signal:AbortSignal.timeout(3500),
      body:JSON.stringify({observer_seq:sequence,observer_stage:event.stage,observer_integrity:event.integrity,observer_at:emitted_at})});
    return saved.length===1 ? privateResponse({ok:true,sequence}) : replay();
  } catch { return unavailable(); }
}
