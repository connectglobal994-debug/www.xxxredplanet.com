// app/tv/page.tsx
//
// Enterprise-Grade Red Planet RedPlanet.tv Quantum Visualizer & Broadcast Network
// Red Planet portal TV player and editorial feed.
// Uses published TV channels/articles and the same approved Music catalogue as /music.
// Community chat remains visibly disabled until its own authenticated moderation backend exists.

'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import type { Track } from '@/lib/tracks';
import MusicAssistant from '@/components/MusicAssistant';
import { usePlayer } from '@/context/PlayerContext';
import RNNBroadcastHeader from '@/components/tv/RNNBroadcastHeader';
import TVVideoPlayer from '@/components/tv/TVVideoPlayer';
import SpaceWire from '@/components/tv/SpaceWire';
import {scheduleState} from '@/lib/tvPlaybackPolicy';

interface BroadcastProgram {
  id: string;
  title: string;
  description: string | null;
  programType: string;
  publishedAt: string | null;
  scheduledAt: string | null;
  mediaUrl: string | null;
  posterUrl: string | null;
}

interface BroadcastChannel {
  id: string;
  title: string;
  subtitle: string;
  description: string | null;
  category: string;
  channelType: 'on_demand' | 'scheduled' | 'live';
  videoUrl: string | null;
  posterUrl: string | null;
  currentProgram: BroadcastProgram | null;
  programs: BroadcastProgram[];
  mediaCheckedAt?: number;
}

interface TVArticle {
  id: string;
  title: string;
  slug: string;
  category: string;
  summary: string;
  source: string | null;
  sourceUrl: string | null;
  publishedAt: string | null;
}

const DEFAULT_CHANNEL: BroadcastChannel = {
  id: 'no-channel',
  title: 'No published channel available',
  subtitle: 'A producer must publish a channel to start broadcasting.',
  description: null,
  category: 'general',
  channelType: 'on_demand',
  videoUrl: null,
  posterUrl: null,
  currentProgram: null,
  programs: [],
};

export default function RedPlanetTVPage() {
  const { playTrack, setPlaylist } = usePlayer();
  const [tracks, setTracks] = useState<Track[]>([]);
  const [musicState, setMusicState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [mounted, setMounted] = useState(false);
  
  const [channels, setChannels] = useState<BroadcastChannel[]>([]);
  const [articles, setArticles] = useState<TVArticle[]>([]);
  const [tvStatus, setTVStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [activeChannel, setActiveChannel] = useState<BroadcastChannel>(DEFAULT_CHANNEL);
  const [playback,setPlayback]=useState<'waiting'|'playing'|'paused'|'error'>('waiting');
  const [showLyricsModal, setShowLyricsModal] = useState(false);
  const [channelQuery,setChannelQuery]=useState("");
  const [checkedAt,setCheckedAt]=useState(0);
  const [refreshing,setRefreshing]=useState(false);
  const refreshRequest=useRef<AbortController|null>(null);
  const filteredChannels=channels.filter(c=>(c.title+" "+c.category+" "+(c.currentProgram?.title||"")).toLowerCase().includes(channelQuery.trim().toLowerCase()));
  const scheduledPrograms = channels
    .flatMap((channel) => channel.programs.map((program) => ({ ...program, channelTitle: channel.title })))
    .filter((program) => Boolean(program.scheduledAt)&&Number.isFinite(Date.parse(program.scheduledAt??'')))
    .sort((a, b) => new Date(a.scheduledAt ?? 0).getTime() - new Date(b.scheduledAt ?? 0).getTime());

  const refreshTV=useCallback(async()=>{
    if(refreshRequest.current)return;
    const controller=new AbortController();refreshRequest.current=controller;setRefreshing(true);
    try{
      const res=await fetch('/api/tv',{cache:'no-store',signal:controller.signal});
      const data=await res.json();
      if(!res.ok||!Array.isArray(data.channels))throw Error('TV catalogue unavailable');
      if(controller.signal.aborted)return;
      const now=Date.now(),published=data.channels as BroadcastChannel[];
      setChannels(published);setArticles(Array.isArray(data.articles)?data.articles:[]);setCheckedAt(now);setTVStatus('ready');
      setActiveChannel(previous=>{
        const next=published.find(c=>c.id===previous.id)??published[0]??DEFAULT_CHANNEL;
        // Repeated signatures must not restart a currently playing recording every minute.
        if(next.videoUrl&&previous.videoUrl&&previous.id===next.id&&next.channelType!=='live'&&previous.currentProgram?.id===next.currentProgram?.id&&previous.mediaCheckedAt&&now-previous.mediaCheckedAt<45*60_000){
          return {...next,videoUrl:previous.videoUrl,mediaCheckedAt:previous.mediaCheckedAt};
        }
        return {...next,mediaCheckedAt:now};
      });
    }catch{
      if(!controller.signal.aborted){setTVStatus('unavailable');setChannels([]);setArticles([]);setActiveChannel(DEFAULT_CHANNEL);}
    }finally{if(refreshRequest.current===controller){refreshRequest.current=null;if(!controller.signal.aborted)setRefreshing(false);}}
  },[]);
  useEffect(()=>{void refreshTV();const timer=setInterval(()=>{if(!document.hidden)void refreshTV();},60_000);return()=>{clearInterval(timer);refreshRequest.current?.abort();refreshRequest.current=null;};},[refreshTV]);
  useEffect(() => {
    setMounted(true);
    fetch('/api/tracks', { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Published music catalogue unavailable.');
        const publishedTracks = Array.isArray(data.tracks) ? data.tracks as Track[] : [];
        setTracks(publishedTracks);
        setPlaylist(publishedTracks);
        setMusicState('ready');
      })
      .catch(() => {
        setTracks([]);
        setPlaylist([]);
        setMusicState('unavailable');
      });

  }, [setPlaylist]);

  if (!mounted) {
    return <main className="flex-1 bg-deepSpace min-h-screen" />;
  }

  return (
    <main className="flex-1 flex flex-col min-h-screen bg-deepSpace text-text-primary pb-32 font-mono">
      
      <RNNBroadcastHeader />
      <div className="mx-auto w-full max-w-7xl px-6 pt-3 text-right"><button type="button" onClick={()=>void refreshTV()} disabled={refreshing} className="mr-4 text-xs text-neutral-400 hover:text-white disabled:opacity-40">{refreshing?'Refreshing…':'Refresh catalogue'}</button><Link href="/admin/tv" className="text-xs text-neutral-400 hover:text-white">Producer studio</Link></div>

      <div className="flex-1 flex flex-col max-w-7xl mx-auto w-full px-6 py-6 space-y-6">

        {/* Main Video Theater & Chat Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          {/* Left / Main Screen: Video Stream & Telemetry */}
          <div className="lg:col-span-2 space-y-4">
            <div className="relative aspect-video rounded-3xl overflow-hidden bg-black border border-white/20 shadow-2xl group flex items-center justify-center">
              {activeChannel.videoUrl ? (
                <TVVideoPlayer key={activeChannel.videoUrl} source={activeChannel.videoUrl} poster={activeChannel.posterUrl??undefined} live={activeChannel.channelType==='live'} onStatus={setPlayback}/>
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-obsidian via-deepSpace to-marsRed/20 flex flex-col items-center justify-center space-y-3">
                  <span className="text-4xl">🛰️</span>
                  <span className="text-xs uppercase tracking-widest text-neutral-400">Waiting for an approved video stream...</span>
                </div>
              )}

              {/* HUD Telemetry Overlay */}
              <div className="absolute top-4 left-4 right-4 flex justify-between items-center pointer-events-none">
                <div className="px-3 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/20 text-[10px] text-neonCyan flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${playback==='playing' ? 'bg-emerald-400 animate-pulse' : 'bg-neutral-500'}`} />
                  {!activeChannel.videoUrl?'OFF AIR':activeChannel.channelType==='live'?'LIVE SOURCE':activeChannel.channelType==='scheduled'?'SCHEDULED RECORDING':'ON DEMAND'}
                </div>
                <div className="px-3 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/20 text-[10px] text-white">
                  {activeChannel.category.toUpperCase()}
                </div>
              </div>

            </div>
            {playback==='error' && activeChannel.videoUrl && <p role="alert" className="text-xs text-amber-200">Playback failed. Refresh the catalogue and try again. Your browser or the source may not support playback.</p>}
              {/* Current programme status */}
              <div className="flex w-full justify-between items-center bg-black/60 backdrop-blur-md p-3 rounded-2xl border border-white/10 opacity-90">
                <div>
                  <div className="text-xs font-bold text-white uppercase font-sans">{activeChannel.title}</div>
                  <div className="text-[10px] text-neutral-400">{activeChannel.subtitle}</div>
                </div>
                <div className="px-3 py-1.5 rounded-xl text-[10px] uppercase font-bold border border-white/15 text-neutral-300">
                  {!activeChannel.videoUrl?'No media source':playback==='playing'?'Playing':playback==='error'?'Playback unavailable':playback==='paused'?'Paused':'Ready to play'}
                </div>
              </div>

            {/* Channel Selector Tray */}
            <div className="flex flex-wrap items-center gap-3"><h2 className="font-semibold">Browse channels</h2><input aria-label="Search TV channels" value={channelQuery} onChange={e=>setChannelQuery(e.target.value)} placeholder="Search channel or programme" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm"/></div>
            <div id="channels" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {channels.length === 0 ? (
                <div className="sm:col-span-2 lg:col-span-4 rounded-2xl border border-dashed border-white/15 p-6 text-center text-xs text-neutral-400">
                  {tvStatus === 'loading'
                    ? 'Connecting to the Red Planet TV catalogue…'
                    : tvStatus === 'unavailable'
                      ? 'TV catalogue unavailable. The server connection needs attention.'
                      : 'No published TV channels yet. A TV producer must publish a channel and programme.'}
                </div>
              ) : filteredChannels.length===0 ? <p className="col-span-full text-sm text-neutral-400">No matching channels.</p> : filteredChannels.map((channel) => {
                const isActive = activeChannel.id === channel.id;
                return (
                  <button
                    key={channel.id}
                    type="button"
                    onClick={() => {setActiveChannel({...channel,mediaCheckedAt:checkedAt});setPlayback('waiting');}}
                    className={`p-4 rounded-2xl border transition-all text-left flex flex-col justify-between gap-2 ${
                      isActive
                        ? 'bg-marsRed/20 border-marsRed shadow-mars text-white'
                        : 'glass-panel bg-obsidian/80 border-white/10 hover:border-white/30 text-neutral-400'
                    }`}
                  >
                    <div className="flex justify-between items-center text-[10px] uppercase">
                      <span className="text-neonCyan font-bold">{channel.channelType.replace('_', ' ').toUpperCase()}</span>
                      <span className="text-[9px] text-emerald-400 font-bold">{channel.category}</span>
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white uppercase truncate font-sans">{channel.title}</div>
                      <div className="text-[10px] text-neutral-300 truncate mt-0.5">{channel.currentProgram?.title ?? 'No published programme'}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <aside className="rounded-3xl border border-white/10 bg-[#10131c] p-5 space-y-5">
            <div><h2 className="text-xl font-semibold">Now showing</h2><p className="mt-2 text-sm text-neutral-300">{activeChannel.currentProgram?.title||'No published programme selected'}</p><p className="mt-2 text-sm text-neutral-400">{activeChannel.currentProgram?.description||activeChannel.description||'Explore the published channel catalogue.'}</p></div>
            <div className="border-t border-white/10 pt-4"><h3 className="text-sm font-semibold">Explore RNN</h3><nav className="mt-3 space-y-2 text-sm"><a href="#channels" className="block rounded-xl border border-white/10 p-3 hover:border-neonCyan">Browse channels →</a><a href="#schedule" className="block rounded-xl border border-white/10 p-3 hover:border-neonCyan">Broadcast schedule →</a><Link href="/news" className="block rounded-xl border border-white/10 p-3 hover:border-neonCyan">Newsroom →</Link><Link href="/ai#math" className="block rounded-xl border border-white/10 p-3 hover:border-neonCyan">Study & math assistant →</Link><a href="#music-assistant" className="block rounded-xl border border-white/10 p-3 hover:border-neonCyan">Listen and draft a host intro →</a></nav></div>
            <p className="text-xs text-neutral-500">Community chat requires a moderated messaging service and is not enabled.</p>
          </aside>

        </div>

        <MusicAssistant location="tv" tracks={tracks} catalogueState={musicState} />

        <section id="schedule" className="space-y-4 pt-6 border-t border-white/10">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-black uppercase tracking-wider text-white font-sans">Broadcast Schedule</h3>
            <span className="text-[10px] uppercase text-neutral-500">Published programmes · Nairobi time</span>
          </div>
          {scheduledPrograms.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {scheduledPrograms.map((program) => (
                <article key={program.id} className="glass-panel rounded-2xl border border-white/10 p-4">
                  <div className="flex justify-between gap-2 text-[10px] uppercase tracking-wide text-neonCyan"><span>{program.channelTitle}</span><span className="text-neutral-400">{scheduleState(program.scheduledAt,checkedAt)==='upcoming'?'Upcoming':'Scheduled start passed'}</span></div>
                  <h4 className="mt-2 text-sm font-bold text-white">{program.title}</h4>
                  {program.description ? <p className="mt-2 text-xs leading-relaxed text-neutral-400">{program.description}</p> : null}
                  <time className="mt-3 block text-[10px] text-[#d7b885]" dateTime={program.scheduledAt ?? undefined}>
                    {program.scheduledAt ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Nairobi' }).format(new Date(program.scheduledAt)) + ' EAT' : null}
                  </time>
                </article>
              ))}
            </div>
          ) : (
            <p className="text-xs text-neutral-400">No programmes have been scheduled for publication yet. Producers can schedule an approved recording in the TV studio.</p>
          )}
        </section>

        <SpaceWire />
        <section className="space-y-4 border-t border-white/10 pt-6">
          <div><h2 className="text-xl font-bold">RNN editorial talent</h2><p className="mt-2 text-sm text-neutral-400">Fictional presenter concepts from the Red Planet universe. No presenter is currently confirmed on air here.</p></div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[{name:'Veluna',role:'Lead AI anchor'},{name:'Serexa',role:'Lead AI analyst'},{name:'Lyra Solari',role:'Atmosphere & launches'},{name:'Drexil',role:'Sports desk'},{name:'Elias Vorn',role:'AI systems engineering'},{name:'Callum Hayes',role:'RNN staff'}].map(talent=><article key={talent.name} className="rounded-2xl border border-red-500/25 bg-gradient-to-br from-[#241018] to-[#111722] p-5"><h3 className="text-lg font-semibold text-white">{talent.name}</h3><p className="mt-1 text-xs text-red-200">{talent.role}</p></article>)}</div>
          <Link href="/tv/newsroom" className="inline-block rounded-xl border border-white/15 px-4 py-2 text-sm hover:border-neonCyan">Explore newsroom</Link>
        </section>
        <section id="news" className="space-y-4 pt-6 border-t border-white/10">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-black uppercase tracking-wider text-white font-sans">Latest TV Stories</h3>
            <span className="text-[10px] uppercase text-neutral-500">Published editorial</span>
          </div>
          {articles.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {articles.map((article) => (
                <article key={article.id} className="glass-panel rounded-2xl border border-white/10 p-4">
                  <div className="text-[10px] uppercase tracking-wide text-neonCyan">{article.category.replace('_', ' ')}</div>
                  <h4 className="mt-2 text-sm font-bold text-white">{article.title}</h4>
                  <p className="mt-2 text-xs leading-relaxed text-neutral-400">{article.summary}</p>
                  {article.source ? <p className="mt-3 text-[10px] text-neutral-500">Source: {article.source}</p> : null}
                </article>
              ))}
            </div>
          ) : (
            <p className="text-xs text-neutral-400">
              {tvStatus === 'unavailable' ? 'Editorial feed is unavailable.' : 'No published TV stories yet.'}
            </p>
          )}
        </section>

        {/* Published music catalogue */}
        <div className="space-y-4 pt-6 border-t border-white/10">
          <div className="flex justify-between items-center">
            <h3 className="text-lg font-black uppercase tracking-wider text-white font-sans">Published music</h3>
            <Link href="/music" className="text-xs text-marsRed hover:underline font-bold">Browse all music →</Link>
          </div>

          {tracks.length === 0 ? (
            <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-sm text-neutral-400">
              {musicState === 'loading' ? 'Loading music…' : musicState === 'unavailable' ? 'Music catalogue unavailable.' : 'No published Red Planet releases are available yet.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {tracks.map((track, i) => (
              <button type="button" aria-label={'Play ' + track.title}
                key={track.id}
                onClick={() => {
                  setPlaylist(tracks);
                  playTrack(track);
                }}
                className="glass-panel min-w-0 p-4 text-left rounded-2xl border border-white/10 hover:border-marsRed/50 transition-all cursor-pointer group"
              >
                <div className="h-36 rounded-xl bg-gradient-to-br from-marsRed/30 to-neonCyan/20 mb-3 flex items-center justify-center font-bold text-xl text-white overflow-hidden relative group-hover:scale-[1.02] transition-transform border border-white/10">
                  {track.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={track.coverUrl} alt={track.title} className="h-full w-full object-cover" />
                  ) : (
                    <span>#{i + 1}</span>
                  )}
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <span className="px-3 py-1.5 rounded-xl bg-marsRed text-white text-xs uppercase font-bold shadow-mars">▶ Play Stream</span>
                  </div>
                </div>
                <div className="font-bold text-sm text-white uppercase truncate font-sans">{track.title}</div>
                <div className="text-xs text-neutral-400 truncate mt-0.5">{track.artist ?? 'Independent Artist'} · {track.album ?? 'Single'}</div>
              </button>
            ))}
            </div>
          )}
        </div>

        <section id="about" className="space-y-3 border-t border-white/10 pt-6 pb-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.28em] text-marsRed">About the network</p>
          <h3 className="text-xl font-black uppercase tracking-wide text-white font-sans">Red Planet News Network</h3>
          <p className="text-xs text-neutral-300">Mars colony storytelling is fictional entertainment. Space and Earth observations come from attributed public science sources; a video is not a spacecraft transmission.</p>
          <p className="max-w-3xl text-xs leading-relaxed text-neutral-400">
            RNN is Red Planet's broadcast and editorial identity. This portal displays only channels, programmes and stories published through the authorised TV catalogue. Programme times, stories and media are supplied by the newsroom and TV publishing workflow rather than sample feeds.
          </p>
          <a href="https://redplanet.tv" target="_blank" rel="noopener noreferrer" className="inline-flex text-xs font-bold text-[#ff9292] hover:text-white">Visit the RNN transmission site ↗</a>
        </section>

      </div>

      {/* Lyrics / Master Telemetry Modal */}
      {showLyricsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
          <div className="glass-panel max-w-2xl w-full p-8 rounded-3xl border border-white/20 space-y-6 relative bg-obsidian shadow-2xl">
            <button
              type="button"
              onClick={() => setShowLyricsModal(false)}
              className="absolute top-6 right-6 h-8 w-8 rounded-full bg-white/10 flex items-center justify-center text-white hover:bg-marsRed transition-colors text-xs font-bold"
            >
              ✕
            </button>
            <div className="space-y-2">
              <span className="text-xs text-marsRed font-bold uppercase">RED PLANET SYNDICATE // MASTER LYRICS ARCHIVE</span>
              <h2 className="text-2xl font-black text-white uppercase font-sans">The Vision &amp; Soundscape Thesis</h2>
            </div>
            <div className="space-y-4 text-xs text-neutral-300 leading-relaxed max-h-96 overflow-y-auto pr-2 font-mono">
              <p>
                <strong>EVERYTHING:</strong> Brazilian funk-influenced, hypnotic hook, built to lock the body before the mind catches up. Engineered by Win under JustSis LLC.
              </p>
              <p>
                <strong>AM I REAL:</strong> The emotional centerpiece of the project — quieter, more exposed than the rest of the catalog. Cinematic ambient spatial frequencies.
              </p>
              <p>
                <strong>SPEED VS. STILLNESS:</strong> Fast then frozen, on purpose — tempo used as a storytelling device rather than a constant. Industrial synthwave master.
              </p>
              <p>
                <strong>MARS COLONIZATION ANTHEM (SOL 08):</strong> A cinematic, orchestral-leaning track built around the Red Planet migration theme running through the catalog.
              </p>
            </div>
            <div className="pt-4 border-t border-white/10 flex justify-end">
              <button
                type="button"
                onClick={() => setShowLyricsModal(false)}
                className="px-6 py-2.5 rounded-xl bg-marsRed text-white text-xs uppercase font-bold shadow-mars hover:bg-marsRed/80 transition-all"
              >
                Close Archive
              </button>
            </div>
          </div>
        </div>
      )}

    </main>
  );
}
