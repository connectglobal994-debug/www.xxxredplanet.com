'use client';
import {useEffect,useRef,useState} from 'react';
const MAX_SECONDS=60*60,MAX_BYTES=45*1024*1024;
function clock(seconds:number){return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');}
type Phase='idle'|'starting'|'recording'|'preview';
export default function CreatorVoiceDraft({disabled,onAdd,onCapture}:{disabled:boolean;onAdd:(file:File)=>void;onCapture:(active:boolean)=>void}){
  const [phase,setPhase]=useState<Phase>('idle'),[elapsed,setElapsed]=useState(0),[note,setNote]=useState(''),[preview,setPreview]=useState<{file:File;url:string}|null>(null);
  const recorder=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null),timer=useRef<ReturnType<typeof setInterval>|null>(null),url=useRef<string|null>(null),mounted=useRef(false);
  function release(){
    if(timer.current!==null)clearInterval(timer.current);
    timer.current=null;stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;recorder.current=null;
  }
  function discard(){
    if(url.current)URL.revokeObjectURL(url.current);
    url.current=null;setPreview(null);setPhase('idle');
  }
  useEffect(()=>{
    mounted.current=true;
    return ()=>{
      mounted.current=false;
      if(recorder.current&&recorder.current.state!=='inactive'){recorder.current.onstop=null;recorder.current.stop();}
      release();if(url.current)URL.revokeObjectURL(url.current);
    };
  },[]);
  async function start(){
    if(disabled||phase!=='idle')return;
    onCapture(true);setPhase('starting');setNote('');setElapsed(0);
    try{
      if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')throw Error();
      const mime=['audio/webm;codecs=opus','audio/mp4','audio/webm'].find(value=>MediaRecorder.isTypeSupported(value));
      if(!mime)throw Error();
      const mic=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1}});
      if(!mounted.current){mic.getTracks().forEach(track=>track.stop());return;}
      stream.current=mic;
      const rec=new MediaRecorder(mic,{mimeType:mime,audioBitsPerSecond:64000});
      recorder.current=rec;
      const chunks:Blob[]=[];let total=0;const started=performance.now();
      rec.ondataavailable=event=>{
        if(event.data.size){chunks.push(event.data);total+=event.data.size;}
        if(total>=MAX_BYTES&&rec.state==='recording')rec.stop();
      };
      rec.onerror=()=>{rec.onstop=null;release();if(mounted.current){onCapture(false);setPhase('idle');setNote('Recording failed. Check microphone access and try again.');}};
      rec.onstop=()=>{
        release();if(!mounted.current)return;
        onCapture(false);
        const type=rec.mimeType.split(';')[0]||'audio/webm';
        const file=new File(chunks,'studio-voice-'+Date.now()+'.'+(type==='audio/mp4'?'m4a':'webm'),{type});
        if(!file.size){setPhase('idle');setNote('No audio recorded.');return;}
        const link=URL.createObjectURL(file);
        url.current=link;setPreview({file,url:link});setPhase('preview');
        setNote(file.size>MAX_BYTES?'Recording reached its size limit. Save the original locally; the project upload limit still applies.':'Recording is on your device. Play it back before adding it to the project.');
      };
      rec.start(1000);setPhase('recording');
      timer.current=setInterval(()=>{
        if(rec.state!=='recording')return;
        const seconds=Math.min(Math.floor((performance.now()-started)/1000),MAX_SECONDS);
        setElapsed(seconds);if(seconds>=MAX_SECONDS)rec.stop();
      },500);
    }catch{release();if(mounted.current){onCapture(false);setPhase('idle');setNote('Microphone recording needs HTTPS, permission and a supported browser.');}}
  }
  return <section className="space-y-2 rounded-xl border border-white/10 p-4">
    <h3 className="text-sm font-semibold">Record a studio voice take</h3>
    <p className="text-xs text-neutral-400">Up to 60 minutes or the file-size cap. Keep this tab open. The recording is local until you add it and upload the project.</p>
    {(phase==='idle'||phase==='starting')&&<button type="button" disabled={disabled||phase==='starting'} onClick={()=>void start()} className="rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-40">{phase==='starting'?'Waiting for microphone…':'Record voice'}</button>}
    {phase==='recording'&&<div className="flex items-center gap-3"><span className="text-sm text-marsRed">● Recording {clock(elapsed)}</span><button type="button" onClick={()=>{if(recorder.current?.state==='recording')recorder.current.stop();}} className="rounded-lg border border-white/15 px-3 py-2 text-sm">Stop &amp; preview</button></div>}
    {preview&&<div className="space-y-2"><audio controls src={preview.url} className="w-full"/><div className="flex flex-wrap gap-3"><button type="button" disabled={disabled||preview.file.size>50*1024*1024} onClick={()=>{onAdd(preview.file);discard();setNote('Voice take added to your local track list.');}} className="rounded-lg border border-neonCyan/40 px-3 py-2 text-sm text-neonCyan disabled:opacity-40">Add to project</button><a download={preview.file.name} href={preview.url} className="px-3 py-2 text-sm underline">Save original</a><button type="button" onClick={()=>{discard();setNote('');}} className="text-sm underline">Discard</button></div></div>}
    {note&&<p className="text-xs text-neutral-300" role="status">{note}</p>}
  </section>;
}
