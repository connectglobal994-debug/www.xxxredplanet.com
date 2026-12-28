'use client';

import {useState} from 'react';

function downloadList(data: unknown): {title:string;url:string}[] {
  if (!Array.isArray(data) || data.length>10) return [];
  return data.filter(f=>{
    if(typeof f?.title!=='string'||typeof f?.url!=='string'||!f.url.trim()) return false;
    try {
      const link=new URL(f.url,window.location.origin);
      return link.protocol==='https:' && !link.username && !link.password && (link.origin===window.location.origin || (link.hostname.endsWith('.supabase.co') &&
        link.pathname.startsWith('/storage/v1/object/sign/')));
    } catch {return false;}
  });
}

export default function MusicHubDownloads({albumId}:{albumId:string}) {
  const [files,setFiles]=useState<{title:string;url:string}[]>([]);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  async function check() {
    setBusy(true);setFiles([]);setMessage('');
    try {
      const response=await fetch('/api/music/downloads?albumId='+encodeURIComponent(albumId),{
        cache:'no-store',signal:AbortSignal.timeout(10000)
      });
      if (response.status===401) {setMessage('Sign in to check your download access.');return;}
      if (!response.ok) {setMessage('Downloads require artist permission and verified access. Sales are closed.');return;}
      const list=downloadList((await response.json()).files);
      setFiles(list);
      setMessage(list.length ? 'These download links expire. Check again for new links.' : 'No downloads available for this album.');
    } catch {setMessage('Download access could not be checked. Try again.');}
    finally {setBusy(false);}
  }
  return <div>
    <button type="button" disabled={busy} onClick={()=>void check()}>{busy?'Checking access…':'Check download access'}</button>
    <p role="status">{message}</p>
    {files.map((f,i)=><p key={i}><a download rel="noreferrer" href={f.url}>↓ {f.title}</a></p>)}
  </div>;
}
