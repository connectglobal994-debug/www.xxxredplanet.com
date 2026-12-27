'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {COURSES} from '@/lib/academyCurriculum';

type Resource={id:string;title:string;course_code:string;body:string};
export default function AcademyPage(){
 const [selected,setSelected]=useState<string>(COURSES[0].code);
 const course=COURSES.find(c=>c.code===selected)||COURSES[0];
 const [completed,setCompleted]=useState<string[]>([]),[resources,setResources]=useState<Resource[]>([]);
 const [signed,setSigned]=useState(false),[answer,setAnswer]=useState(-1),[feedback,setFeedback]=useState(''),[status,setStatus]=useState('Checking account…'),[busy,setBusy]=useState(false);
 const [resourcePage,setResourcePage]=useState(0),[hasMore,setHasMore]=useState(false),[resourceBusy,setResourceBusy]=useState(true);
 const [search,setSearch]=useState('');
 useEffect(()=>{
  let active=true;const controller=new AbortController();
  async function load(){
   try{
    await fetch('/api/account/session',{cache:'no-store',signal:controller.signal});
    const params=new URLSearchParams({course:selected,page:String(resourcePage)});
    const r=await fetch('/api/academy?'+params,{cache:'no-store',signal:controller.signal}),d=await r.json();
    if(!active)return;
    if(r.status===401){setSigned(false);setCompleted([]);setStatus('Sign in to save your progress and access approved learning resources.');return;}
    if(!r.ok)throw Error(d.error||'Learning service unavailable.');
    setSigned(true);setCompleted(Array.isArray(d.progress)?d.progress.filter((p:{status:string})=>p.status==='completed').map((p:{course_code:string})=>p.course_code):[]);
    setResources(Array.isArray(d.materials)?d.materials:[]);setHasMore(d.hasMore===true);setStatus('Your learning progress is synced.');
   }catch(e){if(active)setStatus(e instanceof Error?e.message:'Learning service unavailable.');}
   finally{if(active)setResourceBusy(false);}
  }void load();return()=>{active=false;controller.abort();};
 },[selected,resourcePage]);
 async function check(){
  if(answer<0||busy)return;
  if(answer!==course.correct){setFeedback('Not quite. Review the lesson and try again.');return;}
  if(!signed){setFeedback('Correct. Sign in to save your progress to your account.');return;}
  setBusy(true);try{
   const r=await fetch('/api/academy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:course.code,answer})}),d=await r.json();
   if(!r.ok)throw Error(d.error);setCompleted(p=>[...new Set([...p,course.code])]);setFeedback('Correct — completion saved.');
  }catch(e){setFeedback(e instanceof Error?e.message:'Progress could not be saved.');}finally{setBusy(false);}
 }
 function choose(code:string){if(code===selected&&resourcePage===0)return;setResourceBusy(true);setHasMore(false);setSelected(code);setResourcePage(0);setAnswer(-1);setFeedback('');setResources([]);}
 function turnPage(page:number){setResourceBusy(true);setHasMore(false);setResources([]);setResourcePage(page);}
 const done=COURSES.filter(c=>completed.includes(c.code)).length;
 const filtered=COURSES.filter(c=>(c.title+' '+c.lesson).toLowerCase().includes(search.trim().toLowerCase()));
 const next=COURSES.find(c=>!completed.includes(c.code)&&c.code!==selected);
 return <main className="mx-auto max-w-7xl w-full px-5 py-9 pb-32 space-y-7">
  <header className="rounded-3xl border border-white/10 bg-gradient-to-br from-[#37171d] via-[#171320] to-[#0e181c] p-7 sm:p-12">
   <p className="text-sm font-semibold text-marsRed-bright">RED PLANET / AI Academy</p><h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">Learn, practice, build.</h1>
   <p className="mt-4 max-w-2xl text-neutral-300">Work through the lessons, check your understanding, and use the learning assistant with approved knowledge.</p>
   <div className="mt-6 flex flex-wrap gap-3"><Link href={'/ai?course='+encodeURIComponent(course.code)+'#academy'} className="rounded-xl bg-marsRed px-5 py-3 text-sm font-semibold">Study with AI tutor</Link><Link href="/team-portal.html" className="rounded-xl border border-white/20 px-5 py-3 text-sm">Team OS</Link>{!signed&&<Link href="/account" className="rounded-xl border border-white/20 px-5 py-3 text-sm">Sign in</Link>}</div>
  </header>
  <div className="grid sm:grid-cols-3 gap-3">{[[String(COURSES.length),'Courses'],[String(done),'Completed'],[signed?'Synced':'Sign in','Progress storage']].map(([value,label])=><div key={label} className="rounded-2xl border border-white/10 bg-white/[0.035] p-5"><p className="text-xs text-neutral-400">{label}</p><p className="mt-2 text-2xl font-bold">{value}</p></div>)}</div>
  <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
   <aside className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4"><div><h2 className="font-bold">Learning path</h2><p className="mt-2 text-sm text-neutral-400">{done} of {COURSES.length} completed</p><progress className="w-full accent-cyan-400" max={COURSES.length} value={done}/><p role="status" className="mt-2 text-xs text-neutral-400">{status}</p></div>
    <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find a course" aria-label="Find a course" className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-sm"/>
    <div className="space-y-2">{filtered.map(c=><button key={c.code} disabled={busy} type="button" onClick={()=>choose(c.code)} aria-current={selected===c.code?'true':undefined} className={'w-full rounded-xl border p-3 text-left text-sm '+(selected===c.code?'border-marsRed bg-marsRed/10':'border-white/10 hover:bg-white/5')}>{completed.includes(c.code)?'✓ ':''}{c.title}</button>)}{!filtered.length&&<p className="text-xs text-neutral-500">No matching courses.</p>}</div>
   </aside>
   <section className="rounded-2xl border border-white/10 bg-[#11131c] p-6 sm:p-8 min-w-0">
    <div className="flex flex-wrap justify-between items-center gap-3"><h2 className="text-2xl font-bold">{course.title}</h2>{completed.includes(course.code)&&<span className="text-xs text-emerald-300">Completed</span>}</div>
    <p className="mt-5 max-w-3xl text-base leading-8 text-neutral-300">{course.lesson}</p>
    <div className="mt-7 border-y border-white/10 py-5"><h3 className="font-semibold">Learning resources</h3><p className="mt-2 text-xs text-neutral-400">{resourceBusy?'Loading approved materials…':!signed?'Sign in to access additional published resources.':resources.length?'Explore approved reference material for this course.':'No additional published resources for this course yet.'}</p>
     {resources.map(r=><details key={r.id} className="mt-3 rounded-xl border border-white/10 bg-black/20 p-4"><summary className="cursor-pointer font-semibold break-words">{r.title}</summary><p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-neutral-300">{r.body}</p></details>)}
     {signed&&(resourcePage>0||hasMore)&&<div className="mt-3 flex gap-3 items-center"><button disabled={resourceBusy||resourcePage===0} onClick={()=>turnPage(Math.max(0,resourcePage-1))} className="rounded-lg border border-white/15 px-3 py-2 disabled:opacity-40 text-xs">Previous</button><span className="text-xs text-neutral-400">Page {resourcePage+1}</span><button disabled={resourceBusy||!hasMore} onClick={()=>turnPage(resourcePage+1)} className="rounded-lg border border-white/15 px-3 py-2 disabled:opacity-40 text-xs">Next</button></div>}
    </div>
    <fieldset className="mt-8 space-y-3"><legend className="text-lg font-semibold">{course.question}</legend>{course.choices.map((choice,i)=><label key={choice} className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/10 p-4 hover:bg-white/5"><input disabled={busy} type="radio" name="answer" checked={answer===i} onChange={()=>{setAnswer(i);setFeedback('');}}/>{choice}</label>)}</fieldset>
    <div className="mt-5 flex flex-wrap gap-3"><button disabled={answer<0||busy} onClick={()=>void check()} className="rounded-xl bg-marsRed px-5 py-3 font-semibold disabled:opacity-40">{busy?'Saving…':'Check answer'}</button><Link href={'/ai?course='+encodeURIComponent(course.code)+'#academy'} className="rounded-xl border border-white/15 px-5 py-3 text-sm">Ask AI about this lesson</Link>{next&&<button disabled={busy} onClick={()=>choose(next.code)} className="rounded-xl border border-white/15 px-5 py-3 text-sm">Next unfinished course</button>}</div><p role="status" className="mt-3 text-sm text-neonCyan">{feedback}</p>
   </section>
  </div><p className="text-xs text-neutral-500">Course completion is a learning record, not a professional certification. Private conversations and quiz answers do not automatically train model weights.</p>
 </main>;
}
