'use client';

import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import type {Profile} from '@/lib/collaborations';
import {creditRoles,type CreditChange,type CreditDecision,type CreditPage,type CreditRole} from '@/lib/musicCredits';
import styles from '@/app/music/submit/studio.module.css';

const endpoint='/api/music/credits';
const decisionLabel:Record<CreditDecision,string>={
  accept:'Accept public credit',decline:'Decline',revoke:'Revoke credit',withdraw:'Withdraw credit'
};

function usePage<T>(url:string){
  const [request,setRequest]=useState(0);
  const [result,setResult]=useState<{key:string;data?:T;error?:string}>();
  const key=url+'#'+request;
  useEffect(()=>{
    const controller=new AbortController();
    const timer=window.setTimeout(()=>controller.abort(),18000);
    let current=true;
    void (async()=>{
      try{
        const r=await fetch(url,{cache:'no-store',signal:controller.signal});
        const body=await r.json();
        if(!r.ok)throw Error();
        if(current)setResult({key,data:body});
      }catch{if(current)setResult({key,error:'Could not load this page. Check your session and try again.'});}
      finally{window.clearTimeout(timer);}
    })();
    return ()=>{current=false;window.clearTimeout(timer);controller.abort();};
  },[url,key]);
  return {data:result?.key===key?result.data:undefined,error:result?.key===key?result.error:undefined,refresh:()=>setRequest(i=>i+1)};
}

function Paging({page,more,change}:{page:number;more:boolean;change:(n:number)=>void}){
  if(!page&&!more)return null;
  return <div className="flex flex-wrap items-center gap-2 py-2 text-xs">
    <button type="button" disabled={!page} onClick={()=>change(page-1)}>Previous</button>
    <span>Page {page+1}</span>
    <button type="button" disabled={!more} onClick={()=>change(page+1)}>Next</button>
  </div>;
}

function DirectoryPicker({order,tracks,busy,send}:{order:string;tracks:CreditPage['tracks'];busy:boolean;send:(change:CreditChange)=>void}){
  const [query,setQuery]=useState(''),[page,setPage]=useState(0),[search,setSearch]=useState('');
  const [profile,setProfile]=useState(''),[song,setSong]=useState(''),[role,setRole]=useState<CreditRole>('Featured artist');
  const result=usePage<{profiles:Profile[];hasMore:boolean}>('/api/collaborations?view=directory&page='+page+'&q='+encodeURIComponent(query));
  const chosen=result.data?.profiles.find(p=>p.id===profile);
  const track=tracks.find(t=>t.id===song)??tracks[0];
  function find(){setPage(0);setProfile('');setQuery(search.trim());}
  if(!track)return <p>There are no eligible tracks on this order.</p>;
  return <div className={styles.creditForm}>
    <div className={styles.grid}>
      <label>Track<select value={track.id} onChange={e=>setSong(e.target.value)}>
        {tracks.map((t,i)=><option key={t.id} value={t.id}>{i+1}. {t.title}{t.album!==t.title?' · '+t.album:''}</option>)}
      </select></label>
      <label>Role<select value={role} onChange={e=>setRole(e.target.value as CreditRole)}>
        {creditRoles.map(r=><option key={r}>{r}</option>)}
      </select></label>
    </div>
    <div className={styles.creditSearch}>
      <label>Search approved profiles<input type="search" value={search} placeholder="Artist or collaborator name" maxLength={80}
        onChange={e=>{setSearch(e.target.value);setProfile('');if(!e.target.value){setPage(0);setQuery('');}}}
        onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();find();}}}/></label>
      <button type="button" onClick={find}>Search</button>
    </div>
    {result.error?<p role="alert">{result.error} <button type="button" onClick={result.refresh}>Retry</button></p>:
      !result.data?<p role="status">Loading profiles…</p>:<>
        {result.data.profiles.length?<label>Collaborator<select value={profile} onChange={e=>setProfile(e.target.value)}>
          <option value="">Select a profile</option>
          {result.data.profiles.map(p=><option key={p.id} value={p.id}>{p.display_name} · {p.category}</option>)}
        </select></label>:<p>{query?'No matching profiles.':'No profiles are listed yet.'} <Link href="/collaborations#inquiry" target="_blank" rel="noopener">How to join the directory ↗</Link></p>}
        <Paging page={page} more={result.data.hasMore} change={n=>{setPage(n);setProfile('');}}/>
        {chosen&&<p>{chosen.bio} <Link href={'/collaborations?profile='+chosen.id+'#directory'} target="_blank" rel="noopener">Verify profile ↗</Link></p>}
        <p>Only send a request to someone who worked on this song. They will see the artist, title and role in their Red Planet inbox.</p>
        <button type="button" disabled={!chosen||busy} className={styles.cta}
          onClick={()=>send({action:'request',order,track:track.id,profile,role})}>Request credit confirmation</button>
      </>}
  </div>;
}

function CreditPanel({order}:{order?:string}){
  const [page,setPage]=useState(0);
  const [notice,setNotice]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const locked=useRef(false);
  const {data,error:readError,refresh}=usePage<CreditPage>(endpoint+(order?'?view=order&order='+order:'?view=inbox')+'&page='+page);
  async function send(change:CreditChange){
    if(locked.current)return;
    if(change.action!=='request'&&change.action!=='accept'&&!window.confirm(decisionLabel[change.action]+'? This request will close.'))return;
    locked.current=true;setBusy(true);setNotice('');setError('');
    try{
      const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(change),
        cache:'no-store',signal:AbortSignal.timeout(18000)});
      const result=await r.json();
      if(!r.ok||!result.id){setError(result?.error||'Could not save the credit.');return;}
      setNotice(change.action==='request'?'Request recorded. Check the status below.':
        change.action==='accept'?'Credit confirmed.':change.action==='decline'?'Request declined.':'Credit removed.');
      setPage(0);refresh();
    }catch{setError('Could not confirm this change. Refresh before trying again.');}
    finally{locked.current=false;setBusy(false);}
  }
  return <div className="space-y-3 text-sm [overflow-wrap:anywhere]">
    <p>A credit appears publicly only after the collaborator accepts, the track is published and their profile is listed. It grants no file access, ownership, royalties or marketing permission.</p>
    {notice&&<p className="text-emerald-200" role="status">{notice}</p>}
    {error&&<p className="text-red-200" role="alert">{error}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <strong>{order?'Collaborator requests':'Your requests and confirmed credits'}</strong>
      <button type="button" disabled={busy} onClick={()=>{setNotice('');setError('');refresh();}}>Refresh credits</button>
    </div>
    {readError?<p role="alert">{readError}</p>:!data?<p role="status">Loading credits…</p>:<>
      {data.credits.length===0&&<p>{page?'No more credits.':order?'No requests for this release yet.':'No track credits yet. When an artist chooses your listed profile, you can respond here.'}</p>}
      {data.credits.map(c=>{
        const actions:CreditDecision[]=order?(c.status==='pending'||c.status==='accepted'?['withdraw']:[]):
          c.status==='pending'?['accept','decline']:c.status==='accepted'?['revoke']:[];
        return <div key={c.id} className="flex flex-wrap items-center gap-3 border-t border-white/10 pt-3">
          <div className="min-w-0 flex-1 basis-44">
            <strong>{c.title}</strong> · {order?c.name:c.artist}
            <div className="mt-1 text-xs text-neutral-300">{c.role} · {c.status}</div>
          </div>
          {actions.map(action=><button type="button" key={action} disabled={busy}
            onClick={()=>void send({action,credit:c.id})}>{decisionLabel[action]}</button>)}
        </div>;
      })}
      <Paging page={page} more={data.hasMore} change={setPage}/>
      {order&&<DirectoryPicker order={order} tracks={data.tracks} busy={busy} send={send}/>}
    </>}
  </div>;
}

export function CreditInbox(){
  return <section id="credit-inbox" className="rounded-2xl border border-white/15 bg-black/25 p-5">
    <h2 className="mb-3 text-xl font-semibold">Track credits</h2>
    <CreditPanel/>
  </section>;
}

export function CreditManager({order}:{order:string}){
  const [open,setOpen]=useState(false);
  return <details className={styles.creditManager} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Add or manage track credits</summary>
    {open&&<CreditPanel order={order}/>}
  </details>;
}
