// A 20-minute voice note fits in ~9.2 MiB as unsigned 8-bit mono PCM.
// Use 16-bit PCM for shorter recordings. Keep the original available locally.
export const VOICE_RATE = 8000;

export function voiceWav(samples:Float32Array) {
  const width=samples.length>600*VOICE_RATE?1:2;
  const size=samples.length*width;
  const bytes=new ArrayBuffer(44+size);
  const view=new DataView(bytes);
  function label(index:number,value:string){
    for(let i=0;i<value.length;i++)view.setUint8(index+i,value.charCodeAt(i));
  }
  label(0,'RIFF'); view.setUint32(4,36+size,true); label(8,'WAVE'); label(12,'fmt ');
  view.setUint32(16,16,true);
  view.setUint16(20,1,true); view.setUint16(22,1,true);
  view.setUint32(24,VOICE_RATE,true); view.setUint32(28,VOICE_RATE*width,true);
  view.setUint16(32,width,true); view.setUint16(34,width*8,true);
  label(36,'data');view.setUint32(40,size,true);
  for(let i=0;i<samples.length;i++){
    const s=Math.min(1,Math.max(-1,samples[i]??0));
    if(width===1)view.setUint8(44+i,Math.round((s+1)*127.5));
    else view.setInt16(44+2*i,Math.round(s*(s<0?32768:32767)),true);
  }
  return bytes;
}

export async function prepareVoiceFile(file:File,limit:number){
  const decoder=new OfflineAudioContext(1,1,VOICE_RATE);
  const decoded=await decoder.decodeAudioData(await file.arrayBuffer());
  const frames=Math.min(decoded.length,limit*VOICE_RATE);
  if(!frames||decoded.sampleRate!==VOICE_RATE)throw Error('Unsupported voice recording.');
  const mono=decoded.getChannelData(0).slice(0,frames);
  if(decoded.numberOfChannels>1){
    for(let channel=1;channel<decoded.numberOfChannels;channel++){
      const audio=decoded.getChannelData(channel);
      for(let i=0;i<frames;i++) mono[i]=(mono[i]??0)+(audio[i]??0);
    }
    for(let i=0;i<frames;i++)mono[i]=(mono[i]??0)/decoded.numberOfChannels;
  }
  return new File([voiceWav(mono)],file.name.replace(/\.[^.]+$/,'.wav'),{type:'audio/wav'});
}
