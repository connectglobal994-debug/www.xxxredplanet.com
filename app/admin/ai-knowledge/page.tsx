'use client';

import {DOCUMENT_TYPES, MAX_PDF_PAGES} from '@/lib/knowledgeDocument';
import {readDocument} from './readDocument';
import EvaluationDesk from '@/components/lab/EvaluationDesk';
import Link from 'next/link';
import {FormEvent,Suspense,useCallback,useEffect,useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {COURSES} from '@/lib/academyCurriculum';
import {ACADEMY_LIMIT,KNOWLEDGE_LIMIT,BATCH_TAG,splitKnowledge} from '@/lib/knowledgeIngestion';

type Item={id:string;title:string;category?:string;tags?:string[];status?:string;source_name?:string|null;source_url?:string|null;rights_basis?:string;updated_at?:string;created_at?:string;course_code?:string;published?:boolean;visibility?:string;body?:string};
const field='mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-3 text-sm text-white';
const secondary='rounded-xl border border-white/15 px-4 py-2.5 text-sm text-neutral-200 hover:border-neonCyan disabled:opacity-40';
const card='rounded-2xl border border-white/10 bg-white/[0.035] p-5 sm:p-7';
const batchOf=(item:Item)=>item.tags?.find(v=>BATCH_TAG.test(v));
export default function AIKnowledgeAdminPage(){
  return <Suspense fallback={<main className="mx-auto max-w-7xl px-5 py-10 text-white">Loading training center…</main>}><AIKnowledgeAdminContent/></Suspense>;
}
function AIKnowledgeAdminContent(){
  const params=useSearchParams();
  const [target,setTarget]=useState<'knowledge'|'academy'>(()=>params.get('library')==='academy'?'academy':'knowledge');
  const [items,setItems]=useState<Item[]>([]),[detail,setDetail]=useState<Item[]>([]);
  const [title,setTitle]=useState(''),[category,setCategory]=useState('General'),[body,setBody]=useState(''),[tags,setTags]=useState(''),[sourceName,setSourceName]=useState(''),[sourceUrl,setSourceUrl]=useState(''),[rightsBasis,setRightsBasis]=useState('');
  const [course,setCourse]=useState<string>(COURSES[0].code),[rightsConfirmed,setRightsConfirmed]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState('Checking administrator access…');
  const [access,setAccess]=useState<'checking'|'authorized'|'denied'|'error'>('checking');
  const [page,setPage]=useState(0),[hasMore,setHasMore]=useState(false),[filter,setFilter]=useState(''),[search,setSearch]=useState(''),[appliedSearch,setAppliedSearch]=useState('');
  const [source,setSource]=useState<'Document'|'Statement'|'Message'>('Document');
  const [fileName,setFileName]=useState('');
  const [notice,setNotice]=useState('');
  const [reading,setReading]=useState('');
  const endpoint=target==='knowledge'?'/api/ai/knowledge':'/api/academy/materials';
  const limit=target==='knowledge'?KNOWLEDGE_LIMIT:ACADEMY_LIMIT;
  const load=useCallback(async(signal?:AbortSignal)=>{
    try{
      const params=new URLSearchParams({page:String(page)});
      if(target==='knowledge'){if(filter)params.set('status',filter);if(appliedSearch)params.set('q',appliedSearch);}
      const response=await fetch(endpoint+'?'+params,{cache:'no-store',signal});
      const data=await response.json();
      if(response.status===403){setAccess('denied');setItems([]);setStatus('Administrator or platform owner access is required.');return;}
      if(!response.ok)throw Error(data.error||'Could not load the library.');
      setAccess('authorized');setItems(Array.isArray(data.items)?data.items:[]);setHasMore(data.hasMore===true);
      setStatus('');
    }catch(error){if(signal?.aborted)return;setAccess('error');setItems([]);setStatus(error instanceof Error?error.message:'Library unavailable.');}
  },[endpoint,page,target,filter,appliedSearch]);
  useEffect(()=>{
    const controller=new AbortController();
    async function start(){try{await fetch('/api/account/session',{cache:'no-store',signal:controller.signal});}catch{}if(!controller.signal.aborted)await load(controller.signal);}
    void start();return()=>controller.abort();
  },[load]);
  function clearDraft(){
    setTitle('');setBody('');setTags('');setSourceName('');setSourceUrl('');
    setRightsBasis('');setRightsConfirmed(false);setFileName('');setNotice('');
  }
  function switchTarget(next:'knowledge'|'academy'){
    if(next===target)return;
    if((body||title)&&!window.confirm('Discard unsaved changes and switch libraries?'))return;
    clearDraft();setTarget(next);setPage(0);setDetail([]);setItems([]);setStatus('Loading library…');
  }
  async function importFile(file:File|undefined){
    if(!file||busy)return;
    if(body&&!window.confirm('Replace the current text and source with this document?'))return;
    setBusy(true);setNotice('');setReading('Opening document on this device…');setRightsConfirmed(false);
    try{
      const result=await readDocument(file,limit,setReading);
      if(body||fileName)clearDraft();
      setBody(result.text);setFileName(file.name+' · '+result.description);
      setTitle(previous=>previous||file.name.replace(/\.[^.]+$/,'').slice(0,180));
      setNotice('Check the extracted text and remove sensitive details before saving.');
    }catch(error){
      const message=error instanceof Error?error.message:'Could not read this document.';
      setNotice(message+(body?' The previous draft is unchanged.':''));
    }finally{setReading('');setBusy(false);}
  }
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy||!rightsConfirmed||access!=='authorized')return;
    setBusy(true);setStatus('');setNotice('');
    try{
      if(body.length>limit)throw Error('Content is too large for this library.');
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(target==='knowledge'?{
        title,category,body,tags:[source.toLowerCase(),...tags.split(',').map(v=>v.trim()).filter(Boolean)],sourceName,sourceUrl,rightsBasis,rightsConfirmed,
      }:{title,body,courseCode:course,rightsConfirmed})});
      const data=await response.json();if(!response.ok)throw Error(data.error||'Could not save.');
      clearDraft();setDetail([]);
      if(page===0&&!filter&&!appliedSearch)await load();
      else{setPage(0);setFilter('');setSearch('');setAppliedSearch('');}
      setNotice(target==='knowledge'?'Saved '+data.sections+' private draft section(s). Review before publication.':'Learning resource saved as a draft.');
      if(target==='knowledge'&&BATCH_TAG.test(data.batch))await review({id:'',title,tags:[data.batch]});
    }catch(error){setNotice(error instanceof Error?error.message:'Could not save.');}finally{setBusy(false);}
  }
  async function review(item:Item){
    setBusy(true);setDetail([]);
    try{
      const batch=target==='knowledge'?batchOf(item):undefined;
      const query=new URLSearchParams(batch?{batch}:{id:item.id});
      const r=await fetch(endpoint+'?'+query,{cache:'no-store'});const d=await r.json();
      if(!r.ok)throw Error(d.error||'Could not inspect this document.');
      setDetail(Array.isArray(d.items)?d.items:[]);
      setStatus('Review all displayed sections before publishing.');
      requestAnimationFrame(()=>document.getElementById('review-document')?.focus());
    }catch(error){setStatus(error instanceof Error?error.message:'Could not review document.');}finally{setBusy(false);}
  }
  async function changeStatus(item:Item){
    const published=target==='knowledge'?item.status==='published':item.published===true;
    const batch=target==='knowledge'?batchOf(item):undefined;
    const reviewed=detail.some(d=>batch?batchOf(d)===batch:d.id===item.id);
    if(!published&&!reviewed){setStatus('Open and review the document before publishing.');return;}
    if(!published&&!window.confirm(target==='knowledge'?'Publish all sections for public access and allow them to be sent to the AI provider for answers? Confirm there is no confidential or personal information and source permissions allow this use.':'Publish this resource to all signed-in Academy learners? Confirm it is approved for that audience.'))return;
    setBusy(true);
    try{
      const payload=target==='knowledge'?{...(batch?{batch}:{id:item.id}),status:published?'archived':'published',confirmPublic:!published}:{id:item.id,published:!published,confirmAudience:!published};
      const r=await fetch(endpoint,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const d=await r.json();
      if(!r.ok)throw Error(d.error||'Could not update the material.');
      setDetail([]);await load();setStatus(published?'Material removed from retrieval.':'Approved material published.');
    }catch(error){setStatus(error instanceof Error?error.message:'Could not update.');}finally{setBusy(false);}
  }
  let sections=0;try{if(target==='knowledge'&&body.length>=30&&body.length<=limit)sections=splitKnowledge(body).length;}catch{}
  const groups=new Map<string,Item[]>();
  for(const item of items){const key=target==='knowledge'?batchOf(item)||item.id:item.id;groups.set(key,[...(groups.get(key)||[]),item]);}
  const reviewedItem=detail[0];
  return <main className="mx-auto w-full max-w-7xl px-5 py-10 pb-32 text-white space-y-7">
    <header className="rounded-3xl border border-white/10 bg-gradient-to-br from-[#32151b] via-[#11131c] to-[#0d1218] p-6 sm:p-10">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs uppercase tracking-widest text-neonCyan">RED PLANET / AI ACADEMY</p><h1 className="mt-3 text-3xl sm:text-5xl font-bold">Training & knowledge center</h1><p className="mt-4 max-w-2xl text-sm text-neutral-300">Import reference documents, curate lesson materials, and decide what the assistant and learners may access.</p></div><Link href="/control-center" className={secondary}>Control Center</Link></div>
      <div className="mt-6 flex flex-wrap gap-3"><Link href="/academy" className={secondary}>Open Academy</Link><Link href="/ai#academy" className={secondary}>Test learning assistant</Link></div>
    </header>
    {access!=='authorized'?<section className={card}><h2 className="text-xl font-bold">{access==='denied'?'Administrator sign-in required':access==='checking'?'Checking permissions':'Knowledge service unavailable'}</h2><p role="status" className="mt-3 text-sm text-neutral-400">{status}</p><div className="mt-4 flex flex-wrap gap-3"><Link href="/account?admin=1" className={secondary}>Sign in as administrator</Link><Link href="/account/recover" className={secondary}>Reset account password</Link>{access==='error'&&<button className={secondary} onClick={()=>void load()}>Retry</button>}</div></section>:<>
      <div className="flex flex-wrap gap-3"><button type="button" disabled={busy} aria-pressed={target==='knowledge'} onClick={()=>switchTarget('knowledge')} className={target==='knowledge'?'rounded-xl bg-marsRed px-5 py-3 text-sm font-bold':secondary}>AI knowledge library</button><button type="button" disabled={busy} aria-pressed={target==='academy'} onClick={()=>switchTarget('academy')} className={target==='academy'?'rounded-xl bg-marsRed px-5 py-3 text-sm font-bold':secondary}>Academy lessons</button></div>
      <section className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
        <form onSubmit={submit} className={card+' min-w-0'}>
          <fieldset disabled={busy} className="min-w-0 space-y-4">
            <legend className="mb-2 text-xl font-bold">{target==='knowledge'?'Add to AI knowledge':'Add a learning resource'}</legend>
            <p className="text-sm leading-6 text-neutral-300">{target==='knowledge'?'Save a private draft, review the text, then publish it as a public reference for AI answers.':'Choose a course. Only published resources are visible to signed-in learners.'}</p>
            <div role="group" aria-label="Source type" className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
              {(['Document','Statement','Message'] as const).map(kind=><button type="button" key={kind}
                aria-pressed={source===kind} className={'rounded-lg py-3 text-xs font-semibold sm:text-sm '+(source===kind?'bg-marsRed text-white':'text-neutral-300 hover:bg-white/10')}
                onClick={()=>{setSource(kind);setNotice('');setRightsConfirmed(false);}}>{kind}</button>)}
            </div>
            {source==='Document'?<label className="block rounded-xl border border-dashed border-white/25 bg-black/20 p-4">
              <span className="font-semibold">Select a document</span>
              <span className="mt-1 block text-xs leading-5 text-neutral-400">PDF with selectable text (up to {MAX_PDF_PAGES} pages), DOCX, TXT, MD, CSV, TSV or JSON. Up to 15 MB. Only the text you approve is saved.</span>
              <input type="file" accept={DOCUMENT_TYPES} onChange={e=>{void importFile(e.target.files?.[0]);e.target.value='';}}
                className="mt-3 w-full text-xs text-neutral-400 file:mr-3 file:rounded-lg file:bg-white/10 file:px-4 file:py-2 file:text-white"/>
            </label>:<p className="text-xs leading-5 text-neutral-300">{source==='Message'?'Paste a shareable exchange. Label the question and answer, and remove names or contact details.':'Write an approved fact, policy or announcement. Include dates and exceptions where relevant.'}</p>}
            {fileName&&<p className="break-words text-xs text-neonCyan">{fileName}</p>}
            {(reading||notice)&&<p role="status" className="rounded-lg bg-white/5 p-3 text-sm text-neutral-200">{reading||notice}</p>}
          <label className="block text-xs text-neutral-400">Title<input required minLength={3} maxLength={180} value={title} onChange={e=>setTitle(e.target.value)} className={field}/></label>
          {target==='knowledge'?<label className="block text-xs text-neutral-400">Category<input value={category} maxLength={80} onChange={e=>setCategory(e.target.value)} className={field}/></label>:<label className="block text-xs text-neutral-400">Academy course<select value={course} onChange={e=>setCourse(e.target.value)} className={field}>{COURSES.map(c=><option key={c.code} value={c.code}>{c.title}</option>)}</select></label>}
          <label className="block text-xs text-neutral-400">{fileName?'Editable text preview':source+' text'} · 30 characters minimum<textarea required minLength={30} rows={10} value={body} placeholder={source==='Message'?'Question…\nAnswer…':source==='Statement'?'Write a statement here…':'Select a file above or paste the text here…'} onChange={e=>{setBody(e.target.value);setRightsConfirmed(false);}} className={field}/></label>
          <p className={'text-xs '+(body.length>limit?'text-amber-300':'text-neutral-400')}>{body.length.toLocaleString()} / {limit.toLocaleString()} characters {sections>0&&' · '+sections+' searchable sections'}</p>
          {target==='knowledge'&&<><label className="block text-xs text-neutral-400">Tags<input value={tags} onChange={e=>setTags(e.target.value)} className={field} placeholder="e.g. technology, operating procedure"/></label><label className="block text-xs text-neutral-400">Source / author<input maxLength={160} value={sourceName} onChange={e=>setSourceName(e.target.value)} className={field}/></label><label className="block text-xs text-neutral-400">Source URL (optional)<input type="url" maxLength={2048} value={sourceUrl} onChange={e=>setSourceUrl(e.target.value)} placeholder="https://..." className={field}/></label><label className="block text-xs text-neutral-400">Permission / license basis<textarea placeholder="For example, original Red Planet material approved for public use" required rows={2} maxLength={500} value={rightsBasis} onChange={e=>setRightsBasis(e.target.value)} className={field}/></label></>}
          <label className="flex items-start gap-3 text-sm text-neutral-300"><input type="checkbox" checked={rightsConfirmed} onChange={e=>setRightsConfirmed(e.target.checked)}/>I confirm permission to store this content. It does not contain credentials or confidential personal information.</label>
          <button disabled={busy||!rightsConfirmed||body.trim().length<30||body.length>limit} className="rounded-xl bg-marsRed px-5 py-3 text-sm font-bold disabled:opacity-40">{busy?'Working…':'Save private draft'}</button>
          <p className="text-xs leading-5 text-neutral-400">Published references may be sent to the AI provider to answer questions. Private drafts stay out of answers. Saving content does not retrain the model.</p>
          </fieldset>
        </form>
        <section className={card+' min-w-0 space-y-4'}><h2 className="text-xl font-bold">Review library</h2>
          {target==='knowledge'&&<form onSubmit={e=>{e.preventDefault();setPage(0);setAppliedSearch(search);}} className="flex flex-wrap gap-2"><input className="flex-1 min-w-0 rounded-xl border border-white/15 bg-black/30 px-3 py-2" aria-label="Search library" placeholder="Find knowledge" disabled={busy} value={search} onChange={e=>setSearch(e.target.value)}/><button className={secondary}>Search</button><select className="rounded-xl bg-[#11131c] border border-white/15 px-3 py-2 text-sm" aria-label="Filter status" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}><option value="">All statuses</option><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></form>}
          {groups.size===0&&<p className="text-sm text-neutral-400">No matching documents in this library.</p>}
          <div className="max-h-[68vh] space-y-3 overflow-y-auto">
          {[...groups.entries()].map(([key,group])=>{const item=group[0];if(!item)return null;const published=target==='knowledge'?item.status==='published':item.published;return <article key={key} className="rounded-xl border border-white/10 bg-black/20 p-4 space-y-3"><div><p className="text-xs text-neutral-400">{target==='knowledge'?item.category:item.course_code} · {target==='knowledge'?item.source_name||'Red Planet':item.visibility}</p><h3 className="font-semibold break-words">{batchOf(item)?item.title.replace(/ · Part \d+\/\d+$/,''):item.title}</h3><p className="text-xs text-neutral-400 mt-1">{target==='knowledge'?item.status:published?'published':'draft'}{batchOf(item)?' · imported document':''}</p></div><div className="flex flex-wrap gap-2"><button type="button" disabled={busy} className={secondary} onClick={()=>void review(item)}>Review</button>{published&&(target==='knowledge'||item.visibility==='team')&&<button type="button" disabled={busy} className={secondary} onClick={()=>void changeStatus(item)}>Unpublish</button>}</div></article>;})}
          </div>
          <div className="flex items-center justify-between gap-2"><button type="button" disabled={page===0||busy} className={secondary} onClick={()=>{setDetail([]);setPage(p=>Math.max(0,p-1));}}>Previous</button><p className="text-xs text-neutral-400">Page {page+1}</p><button type="button" disabled={!hasMore||busy} className={secondary} onClick={()=>{setDetail([]);setPage(p=>p+1);}}>Next</button></div>
        </section>
      </section>
      <p role="status" className="rounded-xl border border-white/10 bg-black/20 p-4 text-sm text-neonCyan">{status||'Ready for approved content.'}</p>
      {reviewedItem&&<section id="review-document" tabIndex={-1} className={card+' scroll-mt-24 space-y-4'}><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">Document review · {detail.length} section(s)</h2><div className="flex gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>setDetail([])}>Close</button>{(target==='knowledge'||reviewedItem.visibility==='team')&&<button type="button" className={secondary} disabled={busy} onClick={()=>void changeStatus(reviewedItem)}>{(reviewedItem.status==='published'||reviewedItem.published)?'Unpublish':'Publish reviewed'}</button>}</div></div>{[...detail].sort((a,b)=>a.title.localeCompare(b.title,undefined,{numeric:true})).map(item=><article key={item.id} className="rounded-xl border border-white/10 p-4"><h3 className="font-semibold">{item.title}</h3>{item.rights_basis&&<p className="mt-2 text-xs text-neutral-400">Permission: {item.rights_basis}</p>}<pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words text-sm leading-6 text-neutral-300">{item.body}</pre></article>)}</section>}
      <EvaluationDesk review refreshLibrary={()=>{if(target==='knowledge')void load();}}/>
    </>}
  </main>;
}
