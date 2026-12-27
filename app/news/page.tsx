'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import SpaceWire from '@/components/tv/SpaceWire';
import {httpsLink} from '@/lib/rnnWire';
type Article={id?:string;title:string;summary:string;url:string;source:string;publishedAt:string;category?:string};
export default function RedPlanetNewsPage(){
  const [articles,setArticles]=useState<Article[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[category,setCategory]=useState('all'),[query,setQuery]=useState('');
  const request=useRef<AbortController|null>(null);
  const refresh=useCallback(async()=>{
    if(request.current)return;
    const controller=new AbortController();request.current=controller;setLoading(true);setError('');
    try{const response=await fetch('/api/news',{cache:'no-store',signal:controller.signal});if(!response.ok)throw Error();const data=await response.json();if(!Array.isArray(data.articles))throw Error();if(!controller.signal.aborted)setArticles(data.articles);}
    catch{if(!controller.signal.aborted){setArticles([]);setError('Editorial catalogue is unavailable. Please retry.');}}
    finally{if(request.current===controller){request.current=null;if(!controller.signal.aborted)setLoading(false);}}
  },[]);
  useEffect(()=>{void refresh();const timer=setInterval(()=>{if(!document.hidden)void refresh();},300_000);return()=>{clearInterval(timer);request.current?.abort();request.current=null;};},[refresh]);
  const categories=[...new Set(articles.map(article=>article.category).filter((cat):cat is string=>typeof cat==='string'&&cat.length>0))];
  const visible=articles.filter(article=>(category==='all'||article.category===category)&&[article.title,article.summary,article.source].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <main className="min-h-screen bg-[#0c0b12] px-5 py-9 text-white pb-24"><div className="mx-auto max-w-7xl space-y-7">
    <header className="rounded-3xl border border-red-500/20 bg-[#161018] p-6 sm:p-9" style={{backgroundImage:'linear-gradient(90deg,rgba(12,8,15,.96),rgba(12,8,15,.68)),url(/red-planet-horizon.webp)',backgroundSize:'cover',backgroundPosition:'center'}}>
      <p className="text-xs font-semibold uppercase tracking-widest text-red-300">Red Planet News Network</p><h1 className="mt-2 text-3xl sm:text-5xl font-black">RNN Newsroom</h1><p className="mt-3 max-w-xl text-sm text-neutral-300">Approved editorial stories, verified public agency sources and original Red Planet programming.</p>
      <nav className="mt-5 flex flex-wrap gap-3"><Link href="/tv" className="rounded-lg bg-marsRed px-4 py-2 text-sm font-semibold">Watch Red Planet TV</Link><Link href="/tv/newsroom" className="rounded-lg border border-white/20 px-4 py-2 text-sm">Editorial desk</Link><a href="https://redplanet.tv" target="_blank" rel="noopener noreferrer" className="rounded-lg border border-white/20 px-4 py-2 text-sm">Original RNN site</a></nav>
    </header>
    <SpaceWire/>
    <section className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">Published stories</h2><button type="button" disabled={loading} onClick={()=>void refresh()} className="rounded-lg border border-white/20 px-4 py-2 text-xs disabled:opacity-40">{loading?'Refreshing…':'Refresh stories'}</button></div>
      <div className="flex flex-wrap gap-2"><input aria-label="Search news" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search stories" className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/30 p-3 text-sm"/><select aria-label="Story category" value={category} onChange={event=>setCategory(event.target.value)} className="rounded-lg border border-white/15 bg-[#161018] p-3 text-sm"><option value="all">All categories</option>{categories.map(cat=><option key={cat} value={cat}>{cat.replaceAll('_',' ')}</option>)}</select></div>
      {error?<p role="alert" className="text-sm text-amber-200">{error}</p>:loading&&articles.length===0?<p className="text-sm text-neutral-400">Loading editorial stories…</p>:visible.length===0?<p className="rounded-xl border border-white/10 p-5 text-sm text-neutral-400">{articles.length?'No stories match your search.':'No approved editorial stories have been published yet.'}</p>:<div className="grid gap-4 md:grid-cols-2">{visible.map((item,index)=>{const link=httpsLink(item.url);return <article key={item.id||item.url+'-'+index} className="rounded-2xl border border-white/10 bg-[#14121a] p-5 space-y-3"><p className="text-xs text-cyan-200">{item.source} · {item.category||'Editorial'}</p><h3 className="text-lg font-semibold">{item.title}</h3><p className="text-sm text-neutral-300">{item.summary}</p>{item.publishedAt&&Number.isFinite(Date.parse(item.publishedAt))&&<time dateTime={item.publishedAt} className="block text-xs text-neutral-400">{new Date(item.publishedAt).toLocaleDateString('en-KE',{timeZone:'Africa/Nairobi'})}</time>}{link&&<a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex text-sm text-cyan-200 underline">Read source</a>}</article>;})}</div>}
    </section>
  </div></main>;
}
