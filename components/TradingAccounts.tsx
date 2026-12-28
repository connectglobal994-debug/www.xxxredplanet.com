'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {restoreTradingSession} from '@/lib/tradingSession';
import { validateResearchReport, type ResearchReport } from '@/lib/tradingTelemetryContract';

type Account = {id:string; slot:number; paired:boolean; requested:boolean;
  observerAt:string|null;observerStage:string|null;integrity:string|null;
  report:ResearchReport|null;access:{licence:string|null;expires:string|null}};
type Dashboard = {workspace:string|null;accounts:Account[];observerAvailable:boolean};
type State = 'loading'|'guest'|'ready'|'error';
const primary='rounded-xl bg-cyan-200 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-100 disabled:opacity-40';
const secondary='rounded-xl border border-white/20 px-4 py-2.5 text-sm font-semibold text-neutral-100 hover:bg-white/10 disabled:opacity-40';
const muted='text-sm leading-6 text-neutral-400';
const url='/api/trading/accounts';
const formatTime=(time:string)=>new Date(time).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'medium',timeZone:'Africa/Nairobi'})+' EAT';
const fresh=(time:string|null,now:number)=>!!time && now-Date.parse(time)<=120000 && Date.parse(time)<=now+30000;

function Snapshot({report,now}:{report:ResearchReport|null;now:number}){
  if(!report)return <div className="rounded-2xl border border-dashed border-white/15 p-5">
    <h4 className="font-semibold">No snapshot yet</h4>
    <p className={muted}>Import your first Stage 6 report or disconnected dry run. Unknown figures stay blank.</p>
  </div>;
  const t=report.telemetry;
  const recent=fresh(report.observed_at,now);
  const money=(n:number|null)=>n===null||!report.currency?'—':n.toLocaleString('en-GB',{style:'currency',currency:report.currency});
  const cells=report.stage ? [
    ['Checks matched',report.passed===null?'—':report.passed+' / '+report.total],
    ['Report result',t.status==='healthy'?'Passed':'Review'],
  ] : [['Simulated balance',money(report.balance)],['Simulated equity',money(report.equity)],['Open positions',report.positions??'—']];
  return <div className="rounded-2xl border border-white/10 bg-black/20 p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-lg font-semibold">{report.stage?'Stage '+report.stage+' · Backtest':'Dry-run snapshot'}</h4>
      <span className="text-xs text-neutral-400">Self-reported</span>
    </div>
    <dl className="my-4 grid gap-4 sm:grid-cols-2">{cells.map(([label,value])=>
      <div key={label}><dt className="text-xs text-neutral-400">{label}</dt>
        <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd></div>)}</dl>
    <p className="text-xs text-neutral-400">Exported {formatTime(t.emitted_at)}</p>
    {report.stage?<p className="mt-2 text-xs leading-5 text-neutral-400">Checks include expected denials. This result measures test coverage and matching outcomes, not returns.</p>:
      <p className="mt-2 text-xs text-neutral-300">{report.observed_at?
        (recent?'Recent':'Stale')+' observation · '+formatTime(report.observed_at)+' · '+t.status:'Observation time unavailable'}</p>}
  </div>;
}

export default function TradingAccounts(){
  const [state,setState]=useState<State>('loading');
  const [data,setData]=useState<Dashboard|null>(null);
  const [selected,select]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,say]=useState('');
  const [now,setNow]=useState(0);
  const revision=useRef(0);
  const lock=useRef(false);
  const account=data?.accounts.find(a=>a.id===selected)??data?.accounts[0];
  const paired=data?.accounts.find(a=>a.paired);
  const slot=[1,2,3,4,5].find(n=>!data?.accounts.some(a=>a.slot===n));
  const pair=data?.workspace&&account?data.workspace+'/'+account.id:'';

  const reload=useCallback(async()=>{
    const ticket=++revision.current;
    try{
      const read=()=>fetch(url,{cache:'no-store',signal:AbortSignal.timeout(15000)});
      let r=await read();
      if(r.status===401 && ticket===revision.current){await restoreTradingSession();r=await read();}
      const body=await r.json();
      if(ticket!==revision.current)return;
      if(r.status===401){setData(null);setState('guest');say('');return;}
      if(!r.ok || !Array.isArray(body.accounts))throw Error();
      setData(body);setState('ready');setNow(Date.now());
    }catch{if(ticket===revision.current){setData(null);setState('error');}}
  },[]);
  useEffect(()=>{
    const refresh=()=>{if(!document.hidden&&!lock.current)void reload();};
    void reload();
    const clock=setInterval(()=>setNow(Date.now()),10000);
    document.addEventListener('visibilitychange',refresh);
    return()=>{clearInterval(clock);document.removeEventListener('visibilitychange',refresh);};
  },[reload]);
  useEffect(()=>{
    if(!paired?.id)return;
    const timer=setInterval(()=>{if(!lock.current&&!document.hidden)void reload();},45000);
    return()=>clearInterval(timer);
  },[paired?.id,reload]);

  async function save(action:string,report?:ResearchReport) {
    if(lock.current || (action!=='create'&&!account))return;
    lock.current=true;setBusy(true);say('');revision.current++;
    try{
      const payload=action==='create'?{action,slot}:{action,account:account?.id,report};
      const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload),signal:AbortSignal.timeout(18000)});
      const result=await r.json();
      if(r.status===401){setData(null);setState('guest');return;}
      if(!r.ok){say(result.error||'Could not save this change.');return;}
      if(result.id)select(result.id);
      if(action==='pair'){
        if(!/^[0-9a-f]{64}$/.test(result.secret)||result.workspace!==data?.workspace)throw Error();
        const config=['RP_OBSERVER_HOST='+window.location.hostname,'RP_OBSERVER_WORKSPACE_ID='+result.workspace,
          'RP_OBSERVER_SECRET='+result.secret,''].join('\n');
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([config],{type:'text/plain'}));a.download='mission-observer.env';a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),1000);
      }
      say(({create:'Demo account created.',import:'Snapshot imported. The previous snapshot was replaced.',
        pair:'Settings issued once. If the download failed, disconnect and pair again.',
        revoke:'Pairing revoked. Remove the observer settings from your PC.',
        request:'Demo connection interest saved. No order or payment was sent.',withdraw:'Request withdrawn.'} as Record<string,string>)[action]??'Saved.');
    }catch{say('Could not confirm the change. Refresh before trying again.');}
    finally{await reload();lock.current=false;setBusy(false);}
  }
  async function upload(file:File) {
    if(!account || !data?.workspace)return;
    try{
      if(file.size>4096)throw Error();
      const report=validateResearchReport(JSON.parse(await file.text()),data.workspace,account.id,-1);
      if(!report)throw Error();
      await save('import',report);
    }catch{say('No file sent. Export a fresh Mission Control JSON for this account, under 4 KB, then import it within two minutes.');}
  }
  const hostAllowed=state==='ready'&&typeof window!=='undefined'&&window.location.protocol==='https:'&&
    /^(www\.xxxredplanet\.com|redplanet-preview-[a-z0-9]{8,16}-connectglobal994-debug\.vercel\.app)$/.test(window.location.hostname);
  return <section id="accounts" className="scroll-mt-24 rounded-3xl border border-cyan-200/15 bg-gradient-to-br from-[#12202d] to-[#101119] p-5 sm:p-8">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-xs uppercase tracking-[.2em] text-cyan-200">Mission Control · V50</p>
        <h2 className="mt-2 text-2xl font-semibold">My demo accounts</h2></div>
      {state==='ready'&&<div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className={secondary} onClick={()=>void reload()}>Refresh</button>
        {slot&&<button className={primary} type="button" disabled={busy} onClick={()=>void save('create')}>+ Add demo account</button>}
      </div>}
    </header>
    {state==='loading'&&<p role="status" className="mt-4 text-sm text-neutral-300">Checking your workspace…</p>}
    {state==='guest'&&<div className="mt-5 grid gap-5 md:grid-cols-[1fr_auto] md:items-center">
      <p className="max-w-xl text-sm leading-6 text-neutral-300">Sign in to pair your local Streamlit dashboard, view Stage 6 results and keep each demo account’s data separate. You can try the calculator below without signing in.</p>
      <Link className={primary} href="/account">Sign in to Red Planet →</Link>
    </div>}
    {state==='error'&&<div className="mt-4 flex flex-wrap items-center gap-3"><p role="alert" className="text-sm text-amber-200">Demo storage is unavailable. Try again or use the risk calculator below.</p>
      <button type="button" className={secondary} onClick={()=>void reload()}>Retry</button></div>}
    {state==='ready'&&!account&&<p className={'mt-5 '+muted}>Add a private demo account to receive reports. You can keep up to five separate research accounts.</p>}
    {message&&<p role="status" className="mt-4 rounded-xl bg-black/30 p-3 text-sm text-cyan-100">{message}</p>}
    {state==='ready'&&data&&account&&<div className="mt-5 space-y-5">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Select demo account">
        {data.accounts.map(a=><button type="button" key={a.id} disabled={busy} aria-pressed={a.id===account.id}
          className={secondary+' aria-pressed:border-cyan-200 aria-pressed:bg-cyan-200/10'}
          onClick={()=>{select(a.id);say('');}}>Demo {String(a.slot).padStart(2,'0')}{a.paired?' · Paired':''}</button>)}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Snapshot report={account.report} now={now}/>
        <div className="space-y-3 rounded-2xl border border-white/10 p-5">
          <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">Stage 5 observer</h3>
            <span className="text-sm text-cyan-200">{!account.paired?'Unpaired':!account.observerAt?'Awaiting first report':fresh(account.observerAt,now)?'Recent report':'Stale report'}</span></div>
          {account.observerAt&&<p className="text-sm">{account.observerStage?'Stage '+account.observerStage:'No report'} · {account.integrity} · {formatTime(account.observerAt)}</p>}
          <p className={muted}>The V50 observer reports file integrity. It cannot confirm that the engine is running or connected to a broker.</p>
          {account.paired?<button disabled={busy} className={secondary} onClick={()=>void save('revoke')}>Disconnect observer</button>:
            paired?<p className={muted}>Disconnect Demo {paired.slot} first to change the observer destination.</p>:
            data.observerAvailable&&hostAllowed?<details><summary className="cursor-pointer text-sm text-cyan-200">Set up automatic reports</summary>
              <p className="my-3 text-sm">Keep the download private. Merge its three entries into .env.mission beside app.py and remove the downloaded copy. Run <code>python -B app.py --test website</code> first, then <code>python -B app.py --watch website</code>.</p>
              <button disabled={busy} className={secondary} onClick={()=>void save('pair')}>Pair and download private settings</button></details>:
              <p className="text-xs text-amber-200">Automatic reporting is unavailable on this deployment. Use the manual import below.</p>}
        </div>
      </div>
      <details open key={account.id} className="rounded-2xl border border-white/10 p-5">
        <summary className="cursor-pointer font-semibold">Import from Streamlit or PowerShell</summary>
        <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-6 text-neutral-300">
          <li><a className="text-cyan-200 underline" href="/api/trading/exporter" download>Download mission_export.py</a> and place it beside your local app.py. The exporter runs offline.</li>
          <li>Use this pairing code in the Streamlit export panel or run the command below from the bot folder.
            <code className="my-2 block break-all rounded-lg bg-black/30 p-3 text-xs text-cyan-100">{pair}</code>
            <button className={secondary} onClick={()=>void navigator.clipboard?.writeText(pair).then(()=>say('Pairing code copied.'),()=>say('Select the pairing code above to copy it.'))}>Copy pairing code</button>
            <code className="mt-2 block break-all rounded-lg bg-black/30 p-3 text-xs">python -I -S -B .\mission_export.py --pair {pair} --report latest --output .\mission-{account.slot}-$(Get-Date -Format yyyyMMddHHmmss).json</code>
          </li>
          <li>Choose your exported JSON within two minutes. This replaces the previous snapshot for Demo {account.slot}.
            <input aria-label="Import Mission Control JSON" className="mt-2 block max-w-full text-sm file:mr-3 file:rounded-lg file:bg-cyan-200 file:px-3 file:py-2 file:text-slate-950"
              type="file" accept=".json,application/json" disabled={busy}
              onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void upload(f);}}/>
          </li>
        </ol>
      </details>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5">
        <div><h3 className="font-semibold">MT5 demo connection · {account.requested?'Interest registered':'Coming later'}</h3>
          <p className={muted}>Account licence · {account.access.licence??'None'} · Trading locked</p></div>
        <button className={secondary} disabled={busy} onClick={()=>void save(account.requested?'withdraw':'request')}>
          {account.requested?'Withdraw interest':'Register interest in demo access'}</button>
      </div>
    </div>}
  </section>;
}
