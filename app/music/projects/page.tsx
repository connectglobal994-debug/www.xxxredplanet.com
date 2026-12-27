'use client';
import {useEffect,useState,type FormEvent} from 'react';
import Link from 'next/link';
import CreatorVoiceDraft from '@/components/CreatorVoiceDraft';
import {masterList,projectInput,MAX_TRACKS,MAX_TRACK_BYTES,MAX_PROJECT_BYTES,type CreatorProject} from '@/lib/creatorProjects';

const input='mt-1 w-full rounded-xl border border-white/15 bg-black/30 p-3 text-sm text-white';
type FileDraft={file:File;title:string};
async function request(method:string,body?:unknown){
  const response=await fetch('/api/music/projects',{method,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error||'Creator Studio request failed.');
  return data;
}
export default function CreatorProjects(){
  const [projects,setProjects]=useState<CreatorProject[]>([]);
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[recording,setRecording]=useState(false);
  const [title,setTitle]=useState(''),[artist,setArtist]=useState(''),[kind,setKind]=useState('album'),[interest,setInterest]=useState('editorial');
  const [rights,setRights]=useState(false),[files,setFiles]=useState<FileDraft[]>([]),[active,setActive]=useState<CreatorProject|null>(null);
  const [status,setStatus]=useState(''),[error,setError]=useState('');
  const refresh=async()=>{const data=await request('GET');setProjects(Array.isArray(data.projects)?data.projects:[]);setReady(true);};
  useEffect(()=>{
    let cancelled=false;
    request('GET').then(data=>{if(!cancelled){setProjects(data.projects||[]);setReady(true);}}).catch(cause=>{if(!cancelled)setError(cause.message);});
    return()=>{cancelled=true;};
  },[]);
  function reset(){
    setActive(null);setTitle('');setArtist('');setKind('album');setInterest('editorial');setRights(false);setFiles([]);setStatus('');setError('');
  }
  function resume(project:CreatorProject){
    setActive(project);setTitle(project.title);setArtist(project.artist_name);setKind(project.release_type);setInterest(project.service_interest);setRights(true);
    setFiles([]);setError('');setStatus('Project loaded. Check cloud files, or select the original files in the listed order to resume.');
  }
  const describe=(drafts:FileDraft[])=>drafts.map(({file,title})=>({title,name:file.name,mime:file.type.toLowerCase().split(';')[0],size:file.size}));
  async function checkProject(project:CreatorProject){
    const result=await request('PATCH',{projectId:project.id});
    setStatus(result.ready?'All masters are present in private cloud storage. This is a saved project, not a published release.':'Missing or mismatched cloud masters: '+(result.missing||[]).join(', ')+'. Select the original files and resume.');
  }
  async function check(){
    if(!active||busy)return;setBusy(true);setError('');
    try{await checkProject(active);}catch(cause){setError(cause instanceof Error?cause.message:'Verification failed.');}finally{setBusy(false);}
  }
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!ready||busy||recording)return;setError('');setStatus('');
    const manifest=masterList(describe(files));
    if(!manifest){setError('Select supported audio files: up to '+MAX_TRACKS+' tracks, '+MAX_TRACK_BYTES/1024/1024+' MB each and '+MAX_PROJECT_BYTES/1024/1024+' MB total.');return;}
    let project=active;
    setBusy(true);
    try{
      if(project){
        if(manifest.length!==project.track_manifest.length||manifest.some((item,i)=>{const stored=project?.track_manifest[i];return !stored||item.name!==stored.name||item.mime!==stored.mime||item.size!==stored.size;})){
          throw Error('Select the same original files in the original track order to resume this project.');
        }
      }else{
        const id=crypto.randomUUID();
        const candidate={id,title,artist,kind,interest,rights,tracks:manifest};
        if(!projectInput(candidate))throw Error('Add project details, at least two tracks for an album or EP, and confirm your rights.');
        setStatus('Creating your private project…');
        const result=await request('POST',candidate);
        project=result.project as CreatorProject;
        setActive(project);
        setProjects(current=>[project!,...current.filter(item=>item.id!==project!.id)]);
      }
      for(const [i,draft] of files.entries()){
        setStatus('Uploading or verifying track '+(i+1)+' of '+files.length+'…');
        const intent=await request('PUT',{projectId:project.id,position:i});
        if(intent.uploaded===true)continue;
        if(typeof intent.uploadUrl!=='string')throw Error('Missing secure upload URL.');
        const uploaded=await fetch(intent.uploadUrl,{method:'PUT',headers:{'Content-Type':manifest[i]!.mime,'x-upsert':'false'},body:draft.file});
        if(!uploaded.ok)throw Error('Upload interrupted at track '+(i+1)+'. Your draft and completed files are preserved. Resume to try again.');
      }
      await checkProject(project);
      await refresh().catch(()=>{});
    }catch(cause){setError(cause instanceof Error?cause.message:'Could not save your project. Refresh the list before retrying.');}
    finally{setBusy(false);}
  }
  return <main className="min-h-screen bg-obsidian px-5 py-12 text-white"><section className="mx-auto max-w-4xl space-y-6">
    <header className="overflow-hidden rounded-3xl border border-red-500/30 bg-[#140e18] p-7 shadow-[0_0_32px_rgba(255,65,61,0.13)] sm:p-10" style={{backgroundImage:'linear-gradient(90deg,rgba(15,9,18,.96),rgba(15,9,18,.65)),url(/red-planet-horizon.webp)',backgroundSize:'cover',backgroundPosition:'center'}}>
      <p className="text-xs font-semibold uppercase tracking-[0.24em] text-red-200">Red Planet · production</p><h1 className="mt-4 text-4xl font-black sm:text-5xl">Creator Studio</h1><p className="mt-3 max-w-lg text-sm leading-6 text-neutral-200">Record voice takes, organize your masters and develop albums, EPs and beat packs in a private cloud project.</p>
      <nav className="mt-6 flex flex-wrap gap-3"><Link href="/music/submit" className="rounded-xl border border-white/30 bg-black/40 px-4 py-2 text-sm">Single-track submissions</Link><Link href="/listen" className="rounded-xl border border-white/30 bg-black/40 px-4 py-2 text-sm">Listen to releases</Link><Link href="/ai" className="rounded-xl border border-white/30 bg-black/40 px-4 py-2 text-sm">AI workspace</Link></nav>
    </header>
    {!ready?<div className="rounded-xl border border-white/10 p-5"><p role="status">{error||'Checking your account and storage…'}</p><Link href="/account" className="mt-3 inline-block text-neonCyan underline">Open account</Link><button onClick={()=>void refresh().catch(cause=>setError(cause.message))} className="ml-4 text-sm underline">Retry</button></div>:<>
      <form onSubmit={save} className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-semibold">{active?'Resume private project':'Create a project'}</h2>{active&&<button type="button" disabled={busy} onClick={reset} className="text-sm text-neonCyan underline">New project</button>}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Project / release title<input className={input} value={title} onChange={e=>setTitle(e.target.value)} required maxLength={160} disabled={!!active||busy}/></label>
          <label className="text-sm">Artist or producer<input className={input} value={artist} onChange={e=>setArtist(e.target.value)} required maxLength={120} disabled={!!active||busy}/></label>
          <label className="text-sm">Project type<select className={input} value={kind} onChange={e=>setKind(e.target.value)} disabled={!!active||busy}><option value="album">Album</option><option value="ep">EP</option><option value="beat_pack">Beat pack</option><option value="recording">Recording project</option></select></label>
          <label className="text-sm">Service interest<select className={input} value={interest} onChange={e=>setInterest(e.target.value)} disabled={!!active||busy}><option value="editorial">Private draft / future editorial review</option><option value="project_quote">Project or album quote</option><option value="license_quote">Beat licensing quote</option></select></label>
        </div>
        <p className="text-xs text-neutral-400">Saving is free. Service interest is a private preference only; no quote is sent, payment charged or contract signed here.</p>
        {active&&<ol className="space-y-1 rounded-xl border border-white/10 p-3 text-sm">{active.track_manifest.map((master,i)=><li key={i}>{i+1}. {master.title} — {master.name}</li>)}</ol>}
        {!active&&<CreatorVoiceDraft onCapture={setRecording} disabled={busy||files.length>=MAX_TRACKS} onAdd={file=>setFiles(current=>[...current,{file,title:'Voice take '+(current.length+1)}])}/>}
        <label className="block text-sm">Audio masters (up to {MAX_TRACKS})<input className={input} type="file" accept=".mp3,.wav,.m4a,.mp4,.aac,.ogg,.flac,.webm,audio/*" multiple disabled={busy} onChange={e=>{const selected=Array.from(e.target.files||[]).map(file=>({file,title:file.name.replace(/\.[^.]+$/,'').slice(0,160)}));setFiles(current=>active?selected:[...current,...selected]);e.target.value='';}}/></label>
        {files.map((draft,i)=><div className="flex flex-wrap items-center gap-2" key={i}>
          <span className="text-xs text-neutral-400">{i+1}.</span>
          <input aria-label={'Track '+(i+1)+' title'} className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 p-2 text-sm" value={draft.title} maxLength={160} disabled={busy||!!active} onChange={e=>setFiles(current=>current.map((item,j)=>j===i?{...item,title:e.target.value}:item))}/>
          <span className="text-xs text-neutral-400">{(draft.file.size/1024/1024).toFixed(1)} MB</span>
          <button type="button" disabled={busy||!!active||i===0} aria-label={'Move track '+(i+1)+' up'} className="rounded-lg border border-white/15 px-2 py-1 disabled:opacity-30" onClick={()=>setFiles(current=>{const next=[...current];if(i>0&&next[i]&&next[i-1]){const prior=next[i-1]!;next[i-1]=next[i]!;next[i]=prior;}return next;})}>↑</button>
          <button type="button" disabled={busy||!!active} className="text-xs underline" onClick={()=>setFiles(current=>current.filter((_,j)=>j!==i))}>Remove</button>
        </div>)}
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={rights} disabled={busy||!!active} onChange={e=>setRights(e.target.checked)} required/> I own these recordings or have authorization to upload them.</label>
        {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}
        {status&&<p role="status" className="text-sm text-neonCyan">{status}</p>}
        <div className="flex flex-wrap gap-3"><button disabled={busy||recording||!rights||files.length===0} className="rounded-xl bg-marsRed px-5 py-3 text-sm font-semibold disabled:opacity-40">{busy?'Working…':active?'Resume uploads':'Save project & upload'}</button>{active&&<button type="button" disabled={busy} onClick={()=>void check()} className="rounded-xl border border-white/15 px-5 py-3 text-sm">Check cloud files</button>}</div>
      </form>
      <section className="space-y-3"><h2 className="text-xl font-semibold">Your private projects</h2>{projects.length===0&&<p className="text-sm text-neutral-400">No projects yet.</p>}{projects.map(project=><div key={project.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-4"><div><p className="font-semibold">{project.title}</p><p className="text-sm text-neutral-400">{project.artist_name} · {project.release_type.replace('_',' ')} · {project.track_manifest.length} track(s)</p></div><button disabled={busy||recording} onClick={()=>resume(project)} className="rounded-lg border border-white/15 px-4 py-2 text-sm">Open project</button></div>)}</section>
    </>}
  </section></main>;
}
