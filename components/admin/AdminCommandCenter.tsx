'use client';

import Link from 'next/link';
import {useCallback,useEffect,useState} from 'react';
import type {AdminCounts} from '@/lib/adminOverview';

const desks=[
  {id:'ai',label:'AI & training',desc:'Knowledge, Academy and model access',links:[
    {name:'Knowledge library',href:'/admin/ai-knowledge',desc:'Upload, review, publish and archive approved sources.'},
    {name:'Academy resources',href:'/admin/ai-knowledge?library=academy',desc:'Add materials to the eleven-course learning pathway.'},
    {name:'Test the AI assistant',href:'/ai#academy',desc:'Evaluate answers against approved references.'},
    {name:'Learner experience',href:'/academy',desc:'Inspect courses and learning progress.'},
  ]},
  {id:'media',label:'Media & creator',desc:'Catalogue, submissions, broadcast and studios',links:[
    {name:'Music submissions',href:'/admin-music.html',desc:'Review rights, recordings and release queue.'},
    {name:'Studio moderation',href:'/admin/studios',desc:'Review creator studios and reports.'},
    {name:'Newsroom editor',href:'/admin/news',desc:'Edit and publish approved news items.'},
    {name:'TV production',href:'/admin/tv',desc:'Manage approved editorial programming.'},
    {name:'Live stream settings',href:'/admin/tv/live',desc:'Manage verified broadcast sources.'},
  ]},
  {id:'operations',label:'Automation & growth',desc:'Workflow approvals and operational oversight',links:[
    {name:'Automation approvals',href:'/automations',desc:'Review workflow readiness and queued approvals.'},
    {name:'Connected services',href:'/automations#connections',desc:'Inspect n8n and connected service status.'},
    {name:'Growth connections',href:'/growth/connections',desc:'Manage publishing connections and approval queue.'},
    {name:'People & KPIs',href:'/operations/kpis',desc:'Review assigned goals and performance.'},
  ]},
  {id:'people',label:'People & careers',desc:'Team operations, hiring and research',links:[
    {name:'Hiring administration',href:'/admin/jobs',desc:'Manage listings and review applications within your role.'},
    {name:'Team workspace',href:'/team-portal.html',desc:'Coordinate department work and team assignments.'},
    {name:'Research workspace',href:'/research',desc:'Review projects, findings and evidence.'},
  ]},
  {id:'commerce',label:'Commerce & finance',desc:'Billing, memberships and trading readiness',links:[
    {name:'Payments status',href:'/admin/payments',desc:'Review payment configuration and release readiness.'},
    {name:'Memberships',href:'/membership',desc:'View membership plans and checkout entry points.'},
    {name:'Trading connections',href:'/admin-trading.html',desc:'Monitor verified bot connectivity; no order execution.'},
  ]},
  {id:'security',label:'Account & security',desc:'Account recovery and verified permissions',links:[
    {name:'My account',href:'/account',desc:'Manage profile and inspect your assigned account roles.'},
    {name:'Recover password',href:'/account/recover',desc:'Obtain a fresh recovery link for your own account.'},
    {name:'Platform status',href:'#platform-health',desc:'Inspect endpoint checks and operational blockers.'},
  ]},
] as const;

const tiles=[
  {key:'knowledgeDrafts',label:'Knowledge drafts',note:'Sections awaiting review'},
  {key:'knowledgePublished',label:'Published knowledge',note:'Searchable sections'},
  {key:'knowledgeArchived',label:'Archived knowledge',note:'Removed from retrieval'},
  {key:'academyDrafts',label:'Lesson drafts',note:'Member resources awaiting approval'},
  {key:'academyPublished',label:'Published lessons',note:'Approved learner resources'},
] as const;

export default function AdminCommandCenter(){
  const [desk,setDesk]=useState<string>('ai');
  const [filter,setFilter]=useState('');
  const [counts,setCounts]=useState<AdminCounts|null>(null);
  const [checkedAt,setCheckedAt]=useState('');
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const refresh=useCallback(async(signal?:AbortSignal)=>{
    try{
      const r=await fetch('/api/admin/overview',{cache:'no-store',signal}),data=await r.json();
      if(signal?.aborted)return;
      if(!r.ok)throw Error(r.status===403?'Administrator access could not be verified.':'Knowledge statistics are unavailable.');
      setCounts(data.counts);setCheckedAt(data.checkedAt);setError('');
    }catch(e){if(!signal?.aborted){setCounts(null);setError(e instanceof Error?e.message:'Statistics unavailable.');}}
    finally{if(!signal?.aborted)setBusy(false);}
  },[]);
  useEffect(()=>{const controller=new AbortController();void refresh(controller.signal);return()=>controller.abort();},[refresh]);
  const q=filter.trim().toLowerCase();
  const groups=q?desks:desks.filter(d=>d.id===desk);
  return <section id="administrator-console" className="mt-8 overflow-hidden rounded-3xl border border-[#873a32] bg-[#101219] shadow-xl shadow-black/30" aria-labelledby="admin-console-title">
    <header className="border-b border-white/10 bg-gradient-to-r from-[#331819] via-[#17131c] to-[#101b22] p-6 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-5"><div><p className="text-xs font-semibold tracking-widest text-orange-300">ADMINISTRATOR WORKSPACE</p><h2 id="admin-console-title" className="mt-2 text-3xl font-semibold tracking-tight">Red Planet Command Console</h2><p className="mt-2 max-w-2xl text-sm text-neutral-300">Manage AI knowledge, publishing, operations and commercial readiness from one verified account.</p></div><span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1.5 text-xs font-semibold text-emerald-300">Administrator verified</span></div>
      <div className="mt-5 flex flex-wrap gap-2"><Link href="/admin/ai-knowledge" className="rounded-xl bg-marsRed px-5 py-3 text-sm font-semibold text-white">Train AI · upload knowledge</Link><Link href="/admin/ai-knowledge?library=academy" className="rounded-xl border border-white/20 px-5 py-3 text-sm font-semibold">Add Academy resource</Link></div>
    </header>
    <div className="grid lg:grid-cols-[245px_minmax(0,1fr)]">
      <nav aria-label="Administration divisions" className="border-b border-white/10 bg-black/20 p-4 lg:border-b-0 lg:border-r">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
          {desks.map(d=><button onClick={()=>{setDesk(d.id);setFilter('');}} type="button" key={d.id} aria-pressed={!q&&desk===d.id} className={'rounded-xl border p-3 text-left transition '+(!q&&desk===d.id?'border-orange-500/50 bg-orange-500/10':'border-transparent hover:border-white/10 hover:bg-white/5')}><span className="block text-sm font-semibold">{d.label}</span><span className="mt-1 block text-[11px] text-neutral-400">{d.desc}</span></button>)}
        </div>
      </nav>
      <div className="min-w-0 space-y-6 p-5 md:p-7">
        <label className="block text-sm text-neutral-400">Find a management tool<input className="mt-2 w-full rounded-xl border border-white/15 bg-black/25 p-3 text-white" placeholder="Search AI, payments, news, security…" value={filter} onChange={e=>setFilter(e.target.value)}/></label>
        {groups.map(group=>{
          const links=group.links.filter(l=>!q||[l.name,l.desc,group.label].join(' ').toLowerCase().includes(q));
          if(!links.length)return null;
          return <div key={group.id}><h3 className="mb-3 text-lg font-semibold">{group.label}</h3><div className="grid gap-3 sm:grid-cols-2">{links.map(l=><Link href={l.href} key={l.href} className="group rounded-xl border border-white/10 bg-white/[0.03] p-4 hover:border-orange-400/50 hover:bg-white/[0.06]"><div className="flex items-start justify-between gap-2"><p className="font-semibold text-sm">{l.name}</p><span className="text-orange-300" aria-hidden="true">↗</span></div><p className="mt-2 text-xs leading-5 text-neutral-400">{l.desc}</p></Link>)}</div></div>;
        })}
        {q&&!desks.some(d=>d.links.some(l=>[l.name,l.desc,d.label].join(' ').toLowerCase().includes(q)))&&<p role="status" className="text-sm text-neutral-400">No matching management tool.</p>}
        {desk==='ai'&&!q&&<div className="rounded-2xl border border-white/10 bg-black/20 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">AI training library</h3><p className="mt-1 text-xs text-neutral-400">Real database counts under your role. Sections are not documents.</p></div><button type="button" disabled={busy} onClick={()=>{setBusy(true);void refresh();}} className="rounded-lg border border-white/15 px-3 py-2 text-xs disabled:opacity-50">{busy?'Checking…':'Refresh counts'}</button></div>
          <div className="mt-4 grid gap-2 grid-cols-2 xl:grid-cols-3">{tiles.map(t=><div key={t.key} className="rounded-xl border border-white/10 bg-white/[0.02] p-3"><p className="text-xs text-neutral-400">{t.label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{counts?.[t.key]??'—'}</p><p className="mt-1 text-[11px] leading-4 text-neutral-500">{t.note}</p></div>)}</div>
          <p role="status" className="mt-3 text-xs text-neutral-400">{error|| (checkedAt?'Last refreshed '+new Date(checkedAt).toLocaleString():'Checking knowledge storage…')}</p>
          <p className="mt-2 text-xs leading-5 text-neutral-400">Uploaded sources are reviewed before retrieval. This updates reference knowledge, not the model weights.</p>
        </div>}
      </div>
    </div>
  </section>;
}
