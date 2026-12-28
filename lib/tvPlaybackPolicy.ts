export function encodedTVPath(path:string):string|null {
  if(!path || path.length>1024 || path.startsWith('/') || /[\\\u0000-\u001f]/.test(path)) return null;
  const parts=path.split('/');
  if(parts.some(p=>!p||p==='.'||p==='..')) return null;
  return parts.map(encodeURIComponent).join('/');
}
export function tvStorageUrl(raw:string,base:string,objectPath:string,operation:'sign'|'upload/sign',token?:string):string|null {
  const path=encodedTVPath(objectPath); if(!path) return null;
  try {
    const origin=new URL(base).origin;
    const trimmed=raw.trim();
    if(trimmed.startsWith('//'))return null;
    const url=new URL(/^https?:\/\//i.test(trimmed)?trimmed:origin+(trimmed.startsWith('/storage/v1/')?trimmed:'/storage/v1/'+trimmed.replace(/^\/+/,'')));
    if(url.origin!==origin||url.username||url.password||url.hash||url.pathname!=='/storage/v1/object/'+operation+'/rp-tv-media/'+path) return null;
    if(token)url.searchParams.set('token',token);
    if(!url.searchParams.get('token'))return null;
    return url.toString();
  } catch{return null;}
}
export function programDue(scheduledAt:string|null,now:number):boolean {
  if(scheduledAt === null)return true;
  const date=Date.parse(scheduledAt);return Number.isFinite(date)&&date<=now;
}
type LiveStream = {
  status: string;
  playback_id: string;
  playback_policy: string;
  test_mode: boolean;
};

export function verifiedLiveUrl(stream: LiveStream | undefined, allowTest: boolean, enabled: boolean): string | null {
  if (!enabled || !stream || stream.status !== 'active' || stream.playback_policy !== 'public') return null;
  if (stream.test_mode !== false && !(stream.test_mode === true && allowTest)) return null;
  if (typeof stream.playback_id !== 'string' || !/^[A-Za-z0-9_-]{6,255}$/.test(stream.playback_id)) return null;
  return 'https://stream.mux.com/' + stream.playback_id + '.m3u8';
}

export function verifiedTVObjectMetadata(raw:unknown,declaredSize:number,declaredMime:string,maxBytes:number):{size:number;mime:string}|null {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const info=raw as Record<string,unknown>;
  const nested=info.metadata&&typeof info.metadata==='object'?info.metadata as Record<string,unknown>:{};
  const size=Number(info.size??nested.size??NaN);
  const type=info.content_type??info.contentType??info.mimetype??nested.mimetype??nested.content_type;
  const mime=typeof type==='string'?type.split(';')[0]?.trim().toLowerCase():null;
  if(!Number.isSafeInteger(size)||size<=0||size!==declaredSize||size>maxBytes||mime!==declaredMime)return null;
  return {size,mime};
}

// Both conditions are per programme. A repeated asset ID on a future episode
// must never inherit the signed URL of an earlier episode.
export function tvProgramReleased(program: { scheduled_at: string | null; published_at: string | null }, now: number) {
  return programDue(program.scheduled_at, now) && programDue(program.published_at, now);
}

export function publicStoryUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

type Program = { programType: string; mediaUrl: string | null; scheduledAt: string | null; publishedAt: string | null };

export function selectTVProgram<T extends Program>(programs: T[], live: boolean, now: number): T | null {
  const candidates = programs.filter(program =>
    programDue(program.scheduledAt, now) && programDue(program.publishedAt, now) &&
    (live ? program.programType === 'live_event' : program.programType !== 'live_event' && Boolean(program.mediaUrl))
  );
  const releaseTime = (p: T) => Date.parse(p.scheduledAt || p.publishedAt || '') || 0;
  return candidates.sort((a, b) => releaseTime(b) - releaseTime(a))[0] ?? null;
}
