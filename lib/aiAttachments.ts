// Media and text upload limits are checked on both intent and finalization.
export const MIB=1024*1024;
export const STANDARD_AUDIO_BYTES=2*MIB;
export const BASIC_AUDIO_BYTES=6*MIB;
export const PRO_AUDIO_BYTES=20*MIB;
export const MODEL_AUDIO_BYTES=12*MIB;
export const BASIC_VOICE_SECONDS=360;
export type UploadTier='free'|'basic'|'pro';
export const PRO_VOICE_SECONDS=1200;
export const STANDARD_VOICE_SECONDS=120;
export const PHOTO_BYTES=2*MIB;
export const PHOTO_EDGE=1600;

const TYPES: Record<string,{extensions:string[]}>={
  'text/plain':{extensions:['txt']},
  'text/markdown':{extensions:['md','markdown']},
  'text/csv':{extensions:['csv']},
  'application/json':{extensions:['json']},
  'audio/webm':{extensions:['webm']},
  'audio/mp4':{extensions:['m4a','mp4']},
  'audio/mpeg':{extensions:['mp3']},
  'audio/wav':{extensions:['wav']},
  'video/mp4':{extensions:['mp4']},
  'video/webm':{extensions:['webm']},
};
export const AI_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function normalizedMime(value:unknown) {
  return typeof value==='string'?(value.split(';')[0]??'').trim().toLowerCase():'';
}
export function isMediaMime(value:string){return value.startsWith('audio/')||value.startsWith('video/');}
export const FILE_LIMITS={
  free:{audio:STANDARD_AUDIO_BYTES,voice:STANDARD_VOICE_SECONDS,text:10*MIB,excerpt:12000},
  basic:{audio:BASIC_AUDIO_BYTES,voice:BASIC_VOICE_SECONDS,text:15*MIB,excerpt:24000},
  pro:{audio:PRO_AUDIO_BYTES,voice:PRO_VOICE_SECONDS,text:20*MIB,excerpt:48000},
} as const;
export function requiredUploadTier(mime:string,size:number):UploadTier {
  if(mime.startsWith('video/'))return 'free';
  const field=mime.startsWith('audio/')?'audio':'text';
  return size>FILE_LIMITS.basic[field]?'pro':size>FILE_LIMITS.free[field]?'basic':'free';
}
export function requiresProAudio(mime:string,size:number){
  return mime.startsWith('audio/')&&size>BASIC_AUDIO_BYTES;
}
export function attachmentValid(name:string,mime:string,size:number,plan:boolean|UploadTier=false){
  const tier=plan===true||plan==='pro'?'pro':plan==='basic'?'basic':'free';
  const type=Object.hasOwn(TYPES,mime)?TYPES[mime]:undefined;
  return !!type&&name.length>0&&name.length<=180&&!/[\\/\x00-\x1f]/.test(name)&&type.extensions.includes(name.split('.').pop()?.toLowerCase()??'')&&Number.isSafeInteger(size)&&size>0&&size<=(mime.startsWith('audio/')?FILE_LIMITS[tier].audio:mime.startsWith('video/')?6*MIB:FILE_LIMITS[tier].text);
}
export function ownedAttachmentPath(path:string,user:string,conversation:string){
  const parts=path.split('/');
  const filename=parts[2]??'';
  return AI_UUID.test(user)&&AI_UUID.test(conversation)&&parts.length===3&&parts[0]===user&&parts[1]===conversation&&AI_UUID.test(filename.slice(0,36))&&/^[A-Za-z0-9._-]{1,100}$/.test(filename.slice(37))&&filename[36]==='-';
}
export function signedUploadUrl(base:string,path:string,signed:{url?:unknown;token?:unknown}){
  if(typeof signed.url!=='string')return null;
  try{
    // Storage returns /object/upload/sign/... or /storage/v1/object/upload/sign/...
    const normalized=signed.url.startsWith('/object/')?'/storage/v1'+signed.url:signed.url.startsWith('object/')?'/storage/v1/'+signed.url:signed.url;
    const result=new URL(normalized,base);
    const expected='/storage/v1/object/upload/sign/rp-ai-private/'+path.split('/').map(encodeURIComponent).join('/');
    if(result.origin!==new URL(base).origin||result.pathname!==expected||result.username||result.password||result.hash)return null;
    if(typeof signed.token==='string'&&signed.token)result.searchParams.set('token',signed.token);
    return result.searchParams.get('token')?result.toString():null;
  }catch{return null;}
}
export function metadataMatches(info:unknown,mime:string,size:number){
  if(!info||typeof info!=='object')return false;
  const r=info as Record<string,unknown>;
  const meta=(r.metadata&&typeof r.metadata==='object'?r.metadata:{}) as Record<string,unknown>;
  return Number(r.size??meta.size)===size&&normalizedMime(r.content_type??r.contentType??r.mimetype??meta.mimetype??meta.contentType)===mime;
}
export function mediaProcessingAllowed(provider:string|undefined,enabled:string|undefined,consent:unknown){
  return provider==='gemini'&&enabled==='true'&&consent===true;
}

export function imageProcessingAllowed(provider:string|undefined,enabled:string|undefined,consent:unknown,tier:unknown) {
  return tier==='pro' && (provider==='openai'||provider==='gemini') && enabled==='true' && consent===true;
}
export function voiceClock(seconds:number) {
  return Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');
}
