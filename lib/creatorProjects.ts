// Shared validation: paths are always derived from the verified caller and item position.
export const CREATOR_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const MAX_TRACKS=20;
export const MAX_TRACK_BYTES=50*1024*1024;
export const MAX_PROJECT_BYTES=500*1024*1024;
const MIME: Record<string,string[]>={
  'audio/mpeg':['mp3'],'audio/wav':['wav'],'audio/x-wav':['wav'],'audio/mp4':['mp4','m4a'],
  'audio/x-m4a':['m4a'],'audio/aac':['aac'],'audio/ogg':['ogg'],'audio/flac':['flac'],'audio/webm':['webm'],
};
export type Master={title:string;name:string;mime:string;size:number};
export type CreatorProject={id:string;title:string;artist_name:string;release_type:string;service_interest:string;track_manifest:Master[];created_at?:string};
function isRecord(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==='object'&&!Array.isArray(value);}
function clean(value:unknown){return typeof value==='string'?value.trim():'';}
export function normalizeContactPhone(value:unknown):string|null {
  if(typeof value!=='string'||value.length>40)return null;
  const phone=value.trim().replace(/[\s().-]/g,'');
  return /^\+[1-9]\d{7,14}$/.test(phone)?phone:null;
}
export function masterList(value:unknown):Master[]|null{
  if(!Array.isArray(value)||value.length<1||value.length>MAX_TRACKS)return null;
  const out:Master[]=[];
  for(const item of value){
    if(!isRecord(item))return null;
    const title=clean(item.title),name=clean(item.name),mime=clean(item.mime).toLowerCase().split(';')[0]||'',size=item.size;
    const extension=name.split('.').pop()?.toLowerCase()||'';
    if(title.length<1||title.length>160||name.length<1||name.length>180||/[\\/\x00-\x1f]/.test(name)||!Object.hasOwn(MIME,mime)||!MIME[mime]?.includes(extension)||typeof size!=='number'||!Number.isSafeInteger(size)||size<1||size>MAX_TRACK_BYTES)return null;
    out.push({title,name,mime,size});
  }
  return out.reduce((sum,track)=>sum+track.size,0)<=MAX_PROJECT_BYTES?out:null;
}
export function projectInput(value:unknown){
  if(!isRecord(value))return null;
  const id=clean(value.id),title=clean(value.title),artist=clean(value.artist),kind=clean(value.kind),interest=clean(value.interest);
  const tracks=masterList(value.tracks);
  if(!CREATOR_UUID.test(id)||title.length<2||title.length>160||artist.length<2||artist.length>120||!['album','ep','beat_pack','recording'].includes(kind)||!['editorial','project_quote','license_quote'].includes(interest)||!tracks||value.rights!==true)return null;
  if((kind==='album'||kind==='ep')&&tracks.length<2)return null;
  return {id,title,artist_name:artist,release_type:kind,service_interest:interest,track_manifest:tracks,rights_declaration:true};
}
export function masterPath(owner:string,project:string,position:number,master:Master){
  if(!CREATOR_UUID.test(owner)||!CREATOR_UUID.test(project)||!Number.isInteger(position)||position<0||position>=MAX_TRACKS||!masterList([master]))return null;
  return owner+'/'+project+'/project-track-'+(position+1)+'.'+master.name.split('.').pop()!.toLowerCase();
}
export function matchesMaster(info:unknown,master:Master){
  if(!isRecord(info))return false;
  const metadata=isRecord(info.metadata)?info.metadata:{};
  const mime=String(info.mimetype??info.contentType??info.content_type??metadata.mimetype??metadata.contentType??'').split(';')[0]?.toLowerCase();
  return Number(info.size??info.contentLength??metadata.size)===master.size&&mime===master.mime;
}
