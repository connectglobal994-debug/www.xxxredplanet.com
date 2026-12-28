// The V50 observer and manual Stage 6 import share this primitive.
// Each route must additionally enforce origin, ownership, mode and replay policy.
export type TelemetryMode = 'demo' | 'dry_run' | 'backtest';
export type TelemetryStatus = 'healthy' | 'degraded' | 'halted' | 'offline';
export type BotTelemetry = {
  schema_version: 'rp-telemetry-v1';
  workspace_id: string;
  mode: TelemetryMode;
  emitted_at: string;
  sequence: number;
  status: TelemetryStatus;
  broker_connected: boolean;
  dry_run: boolean;
  order_execution_enabled: false;
};
const fields = new Set(['schema_version','workspace_id','mode','emitted_at','sequence','status','broker_connected','dry_run','order_execution_enabled']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function validateBotTelemetry(
  payload: unknown, expectedWorkspaceId: string, lastSequence: number, nowMs: number = Date.now()
): BotTelemetry | null {
  if (!uuid.test(expectedWorkspaceId) || !Number.isSafeInteger(lastSequence) || lastSequence < -1 || !Number.isFinite(nowMs)) return null;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const p = payload as Record<string, unknown>;
  if (Object.keys(p).length !== fields.size || !Object.keys(p).every(k => fields.has(k))) return null;
  if (p.schema_version !== 'rp-telemetry-v1' || p.workspace_id !== expectedWorkspaceId) return null;
  if (p.mode !== 'demo' && p.mode !== 'dry_run' && p.mode !== 'backtest') return null;
  if (typeof p.emitted_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(p.emitted_at)) return null;
  const emitted = Date.parse(p.emitted_at);
  if (!Number.isFinite(emitted) || emitted > nowMs + 30_000 || emitted < nowMs - 120_000) return null;
  if (typeof p.sequence !== 'number' || !Number.isSafeInteger(p.sequence) || p.sequence < 0 || p.sequence <= lastSequence) return null;
  if (p.status !== 'healthy' && p.status !== 'degraded' && p.status !== 'halted' && p.status !== 'offline') return null;
  if (typeof p.broker_connected !== 'boolean' || typeof p.dry_run !== 'boolean' || p.order_execution_enabled !== false) return null;
  // Offline fixture runs cannot claim a broker connection or enabled execution.
  if ((p.mode === 'dry_run' || p.mode === 'backtest') && (p.broker_connected || !p.dry_run)) return null;
  return {
    schema_version:p.schema_version, workspace_id:p.workspace_id, mode:p.mode, emitted_at:p.emitted_at,
    sequence:p.sequence,status:p.status,broker_connected:p.broker_connected,dry_run:p.dry_run,order_execution_enabled:false,
  };
}

export const isTradingId = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);
export const isRecord = (value: unknown): value is Record<string,unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export const exactly = (v: Record<string,unknown>, keys: string[]) =>
  Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k));

export type ResearchReport = {
  telemetry: BotTelemetry; account_id: string; observed_at: string | null;
  stage: string | null; passed: number | null; total: number | null;
  balance: number | null; equity: number | null; currency: string | null; positions: number | null;
};

function count(x: unknown): x is number {
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 1_000_000;
}
function validTime(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value.replace(/(T\d\d:\d\d:\d\d)Z$/, '$1.000Z');
}

// Used in the browser BEFORE upload and again by the authenticated API.
// Manual reports are self-reported and cannot set the signed observer heartbeat.
export function validateResearchReport(value: unknown, workspace: string, account: string, last: number, now = Date.now()): ResearchReport | null {
  if (!isRecord(value) || !exactly(value,['telemetry','account_id','observed_at','stage','passed','total','balance','equity','currency','positions'])) return null;
  if (!isTradingId(account) || value.account_id !== account) return null;
  const t=validateBotTelemetry(value.telemetry, workspace, last, now);
  if (!t || !validTime(t.emitted_at) || t.sequence!==Date.parse(t.emitted_at) || t.mode==='demo' || t.broker_connected || !t.dry_run) return null;
  const {stage,observed_at,passed,total,balance,equity,currency,positions}=value;
  if (observed_at !== null && (!validTime(observed_at) || Date.parse(observed_at)>Date.parse(t.emitted_at))) return null;
  if (stage !== null && (typeof stage!=='string' || !['6.1','6.2','6.3.1','6.3.2','6.3.3'].includes(stage))) return null;
  if ((stage !== null) !== (t.mode==='backtest')) return null;
  if (stage !== null) {
    const expected:Record<string,number>={'6.1':100,'6.2':188,'6.3.1':62,'6.3.2':92,'6.3.3':160};
    if (total !== expected[stage] || observed_at!==null || [balance,equity,currency,positions].some(n=>n!==null)) return null;
    if (!['healthy','degraded'].includes(t.status) || (t.status==='healthy' && passed!==total)) return null;
  }
  if ((passed !== null || total !== null) && (!stage || !count(passed) || !count(total) || total===0 || passed>total)) return null;
  if (currency!==null && (typeof currency!=='string' || !['USD','EUR','GBP','KES'].includes(currency))) return null;
  if ((balance!==null || equity!==null) && currency===null) return null;
  if (positions!==null && !count(positions)) return null;
  if (balance!==null && (typeof balance!=='number' || !Number.isFinite(balance) || balance<0 || balance>1e12)) return null;
  if (equity!==null && (typeof equity!=='number' || !Number.isFinite(equity) || Math.abs(equity)>1e12)) return null;
  return {telemetry:t,account_id:account,stage,observed_at,passed,total,balance,equity,currency,positions} as ResearchReport;
}

export type ObserverEvent = {telemetry:BotTelemetry; stage:string|null; integrity:string};
export function validateObserverEvent(value: unknown, now=Date.now()): ObserverEvent | null {
  if (!isRecord(value) || !exactly(value,['telemetry','stage','integrity']) || !isRecord(value.telemetry)) return null;
  const {stage,integrity}=value;
  const id=value.telemetry.workspace_id;
  if (!isTradingId(id)) return null;
  const t=validateBotTelemetry(value.telemetry,id,-1,now);
  if (!t || t.mode!=='backtest' || !validTime(t.emitted_at) || t.sequence!==Date.parse(t.emitted_at)) return null;
  if (typeof integrity!=='string' || !['VERIFIED','UNVERIFIED','INCOMPLETE','INVALID','MISSING'].includes(integrity)) return null;
  if (stage!==null && (typeof stage!=='string' || !/^5\.([1-9]|1[0-9]|2[01])$/.test(stage))) return null;
  if ((stage===null)!==(integrity==='MISSING')) return null;
  const expected=integrity==='MISSING'?'offline':integrity==='VERIFIED'?'healthy':'degraded';
  return t.status===expected ? {telemetry:t,stage,integrity} : null;
}

export type BotLicense = {account_id:string; entitlement:string; valid_from:string; valid_until:string; revoked_at:string|null};
export function botAccess(id:string, licences:BotLicense[], now=Date.now()) {
  const active=licences.find(l=>l.account_id===id && l.revoked_at===null &&
    ['research_plus','hosted_demo'].includes(l.entitlement) && Date.parse(l.valid_from)<=now && Date.parse(l.valid_until)>now);
  return {licence:active?.entitlement??null, expires:active?.valid_until??null,
    checkoutAvailable:false, brokerAccess:false, executionAvailable:false} as const;
}
