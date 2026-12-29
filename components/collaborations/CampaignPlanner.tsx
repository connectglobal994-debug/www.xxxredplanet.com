'use client';

import Link from 'next/link';
import {useEffect,useState} from 'react';

type Channel={id:string;status:string;connected_at:string|null;platform:string;account_label:string};
type Profile={
  id:string;display_name:string;inquiry_type:string;
  draft:{id:string;caption:string;revision:number}|null;
};
const endpoint='/api/collaborations/promotion';
const control='rounded-xl border border-white/20 bg-neutral-950 px-3 py-3 text-sm text-white focus:border-neonCyan';
const button='rounded-xl border border-white/20 px-4 py-2 text-sm disabled:opacity-40';

export default function CampaignPlanner({accounts,onQueue}:{accounts:Channel[];onQueue:()=>Promise<void>}){
  const [page,setPage]=useState(0);
  const [allowed,setAllowed]=useState(false);
  const [version,reload]=useState(0);
  const [profiles,setProfiles]=useState<Profile[]>([]);
  const [more,setMore]=useState(false);
  const [profileId,selectProfile]=useState('');
  const [caption,setCaption]=useState('');
  const [channel,setChannel]=useState('');
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const selected=profiles.find(person=>person.id===profileId);
  const channels=accounts.filter(item=>item.status==='connected'&&item.connected_at);
  const changed=caption!==(selected?.draft?.caption??'');
  const canQueue=!!selected?.draft&&!changed&&channels.some(item=>item.id===channel);
  useEffect(()=>{
    const controller=new AbortController();
    async function load(){
      try{
        const r=await fetch(endpoint+'?page='+page,{cache:'no-store',signal:controller.signal});
        if(r.status===403||r.status===401){setAllowed(false);setProfiles([]);setCaption('');return;}
        if(!r.ok)throw Error();
        const data=await r.json();
        if(controller.signal.aborted)return;
        setProfiles(data.profiles);setMore(data.hasMore);setAllowed(true);setError('');
      }catch{if(!controller.signal.aborted){setProfiles([]);setError('Campaigns could not be refreshed.');}}
    }
    void load();
    return()=>controller.abort();
  },[page,version]);

  function select(id:string){
    if(changed&&!window.confirm('Discard your unsaved caption edits?'))return false;
    selectProfile(id);setCaption(profiles.find(p=>p.id===id)?.draft?.caption??'');
    setChannel('');setNotice('');setError('');
    return true;
  }
  function show(n:number){
    if(!select(''))return;
    setProfiles([]);setMore(false);setPage(n);reload(v=>v+1);
  }
  async function act(action:'save'|'discard'|'queue'){
    if(!selected||busy||(action==='queue'&&!canQueue))return;
    if(action==='discard'&&!window.confirm('Discard the saved campaign draft?'))return;
    setBusy(true);setError('');setNotice('');
    try{
      const payload={id:selected.draft?.id??crypto.randomUUID(),revision:selected.draft?.revision??0,
        inquiryId:selected.id,action,...(action==='save'?{caption}:action==='queue'?{channelId:channel}:{})};
      const r=await fetch(endpoint,{method:'POST',cache:'no-store',signal:AbortSignal.timeout(20000),
        headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const data=await r.json();
      if(r.status===403){setAllowed(false);setProfiles([]);setCaption('');return;}
      if(!r.ok){
        if(r.status===409){selectProfile('');setChannel('');setCaption('');setProfiles([]);}
        setError(data.error||'Check your draft before retrying.');return;
      }
      const draft=action==='save'?{id:data.id,caption:caption.trim(),revision:data.revision}:null;
      setProfiles(rows=>rows.map(row=>row.id===selected.id?{...row,draft}:row));
      setCaption(draft?.caption??'');setChannel('');
      setNotice(action==='save'?'Private draft saved.':action==='discard'?'Draft removed.':'Sent for staff approval. Nothing was published.');
      if(action==='queue')await onQueue().catch(()=>setError('Refresh the page to see the updated approval queue.'));
    }catch{setError('Could not confirm this change. Refresh before retrying.');}
    finally{setBusy(false);}
  }
  if(!allowed)return null;
  return <section id="campaigns" className="mt-8 scroll-mt-24 space-y-4 rounded-2xl border border-rose-400/25 bg-gradient-to-br from-rose-950/35 to-black p-5 sm:p-7">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-xs font-semibold uppercase tracking-widest text-rose-300">Staff workspace</p>
        <h2 className="mt-2 text-xl font-bold">Collaborator campaigns</h2></div>
      <Link href="/collaborations" className="text-sm text-neonCyan underline">Collaborator directory ↗</Link>
    </header>
    <p className="max-w-3xl text-sm leading-6 text-neutral-300">Only listed collaborators who agreed to marketing appear here. Save one private draft per person. Removing permission cancels pending promotions.</p>
    <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1 text-xs text-neutral-300">Collaborator
        <select value={profileId} disabled={busy||!profiles.length} onChange={e=>select(e.target.value)} className={control+' mt-2 block w-full'}>
          <option value="">{profiles.length?'Choose a collaborator':'No eligible profiles on this page'}</option>
          {profiles.map(p=><option key={p.id} value={p.id}>{p.display_name} · {p.inquiry_type}{p.draft?' · Draft':''}</option>)}
        </select>
      </label>
      {page>0&&<button className={button} disabled={busy} onClick={()=>show(page-1)}>Previous</button>}
      {more&&<button className={button} disabled={busy} onClick={()=>show(page+1)}>Next</button>}
      <button className={button} disabled={busy} onClick={()=>show(page)}>Refresh</button>
    </div>
    {selected&&<fieldset disabled={busy} className="grid min-w-0 gap-4">
      <Link className="w-fit text-sm text-neonCyan underline" href={'/collaborations?profile='+selected.id+'#directory'} target="_blank" rel="noopener">Open public profile ↗</Link>
      <label className="text-xs text-neutral-300">Campaign caption
        <textarea className={control+' mt-2 w-full'} value={caption} maxLength={5000} rows={4} onChange={e=>setCaption(e.target.value)} placeholder="Write a caption for the agreed promotion. Keep private contact details out."/>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button className={button+' bg-marsRed font-semibold'} disabled={!changed||!caption.trim()} onClick={()=>void act('save')}>Save private draft</button>
        {selected.draft&&<button className={button} onClick={()=>void act('discard')}>Discard draft</button>}
        <span className="text-xs text-neutral-400">{caption.length} / 5,000</span>
      </div>
      {channels.length?<div className="flex flex-wrap items-end gap-3 border-t border-white/10 pt-4">
        <label className="min-w-0 flex-1 text-xs text-neutral-300">Destination
          <select className={control+' mt-2 block w-full'} value={channel} onChange={e=>setChannel(e.target.value)}>
            <option value="">Choose a connected account</option>
            {channels.map(c=><option key={c.id} value={c.id}>{c.platform} · {c.account_label}</option>)}
          </select>
        </label>
        <button className={button} disabled={!canQueue} onClick={()=>void act('queue')}>Submit saved draft for approval</button>
      </div>:<p className="text-sm text-amber-200">Connect a verified social channel on this site to request approval. Drafting is available now.</p>}
    </fieldset>}
    <p className="text-sm text-emerald-300" role="status">{notice}</p>
    {error&&<p className="text-sm text-rose-300" role="alert">{error}</p>}
  </section>;
}
