import type {Track} from './tracks';

export type CatalogueRelease = { key:string; title:string; artist:string; type:'single'|'ep'|'album'|'track'; tracks:Track[] };
export function trackReleaseKey(track:Track):string {
  // Legacy single assets lack a verified release ID. Do not infer albums from names like "Singles".
  return track.releaseId ? 'release:'+track.releaseId : 'track:'+track.id;
}
export function catalogueReleases(tracks:Track[]):CatalogueRelease[] {
  const map=new Map<string,CatalogueRelease>();
  for(const track of tracks){
    const key=trackReleaseKey(track);
    const existing=map.get(key);
    if(existing){existing.tracks.push(track);continue;}
    map.set(key,{key,title:track.releaseId&&track.album?track.album:track.title,artist:track.artist||'Independent artist',type:track.releaseId&&track.releaseType?track.releaseType:'track',tracks:[track]});
  }
  return [...map.values()].map(release=>({...release,tracks:release.tracks.slice().sort((a,b)=>(a.trackNumber??Number.MAX_SAFE_INTEGER)-(b.trackNumber??Number.MAX_SAFE_INTEGER)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id))}));
}
export function catalogueArtists(tracks:Track[]):string[]{
  return [...new Set(tracks.map(track=>track.artist?.trim()).filter((name):name is string=>Boolean(name)))].sort((a,b)=>a.localeCompare(b));
}
