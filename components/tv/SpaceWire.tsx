'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {WIRE_CONFIG,type WireFeed} from '@/lib/rnnWire';
const sources=['noaa','nasa'] as const;
const format=(value:string)=>{const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString('en-KE',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'})+' EAT':'Unknown time';};
export default function SpaceWire(){
  const [feeds,setFeeds]=useState<WireFeed[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const request=useRef<AbortController|null>(null);
  const refresh=useCallback(async()=>{
    if(request.current)return;
    const controller=new AbortController();request.current=controller;
    setLoading(true);setError('');
    try{const res=await fetch('/api/news/wire',{signal:controller.signal});if(!res.ok)throw Error();const data=await res.json();if(!Array.isArray(data.feeds))throw Error();if(!controller.signal.aborted)setFeeds(data.feeds);}
    catch{if(!controller.signal.aborted){setFeeds([]);setError('Public data wire is temporarily unavailable. Open the official sources below.');}}
    finally{if(request.current===controller){request.current=null;if(!controller.signal.aborted)setLoading(false);}}
  },[]);
  useEffect(()=>{void refresh();const interval=setInterval(()=>{if(!document.hidden)void refresh();},300_000);return()=>{clearInterval(interval);request.current?.abort();request.current=null;};},[refresh]);
  return <section id="space-wire" className="rounded-3xl border border-red-500/20 bg-[#101019] p-5 sm:p-7 space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-bold text-white">Earth &amp; Space Intelligence</h2><p className="mt-2 text-xs text-neutral-400">Public agency data, not a direct satellite uplink or a TV stream. Refreshes approximately every five minutes while this page is open.</p></div><button disabled={loading} onClick={()=>void refresh()} type="button" className="rounded-lg border border-white/15 px-4 py-2 text-xs font-semibold hover:border-red-400 disabled:opacity-40">{loading?'Checking sources…':'Refresh wire'}</button></div>
    {error&&<p role="alert" className="text-sm text-amber-200">{error}</p>}
    <div className="grid gap-4 lg:grid-cols-2">{sources.map(source=>{
      const feed=feeds.find(item=>item.source===source);
      return <article key={source} className="rounded-2xl border border-white/10 bg-black/30 p-4 space-y-3">
        <div className="flex items-start justify-between gap-3"><h3 className="text-sm font-semibold">{WIRE_CONFIG[source].name}</h3><span className={'shrink-0 text-[11px] '+(feed?.status==='available'?'text-emerald-300':'text-neutral-400')}>{feed?.status==='available'?'Data available':feed?.status==='unavailable'||error?'Unavailable':'Checking'}</span></div>
        {feed?.checkedAt&&<p className="text-[11px] text-neutral-500">Snapshot checked: {format(feed.checkedAt)}</p>}
        {feed?.items.length?feed.items.map(item=><div key={item.id} className="border-t border-white/10 pt-3"><h4 className="text-sm font-semibold text-white">{item.title}</h4><p className="mt-1 text-xs text-neutral-400">{format(item.issuedAt)} · {item.detail}</p><a href={item.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex text-xs text-cyan-200 underline">Official record</a></div>):<p className="text-xs text-neutral-400">{feed?.status==='available'?'No recent matched records in this snapshot.':loading?'Loading public data…':'No verified data returned.'}</p>}
        <a href={WIRE_CONFIG[source].reference} target="_blank" rel="noopener noreferrer" className="inline-flex text-xs text-cyan-200 underline">Open source agency</a>
      </article>;
    })}</div>
    <div className="grid gap-3 sm:grid-cols-2">
      <a href="https://science.nasa.gov/mars/mars-relay-network/" target="_blank" rel="noopener noreferrer" className="rounded-xl border border-white/10 p-4 hover:border-red-400"><h3 className="text-sm font-semibold">Mars Relay Network</h3><p className="mt-1 text-xs text-neutral-400">NASA mission information and relay visualization.</p></a>
      <a href="https://www.nasa.gov/communicating-with-missions/dsn/" target="_blank" rel="noopener noreferrer" className="rounded-xl border border-white/10 p-4 hover:border-red-400"><h3 className="text-sm font-semibold">Deep Space Network</h3><p className="mt-1 text-xs text-neutral-400">Official spacecraft communications information and DSN Now.</p></a>
      <a href="https://astrobiology.nasa.gov/" target="_blank" rel="noopener noreferrer" className="rounded-xl border border-white/10 p-4 hover:border-red-400 sm:col-span-2"><h3 className="text-sm font-semibold">Search for life beyond Earth</h3><p className="mt-1 text-xs text-neutral-400">Science research; no confirmed extraterrestrial communication or direct alien satellite connection.</p></a>
    </div>
  </section>;
}
