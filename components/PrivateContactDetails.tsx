'use client';
import {useEffect,useState,type FormEvent} from 'react';

export default function PrivateContactDetails(){
  const [phone,setPhone]=useState(''),[ready,setReady]=useState(false),[busy,setBusy]=useState(false);
  const [note,setNote]=useState(''),[error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/account/contact',{signal:controller.signal,cache:'no-store'}).then(async response=>{
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'Contact details unavailable.');
      if(!controller.signal.aborted){setPhone(data.phone||'');setReady(true);}
    }).catch(()=>{if(!controller.signal.aborted)setError('Private contact details are unavailable. Your account remains signed in.');});
    return()=>controller.abort();
  },[]);
  async function save(method:'PUT'|'DELETE',event?:FormEvent<HTMLFormElement>){
    event?.preventDefault();if(busy||!ready)return;
    setBusy(true);setError('');setNote('');
    try{
      const response=await fetch('/api/account/contact',{method,headers:{'Content-Type':'application/json'},body:method==='PUT'?JSON.stringify({phone}):undefined});
      const data=await response.json();
      if(!response.ok)throw Error(data.error||'Could not save your change.');
      setPhone(data.phone||'');setNote(method==='DELETE'?'Number removed.':'Private contact number saved.');
    }catch(cause){setError(cause instanceof Error?cause.message:'Could not save your change.');}
    finally{setBusy(false);}
  }
  return <form onSubmit={event=>void save('PUT',event)} className="space-y-3 rounded-xl border border-white/10 p-4">
    <h2 className="text-sm font-semibold">Private contact number</h2>
    <label className="block text-xs text-neutral-400">Phone number (optional, with calling code)
      <input type="tel" autoComplete="tel" placeholder="+254…" maxLength={40} disabled={!ready||busy} value={phone} onChange={event=>setPhone(event.target.value)} className="mt-2 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-3 text-sm text-white"/>
    </label>
    <p className="text-xs text-neutral-400">Only your account can access this unverified contact detail through the app. It is not your sign-in method.</p>
    {error&&<p role="alert" className="text-xs text-red-300">{error}</p>}
    {note&&<p role="status" className="text-xs text-emerald-300">{note}</p>}
    <div className="flex flex-wrap gap-2">
      <button disabled={!ready||busy||!phone.trim()} className="rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold disabled:opacity-40">Save phone</button>
      <button type="button" disabled={!ready||busy} onClick={()=>void save('DELETE')} className="rounded-lg border border-white/15 px-4 py-2 text-sm disabled:opacity-40">Remove number</button>
    </div>
  </form>;
}
