'use client';
import {useEffect,useRef,useState} from 'react';
import {FILE_LIMITS,type UploadTier,voiceClock} from '@/lib/aiAttachments';
import {prepareVoiceFile} from '@/lib/aiVoice';

type RecorderProps={
  disabled:boolean;
  tier:UploadTier;
  onAttach:(file:File)=>Promise<boolean>;
  onDraftChange:(busy:boolean)=>void;
};
type Phase='idle'|'starting'|'recording'|'paused'|'preview'|'preparing';

const button='rounded-lg border border-white/15 px-3 py-2 text-xs text-neutral-200 hover:bg-white/5 disabled:opacity-40';

export default function VoiceRecorder({disabled,tier,onAttach,onDraftChange}:RecorderProps){
  const limit=FILE_LIMITS[tier].voice;
  const recorder=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null);
  const timer=useRef<ReturnType<typeof setInterval>|null>(null);
  const mounted=useRef(true),localUrl=useRef<string|null>(null);
  const recordedMs=useRef(0),startTime=useRef(0);
  const [phase,setPhase]=useState<Phase>('idle');
  const [elapsed,setElapsed]=useState(0);
  const [preview,setPreview]=useState<{url:string;file:File}|null>(null);
  const [status,setStatus]=useState('');

  function release(){
    stream.current?.getTracks().forEach(t=>t.stop());
    stream.current=null;
    if(timer.current)clearInterval(timer.current);
    timer.current=null;
    recorder.current=null;
  }

  function discard(){
    if(localUrl.current)URL.revokeObjectURL(localUrl.current);
    localUrl.current=null;
    setPreview(null);setStatus('');setPhase('idle');onDraftChange(false);
  }

  useEffect(()=>{
    mounted.current=true;
    return()=>{
      mounted.current=false;
      const rec=recorder.current;
      if(rec&&rec.state!=='inactive')rec.stop();
      release();
      if(localUrl.current)URL.revokeObjectURL(localUrl.current);
    };
  },[]);

  function pauseOrResume(){
    const rec=recorder.current;
    if(rec?.state==='recording'){
      recordedMs.current+=performance.now()-startTime.current;
      rec.pause();
      stream.current?.getAudioTracks().forEach(t=>{t.enabled=false;});
      setPhase('paused');
    }else if(rec?.state==='paused'){
      stream.current?.getAudioTracks().forEach(t=>{t.enabled=true;});
      startTime.current=performance.now();
      rec.resume();setPhase('recording');
    }
  }

  async function start(){
    if(disabled||phase!=='idle')return;
    setStatus('');setElapsed(0);setPhase('starting');onDraftChange(true);
    try{
      if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')throw Error();
      const mime=['audio/webm;codecs=opus','audio/mp4','audio/webm'].find(x=>MediaRecorder.isTypeSupported(x));
      if(!mime)throw Error();
      const mic=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1}});
      if(!mounted.current){mic.getTracks().forEach(t=>t.stop());return;}
      stream.current=mic;
      const chunks:Blob[]=[];
      const rec=new MediaRecorder(mic,{mimeType:mime,audioBitsPerSecond:48000});
      recorder.current=rec;
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      rec.onerror=()=>{
        rec.onstop=null;
        release();
        if(mounted.current){discard();setStatus('Recording failed. Check your microphone or attach a file.');}
      };
      rec.onstop=()=>{
        release();
        if(!mounted.current)return;
        const type=rec.mimeType.split(';')[0]||'audio/webm';
        const file=new File(chunks,'voice-'+Date.now()+'.'+(type==='audio/mp4'?'m4a':'webm'),{type});
        if(!file.size){discard();setStatus('The recording is empty. Please try again.');return;}
        const url=URL.createObjectURL(file);
        localUrl.current=url;
        setPreview({url,file});setPhase('preview');
      };
      recordedMs.current=0;
      startTime.current=performance.now();
      rec.start(500);setPhase('recording');
      timer.current=setInterval(()=>{
        if(rec.state!=='recording')return;
        const seconds=(recordedMs.current+performance.now()-startTime.current)/1000;
        setElapsed(Math.min(Math.floor(seconds),limit));
        if(seconds>=limit)rec.stop();
      },250);
    }catch(e){
      release();
      if(mounted.current){
        discard();
        setStatus(e instanceof Error&&e.name==='NotAllowedError'?'Allow microphone access to record.':'Recording needs HTTPS and a supported microphone. You can attach a file instead.');
      }
    }
  }

  async function attach(){
    if(!preview||disabled||phase!=='preview')return;
    setPhase('preparing');setStatus('');
    try{
      const file=await prepareVoiceFile(preview.file,limit);
      if(!mounted.current)return;
      if(await onAttach(file)){if(mounted.current)discard();}
      else if(mounted.current)setPhase('preview');
    }catch{
      if(mounted.current){setPhase('preview');setStatus('Voice conversion failed. Save the original recording or try a WAV file.');}
    }
  }

  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    {phase==='idle'||phase==='starting'?(
      <button type="button" disabled={disabled||phase==='starting'} onClick={()=>void start()} className={button+' flex items-center gap-2'}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/></svg>
        {phase==='starting'?'Waiting for microphone…':'Record voice · '+voiceClock(limit)}
      </button>
    ):preview?<>
      <audio controls src={preview.url} aria-label="Voice note preview" className="h-9 max-w-full sm:max-w-64"/>
      <button type="button" disabled={disabled||phase==='preparing'} onClick={()=>void attach()} className="rounded-lg bg-neonCyan px-3 py-2 text-xs font-bold text-deepSpace disabled:opacity-40">{phase==='preparing'?'Saving…':'Attach privately'}</button>
      <a download={preview.file.name} href={preview.url} className="px-2 py-2 text-xs underline">Save original</a>
      <button type="button" disabled={phase==='preparing'} onClick={discard} className="px-2 py-2 text-xs underline">Discard</button>
      <p className="w-full text-xs text-neutral-400">The preview stays on this device until you attach it. Long voice notes use compact audio. Save the original for higher quality.</p>
    </>:<>
      <span className="text-xs text-white tabular-nums">{phase==='paused'?'Paused':'Recording'} · {voiceClock(elapsed)} / {voiceClock(limit)}</span>
      <button type="button" onClick={pauseOrResume} className={button}>{phase==='paused'?'Resume':'Pause'}</button>
      <button type="button" onClick={()=>{const rec=recorder.current;if(rec&&rec.state!=='inactive')rec.stop();}} className={button+' border-marsRed'}>Stop & preview</button>
    </>}
    {status&&<span role="status" className="text-xs text-neutral-300">{status}</span>}
  </div>;
}
