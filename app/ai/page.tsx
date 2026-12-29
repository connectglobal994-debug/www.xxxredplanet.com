// app/ai/page.tsx
//
// Red Planet chat workspace: authorized conversation storage and explicit model consent.

'use client';
import {COURSES} from '@/lib/academyCurriculum';

import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import Image from 'next/image';
import {savedDestination} from '@/lib/aiShortcuts';
import {preparePhoto} from '@/components/ai/preparePhoto';
import {replyLines, type Citation} from '@/lib/aiReplyStream';
import AnswerText from '@/components/ai/AnswerText';
import {useVoiceSession} from '@/components/ai/useVoiceSession';
import {MembershipBillingProvider,MembershipBillingStatus,useMembershipPreview} from '@/components/billing/StripeTestButton';
import VoiceRecorder from '@/components/ai/VoiceRecorder';
import { normalizedMime, isMediaMime, attachmentValid, MIB, FILE_LIMITS, MODEL_AUDIO_BYTES, voiceClock } from '@/lib/aiAttachments';
import { type AnswerDepth, type ModelAccess } from '@/lib/aiModelAccess';

type Message = { citations?:Citation[];partial?:boolean;destination?:string; photoShared?: boolean; id: string; role: 'user' | 'assistant'; content: string; mode?: string; provider?: string; sources?: Array<{ title: string; course_code: string }> };
type AttachedFile = { id: string; name: string; mimeType: string; bytes:number };

type AIProvider = { id: string; name: string; configured: boolean };
type Conversation = {id:string;title:string;mode?:string};
type SavedMessage = {id:string;role:'user'|'assistant';content:string;provider?:string;metadata?:{citations?:Citation[];destination?:string;photoShared?:boolean;sources?:Array<{title:string;course_code:string}>}};
const CAREER_PROMPT = 'Act as a career preparation coach. Ask me what kind of work I want and what skills I actually have. Suggest a realistic learning plan and interview practice. Do not invent qualifications, guarantee a job, or submit any application.';
const SUGGESTIONS=[{label:'Career coach',prompt:CAREER_PROMPT},{label:'Research',prompt:'Help me plan research on a topic, with clear questions and sources to verify.'},{label:'Creative',prompt:'Help me draft an original creative campaign brief for Red Planet.'},{label:'Engineering',prompt:'Help me create a deployment acceptance checklist for a web application.'},{label:'Learning',prompt:'Explain the next steps in learning automation and AI engineering.'}];

const INITIAL_MESSAGES: Message[] = [{id:'m1',role:'assistant',content:"What would you like to work on?"}];

function TranscriptOption({member,disabled,download}:{member:boolean;disabled:boolean;download:()=>void}){
  // This local export never changes limits for uploads or provider calls.
  const preview=useMembershipPreview();
  if(!member&&!preview)return null;
  return <button type="button" disabled={disabled} onClick={download} className="rounded-lg border border-neonCyan/40 px-3 py-2 text-sm text-neonCyan disabled:opacity-40">Download Markdown transcript{member?'':' · Test membership'}</button>;
}

export default function RedPlanetAIPage() {
  const [messages, setMessages] = useState<Message[]>(INITIAL_MESSAGES);
  const [input, setInput] = useState('');
  const [webAvailable,setWebAvailable]=useState(false);
  const [web,setWeb]=useState(false);
  const [progress,setProgress]=useState('');
  const [showLatest,setShowLatest]=useState(false);
  const pending=useRef<AbortController|null>(null);
  const follow=useRef(true);
  const holdOpening=useRef(false);
  const [loading, setLoading] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<AttachedFile[]>([]);
  const [mediaAvailable,setMediaAvailable]=useState(false);
  const [imageAvailable,setImageAvailable]=useState(false);
  const [photo,setPhoto]=useState<string|null>(null);
  const [voiceDraft,setVoiceDraft]=useState(false);
  const photoPicker=useRef<HTMLInputElement>(null);
  const filePicker=useRef<HTMLInputElement>(null);
  const [mediaConsent,setMediaConsent]=useState(false);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [attachmentMessage, setAttachmentMessage] = useState('');
  const [aiMode, setAiMode] = useState<'reference' | 'model'>('reference');
  const [providers, setProviders] = useState<AIProvider[]>([]);
  const [modelNotice,setModelNotice]=useState('Checking whether live answers are available…');
  const [modelAvailable,setModelAvailable]=useState(false);
  const [activeProvider,setActiveProvider]=useState<string|null>(null);
  const [usage,setUsage]=useState<ModelAccess|null>(null);
  const [depth,setDepth]=useState<AnswerDepth>('balanced');
  const [conversations,setConversations]=useState<Conversation[]>([]);
  const [historyBusy,setHistoryBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [error, setError] = useState<string | null>(null);
  const [accountId,setAccountId]=useState('');
  const [pinned,setPinned]=useState<string[]>([]);
  const [chatSearch,setChatSearch]=useState('');
  const [libraryOpen,setLibraryOpen]=useState(false);
  const [navigationOpen,setNavigationOpen]=useState(false);
  const inputRef=useRef<HTMLTextAreaElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);

  function latest(){
    holdOpening.current=false;
    follow.current=true;
    const feed=feedRef.current;
    if(feed)feed.scrollTop=feed.scrollHeight;
    setShowLatest(false);
  }
  function trackReader(){
    const feed=feedRef.current;
    if(!feed)return;
    follow.current=feed.scrollHeight-feed.scrollTop-feed.clientHeight<8;
    setShowLatest(!follow.current);
  }
  useLayoutEffect(()=>{
    // Follow new text only while the user is at the end. Stop at the start
    // of a long answer so a fast reply can't scroll its opening off screen.
    const feed=feedRef.current;
    if(!feed||!follow.current)return;
    const bubble=feed.lastElementChild?.querySelector<HTMLElement>('[data-message-role="assistant"]');
    if(holdOpening.current&&bubble&&bubble.offsetHeight>feed.clientHeight){
      const top=bubble.getBoundingClientRect().top-feed.getBoundingClientRect().top+feed.scrollTop;
      feed.scrollTop=Math.max(0,top-12);
      holdOpening.current=false;
      follow.current=false;
      requestAnimationFrame(trackReader);
      return;
    }
    feed.scrollTop=feed.scrollHeight;
  },[messages,loading,progress]);

  useEffect(()=>()=>{pending.current?.abort();},[]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch('/api/account/session', { cache: 'no-store' });
        if(!response.ok)throw Error('Could not check account session.');
        const session = await response.json();
        if (!active) return;
        const signedIn = session.authenticated === true;
        setAuthenticated(signedIn);
        setSessionReady(true);
        if (window.location.hash === '#career-coach') setInput(previous => previous || CAREER_PROMPT);
        if (window.location.hash === '#math') setInput('Solve 2x + 3 = 11');
        if (window.location.hash === '#academy') {
          const code=new URL(window.location.href).searchParams.get('course');
          const lesson=COURSES.find(c=>c.code===code)||COURSES[0];
          setInput('Help me study '+lesson.title+'. Explain one concept, give a practical example, then ask me a practice question.');
        }
        if (!signedIn) {
          return;
        }

        setHistoryBusy(true);
        const [identityResponse, providerResponse, conversationsResponse] = await Promise.all([
          fetch('/api/account/identity', { cache: 'no-store' }),
          fetch('/api/chat/status', { cache: 'no-store' }),
          fetch('/api/ai/conversations', { cache: 'no-store' }),
        ]);
        if (!active) return;
        if (identityResponse.ok) {
          const identity=await identityResponse.json();
          if(typeof identity.user?.id==='string'){
            const id=identity.user.id;setAccountId(id);
            try {const saved=JSON.parse(localStorage.getItem('rp-ai-pins:'+id)||'[]');if(Array.isArray(saved))setPinned(saved.filter(x=>typeof x==='string'));}catch{}
          }
        }
        if (providerResponse.ok) {
          const providerData=await providerResponse.json() as {modelNotice?:string;webSearchAvailable?:boolean;providers?:AIProvider[];modelModeAvailable?:boolean;mediaModeAvailable?:boolean;imageModeAvailable?:boolean;activeProvider?:string;usage?:ModelAccess};
          setModelNotice(providerData.modelNotice??'General questions require a live model.');
          setWebAvailable(providerData.webSearchAvailable===true);
          setProviders(Array.isArray(providerData.providers)?providerData.providers:[]);
          setModelAvailable(providerData.modelModeAvailable===true);
          setMediaAvailable(providerData.mediaModeAvailable===true);
          setImageAvailable(providerData.imageModeAvailable===true);
          setActiveProvider(providerData.activeProvider??null);
          setUsage(providerData.usage??null);
        }else setModelNotice('Could not check live model access. Reload to retry.');
        if (conversationsResponse.ok) {
          const conversationData = await conversationsResponse.json() as { conversations?: Conversation[] };
          const savedChats=Array.isArray(conversationData.conversations)?conversationData.conversations:[];
          setConversations(savedChats);
          const latest=savedChats[0];
          if (latest?.id) {
            setConversationId(latest.id);
            // Opening a saved chat never silently restores consent to external model calls.
            const historyResponse = await fetch('/api/ai/conversations/' + latest.id + '/messages', { cache: 'no-store' });
            if (!active) return;
            if (historyResponse.ok) {
              const history = await historyResponse.json() as { messages?: SavedMessage[] };
              const saved = Array.isArray(history.messages) ? history.messages.map((item) => ({
                id: item.id,
                role: item.role,
                content: item.content,
                provider: item.provider,
                citations:item.metadata?.citations,
                photoShared:item.metadata?.photoShared===true,
                destination:item.metadata?.destination,
                sources: item.metadata?.sources || [],
              })) : [];
              setMessages([...INITIAL_MESSAGES, ...saved]);
            }
          }
        }
      } catch (cause) {
        if (active) setModelNotice('Could not check live model access. Reload to retry.');
        if (active) setError(cause instanceof Error ? cause.message : 'Workspace unavailable.');
      } finally {
        if (active) {setSessionReady(true);setHistoryBusy(false);}
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  const hasMedia=attachments.some(a=>isMediaMime(a.mimeType));
  const tier=usage?.tier??'free';
  const limits=FILE_LIMITS[tier];
  const pro=tier==='pro';
  const providerName=providers.find(p=>p.id===activeProvider)?.name??'the connected model';
  const busy=loading||historyBusy||attachmentBusy;
  const voice=useVoiceSession(text=>sendMessage(text),()=>pending.current?.abort());
  const locked=busy||voiceDraft||voice.active;
  const voiceReady=authenticated&&!locked&&!input.trim()&&!web&&!photo&&!attachments.length;
  const storageOnly=attachments.some(a=>a.mimeType.startsWith('audio/')&&a.bytes>MODEL_AUDIO_BYTES);
  const mediaBlocked=(hasMedia&&aiMode==='model'&&(storageOnly||!mediaAvailable||!mediaConsent))
    ||Boolean(photo&&(!imageAvailable||!pro||aiMode!=='model'||!mediaConsent));
  const inputDisabled=!sessionReady||!authenticated||loading||historyBusy;
  const noSend=(web&&(!!photo||!!attachments.length||!webAvailable||!pro))||inputDisabled||locked||(!input.trim()&&!attachments.length&&!photo)||mediaBlocked||(aiMode==='model'&&!modelAvailable);
  const prompts=aiMode==='model'?SUGGESTIONS:[
    {label:'Solve an equation',prompt:'Solve 2x + 3 = 11'},
    {label:'Find a percentage',prompt:'What is 17% of 250?'},
    {label:'Study a topic',prompt:'Explain the Red Planet operating standards.'},
    {label:'Find my workspace',prompt:'Where can I submit music?'},
  ];

  async function attachPhoto(file:File){
    if(!authenticated||locked)return;
    if(!pro||!imageAvailable||attachments.length||photo){
      setError(!pro?'Image questions are available on Pro.':!imageAvailable?'Image analysis is currently unavailable.':'Send one image without other files.');
      return;
    }
    setAttachmentBusy(true);setError(null);setMediaConsent(false);setNotice('');
    try{
      const preview=await preparePhoto(file);
      setPhoto(preview);
      inputRef.current?.focus();
    }catch(cause){
      setError(cause instanceof Error?cause.message:'Could not preview this image.');
    }finally{setAttachmentBusy(false);}
  }

  function prefill(text:string){
    if(input.trim()&&input!==text){
      setNotice('Finish or clear your current draft first.');
    }else{
      setNotice('');setInput(text);
    }
    inputRef.current?.focus();
  }

  async function sendMessage(spoken?:string):Promise<string|undefined> {
    const trimmed = spoken??(input.trim() || (photo?'Describe the image and explain the most important details.':'') || (attachments.length ? (aiMode==='model'&&hasMedia ? 'Transcribe or describe the attached media and answer any question in it.' : 'Review the attached file.') : ''));
    if (!trimmed || pending.current) return;
    if (spoken===undefined ? noSend : (inputDisabled||voiceDraft||attachmentBusy||web||photo||attachments.length||input.trim()||(aiMode==='model'&&!modelAvailable))) return;
    const abort=new AbortController();
    pending.current=abort;
    latest();
    holdOpening.current=true;
    const answerId=crypto.randomUUID();
    let partial='';
    setProgress(aiMode==='reference'?'Checking the library…':web?'Preparing web search…':'Preparing your answer…');

    const userMsg: Message = { id: crypto.randomUUID(), role: 'user', content: trimmed, photoShared:Boolean(photo) };
    const nextMessages = [...messages, userMsg];
    const history=web?[userMsg]:nextMessages.filter(m=>m.id!=='m1').slice(-20);
    setMessages(nextMessages);
    setInput('');
    setLoading(true);
    setError(null);
    setNotice('');

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },signal:abort.signal,
        body: JSON.stringify({stream:aiMode==='model',webSearch:web&&aiMode==='model',messages:history.map(m=>({role:m.role,content:m.role==='user'?m.content.slice(0,8000):m.content.slice(0,20000)})),allowExternalLLM:aiMode==='model',allowMediaProcessing:mediaConsent&&aiMode==='model',modelProvider:activeProvider,mediaProvider:activeProvider,photo:photo?.split(',')[1],answerDepth:spoken?'concise':depth,conversationId,attachmentIds:attachments.map(item=>item.id)}),
      });

      let data;
      if(res.ok&&res.body&&res.headers.get('content-type')?.includes('application/x-ndjson')){
        for await(const line of replyLines(res.body)){
          const event=JSON.parse(line);
          if(event.event==='start'){
            setConversationId(event.conversationId);setUsage(event.usage);
            setProgress('Waiting for the model…');
          }else if(event.event==='search'){
            setProgress('Searching the web…');
          }else if(event.event==='text'&&typeof event.text==='string'){
            partial+=event.text;
            const text=partial;
            setProgress('');
            setMessages([...nextMessages,{id:answerId,role:'assistant',content:text}]);
          }else if(event.event==='done'){
            data={...event,reply:partial};
          }else throw Error('Stream interrupted');
        }
        if(!data||!partial)throw Error('Missing final response');
      }else{
        data=await res.json();
      }

      if(typeof data.conversationId==='string')setConversationId(data.conversationId);
      if(data.usage)setUsage(data.usage);
      if(!res.ok){
        setMessages(messages);setInput(spoken??input);setMediaConsent(false);
        setError(data.error??'The assistant could not respond.');
        if(data.status==='AI_PROVIDER_UNAVAILABLE')setNotice('Your request was counted. Check the saved chat before trying again.');
        return;
      }
      if(typeof data.reply!=='string')throw new Error('Invalid assistant answer');
      setNotice([web&&!data.citations?.length?'No web citations were returned. Check the answer independently.':'',data.saved===false?'This answer could not be completely saved. Copy it if needed.':'',data.contextLimited?'Some earlier context or excerpts were shortened to fit your plan.':'',data.outputLimited?'The answer reached the output allowance. Ask a follow-up to continue.':''].filter(Boolean).join(' '));
      void refreshConversations();
      setMessages([...nextMessages, { id: answerId, role: 'assistant', content: data.reply,citations:data.citations,destination:data.destination, mode: data.mode, provider: data.source, sources: Array.isArray(data.sources) ? data.sources : [] }]);
      setAttachments([]);setPhoto(null);setMediaConsent(false);
      setAttachmentMessage('');
      return data.reply;
    } catch {
      if(partial){
        setMessages([...nextMessages,{id:answerId,role:'assistant',content:partial,partial:true}]);
        setAttachments([]);setPhoto(null);setAttachmentMessage('');
      }else{
        setMessages(messages);setInput(spoken??input);
      }
      setMediaConsent(false);
      setError((abort.signal.aborted?'Stopped. ':'Connection interrupted. ')+'Check your saved chat before resending. Usage may still count.');
      void refreshConversations();
      return;
    } finally {
      pending.current=null;
      setWeb(false);setProgress('');setLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      sendMessage();
    }
  }

  async function refreshConversations(){
    try{const r=await fetch('/api/ai/conversations',{cache:'no-store'});if(r.ok){const d=await r.json();if(Array.isArray(d.conversations))setConversations(d.conversations);}}catch{}
  }
  async function openConversation(id:string){
    if(!id||locked)return;
    setHistoryBusy(true);setError(null);setNotice('');
    try{
      const r=await fetch('/api/ai/conversations/'+encodeURIComponent(id)+'/messages',{cache:'no-store'});
      const d=await r.json() as {messages?:SavedMessage[];error?:string};
      if(!r.ok||!Array.isArray(d.messages))throw new Error(d.error||'Could not load conversation.');
      latest();setWeb(false);setNavigationOpen(false);setConversationId(id);setMessages([...INITIAL_MESSAGES,...d.messages.map(m=>({...m,citations:m.metadata?.citations,destination:m.metadata?.destination,photoShared:m.metadata?.photoShared===true,sources:m.metadata?.sources||[]}))]);setAiMode('reference');setAttachments([]);setPhoto(null);setMediaConsent(false);setAttachmentMessage('');setInput('');
    }catch(cause){setError(cause instanceof Error?cause.message:'Could not load conversation.');}finally{setHistoryBusy(false);}
  }
  function exportConversation(markdown=false){
    const content=messages.filter(m=>m.id!=='m1').map(m=>{
      if(!markdown)return m.role.toUpperCase()+'\n'+m.content;
      // Indented code blocks keep untrusted message HTML and image links inert.
      const quote=(text:string)=>text.replace(/\r\n?/g,'\n').replace(/^/gm,'    ');
      const sources=m.sources?.map(source=>quote(source.title)).join('\n');
      return '## '+(m.role==='user'?'You':'Red Planet Assistant')+'\n\n'+quote(m.content)+(sources?'\n\n### Sources\n\n'+sources:'');
    }).join('\n\n---\n\n');
    const url=URL.createObjectURL(new Blob([content],{type:markdown?'text/markdown;charset=utf-8':'text/plain;charset=utf-8'}));
    const a=document.createElement('a');
    a.href=url;
    a.download='red-planet-conversation.'+(markdown?'md':'txt');
    a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    setNotice('Conversation export prepared.');
  }
  async function copyAnswer(content:string){try{await navigator.clipboard.writeText(content);setNotice('Answer copied.');}catch{setNotice('Clipboard is unavailable; select the answer text to copy.');}}
  function startNewConversation() {
    if(!authenticated||locked)return;
    latest();setWeb(false);setNavigationOpen(false);setConversationId(null);setMessages(INITIAL_MESSAGES);setAttachments([]);setPhoto(null);setMediaConsent(false);
    setError(null);setInput('');setAttachmentMessage('');setNotice('');setAiMode('reference');inputRef.current?.focus();
  }
  function togglePin(id:string){
    if(!accountId)return;
    const next=pinned.includes(id)?pinned.filter(p=>p!==id):[id,...pinned];
    try {localStorage.setItem('rp-ai-pins:'+accountId,JSON.stringify(next));setPinned(next);}catch{setNotice('Device pin storage is unavailable.');}
  }
  async function uploadAttachment(file: File) {
    if (!authenticated || busy || web || photo || attachments.length>=3) return false;
    setAttachmentBusy(true);
    setAttachmentMessage('Preparing private upload…');
    setError(null);
    try {
      const extension = file.name.split('.').pop()?.toLowerCase() || '';
      const inferredMime: Record<string, string> = {
        txt: 'text/plain', md: 'text/markdown', markdown: 'text/markdown', csv: 'text/csv', json: 'application/json', mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',mp4:'video/mp4',webm:'video/webm',
      };
      const contentType = normalizedMime(file.type || inferredMime[extension] || '');
      if (!attachmentValid(file.name,contentType,file.size,tier)) throw new Error('Choose text up to '+limits.text/MIB+' MiB, audio up to '+limits.audio/MIB+' MiB or video up to 6 MiB.');
      if(isMediaMime(contentType)&&hasMedia)throw new Error('Attach one audio or video clip per message.');
      setMediaConsent(false);
      let activeConversationId = conversationId;
      if (!activeConversationId) {
        const created = await fetch('/api/ai/conversations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: input.trim().slice(0,90)||(isMediaMime(contentType)?'Voice & media':'Document review'), mode: aiMode }),
        });
        const createdData = await created.json();
        if (!created.ok) throw new Error(createdData.error || 'Could not prepare conversation storage.');
        activeConversationId = createdData.conversation.id;
        setConversationId(activeConversationId);
      }
      const intentResponse = await fetch('/api/ai/attachments/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: activeConversationId,
          fileName: file.name,
          contentType,
          size: file.size,
        }),
      });
      const intent = await intentResponse.json();
      if (!intentResponse.ok) throw new Error(intent.error || 'Could not prepare file upload.');
      const uploadResponse = await fetch(intent.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': contentType, 'x-upsert': 'false' },
        body: file,
      });
      if (!uploadResponse.ok) throw new Error('Private file upload failed (' + uploadResponse.status + ').');
      const finalizeResponse = await fetch('/api/ai/attachments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: activeConversationId,
          objectPath: intent.objectPath,
          fileName: file.name,
          contentType,
          size: file.size,
        }),
      });
      const finalized = await finalizeResponse.json();
      if (!finalizeResponse.ok) throw new Error(finalized.error || 'Could not save attachment metadata.');
      const attachment = finalized.attachment as { id: string; original_filename: string; mime_type: string };
      setAttachments((current) => [...current, { id: attachment.id, name: attachment.original_filename, mimeType: attachment.mime_type,bytes:file.size }].slice(-3));
      setAttachmentMessage('Saved in your private files.');
      return true;
    } catch (cause) {
      setAttachmentMessage('');
      setError(cause instanceof Error ? cause.message : 'Could not upload this file.');
      return false;
    } finally {
      setAttachmentBusy(false);
    }
  }

  const visibleChats=conversations.filter(c=>c.title.toLowerCase().includes(chatSearch.trim().toLowerCase())).sort((a,b)=>Number(pinned.includes(b.id))-Number(pinned.includes(a.id)));
  return <main className="mx-auto w-full max-w-[1600px] px-3 py-4 sm:px-6 pb-28">
    <div className="mb-3 flex items-center justify-between gap-3 lg:hidden"><button type="button" aria-expanded={navigationOpen} aria-controls="ai-chat-navigation" onClick={()=>setNavigationOpen(v=>!v)} className="rounded-lg border border-white/15 px-3 py-2 text-sm">{navigationOpen?'Close chats':'☰ Chats & projects'}</button><button type="button" disabled={!authenticated||locked} onClick={startNewConversation} className="rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold disabled:opacity-40">+ New chat</button></div>
    <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside id="ai-chat-navigation" aria-label="Chat navigation" className={(navigationOpen?'block':'hidden')+' lg:block rounded-2xl border border-white/10 bg-[#11131b] p-4 lg:self-start lg:sticky lg:top-4'}>
        <a href="/ai" className="text-lg font-bold">Red Planet <span className="text-marsRed">AI</span></a>
        <button type="button" disabled={!authenticated||locked} onClick={startNewConversation} className="mt-5 w-full rounded-xl bg-marsRed px-4 py-3 text-left font-semibold disabled:opacity-40">+ New chat</button>
        <nav className="mt-5 space-y-1 text-sm">
          {[['Projects & research','/research'],['Knowledge & training','/academy'],['Teach AI','/career/ai-lab'],['Career coach','/jobs'],['News & media','/news'],['TV / RNN','/tv'],['Automation desk','/automations']].map(([title,href])=><a key={href} href={href} className="block rounded-lg px-3 py-2 text-neutral-300 hover:bg-white/10">{title} ↗</a>)}
        </nav>
        <div className="mt-6 border-t border-white/10 pt-4"><label className="text-xs font-bold text-neutral-400" htmlFor="chat-search">Saved conversations</label>
          <input id="chat-search" value={chatSearch} onChange={e=>setChatSearch(e.target.value)} className="mt-2 w-full rounded-lg border border-white/10 bg-black/20 p-2 text-sm" placeholder="Search chats"/>
          <div className="mt-2 max-h-64 space-y-1 overflow-y-auto">{visibleChats.map(c=><div key={c.id} className={'flex items-center rounded-lg '+(conversationId===c.id?'bg-white/10':'hover:bg-white/5')}><button type="button" disabled={locked} onClick={()=>void openConversation(c.id)} className="min-w-0 flex-1 truncate px-2 py-2 text-left text-sm disabled:opacity-40">{c.title||'New chat'}</button><button type="button" disabled={!accountId} aria-label={(pinned.includes(c.id)?'Unpin ':'Pin ')+c.title} aria-pressed={pinned.includes(c.id)} onClick={()=>togglePin(c.id)} className="px-2 py-2 text-lg text-amber-200 disabled:opacity-40">{pinned.includes(c.id)?'★':'☆'}</button></div>)}
          {!visibleChats.length&&<p className="py-2 text-xs text-neutral-500">{authenticated?'No matching conversations.':'Sign in to see your chats.'}</p>}</div>
          <p className="mt-2 text-xs text-neutral-500">Chats are saved to your account. Pins are kept on this device.</p>
        </div>
        <div className="mt-5 border-t border-white/10 pt-4"><a href="/account" className="block rounded-lg px-3 py-2 text-sm hover:bg-white/10">{authenticated?'Account settings':'Sign in / Create account'}</a><a href="/membership" className="block rounded-lg px-3 py-2 text-sm font-semibold text-neonCyan hover:bg-white/10">Plans & billing →</a></div>
      </aside>
      <section id="assistant" className="min-w-0 space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Red Planet Assistant</h1>
            <p className="mt-1 text-sm text-neutral-400">{!sessionReady?'Checking access…':!authenticated?'Sign in to start a conversation':aiMode==='model'?'General questions, writing, research and ideas':'Quick answers · calculations, guides and published sources'}</p>
          </div>
          <div className="flex items-center rounded-xl border border-white/10 bg-obsidian p-1 text-sm">
            <button type="button" aria-pressed={aiMode==='reference'} disabled={locked||!!photo} onClick={()=>{setAiMode('reference');setWeb(false);setMediaConsent(false);}} className={'rounded-lg px-3 py-2 disabled:opacity-40 '+(aiMode==='reference'?'bg-white/10':'')}>Quick answers</button>
            <button type="button" aria-pressed={aiMode==='model'} disabled={!modelAvailable||locked} onClick={()=>setAiMode('model')} className={'rounded-lg px-3 py-2 disabled:opacity-40 '+(aiMode==='model'?'bg-neonCyan/15 text-neonCyan':'')}>Ask anything{modelAvailable?' · '+providerName:''}</button>
          </div>
        </header>
        {authenticated&&<p className="text-xs leading-relaxed text-neutral-400">
          {web?'Web search shares only this question with OpenAI and its search providers. Leave private information out. Files and chat history are excluded.':aiMode==='model'?'Sending shares your question, recent conversation, text excerpts and relevant references with '+providerName+'. Leave out secrets and sensitive details.':modelAvailable?'To allow live replies in this chat, choose Ask anything. Each question shares recent chat context, file excerpts and relevant references with '+providerName+'.':modelNotice}
        </p>}
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 p-3 text-xs text-neutral-400">
          <span>{usage?(usage.tier==='basic'?'Recommended':usage.tier==='pro'?'Pro':'Free')+' · '+Math.max(0,usage.dayLimit-usage.dayUsed)+' / '+usage.dayLimit+' requests left today':'Usage not verified'}</span>

          {webAvailable&&pro&&aiMode==='model'&&<label className="flex items-center gap-2 text-neonCyan">
            <input type="checkbox" checked={web} disabled={locked||(!web&&(!!photo||!!attachments.length))} onChange={e=>setWeb(e.target.checked)}/>
            Web search · this question only
          </label>}
          <label className="sm:ml-auto">Answer style <select value={depth} disabled={locked||aiMode!=='model'} onChange={e=>setDepth(e.target.value as AnswerDepth)} className="rounded-lg border border-white/10 bg-obsidian p-2 text-white"><option value="concise">Concise</option><option value="balanced">Balanced</option><option value="detailed">Detailed</option></select></label>
          <button type="button" disabled={messages.length<2||loading||historyBusy} onClick={()=>exportConversation()} className="rounded-lg border border-white/10 px-3 py-2 disabled:opacity-40">Export</button>
        </div>
        {notice&&<p role="status" className="text-xs text-neonCyan">{notice}</p>}
        <div className="rounded-3xl border border-white/10 overflow-hidden flex flex-col bg-[#10121b] h-[min(840px,78dvh)] min-h-[390px]">
          
          {/* Chat Feed */}
          <div ref={feedRef} onScroll={trackReader} role="log" aria-busy={loading} aria-live="polite" aria-label="Conversation" className="min-h-32 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none] px-4 py-5 sm:px-8 space-y-6">
            {messages.length===1&&<div className="mx-auto flex min-h-full max-w-xl flex-col items-center justify-center gap-4 text-center">
              <svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true">
                <defs><radialGradient id="planet" cx="30%" cy="25%" r="78%"><stop stopColor="#ff8657"/><stop offset=".6" stopColor="#de3118"/><stop offset="1" stopColor="#671632"/></radialGradient></defs>
                <circle cx="28" cy="28" r="18" fill="url(#planet)"/>
                <path d="M10 29C-2 39 7 45 30 34S55 12 43 16" stroke="#ffaf91" strokeWidth="2" strokeLinecap="round"/>
              </svg>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">{INITIAL_MESSAGES[0]?.content}</h2>
              {sessionReady&&!authenticated?<a href="/account" className="rounded-xl bg-marsRed px-5 py-3 text-sm font-semibold">Sign in to start</a>
              :<div className="flex flex-wrap justify-center gap-2">{prompts.map(s=><button key={s.label} disabled={!authenticated||locked} onClick={()=>prefill(s.prompt)} className="rounded-full border border-white/15 px-3 py-2 text-xs hover:border-marsRed disabled:opacity-40">{s.label}</button>)}</div>}
            </div>}
            {messages.filter(m=>m.id!=='m1').map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  data-message-role={m.role} className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-sm sm:text-base leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-marsRed/15 border border-marsRed/30 text-white'
                      : 'bg-[#171b26] border border-white/10 text-neutral-200'
                  }`}
                >
                  {m.role === 'assistant' && (
                    <div className="text-[10px] text-neonCyan mb-1 uppercase tracking-widest font-bold">
                      {m.mode==='model'||providers.some(p=>p.id===m.provider)
                        ? 'Red Planet Assistant · '+(providers.find(p=>p.id===m.provider)?.name??'Live model')
                        : loading&&m===messages.at(-1)&&aiMode==='model'?'Red Planet Assistant · '+providerName:'Red Planet · Quick answer'}
                    </div>
                  )}
                  {m.role==='user'&&m.photoShared&&<p className="mb-2 text-xs text-neutral-300">Image question · image excluded from history</p>}
                  <AnswerText content={m.content} citations={m.citations}/>
                  {m.partial&&<p className="mt-2 text-xs text-amber-200">Partial reply · copy it before leaving this chat</p>}
                  {m.role==='user'&&<button type="button" disabled={locked} onClick={()=>prefill(m.content)} className="mt-2 text-xs text-neutral-300 hover:underline">Edit as a new question</button>}
                  {m.role==='assistant'&&savedDestination(m.destination)&&<a href={savedDestination(m.destination)?.path} className="mt-3 block w-fit rounded-lg bg-neonCyan/10 px-3 py-2 text-sm text-neonCyan">Open {savedDestination(m.destination)?.label} ↗</a>}
                  {m.role==='assistant'&&m.id!=='m1'&&<button type="button" onClick={()=>void copyAnswer(m.content)} className="mt-3 rounded-md border border-white/10 px-2 py-1 text-[10px] text-neutral-300 hover:text-white">Copy answer</button>}
                  {m.role==='assistant'&&!m.partial&&voice.support?.read&&<button type="button" disabled={locked} title="Your browser may use an online voice service" onClick={()=>voice.read(m.content)} className="ml-2 rounded-md border border-white/10 px-2 py-1 text-[10px] text-neutral-300 hover:text-white disabled:opacity-40">Read aloud</button>}
                  {m.role==='assistant'&&aiMode==='model'&&m===messages.at(-1)&&<button type="button" disabled={locked} onClick={()=>prefill('Explain that with a practical example.')} className="ml-3 text-xs text-neutral-300 hover:underline">Give an example</button>}
                  {(m.mode==='math'||m.provider==='deterministic_math')&&<p className="mt-2 text-xs text-emerald-300">Calculated directly</p>}
                  {m.sources && m.sources.length > 0 && (
                    <div className="mt-4 border-t border-white/10 pt-3">
                      <p className="mb-2 text-[10px] uppercase tracking-wider text-neonCyan">Sources</p>
                      <ul className="space-y-1">
                        {m.sources.map((source) => (
                          <li key={source.course_code+source.title} className="text-[11px] text-neutral-400">
                            {source.course_code} · {source.title}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {(m.mode==='offline_reference'||m.provider==='reference')&&!m.sources?.length&&modelAvailable&&aiMode==='reference'&&m===messages.at(-1)&&<button type="button" disabled={locked||!!input.trim()} onClick={()=>{
                    const last=messages.findLast(question=>question.role==='user');
                    if(last){setAiMode('model');prefill(last.content);}
                  }} className="ml-3 text-xs text-neonCyan underline">Review this question in Ask anything</button>}
                  {(m.mode === 'offline_reference'||m.provider==='reference') && Boolean(m.sources?.length) && (
                    <p className="mt-3 text-[10px] uppercase tracking-wider text-emerald-300">Excerpt from the approved library</p>
                  )}
                </div>
              </div>
            ))}

            {loading&&progress && (
              <div className="flex justify-start">
                <div className="bg-obsidian border border-white/10 rounded-2xl px-5 py-4 text-sm text-neutral-400 flex items-center gap-2">
                  <span className="text-neonCyan" role="status">{progress}</span>
                  <span className="inline-flex gap-1">
                    <span className="animate-pulse text-marsRed">●</span>
                    <span className="animate-pulse [animation-delay:150ms] text-marsRed">●</span>
                    <span className="animate-pulse [animation-delay:300ms] text-marsRed">●</span>
                  </span>
                </div>
              </div>
            )}

          </div>
          {showLatest&&<button type="button" onClick={latest} className="mx-auto mb-2 rounded-full border border-white/20 bg-black/70 px-4 py-1.5 text-xs text-white hover:border-neonCyan">↓ Latest reply</button>}
          <div className="max-h-[40%] overflow-y-auto border-t border-white/10 px-4 py-3 bg-obsidian/90">
            {error&&<p role="alert" className="mb-2 text-xs text-red-300">{error}</p>}
            {authenticated&&voice.message&&<p role="status" className="mb-2 text-xs text-amber-200">{voice.message}</p>}
            {voice.active?<div className="flex items-center justify-between gap-3">
              <p role="status" className="flex items-center gap-2 text-sm text-neonCyan"><span className="size-2 animate-pulse rounded-full bg-current"/>{voice.label}</p>
              <button type="button" onClick={voice.end} className="shrink-0 rounded-xl bg-marsRed px-4 py-3 text-sm font-semibold">{voice.phase==='reading'?'Stop reading':'End voice'}</button>
            </div>:<div className="flex flex-wrap items-center gap-2">
              {authenticated&&voice.support?.call&&<button type="button" disabled={!voiceReady} aria-describedby="voice-privacy" onClick={()=>{setError(null);voice.start();}} className="rounded-lg bg-neonCyan/15 px-3 py-2 text-xs font-semibold text-neonCyan disabled:opacity-40">Start voice</button>}
              <input ref={filePicker} type="file" accept=".txt,.md,.markdown,.csv,.json,.mp3,.wav,.m4a,.mp4,.webm" className="hidden" onChange={event=>{
                const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void uploadAttachment(file);
              }}/>
              <input ref={photoPicker} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={event=>{
                const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void attachPhoto(file);
              }}/>
              {!web&&!voiceDraft&&!photo&&<>
                <button type="button" disabled={!authenticated||locked||attachments.length>=3} onClick={()=>filePicker.current?.click()} className="rounded-lg border border-white/15 px-3 py-2 text-xs hover:bg-white/5 disabled:opacity-40">
                  {attachmentBusy?'Preparing…':'+ Attach file'}
                </button>
                {pro?<button type="button" disabled={locked||!!attachments.length} onClick={()=>{
                  if(!imageAvailable){setError('Image analysis is currently unavailable. A compatible model must be connected.');return;}
                  photoPicker.current?.click();
                }} className="rounded-lg border border-white/15 px-3 py-2 text-xs hover:bg-white/5 disabled:opacity-40">+ Image</button>
                :<a href="/membership" className="rounded-lg border border-white/15 px-3 py-2 text-xs hover:bg-white/5">Image <span className="ml-1 text-neonCyan">Pro</span></a>}
              </>}
              {!web&&!photo&&<VoiceRecorder disabled={!authenticated||busy||hasMedia||attachments.length>=3} tier={tier} onAttach={uploadAttachment} onDraftChange={setVoiceDraft}/>}
              {attachments.map(item=><button type="button" key={item.id} disabled={busy} aria-label={'Remove '+item.name+' from next question'}
                onClick={()=>{setAttachments(a=>a.filter(v=>v.id!==item.id));setMediaConsent(false);setAttachmentMessage('');}} className="max-w-[220px] truncate rounded-lg bg-white/5 px-2 py-1 text-xs text-neutral-300">{item.name} ×</button>)}
              {attachmentMessage&&<span role="status" className="text-xs text-neonCyan">{attachmentMessage}</span>}
              {photo&&<>
                <Image unoptimized src={photo} alt="Image to share with this question" width={64} height={64} className="h-16 w-16 rounded-lg bg-white object-contain"/>
                <span className="text-xs text-neutral-300">Local preview · image excluded from chat history</span>
                <button type="button" className="rounded-lg border border-white/15 px-3 py-2 text-xs" disabled={busy} onClick={()=>{setPhoto(null);setMediaConsent(false);setError(null);}}>Remove image</button>
              </>}
            </div>}
            {authenticated&&voice.support&&!voice.active&&<p id="voice-privacy" className="mt-2 text-xs leading-relaxed text-neutral-400">
              {!voice.support.call?'Voice calls unavailable in this browser. Type a question'+(voice.support.read?' or use Read aloud.':'.')
                :busy?'Voice will be available after this step.':!voiceReady?'To start voice, finish your draft and turn off web search.'
                :'Start voice turns on your mic. Your browser may process speech online. Each turn automatically sends and saves the transcript in this chat, reads the reply and listens again. '+(aiMode==='model'?'Questions go to '+providerName+' and count toward your limit.':'Uses Quick answers only.')}
            </p>}
            {(photo||hasMedia)&&<div className="mt-3 text-xs text-neutral-300">
              {storageOnly?'Audio over 12 MiB can be saved in Quick answers. For model analysis, use a smaller clip.':aiMode==='reference'?(photo?<button type="button" disabled={busy} onClick={()=>setAiMode('model')} className="text-neonCyan underline">Choose Ask anything to share with {providerName}</button>
                :mediaAvailable?<button type="button" disabled={busy} onClick={()=>setAiMode('model')} className="text-neonCyan underline">Choose Ask anything to analyze this clip with {providerName}</button>:'Quick answers only saves the file. Audio and video analysis are unavailable.')
              :(photo?imageAvailable&&pro:mediaAvailable)?<label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" disabled={busy} checked={mediaConsent} onChange={e=>setMediaConsent(e.target.checked)}/> Share this {photo?'image':'clip'} with {providerName} for this question. Personal details in media cannot be automatically removed.</label>
              :'Analysis is unavailable for this media. Remove it before sending.'}
            </div>}
          </div>
          {/* Input Terminal */}
          <div className="border-t border-white/10 p-4 bg-obsidian/90 backdrop-blur flex gap-3 items-end">
            <textarea
              ref={inputRef}
              aria-label="Your question"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={e=>{
                const pasted=Array.from(e.clipboardData.files).find(item=>item.type.startsWith('image/'));
                if(pasted){e.preventDefault();if(!web)void attachPhoto(pasted);}
              }}
              maxLength={8000}
              disabled={inputDisabled||voice.active}
              placeholder={photo?'What would you like to know about this image?':aiMode==='model'?'Ask a question, draft a plan or analyze a document…':'Enter a calculation or ask about Red Planet…'}
              rows={2}
              className="min-w-0 flex-1 resize-none bg-deepSpace border border-white/10 rounded-2xl px-4 py-3 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-neonCyan/50"
            />
            <button
              type="button"
              onClick={loading?()=>pending.current?.abort():()=>void sendMessage()}
              disabled={voice.active||(!loading&&noSend)}
              className="bg-neonCyan hover:bg-neonCyan/80 disabled:opacity-40 disabled:cursor-not-allowed text-deepSpace font-bold px-4 sm:px-6 py-4 rounded-2xl text-xs uppercase tracking-wider transition-all shadow-cyan"
            >
              {loading?'Stop':'Send'}
            </button>
          </div>
        </div>
        {!authenticated&&sessionReady&&<p className="text-xs text-neutral-300 text-center">
          <a href="/account" className="underline text-neonCyan">Open account sign-in</a> to save your conversations.
        </p>}
        <div className="rounded-xl border border-white/10 p-4">
          <button type="button" className="text-sm font-semibold" aria-expanded={libraryOpen} onClick={()=>setLibraryOpen(v=>!v)}>Voice, files, research & billing {libraryOpen?'−':'+'}</button>
          {libraryOpen&&<div className="mt-3 space-y-2 text-sm text-neutral-400">
            {authenticated&&<MembershipBillingProvider>
              <MembershipBillingStatus compact/>
              <TranscriptOption member={tier!=='free'} disabled={messages.length<2||locked} download={()=>exportConversation(true)}/>
            </MembershipBillingProvider>}
            <p>Record up to {voiceClock(limits.voice)}. Attach up to three private files including one audio or video clip. Your limits per file are {limits.text/MIB} MiB for text, {limits.audio/MIB} MiB for audio and 6 MiB for video. Analysis uses relevant excerpts from TXT, Markdown, JSON or CSV files and accepts up to 12 MiB of audio. Removing a file from your question leaves it in private storage.</p>
            <p>On Pro, attach or paste one JPEG, PNG or WebP image up to 12 MiB. Your browser makes a smaller copy before sharing. The image stays out of your saved chat, but the question and reply are saved.</p>
            <p>Analyzing media requires a compatible model and your permission. Video analysis covers up to the first 30 seconds. {webAvailable?'Enable web search for one standalone text question at a time.':'Live web search is unavailable on this account.'}</p>
            <p><a href="/research" className="text-neonCyan underline">Open research projects</a> · <a href="/membership" className="text-neonCyan underline">Compare plans</a></p>
          </div>}
        </div>
      </section>
    </div>
  </main>;
}

