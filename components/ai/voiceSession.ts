// One recognition result per turn. Never leave the microphone active during
// playback, retry a failed model call or resume after a user ends the session.
export type VoicePhase = 'idle'|'starting'|'listening'|'waiting'|'speaking'|'reading';
type Recognition = {
  continuous:boolean;
  interimResults:boolean;
  lang:string;
  start():void;
  abort():void;
  onstart:()=>void;
  onerror:(event:{error:string})=>void;
  onend:()=>void;
  onresult:(event:{results:ArrayLike<{isFinal:boolean;0?:{transcript:string}}>})=>void;
};
type BrowserWindow = Window & {
  SpeechRecognition?:new()=>Recognition;
  webkitSpeechRecognition?:new()=>Recognition;
};
type SpeechIO = {
  microphone:()=>Recognition;
  say:(text:string,done:()=>void,failed:()=>void)=>void;
  cancel:()=>void;
  language:string;
};
export function voiceSupport(){
  const browser=window as BrowserWindow;
  const read=Boolean(browser.speechSynthesis && window.SpeechSynthesisUtterance);
  return {read,call:read&&window.isSecureContext&&Boolean(browser.SpeechRecognition||browser.webkitSpeechRecognition)};
}

export function browserSpeech():SpeechIO{
  const browser=window as BrowserWindow;
  const Recognition=browser.SpeechRecognition||browser.webkitSpeechRecognition;
  const language=navigator.language||'en-US';
  return {
    language,
    microphone(){
      if(!Recognition)throw Error('Speech recognition unavailable');
      return new Recognition();
    },
    say(text,done,failed){
      const speech=new SpeechSynthesisUtterance(text);
      speech.lang=language;
      speech.onend=done;
      speech.onerror=failed;
      browser.speechSynthesis.speak(speech);
    },
    cancel:()=>browser.speechSynthesis.cancel(),
  };
}

export function spokenParts(text:string){
  let rest=text.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g,'$1').replace(/[*#`]/g,'').replace(/\s+/g,' ').trim();
  const parts:string[]=[];
  while(rest){
    let end=rest.length;
    if(end>170){
      const window=rest.slice(0,170);
      const boundary=Math.max(window.lastIndexOf('. '),window.lastIndexOf('? '),window.lastIndexOf('! '));
      end=boundary>50?boundary+1:window.lastIndexOf(' ');
      if(end<1)end=170;
    }
    parts.push(rest.slice(0,end));
    rest=rest.slice(end).trim();
  }
  return parts;
}

export function createVoiceSession(io:SpeechIO,events:{
  change:(phase:VoicePhase,reason?:string)=>void;
  ask:(text:string)=>Promise<string|undefined>;
  abort:()=>void;
}){
  let phase:VoicePhase='idle';
  let mic:Recognition|undefined;
  let active=true;
  function move(next:VoicePhase){
    phase=next;
    events.change(next);
  }
  function release(){
    const previous=mic;
    mic=undefined;
    try{previous?.abort();}catch{/* Already disconnected. */}
  }
  function end(reason?:string){
    if(!active)return;
    active=false;
    release();
    if(phase==='waiting')events.abort();
    if(phase==='speaking'||phase==='reading')io.cancel();
    events.change('idle',reason);
  }
  function play(answer:string,call:boolean){
    const chunks=spokenParts(answer);
    if(!chunks.length){end('There is no text to read.');return;}
    move(call?'speaking':'reading');
    let index=0;
    function failed(){end('Speech playback failed. You can still read the answer here.');}
    function next(){
      if(!active)return;
      const part=chunks[index++];
      if(!part){if(call)listen();else end();return;}
      try{io.say(part,next,failed);}catch{failed();}
    }
    next();
  }
  async function ask(text:string){
    if(!text||text.length>8000){end('Try a shorter spoken question.');return;}
    move('waiting');
    let answer;
    try{answer=await events.ask(text);}catch{/* End on failure without retrying. */}
    if(!active)return;
    if(!answer){end('Voice stopped. Check the chat before trying again.');return;}
    play(answer,true);
  }
  function listen(){
    if(!active)return;
    move('starting');
    try{
      const current=io.microphone();
      mic=current;
      current.continuous=false;
      current.interimResults=false;
      current.lang=io.language;
      current.onstart=()=>{if(mic===current)move('listening');};
      current.onresult=event=>{
        if(mic!==current)return;
        const result=Array.from(event.results).find(r=>r.isFinal);
        if(!result)return;
        release();
        void ask(result[0]?.transcript.trim()||'');
      };
      current.onerror=event=>{
        if(mic!==current)return;
        end(event.error==='not-allowed'||event.error==='service-not-allowed'
          ?'Microphone or speech access was denied. Check site permissions or type here.'
          :event.error==='no-speech'?'No speech detected. Start voice to try again.'
          :'Speech recognition failed. Try again or type your question.');
      };
      current.onend=()=>{if(mic===current)end('Voice stopped without sending a question.');};
      current.start();
    }catch{end('Could not start voice. Check microphone access or type your question.');}
  }
  return {
    start(){if(phase==='idle')listen();},
    read(text:string){if(active&&phase==='idle')play(text,false);},
    end,
  };
}
