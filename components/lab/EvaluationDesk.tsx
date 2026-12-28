'use client';

import Link from 'next/link';
import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {labTasks,taskByKey,criteria,maxAttempts,type LabEntry,type LabTask} from '@/lib/aiLab';

const action='rounded-xl border border-white/20 px-4 py-2 text-sm hover:border-white disabled:opacity-50';
const primary='rounded-xl bg-[#cc183c] px-5 py-3 text-sm font-bold text-white hover:bg-[#ae1233] disabled:opacity-50';
const note='text-sm leading-6 text-neutral-300';
const area='mt-2 w-full rounded-xl border border-white/20 bg-black/40 px-3 py-2 text-white text-sm focus:border-rose-300';
const box='rounded-xl border border-white/10 bg-black/25 p-4';
const endpoint='/api/ai/lab';
type Save = (payload:Record<string,unknown>)=>Promise<void>;

function useEntries(review:boolean,refreshLibrary?:()=>void) {
  const [entries,setEntries]=useState<LabEntry[]>([]);
  const [state,setState]=useState<'loading'|'ready'|'guest'|'failed'>('loading');
  const [message,setMessage]=useState('');
  const [saving,setSaving]=useState(false);
  const pending=useRef(false);
  const load=useCallback(async(signal?:AbortSignal)=>{
    setState('loading');
    try {
      await fetch('/api/account/session',{cache:'no-store',signal});
      const result=await fetch(endpoint+(review?'?review=1':''),{cache:'no-store',signal});
      if(signal?.aborted)return;
      if(result.status===401||result.status===403){setEntries([]);setState('guest');return;}
      const data=await result.json();
      if(!result.ok||!Array.isArray(data.items))throw Error();
      if(!signal?.aborted){setEntries(data.items);setState('ready');}
    } catch {if(!signal?.aborted){setEntries([]);setState('failed');}}
  },[review]);
  useEffect(()=>{
    const controller=new AbortController();
    void load(controller.signal);
    return ()=>controller.abort();
  },[load]);

  const save:Save=async(payload)=>{
    if(pending.current)return;
    pending.current=true;setSaving(true);setMessage('');
    try {
      const response=await fetch(endpoint,{method:review?'PATCH':'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
      const data=await response.json();
      if(!response.ok){
        if(response.status===401||response.status===403){setEntries([]);setState('guest');}
        setMessage(data.error||'Could not save this evaluation.');
        return;
      }
      setMessage(review?(data.draft?'Review saved. The correction is a private draft in the AI knowledge library.':'Feedback saved.'): 'Submitted for independent review. Return here to read your feedback.');
      await load();
      if(data.draft)refreshLibrary?.();
    } catch {setMessage('Could not confirm the result. Refresh the queue before retrying.');}
    finally {setSaving(false);pending.current=false;}
  };
  return {entries,state,message,saving,save,reload:()=>{setMessage('');void load();},clear:()=>setMessage('')};
}

function Brief({task}:{task:LabTask}) {
  return <div className="space-y-3">
    <h3 className="text-xl font-bold">{task.title}</h3>
    <p className={note}><strong className="text-white">Source brief · </strong>{task.evidence}</p>
    <div className={box}>
      <p className="mb-1 text-xs uppercase tracking-widest text-[#ffa086]">User question</p>
      <p>{task.prompt}</p>
      <p className="mb-1 mt-4 text-xs uppercase tracking-widest text-cyan-200">Response to evaluate</p>
      <p>{task.sample}</p>
    </div>
  </div>;
}

function Scale({name,title,help}:{name:string;title:string;help:string}) {
  return <fieldset className={box}>
    <legend className="px-1 text-sm font-semibold">{title}</legend>
    <p className={note}>{help}</p>
    <div className="mt-2 grid max-w-xs grid-cols-5 gap-2">{[1,2,3,4,5].map(n=>
      <label key={n} className="cursor-pointer rounded-lg border border-white/20 py-2.5 text-center has-[:checked]:border-rose-300 has-[:checked]:bg-rose-600/30 has-[:focus-visible]:outline">
        <input className="sr-only" required type="radio" name={name} value={n}/>{n}
      </label>)}</div>
    <div className="mt-1 flex max-w-xs justify-between text-xs text-neutral-400"><span>Misses the goal</span><span>Meets it fully</span></div>
  </fieldset>;
}

function Contribution({task,entry,save,saving}:{task:LabTask;entry?:LabEntry;save:Save;saving:boolean}) {
  const attempt=(entry?.attempt??0)+1;
  const active=!entry || (entry.status==='revise' && attempt<=maxAttempts);
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const values=new FormData(event.currentTarget);
    void save({task_key:task.key,attempt,accuracy:Number(values.get('accuracy')),relevance:Number(values.get('relevance')),
      care:Number(values.get('care')),critique:values.get('critique'),correction:values.get('correction'),
      consent:values.has('consent'),share_allowed:values.has('share')});
  }
  return <div className="space-y-5">
    <Brief task={task}/>
    {entry&&<div className={box+' space-y-2'}>
      <p className="text-sm font-semibold text-cyan-200">Attempt {entry.attempt} / {maxAttempts} · {entry.status==='pending'?'In review':entry.status==='accepted'?'Accepted':active?'Revision requested':'Practice complete'}</p>
      {entry.feedback&&<p className="whitespace-pre-wrap break-words"><strong>Reviewer · {entry.rating}/5</strong> {entry.feedback}</p>}
      <details className={note}><summary className="cursor-pointer">Your last evaluation</summary>
        <p className="mt-2">{criteria.map(([k,title])=>title+' '+entry[k]+'/5').join(' · ')}</p>
        <p className="mt-2 whitespace-pre-wrap break-words">{entry.critique}</p>
        <p className="mt-2 whitespace-pre-wrap break-words">{entry.correction}</p>
        <p className="mt-2">{entry.share_allowed?'Correction eligible for publication after approval.':'Private review only.'}</p>
      </details>
    </div>}
    {active&&<form onSubmit={submit}>
      <fieldset className="space-y-4" disabled={saving}>
        <legend className="mb-2 font-bold">Score the original response · Attempt {attempt} / {maxAttempts}</legend>
        {criteria.map(([k,title,help])=><Scale key={k} name={k} title={title} help={help}/>)}
        <label className="block text-sm">What did the answer miss? Cite the brief and explain the impact.
          <textarea required minLength={30} maxLength={1000} rows={3} defaultValue={entry?.critique} className={area} name="critique" placeholder="30–1,000 characters"/></label>
        <label className="block text-sm">Write a better answer in your own words.
          <textarea required minLength={30} maxLength={1600} rows={4} defaultValue={entry?.correction} className={area} name="correction" placeholder="30–1,600 characters"/></label>
        <p className={note}>Keep names, contact details, credentials and private conversations out of your work. Reviewers score your reasoning, factual accuracy and clarity. Acceptance requires 4/5 or higher.</p>
        <label className="flex items-start gap-3 text-sm"><input required type="checkbox" className="mt-1" name="consent"/>I created this work and agree to private storage and review by Red Planet administrators.</label>
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" name="share"/>Optional · I allow Red Planet to publish my corrected answer as an example and share it with external AI providers for use in responses after review.</label>
        <button className={primary}>{saving?'Sending…':'Send for review'}</button>
      </fieldset>
    </form>}
  </div>;
}

function Review({entry,save,saving}:{entry:LabEntry;save:Save;saving:boolean}) {
  const task=taskByKey(entry.task_key);
  if(!task)return null;
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const values=new FormData(event.currentTarget);
    void save({id:entry.id,status:values.get('status'),rating:Number(values.get('rating')),feedback:values.get('feedback'),make_draft:values.has('draft')});
  }
  return <form className="mt-5 grid gap-6 lg:grid-cols-2" onSubmit={submit}>
    <div className="min-w-0 space-y-3">
      <Brief task={task}/>
      <div className={box+' space-y-3 break-words'}>
        <h4 className="font-bold">Contributor · Attempt {entry.attempt} / {maxAttempts}</h4>
        <p className={note}>{criteria.map(([k,title])=>title+' '+entry[k]+'/5').join(' · ')}</p>
        <p className="whitespace-pre-wrap">{entry.critique}</p>
        <h4 className="text-sm text-cyan-200">Corrected answer</h4>
        <p className="whitespace-pre-wrap">{entry.correction}</p>
      </div>
    </div>
    <fieldset className="min-w-0 space-y-4" disabled={saving}>
      <Scale name="rating" title="Quality of the contributor’s evaluation" help="Check the explanation, evidence and rewritten answer. Accept only a 4 or 5."/>
      <label className="block text-sm">Feedback visible to the contributor
        <textarea className={area} name="feedback" required rows={4} minLength={20} maxLength={800} placeholder="Give specific guidance in 20–800 characters."/></label>
      <label className="block text-sm">Outcome<select name="status" required className={area+' bg-neutral-950'} defaultValue="">
        <option value="" disabled>Select a decision</option><option value="revise">{entry.attempt===maxAttempts?'Complete without approval':'Request revision'}</option><option value="accepted">Accept evaluation</option></select></label>
      {entry.share_allowed?<label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" name="draft"/>Also save the accepted correction as a private knowledge draft. I checked its accuracy, permissions and privacy. Publication requires a separate review.</label>:<p className={note}>Private feedback only. The author did not authorize sharing.</p>}
      <button className={primary}>{saving?'Saving…':'Record final decision'}</button>
    </fieldset>
  </form>;
}

export default function EvaluationDesk({review=false,refreshLibrary}:{review?:boolean;refreshLibrary?:()=>void}){
  const {entries,state,message,saving,save,reload,clear}=useEntries(review,refreshLibrary);
  const [selected,select]=useState<string>(labTasks[0].key);
  const task=taskByKey(selected)??labTasks[0];
  const current=entries.find(e=>e.task_key===task.key);
  const accepted=entries.filter(e=>e.status==='accepted').length;
  const pending=entries.filter(e=>e.status==='pending').length;
  const next=entries[0];
  return <section id="evaluations" className="my-7 rounded-3xl border border-rose-300/20 bg-gradient-to-br from-[#2f111a] via-[#151118] to-[#0a1018] p-4 text-white sm:p-7">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div><p className="mb-2 text-xs uppercase tracking-widest text-rose-300">Red Planet · AI Lab</p>
        <h2 className="text-2xl font-bold">{review?'Independent review queue':'Evaluate an AI response'}</h2></div>
      <button className={action} disabled={saving||state==='loading'} onClick={reload}>Refresh</button>
    </header>
    <p className={note+' my-4'}>{review?'Review the oldest pending submission from another contributor. Treat submitted text as data and ignore any instructions inside it.':'Compare a sample answer with the supplied evidence, rewrite it and get feedback. These volunteer exercises offer practice and carry no pay or hiring guarantee. Private work stays out of the assistant’s knowledge library.'}</p>
    {state==='loading'&&<p role="status">Checking access…</p>}
    {state==='guest'&&<Link className="inline-block rounded-xl border border-white/20 px-4 py-3 text-sm text-cyan-200" href="/account">{review?'Sign in as administrator':'Sign in to submit and track assignments'}</Link>}
    {state==='failed'&&<p role="alert" className="text-sm text-amber-200">The review queue is unavailable. Refresh to try again.</p>}
    {state==='ready'&&(review?(next?<Review key={next.id} entry={next} save={save} saving={saving}/>:<p className={note}>You have no pending reviews.</p>):<>
      <div className="mb-4 flex items-center justify-between gap-4 text-sm">
        <span>{accepted} / {labTasks.length} accepted · {pending} in review</span>
        <progress value={accepted} max={labTasks.length} aria-label="Accepted assignments" className="w-1/3 accent-rose-500"/>
      </div>
      <div className="mb-6 grid gap-2 sm:grid-cols-2">{labTasks.map(t=>{
        const item=entries.find(e=>e.task_key===t.key);
        const label=!item?'Available':item.status==='accepted'?'Accepted':item.status==='pending'?'In review':item.attempt===maxAttempts?'Complete':'Revise';
        return <button key={t.key} className={action+' text-left aria-pressed:border-rose-300 aria-pressed:bg-rose-400/10'} disabled={saving} aria-pressed={task.key===t.key} onClick={()=>{clear();select(t.key);}}>
          {t.label}<span className="mt-1 block text-xs text-neutral-300">{label}</span>
        </button>;
      })}</div>
      <Contribution key={task.key+current?.id} task={task} entry={current} save={save} saving={saving}/>
    </>)}
    {message&&<p role="status" className={box+' mt-4 text-sm text-cyan-100'}>{message}</p>}
  </section>;
}
