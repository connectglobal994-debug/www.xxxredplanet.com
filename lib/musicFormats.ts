export type MusicMediaType='audio'|'artwork';
export const MUSIC_AUDIO_MAX=50*1024*1024;
export const MUSIC_ARTWORK_MAX=8*1024*1024;
const AUDIO:Record<string,{mime:string;aliases:string[]}>={
 mp3:{mime:'audio/mpeg',aliases:['audio/mp3','audio/x-mp3','audio/mpeg3','audio/x-mpeg-3','audio/x-mpeg']},
 wav:{mime:'audio/wav',aliases:['audio/x-wav','audio/wave','audio/vnd.wave','audio/vnd.wav']},
 m4a:{mime:'audio/mp4',aliases:['audio/x-m4a','audio/m4a']},
 mp4:{mime:'audio/mp4',aliases:[]},
 aac:{mime:'audio/aac',aliases:['audio/x-aac']},
 ogg:{mime:'audio/ogg',aliases:['audio/x-ogg']},
 flac:{mime:'audio/flac',aliases:['audio/x-flac']},
 webm:{mime:'audio/webm',aliases:[]},
};
const ARTWORK:Record<string,{mime:string;aliases:string[]}>={
 jpg:{mime:'image/jpeg',aliases:['image/jpg','image/pjpeg']},
 jpeg:{mime:'image/jpeg',aliases:['image/jpg','image/pjpeg']},
 png:{mime:'image/png',aliases:['image/x-png']},
 webp:{mime:'image/webp',aliases:[]},
};
export function musicExtension(fileName:string){
 if(!fileName||fileName.length>180||/[\\/\x00-\x1f]/.test(fileName))return '';
 const match=/\.([a-z0-9]+)$/i.exec(fileName.trim());return match?.[1]?.toLowerCase()??'';
}
export function musicMime(media:MusicMediaType,extension:string,value:unknown):string|null{
 const formats=media==='audio'?AUDIO:ARTWORK;
 if(!Object.hasOwn(formats,extension)||typeof value!=='string')return null;
 const format=formats[extension]!;
 const mime=value.split(';')[0]?.trim().toLowerCase();
 return mime&&(mime===format.mime||format.aliases.includes(mime))?format.mime:null;
}
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
/** Object-info API can return snake_case, camelCase or nested storage metadata.
 * Every reported MIME must agree with the object's extension. No generic fallback.
 */
export function verifyMusicObject(raw:unknown,media:MusicMediaType,extension:string,maxBytes=media==='audio'?MUSIC_AUDIO_MAX:MUSIC_ARTWORK_MAX):
 {ok:true;size:number;mime:string}|{ok:false;reason:'size'|'format'}{
 const info=record(raw),metadata=record(info.metadata);
 const sizeValue=info.size??info.content_length??info.contentLength??metadata.size??metadata.content_length??metadata.contentLength;
 const size=typeof sizeValue==='number'||(typeof sizeValue==='string'&&/^\d+$/.test(sizeValue))?Number(sizeValue):NaN;
 if(!Number.isSafeInteger(size)||size<=0||size>maxBytes)return {ok:false,reason:'size'};
 const reported=[info.mimetype,info.contentType,info.content_type,metadata.mimetype,metadata.contentType,metadata.content_type].filter(value=>value!==undefined&&value!==null&&value!=='');
 if(!reported.length)return {ok:false,reason:'format'};
 const mimes=reported.map(value=>musicMime(media,extension,value));
 if(!mimes[0]||mimes.some(mime=>mime!==mimes[0]))return {ok:false,reason:'format'};
 return {ok:true,size,mime:mimes[0]};
}
