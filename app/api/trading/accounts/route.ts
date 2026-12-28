import type { NextRequest } from 'next/server';
import { randomUUID } from 'node:crypto';
import { getAuthenticatedUserId } from '@/lib/supabaseUser';
import { hasSupabaseAdminConfig, supabaseAdmin } from '@/lib/supabaseAdmin';
import { observerMaster, observerSecret, privateResponse as reply, readSmallJson, tradingTargetReady } from '@/lib/tradingObserver';
import { botAccess, exactly, isRecord, isTradingId, validateResearchReport } from '@/lib/tradingTelemetryContract';
import type { BotLicense, ResearchReport } from '@/lib/tradingTelemetryContract';

export const runtime='nodejs';
export const dynamic='force-dynamic';
type Workspace={id:string;environment:string;bot_enabled:boolean};
type Account={id:string;slot:number;observer_nonce:string|null;observer_at:string|null;
  observer_stage:string|null;observer_integrity:string|null;report:ResearchReport|null;demo_link_requested:boolean};
const unavailable=()=>reply({error:'Research storage is unavailable. No broker connection was attempted.'},503);
const invalid=()=>reply({error:'Invalid request. Use only a fresh Mission Control export for the selected account.'},400);
const conflict=()=>reply({error:'Account changed or snapshot already imported. Refresh the account and try again.'},409);

async function withWorkspace(request:NextRequest, create:boolean, run:(id:string)=>Promise<Response>) {
  try {
    const user=await getAuthenticatedUserId(request);
    if (!isTradingId(user)) return reply({error:'Sign in to use your demo accounts.'},401);
    if (!tradingTargetReady() || !hasSupabaseAdminConfig()) return unavailable();
    const where=new URLSearchParams({user_id:'eq.'+user,select:'id,environment,bot_enabled',limit:'1'});
    const read=()=>supabaseAdmin<Workspace[]>('trading_workspaces?'+where,{signal:AbortSignal.timeout(7000)});
    let [w]=await read();
    if (!w && create) {
      // Never reset saved risk limits or change another environment on conflict.
      await supabaseAdmin('trading_workspaces?on_conflict=user_id',{method:'POST',
        headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},signal:AbortSignal.timeout(7000),
        body:JSON.stringify({user_id:user,environment:'demo',bot_enabled:false})});
      [w]=await read();
    }
    if (!w && request.method==='GET') return reply({accounts:[],workspace:null,observerAvailable:false});
    if (!w || !isTradingId(w.id) || w.environment!=='demo' || w.bot_enabled!==false) {
      return reply({error:'Only disabled demo workspaces can receive research data.'},403);
    }
    return await run(w.id);
  } catch { return unavailable(); }
}

export async function GET(request:NextRequest) {
  return withWorkspace(request,false,async workspace=>{
    const q=new URLSearchParams({workspace_id:'eq.'+workspace,order:'slot.asc',limit:'5',
      select:'id,slot,observer_nonce,observer_at,observer_stage,observer_integrity,report,demo_link_requested'});
    const rows=await supabaseAdmin<Account[]>('rp_bot_accounts?'+q,{signal:AbortSignal.timeout(7000)});
    if (!rows.every(a=>isTradingId(a.id))) return unavailable();
    const licences:BotLicense[]=rows.length ? await supabaseAdmin<BotLicense[]>(
      'rp_bot_licenses?select=account_id,entitlement,valid_from,valid_until,revoked_at&account_id=in.('+rows.map(a=>a.id).join(',')+')',
      {signal:AbortSignal.timeout(7000)}) : [];
    const accounts=rows.map(a=>({
      id:a.id,slot:a.slot,requested:a.demo_link_requested,access:botAccess(a.id,licences),
      paired:!!a.observer_nonce,observerAt:a.observer_at,observerStage:a.observer_stage,integrity:a.observer_integrity,
      // Validate stored data using its original export instant. The UI displays the separate observation time.
      report:a.report && validateResearchReport(a.report,workspace,a.id,-1,Date.parse(a.report.telemetry?.emitted_at))
    }));
    return reply({accounts,workspace,observerAvailable:Boolean(observerMaster())});
  });
}

export async function POST(request:NextRequest) {
  if (request.headers.get('origin')!==new URL(request.url).origin || request.headers.get('sec-fetch-site')==='cross-site') {
    return reply({error:'Use the signed-in Trading Center.'},403);
  }
  const body=(await readSmallJson(request))?.data;
  if (!isRecord(body) || typeof body.action!=='string') return invalid();
  const action=body.action;
  if (action==='create') {
    const slot=body.slot;
    if (!exactly(body,['action','slot']) || typeof slot!=='number' || !Number.isInteger(slot) || slot<1 || slot>5) return invalid();
    return withWorkspace(request,true,async workspace=>{
      const saved=await supabaseAdmin<{id:string}[]>('rp_bot_accounts?on_conflict=workspace_id,slot&select=id',{
        method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},signal:AbortSignal.timeout(7000),
        body:JSON.stringify({workspace_id:workspace,slot})});
      return saved.length===1 ? reply({ok:true,id:saved[0]?.id},201) : conflict();
    });
  }
  const account=body.account;
  if (!isTradingId(account) || !['pair','revoke','import','request','withdraw'].includes(action) ||
    !exactly(body,action==='import'?['action','account','report']:['action','account'])) return invalid();
  return withWorkspace(request,false,async workspace=>{
    const q=new URLSearchParams({workspace_id:'eq.'+workspace,id:'eq.'+account,select:'id'});
    let patch:Record<string,unknown>;
    let secret:string|undefined;
    if (action==='import') {
      const report=validateResearchReport(body.report,workspace,account,-1);
      if (!report) return invalid();
      q.set('report_seq','lt.'+report.telemetry.sequence);
      patch={report,report_seq:report.telemetry.sequence};
    } else if (action==='pair' || action==='revoke') {
      const nonce=action==='pair' ? randomUUID() : null;
      if (nonce) {
        const master=observerMaster();
        if (!master) return reply({error:'Automatic reporting is not configured. Use a local export.'},503);
        secret=observerSecret(master,workspace,account,nonce);
      }
      q.set('observer_nonce',nonce?'is.null':'not.is.null');
      patch={observer_nonce:nonce,observer_seq:-1,observer_stage:null,observer_integrity:null,observer_at:null};
    } else {
      // Records interest only. No credentials, payment intent or broker API.
      patch={demo_link_requested:action==='request'};
    }
    const result=await supabaseAdmin<{id:string}[]>('rp_bot_accounts?'+q,{method:'PATCH',
      headers:{Prefer:'return=representation'},signal:AbortSignal.timeout(7000),body:JSON.stringify(patch)});
    if (result.length!==1 || result[0]?.id!==account) return conflict();
    return secret ? reply({ok:true,workspace,secret}) : reply({ok:true});
  });
}
