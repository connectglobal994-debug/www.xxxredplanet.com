'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {browserSpeech,createVoiceSession,voiceSupport,type VoicePhase} from './voiceSession';

const labels:Record<VoicePhase,string>={
  idle:'', starting:'Starting microphone…', listening:'Listening · speak now',
  waiting:'Mic off · waiting for the answer', speaking:'Speaking · mic off', reading:'Reading aloud',
};

export function useVoiceSession(ask:(text:string)=>Promise<string|undefined>,abort:()=>void){
  const [support,setSupport]=useState<ReturnType<typeof voiceSupport>|null>(null);
  const [phase,setPhase]=useState<VoicePhase>('idle');
  const [message,setMessage]=useState('');
  const session=useRef<ReturnType<typeof createVoiceSession>|null>(null);
  const handlers=useRef({ask,abort});
  // Each turn uses the latest account, history, conversation ID and quota.
  useLayoutEffect(()=>{handlers.current={ask,abort};},[ask,abort]);
  useEffect(()=>{
    const detect=()=>setSupport(voiceSupport());
    const frame=requestAnimationFrame(detect);
    const onHide=()=>session.current?.end('Voice ended when you left the chat.');
    const change=()=>{if(document.hidden)onHide();};
    document.addEventListener('visibilitychange',change);
    window.addEventListener('pagehide',onHide);
    return ()=>{
      cancelAnimationFrame(frame);
      session.current?.end();
      document.removeEventListener('visibilitychange',change);
      window.removeEventListener('pagehide',onHide);
    };
  },[]);
  function begin(text?:string){
    if(session.current||document.hidden)return;
    const current=createVoiceSession(browserSpeech(),{
      ask:value=>handlers.current.ask(value),
      abort:()=>handlers.current.abort(),
      change(next,reason){
        if(next==='idle')session.current=null;
        setMessage(reason??'');
        setPhase(next);
      },
    });
    session.current=current;
    if(text!==undefined)current.read(text);
    else current.start();
  }
  return {support,phase,message,label:labels[phase],active:phase!=='idle',start:()=>begin(),read:(text:string)=>begin(text),end:()=>session.current?.end()};
}
