'use client';

import Link from 'next/link';
import {useCallback,useEffect,useRef,useState} from 'react';
import {studioBilling,availableCredit,type StudioLibrary as Library} from '@/components/billing/StudioBilling';
import {PACKS,packs,studioId,type Pack} from '@/lib/studioOrder';
import {musicExtension,musicMime,MUSIC_AUDIO_MAX,MUSIC_ARTWORK_MAX} from '@/lib/musicFormats';
import MusicReviewCheckout from '@/components/billing/MusicReviewCheckout';
import {CreditManager} from '@/components/collaborations/CreditInbox';
import styles from './studio.module.css';

type Song={id:string;file:File;title:string};
type Album={id:string;title:string;tracks:Song[];cover:File|null};
type Entry={id:string;title:string;status:string;review_notes:string|null};
const money=(n:number)=>'$'+n/100;
const newAlbum=():Album=>({id:crypto.randomUUID(),title:'',tracks:[],cover:null});
const labels:Record<string,string>={draft:'Private draft',rehearsal:'Sent to test review · no charge',
  checkout:'Test checkout open',pending:'Awaiting Stripe',test_paid:'Test payment verified · in review',
  expired:'Checkout expired',refunded:'Test refund',failed:'Test payment failed',disputed:'Test payment disputed'};

async function request(path:string,body?:unknown,method='POST'){
  const r=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(30000),...(body?{
    method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const result=await r.json().catch(()=>null);
  if(!r.ok||!result)throw Error(result?.error||'Could not confirm the request. Check your connection and refresh.');
  return result;
}
function check(file:File,media:'audio'|'artwork'){
  const type=musicMime(media,musicExtension(file.name),file.type);
  if(!type)throw Error(file.name+' has an unsupported or mismatched file type.');
  const max=media==='audio'?MUSIC_AUDIO_MAX:MUSIC_ARTWORK_MAX;
  if(!file.size||file.size>max)throw Error(file.name+' must be between 1 byte and '+max/1048576+' MiB.');
  return type;
}
function LocalPlayer({file}:{file:File}){
  const ref=useRef<HTMLAudioElement>(null);
  useEffect(()=>{
    const audio=ref.current,url=URL.createObjectURL(file);
    if(audio)audio.src=url;
    return()=>URL.revokeObjectURL(url);
  },[file]);
  return <audio controls preload="none" aria-label={'Preview '+file.name} ref={ref}/>;
}
const endpoint='/api/music/orders',upload='/api/music/submissions/upload-url';
export default function MusicSubmissionPage(){
  const [state,setState]=useState<'loading'|'guest'|'ready'|'error'>('loading');
  const [library,setLibrary]=useState<Library>({orders:[],artist:null,checkout:false});
  const [history,setHistory]=useState<Entry[]>([]);
  const [pack,setPack]=useState<Pack>('single');
  const [albums,setAlbums]=useState<Album[]>([]);
  const [busy,setBusy]=useState(false),[note,setNote]=useState(''),[error,setError]=useState('');
  const [progress,setProgress]=useState(0);
  const [frozen,setFrozen]=useState(false);
  const active=useRef(false),form=useRef<HTMLFormElement>(null);
  const retryDetails=useRef<FormData|null>(null);
  const batch=useRef(''),completed=useRef(new Map<string,string>());
  const message=useRef<HTMLDivElement>(null);
  const refresh=useCallback(async()=>{
    const session=await request('/api/account/session');
    if(!session.authenticated){setLibrary({orders:[],artist:null,checkout:false});setHistory([]);setState('guest');return;}
    const [orders,entries]=await Promise.all([request(endpoint),request('/api/music/submissions')]);
    setLibrary(orders);setHistory(entries.submissions);setState('ready');
  },[]);
  useEffect(()=>{
    const choose=()=>{
      const key=window.location.hash.slice(1);
      if(!active.current&&!batch.current&&packs.includes(key as Pack))setPack(key as Pack);
    };
    const start=async()=>{
      setAlbums([newAlbum(),newAlbum()]);choose();
      const params=new URLSearchParams(location.search),id=params.get('order');
      if(params.get('studio')==='cancelled')setNote('Checkout cancelled. Resume it later in Studio orders.');
      if(params.get('studio')==='returned'&&studioId(id)){
        setNote('Checking payment with Stripe…');
        try{
          const session=await request('/api/account/session');
          if(session.authenticated)setNote(await studioBilling({verify:id}));
          else setNote('Sign in to the account used at checkout, then choose Check payment.');
        }catch(e){setNote('');setError(e instanceof Error?e.message:'Could not verify your payment.');}
      }
      try{await refresh();}catch{setState('error');}
    };
    void start();
    window.addEventListener('hashchange',choose);
    return()=>window.removeEventListener('hashchange',choose);
  },[refresh]);
  useEffect(()=>{
    if(state!=='guest')return;
    const resume=()=>{if(!document.hidden)void refresh().catch(()=>setState('error'));};
    window.addEventListener('focus',resume);
    return()=>window.removeEventListener('focus',resume);
  },[state,refresh]);
  const plan=PACKS[pack],selected=albums.slice(0,plan.albums);
  const count=selected.reduce((n,a)=>n+a.tracks.length,0);
  const change=(i:number,patch:Partial<Album>)=>setAlbums(prev=>prev.map((a,j)=>i===j?{...a,...patch}:a));
  function pick(key:Pack){
    if(frozen||busy)return;
    if(key==='single'&&(albums[0]?.tracks.length??0)>1){setError('Remove extra songs before choosing Single.');return;}
    setPack(key);setError('');
    window.history.replaceState(null,'','#'+key);
  }
  function add(i:number,files:File[]){
    const a=albums[i]!;
    try{
      if(a.tracks.length+files.length>plan.max)throw Error('This release allows '+plan.max+' song'+(plan.max>1?'s':'')+'.');
      const seen=new Set(a.tracks.map(t=>t.file.name+'|'+t.file.size));
      const songs=files.map(file=>{
        check(file,'audio');
        const key=file.name+'|'+file.size;
        if(seen.has(key))throw Error('Already selected '+file.name);
        seen.add(key);
        return {id:crypto.randomUUID(),file,title:file.name.replace(/\.[^.]+$/,'').slice(0,160)};
      });
      change(i,{tracks:[...a.tracks,...songs]});setError('');
    }catch(e){report(e);}
  }
  function report(e:unknown){
    setError(e instanceof Error?e.message:'Check your connection and try again.');
    setNote('');
    message.current?.scrollIntoView({block:'center'});
  }
  async function run(action:()=>Promise<void>){
    if(active.current)return;
    active.current=true;setBusy(true);setNote('');setError('');
    try{await action();}catch(e){report(e);}finally{active.current=false;setBusy(false);}
  }
  async function transfer(id:string,mediaType:'audio'|'artwork',file:File){
    const key=id+'/'+mediaType;
    const cached=completed.current.get(key);
    if(cached)return cached;
    const contentType=check(file,mediaType);
    const info=await request(upload,{submissionId:id,mediaType,fileName:file.name,size:file.size,contentType});
    if(!info.uploadUrl||!info.objectPath||info.contentType!==contentType)throw Error('Storage could not prepare this file.');
    const r=await fetch(info.uploadUrl,{method:'PUT',body:file,headers:{'Content-Type':contentType,'x-upsert':'false'},
      signal:AbortSignal.timeout(300000)});
    if(!r.ok)throw Error('Upload interrupted for '+file.name+'. Retry to continue with the remaining files.');
    completed.current.set(key,info.objectPath);
    return info.objectPath as string;
  }
  function clear(){
    setAlbums([newAlbum(),newAlbum()]);form.current?.reset();completed.current.clear();
    retryDetails.current=null;batch.current='';setFrozen(false);setProgress(0);
  }
  async function clean(paths:string[]){
    for(let i=0;i<paths.length;i+=2){
      const r=await request(upload,{objectPaths:paths.slice(i,i+2)},'DELETE');
      if(!r.ok)throw Error('Some private files could not be cleared. Please check with Studio support.');
    }
  }
  async function save(submit:boolean){
    const fields=retryDetails.current??new FormData(form.current!);
    const val=(k:string)=>String(fields.get(k)??'').trim();
    if(!fields.has('rights')||selected.some(a=>!a.tracks.length||a.tracks.some(t=>!t.title.trim())||(pack!=='single'&&!a.title.trim())))
      throw Error('Check each title, select audio for each release and confirm your rights.');
    if(val('artist').length<2)throw Error('Enter your artist name.');
    retryDetails.current=fields;
    batch.current ||= crypto.randomUUID();
    setFrozen(true);setProgress(0);
    const contents=[];
    let n=0;
    for(const a of selected){
      const tracks=[];
      for(const t of a.tracks){
        setNote('Uploading '+(++n)+' of '+count+' · '+t.file.name);
        const path=await transfer(t.id,'audio',t.file);
        tracks.push({id:t.id,title:t.title,path});setProgress(n);
      }
      if(a.cover)setNote('Uploading cover artwork…');
      const art=a.cover?await transfer(a.tracks[0]!.id,'artwork',a.cover):null;
      contents.push({id:a.id,title:a.title,tracks,art});
    }
    setNote('Verifying all private files…');
    const saved=await request(endpoint,{id:batch.current,pack,albums:contents,artist:val('artist'),genre:val('genre'),date:val('date'),
      notes:val('notes'),disclosure:val('disclosure'),ai:fields.has('ai'),rights:true,downloads:pack!=='single'&&fields.has('downloads')});
    if(saved.id!==batch.current||saved.cents!==plan.cents)throw Error('Refresh and check the saved order before continuing.');
    clear();setNote('Private draft saved. You can return to Studio orders at any time.');
    await refresh();
    message.current?.scrollIntoView({block:'center'});
    if(submit)await order(saved.id,availableCredit(library,pack)?'redeem':'checkout');
  }
  async function order(id:string,action:'discard'|'checkout'|'verify'|'redeem'){
    if(action==='discard'){
      if(!window.confirm('Discard this private draft and its uploaded files?'))return;
      const r=await request(endpoint,{action,id});
      await refresh();
      if(batch.current===id)clear();
      await clean(r.paths);setNote('Private draft removed.');
      return;
    }
    setNote(action==='checkout'?'Opening Stripe test checkout…':'Checking your payment…');
    try{
      setNote(await studioBilling(action==='checkout'?{id}:action==='redeem'?{redeem:id}:{verify:id}));
      message.current?.scrollIntoView({block:'center'});
    }finally{await refresh();}
  }
  const credit=availableCredit(library,pack);
  const reserved=library.orders.some(o=>o.advance&&!o.used&&o.pack===pack&&['draft','checkout','pending'].includes(o.status));
  return <main className={styles.root}><div className={styles.inner}>
    <nav><Link href="/music">← Music Studio</Link><Link href="/collaborations#credits">My track credits</Link><Link href="/membership">Pricing</Link></nav>
    <header><span>RED PLANET &nbsp; / &nbsp; ARTIST STUDIO</span><h1>Build your release<span>.</span></h1>
    <p>Start with the masters. Arrange your track list, add cover art and send your music for editorial review.</p></header>
    <div className={styles.choices}>{packs.map(k=><button type="button" key={k} aria-pressed={pack===k} disabled={busy||frozen} onClick={()=>pick(k)}>
      <strong>{PACKS[k].label}</strong><b>{money(PACKS[k].cents)}</b><small>{PACKS[k].detail}</small>
    </button>)}</div>
    <p>USD per submission · Free private drafts · Separate from membership and optional $10 written feedback per track. Payment never guarantees publication.</p>
    <div className={styles.info} ref={message}><strong>Preview studio · No real charges</strong>
      <p>Use your development account. Test submissions stay in the development project.</p>
      {note&&<p role="status">{note}</p>}{error&&<p role="alert">{error}</p>}
      {busy&&frozen&&<progress value={progress} max={count||1}/>}
    </div>
    {state==='loading'?<p>Opening your studio…</p>:state==='guest'?<section>
      <h2>Sign in to submit music</h2>
      <p>Open the account page in a new tab and sign in, then come back here. We’ll keep your package selected.</p>
      <article><Link className={styles.cta} href="/account" target="_blank" rel="noopener">Open sign-in ↗</Link>
      <button disabled={busy} onClick={()=>void run(refresh)}>Check my sign-in</button></article>
    </section>:
    state==='error'?<p role="alert">Studio could not load. <button onClick={()=>void run(refresh)}>Try again</button></p>:<>
    <section><h2>Payment for {plan.label}</h2>
      <p>One credit covers one matching submission on this account. Choose a package above to see its price. <Link href="/account#studio-billing">View account payments ↗</Link></p>
      {!library.checkout?<p>Stripe test checkout is unavailable for this account. You can still upload and save a private draft.</p>:
        credit?<strong>1 prepaid credit available · No further payment due</strong>:
        reserved?<p>Resume or check your advance payment below before submitting.</p>:
        <button disabled={busy||frozen||count>0} onClick={()=>void run(async()=>{setNote(await studioBilling({advance:pack}));})}>Prepay {money(plan.cents)} before adding files</button>}
    </section>
    {library.orders.length>0&&<section><h2>Studio orders</h2>
      {library.orders.map(o=><article key={o.id}><div><strong>{o.advance?PACKS[o.pack].label+' credit':o.titles.join(' / ')}</strong>
        <small>{o.advance?'Advance payment':o.songs+(o.songs===1?' song':' songs')} · {money(o.cents)} USD · {o.advance&&o.status==='test_paid'?o.used?'Credit used':'Credit available':labels[o.status]??o.status}</small></div>
        {o.advance&&o.status==='test_paid'&&!o.used&&<button disabled={busy||frozen} onClick={()=>pick(o.pack)}>Select package</button>}
        {['draft','checkout'].includes(o.status)&&library.checkout&&
          (o.status==='draft'&&!o.advance&&availableCredit(library,o.pack)?
            <button disabled={busy} className={styles.cta} onClick={()=>void run(()=>order(o.id,'redeem'))}>Use credit and submit</button>:
            <button disabled={busy||count>0} onClick={()=>void run(()=>order(o.id,'checkout'))}>{o.status==='checkout'?'Resume checkout':'Pay'} · {money(o.cents)}</button>)}
        {['checkout','pending'].includes(o.status)&&library.checkout&&<button disabled={busy} onClick={()=>void run(()=>order(o.id,'verify'))}>Check payment</button>}
        {o.status==='draft'&&!o.advance&&<button disabled={busy} onClick={()=>void run(()=>order(o.id,'discard'))}>Discard</button>}
        {!o.advance&&['draft','checkout','pending','test_paid'].includes(o.status)&&<CreditManager order={o.id}/>}
      </article>)}</section>}
    <form ref={form} onSubmit={e=>{e.preventDefault();const submit=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='submit';void run(()=>save(submit));}}>
      <fieldset disabled={busy||frozen}><legend>01 &nbsp; Release details</legend>
      <div className={styles.grid}>
        <label>Artist or project<input name="artist" required minLength={2} maxLength={120} defaultValue={library.artist??''} readOnly={!!library.artist}/></label>
        <label>Genre<input name="genre" maxLength={100} placeholder="Afrobeats, R&B, alt-pop…"/></label>
        <label>Preferred release date<input name="date" type="date"/></label>
      </div>
      </fieldset>
      {selected.map((a,i)=><fieldset key={a.id} disabled={busy||frozen}><legend>0{i+2} &nbsp; {pack==='single'?'Single':'Album '+(i+1)}</legend>
        {pack!=='single'&&<label>Album title<input required value={a.title} maxLength={160} onChange={e=>change(i,{title:e.target.value})}/></label>}
        <div className={styles.grid}>
        <label>Audio masters · {a.tracks.length} / {plan.max}<input type="file" multiple={plan.max>1} accept=".mp3,.wav,.m4a,.mp4,.aac,.ogg,.flac,.webm"
        onChange={e=>{add(i,Array.from(e.target.files??[]));e.target.value='';}}/><small>MP3, WAV, FLAC, M4A, MP4 audio, AAC, OGG or WebM · 50 MiB per song</small></label>
        <label>Cover artwork · optional<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{
          const cover=e.target.files?.[0]??null;
          try{if(cover)check(cover,'artwork');change(i,{cover});setError('');}
          catch(ex){e.target.value='';change(i,{cover:null});report(ex);}
        }}/><small>JPEG, PNG or WebP · 8 MiB</small></label></div>
        {a.tracks.map((t,j)=><article key={t.id}><b>{String(j+1).padStart(2,'0')}</b>
          <label>Song title<input required value={t.title} maxLength={160} onChange={e=>change(i,{tracks:a.tracks.map(x=>x===t?{...t,title:e.target.value}:x)})}/>
          <small>{t.file.name} · {(t.file.size/1048576).toFixed(1)} MiB</small></label>
          <LocalPlayer file={t.file}/>
          {j>0&&<button type="button" onClick={()=>{const tracks=[...a.tracks];tracks.splice(j,1);tracks.splice(j-1,0,t);change(i,{tracks});}}>Move up</button>}
          <button type="button" onClick={()=>change(i,{tracks:a.tracks.filter(x=>x!==t)})}>Remove</button>
        </article>)}
      </fieldset>)}
      <fieldset disabled={busy||frozen}><legend>Credits &amp; rights</legend>
      <p>Save a draft or submit your release, then open <strong>Add or manage track credits</strong> under Studio orders to request confirmation from a <Link href="/collaborations" target="_blank" rel="noopener">listed collaborator ↗</Link>.</p>
      <label>Private contributor and release notes<textarea name="notes" maxLength={3000} placeholder="Artist credits, producers and notes for the editor"/></label>
      <label>Samples and permissions<textarea name="disclosure" maxLength={1200} placeholder="Identify any third-party material and its clearance status"/></label>
      <label><input type="checkbox" name="rights" required/> I own or have permission to submit these recordings, samples and artwork.</label>
      <label><input type="checkbox" name="ai"/> I used AI in the creation or editing of this release.</label>
      {pack!=='single'&&<label><input type="checkbox" name="downloads"/> I’m interested in selling approved album downloads. Sales and royalties require separate terms.</label>}
      </fieldset>
      <footer><div><strong>{count} {count===1?'song':'songs'} · {money(plan.cents)} USD</strong><small>Free to save · Preview only</small></div>
      <button disabled={busy} type="submit" value="save">{busy&&frozen?'Saving '+progress+' / '+count:frozen?'Retry remaining files':'Save private draft'}</button>
      <button disabled={busy||!library.checkout||reserved} type="submit" value="submit" className={styles.cta}>{credit?'Use credit and submit':'Pay '+money(plan.cents)+' and submit'}</button>
      {frozen&&!busy&&<button type="button" onClick={()=>void run(async()=>{await refresh();await clean(Array.from(completed.current.values()));clear();})}>Clear unsaved uploads</button>}</footer>
    </form>
    <section><h2>Editorial review</h2><button disabled={busy} onClick={()=>void run(refresh)}>Refresh status</button>
      {!history.length&&<p>No submissions yet.</p>}
      {history.map(h=><article key={h.id}><div><strong>{h.title}</strong><small>{h.status.replaceAll('_',' ')}</small>
      {h.review_notes&&<p>{h.review_notes}</p>}</div>
      {h.status==='submitted'&&<MusicReviewCheckout submissionId={h.id}/>}
      {['draft','needs_changes','rejected','withdrawn'].includes(h.status)&&<button disabled={busy} onClick={()=>void run(async()=>{
        if(window.confirm('Delete this unpublished item?')){await request('/api/music/submissions',{submissionId:h.id},'DELETE');await refresh();}
      })}>Delete unpublished item</button>}</article>)}
    </section></>}
  </div></main>;
}
