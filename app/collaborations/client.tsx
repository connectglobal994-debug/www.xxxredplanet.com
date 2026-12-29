'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PublicMusicCredit } from '@/lib/musicCredits';
import { safeSocialUrl, type Profile } from '@/lib/collaborations';
import styles from './hub.module.css';

export const endpoint = '/api/collaborations';
export type Session = { authenticated:boolean; user?:{ id:string; email?:string } };
export const categoryLabel = (value:string) => ({
  artist:'Artist', producer:'Producer', creator:'Content creator', label:'Label / distributor',
  brand:'Brand / sponsor', media:'Media / press', technology:'Technology partner',
  organization:'Organization', other:'Other',
} as Record<string,string>)[value] ?? value;
export const label = (value:string) => value.replaceAll('_',' ').replace(/^./, c=>c.toUpperCase());

export function campaignSlug(value:string|null){
  return value && /^[a-zA-Z0-9_-]{1,60}$/.test(value) ? value : '';
}

// Each page only renders the response belonging to its active request.
export function useRemote<T>(url:string|null,scope='') {
  const [revision,setRevision] = useState(0);
  const [result,setResult] = useState<{key:string; data?:T; error?:string}>();
  const key = scope+'|'+url+'#'+revision;
  useEffect(()=>{
    if(!url)return;
    const controller = new AbortController();
    const timer = window.setTimeout(()=>controller.abort('timeout'),20000);
    let active = true;
    void (async()=>{
      try{
        const response = await fetch(url,{cache:'no-store',signal:controller.signal});
        const data = await response.json();
        if(!response.ok||!data)throw Error();
        if(active)setResult({key,data});
      } catch {
        if(active)setResult({key,error:'Could not load this section. Check your connection and sign-in, then retry.'});
      } finally { window.clearTimeout(timer); }
    })();
    return ()=>{active=false;window.clearTimeout(timer);controller.abort();};
  },[key,url]);
  const value = result?.key===key ? result : null;
  const refresh=useCallback(()=>setRevision(v=>v+1),[]);
  return {data:value?.data, error:value?.error,refresh};
}

export function useWrite(){
  const lock = useRef(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function send(method:'POST'|'PATCH',payload:unknown,onSuccess:()=>void) {
    if(lock.current)return;
    lock.current = true;
    setBusy(true);
    setError('');
    try{
      const response = await fetch(endpoint,{cache:'no-store',method,signal:AbortSignal.timeout(25000),
        headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result = await response.json();
      if(!response.ok){setError(result?.error || 'Could not save. Refresh and check the latest status.');return;}
      onSuccess();
    }catch{setError('Could not confirm that change. Check the latest proposal status before retrying.');}
    finally{lock.current=false;setBusy(false);}
  }
  return {busy,error,send};
}

export function Loading({error,refresh}:{error?:string;refresh:()=>void}){
  return error?<div role="alert" className={styles.error}>{error} <button onClick={refresh}>Retry</button></div>:<p role="status">Loading…</p>;
}

export function Pages({page,more,change}:{page:number;more:boolean;change:(n:number)=>void}){
  if(!page&&!more)return null;
  const go = (n:number)=>{change(n);document.getElementById('hub-nav')?.scrollIntoView();};
  return <div className={styles.bar}>
    <button type="button" disabled={!page} onClick={()=>go(page-1)}>← Previous</button>
    <small>Page {page+1}</small>
    <button type="button" disabled={!more} onClick={()=>go(page+1)}>Next →</button>
  </div>;
}

export function CopyLink({path,caption='Copy link'}:{path:string;caption?:string}){
  const [copied,setCopied] = useState(''),[fallback,setFallback] = useState('');
  async function copy(){
    const url = new URL(path,window.location.origin).href;
    try{await navigator.clipboard.writeText(url);setCopied(path);setFallback('');}
    catch{setFallback(url);}
  }
  return <div>
    <button type="button" className={styles.minor} onClick={()=>void copy()}>{copied===path?'Link copied ✓':caption}</button>
    {fallback&&fallback.endsWith(path)&&<input readOnly aria-label="Link to copy" value={fallback} onFocus={e=>e.target.select()}/>}
  </div>;
}

export function ProfileCard({profile,children}:{profile:Omit<Profile,'id'>;children?:React.ReactNode}){
  const name=profile.display_name.trim();
  const url=profile.social_url;
  const social = url && safeSocialUrl(url) ? new URL(url) : null;
  return <article className={styles.profile}>
    <header className={styles.line}>
      <span className={styles.avatar} aria-hidden="true">{name.split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]).join('').toUpperCase()||'+'}</span>
      <div><small>{categoryLabel(profile.category)}</small><h3>{name||'Your public name'}</h3></div>
    </header>
    <p>{profile.bio.trim()||'Introduce your work and the projects you want to take on.'}</p>
    {social&&<a href={social.href} target="_blank" rel="noopener noreferrer nofollow ugc" className={styles.link}>
      {social.hostname.replace(/^www\./,'')}{social.pathname} ↗</a>}
    {children}
  </article>;
}

export function PublicCredits({profile}:{profile:string}){
  const request = useRemote<{credits:PublicMusicCredit[]}>('/api/music/credits?view=public&profile='+encodeURIComponent(profile));
  if(!request.data)return <Loading {...request}/>;
  const credits=request.data.credits.filter(c=>c.profileId===profile);
  return credits.length?<section className={styles.panel}>
    <h3>Published music</h3>
    {credits.map(c=><a className={styles.track} key={c.trackId+c.role} href={'/listen#'+encodeURIComponent(c.trackId)}>
      <span><strong>{c.title}</strong><small>{c.artist} · {c.role}</small></span><span>Listen ↗</span>
    </a>)}
  </section>:null;
}
