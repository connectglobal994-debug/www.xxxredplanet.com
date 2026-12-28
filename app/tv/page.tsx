'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import type { Track } from '@/lib/tracks';
import MusicAssistant from '@/components/MusicAssistant';
import { usePlayer } from '@/context/PlayerContext';
import RNNBroadcastHeader, { MarsBroadcastCanvas } from '@/components/tv/RNNBroadcastHeader';
import TVGuide from '@/components/tv/TVGuide';
import { tvDate } from '@/lib/tvGuide';
import TVVideoPlayer from '@/components/tv/TVVideoPlayer';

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
  slug: string;
  testStream: boolean;
  description: string | null;
  category: string;
  channelType: 'on_demand' | 'scheduled' | 'live';
  videoUrl: string | null;
  posterUrl: string | null;
  currentProgram: BroadcastProgram | null;
  programs: BroadcastProgram[];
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

type LoadState = 'loading' | 'ready' | 'unavailable';
type Catalogue = { channels: BroadcastChannel[]; articles: TVArticle[]; unavailable: string[] };
const EMPTY: Catalogue = { channels: [], articles: [], unavailable: [] };
const statusText = {
  waiting: 'Loading video', ready: 'Ready to play', playing: 'Playing', paused: 'Paused',
  buffering: 'Buffering', ended: 'Ended', error: 'Playback failed',
};

export default function RedPlanetTVPage() {
  const { playSelection } = usePlayer();
  const [tracks, setTracks] = useState<Track[]>([]);
  const [musicState, setMusicState] = useState<LoadState>('loading');
  const [catalogue, setCatalogue] = useState<Catalogue>(EMPTY);
  const [tvStatus, setTVStatus] = useState<LoadState>('loading');
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedProgram, setSelectedProgram] = useState<string | null>(null);
  const [playback, setPlayback] = useState<keyof typeof statusText>('waiting');
  const [query, setQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  const { channels, articles, unavailable } = catalogue;
  const channel = channels.find(item => item.id === selected) ?? channels.find(item => item.videoUrl) ?? channels[0];
  const live = channel?.channelType === 'live';
  const episodes = live ? [] : (channel?.programs ?? []).filter(item => item.mediaUrl && item.programType !== 'live_event');
  const program = episodes.find(item => item.id === selectedProgram) ?? channel?.currentProgram;
  const source = live ? channel.videoUrl : program?.mediaUrl;
  const search = query.trim().toLowerCase();
  const filtered = channels.filter(item =>
    [item.title, item.category, ...item.programs.map(p => p.title)].some(text => text.toLowerCase().includes(search))
  );
  const scheduled = channels.flatMap(item => item.programs
    .filter(p => tvDate(p.scheduledAt))
    .map(p => ({ ...p, channelTitle: item.title })))
    .sort((a, b) => Date.parse(a.scheduledAt!) - Date.parse(b.scheduledAt!));

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    fetch('/api/tracks', { cache: 'no-store', signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data.tracks)) throw new Error();
        if (!controller.signal.aborted) {
          setTracks(data.tracks);
          setMusicState('ready');
        }
      })
      .catch(() => { if (!controller.signal.aborted) setMusicState('unavailable'); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]);
    fetch('/api/tv', { cache: 'no-store', signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (data.status !== 'ok' || !Array.isArray(data.channels) || !Array.isArray(data.articles)) throw new Error();
        if (controller.signal.aborted) return;
        setCatalogue({ channels: data.channels, articles: data.articles, unavailable: data.unavailable ?? [] });
        setTVStatus('ready');
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setCatalogue(EMPTY);
        setTVStatus('unavailable');
      });
    return () => controller.abort();
  }, [attempt]);

  function refresh() {
    setTVStatus('loading');
    setPlayback('waiting');
    setCatalogue(EMPTY);
    setAttempt(value => value + 1);
  }

  function selectChannel(id: string) {
    if (channel?.id !== id) {
      setPlayback('waiting');
      setSelected(id);
      setSelectedProgram(null);
    }
    document.getElementById('player')?.focus({ preventScroll: true });
    document.getElementById('player')?.scrollIntoView({ block: 'nearest' });
  }

  const offline = tvStatus === 'loading' ? 'Loading channels…'
    : tvStatus === 'unavailable' ? 'Channel catalogue unavailable'
    : !channel ? 'No channels published yet'
    : live ? 'Off air' : 'No video available';
  const newsIssue = unavailable.some(key => key === 'news' || key === 'tvNews');
  const mediaIssue = unavailable.some(key => key === 'media' || key === 'live');

  return (
    <main className="min-h-screen bg-deepSpace pb-32 font-sans text-white">
      <div className="mx-auto w-full max-w-7xl space-y-7 px-4 py-6 sm:px-7">
        <RNNBroadcastHeader />
        <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="min-w-0 space-y-5">
            <section id="player" tabIndex={-1} aria-label="TV player" className="scroll-mt-24 outline-offset-4">
              <div className="relative isolate flex aspect-video w-full items-center overflow-hidden rounded-2xl border border-white/10 bg-black">
                {channel && source ? (
                  <TVVideoPlayer key={program?.id ?? channel.id} source={source} poster={program?.posterUrl ?? undefined}
                    title={program?.title || channel.title} live={live} onStatus={setPlayback} />
                ) : (
                  <>
                    <MarsBroadcastCanvas />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/20" />
                    <div className="absolute inset-x-0 bottom-0 p-5 sm:p-8">
                      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#ffac92]">Red Planet TV</p>
                      <h2 className="mt-1 text-xl font-semibold sm:text-3xl" role="status">{offline}</h2>
                      {tvStatus === 'ready' && <p className="mt-2 text-xs text-neutral-300">Explore the proposed schedule or read the latest stories.</p>}
                    </div>
                  </>
                )}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div role="status" className="text-sm text-neutral-300">
                  {source && <span className="font-semibold text-[#ffac92]">
                    {channel?.testStream ? 'Test stream' : live ? 'Mux stream' : 'On demand'} · {statusText[playback]}
                  </span>}
                  {!source && (tvStatus === 'unavailable' ? 'Please retry the connection.' : 'RNN · Nairobi')}
                </div>
                <button type="button" onClick={refresh} disabled={tvStatus === 'loading'}
                  className="rounded-lg border border-white/20 px-3 py-2 text-xs hover:border-white disabled:opacity-50">
                  {playback === 'error' || tvStatus === 'unavailable' ? 'Try again' : 'Refresh catalogue'}
                </button>
              </div>
              {playback === 'error' && <p role="alert" className="mt-3 text-sm text-amber-200">The video could not play. Try again to request a fresh source, or select another channel.</p>}
              {mediaIssue && <p role="status" className="mt-3 text-sm text-amber-200">Some media sources could not be verified. Refresh the catalogue to retry.</p>}
              {channel && (
                <div className="mt-4">
                  <p className="text-xs text-neutral-400">{channel.title} · {channel.category}</p>
                  <h2 className="mt-1 text-xl font-semibold">{program?.title ?? 'No programme selected'}</h2>
                  <p className="mt-1 text-sm leading-6 text-neutral-300">{program?.description || channel.description}</p>
                  {episodes.length > 1 && (
                    <label className="mt-4 block text-xs text-neutral-300">
                      More from {channel.title}
                      <select value={program?.id} className="mt-1 w-full rounded-lg border border-white/20 bg-[#101018] p-3 text-sm text-white"
                        onChange={event => {
                          setPlayback('waiting');
                          setSelectedProgram(event.target.value);
                        }}>
                        {episodes.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
                      </select>
                    </label>
                  )}
                </div>
              )}
            </section>

            <section id="channels" className="scroll-mt-24 border-t border-white/15 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Published channels</h2>
                {channels.length > 0 && <input aria-label="Search TV channels" type="search" value={query} onChange={event => setQuery(event.target.value)}
                  placeholder="Channel or programme" className="max-w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm" />}
              </div>
              {!channels.length && <p className="mt-3 text-sm text-neutral-400">
                {tvStatus === 'ready' ? 'Approved channels will appear here when a producer publishes them.' : offline}
              </p>}
              {channels.length > 0 && !filtered.length && <button className="mt-3 text-sm underline" type="button" onClick={() => setQuery('')}>No matches. Clear search</button>}
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {filtered.map(item => (
                  <button key={item.id} type="button" aria-pressed={item.id === channel?.id} onClick={() => selectChannel(item.id)}
                    className="rounded-xl border border-white/15 p-4 text-left hover:border-white/50 aria-pressed:border-[#ff704f] aria-pressed:bg-[#ef6030]/10">
                    <span className="block text-xs text-[#ffad94]">{!item.videoUrl ? 'Offline' : item.testStream ? 'Test stream' : item.channelType === 'live' ? 'Live stream' : 'Video available'}</span>
                    <strong className="mt-1 block">{item.title}</strong>
                    <span className="mt-1 block text-sm text-neutral-400">{item.currentProgram?.title ?? item.category}</span>
                  </button>
                ))}
              </div>
            </section>
          </div>
          <TVGuide channels={channels} onSelect={selectChannel} />
        </div>

        {scheduled.length > 0 && (
          <section className="border-t border-white/10 pt-6">
            <h2 className="text-xl font-semibold">Published programme times</h2>
            <ul className="mt-3 divide-y divide-white/10">
              {scheduled.map(item => (
                <li key={item.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                  <span>{item.title} · {item.channelTitle}</span>
                  <time dateTime={item.scheduledAt ?? undefined} className="text-neutral-300">{tvDate(item.scheduledAt)}</time>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section id="news" className="scroll-mt-24 space-y-4 border-t border-white/10 pt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">Latest stories</h2>
            <Link className="text-sm text-[#ffad94] hover:underline" href="/news">All news →</Link>
          </div>
          {(tvStatus === 'unavailable' || newsIssue) && <p role="status" className="text-sm text-amber-200">Some editorial feeds are unavailable.</p>}
          {!articles.length && !newsIssue && tvStatus !== 'unavailable' &&
            <p className="text-sm text-neutral-400">{tvStatus === 'loading' ? 'Loading stories…' : 'No stories published yet.'}</p>}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {articles.map(article => (
              <article key={article.id} className="flex flex-col rounded-xl border border-white/10 bg-white/[0.03] p-5">
                <p className="text-xs uppercase tracking-wide text-[#ffad94]">{article.category.replaceAll('_', ' ')}</p>
                <h3 className="mt-2 text-lg font-semibold leading-snug">{article.title}</h3>
                <p className="mb-4 mt-2 text-sm leading-6 text-neutral-300">{article.summary}</p>
                <div className="mt-auto text-xs text-neutral-400">
                  {tvDate(article.publishedAt) && <time className="mb-2 block" dateTime={article.publishedAt ?? undefined}>{tvDate(article.publishedAt)}</time>}
                  {article.sourceUrl ? <a href={article.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">{article.source || 'Original source'} ↗</a>
                    : article.source || 'Source not listed'}
                </div>
              </article>
            ))}
          </div>
        </section>

        <MusicAssistant location="tv" tracks={tracks} catalogueState={musicState} />
        <div className="space-y-4 pt-6 border-t border-white/10">
          <div className="flex justify-between items-center">
            <h3 className="text-lg font-black uppercase tracking-wider text-white font-sans">Music catalogue</h3>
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
                  playSelection(tracks, track);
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

        <section id="about" className="scroll-mt-24 space-y-3 border-t border-white/10 pt-6">
          <h2 className="text-xl font-semibold">Red Planet News Network</h2>
          <p className="max-w-3xl text-sm leading-6 text-neutral-400">
            RNN covers news, science, music and culture. The daily guide shows proposed airtimes. Published programmes and approved streams appear in the player.
          </p>
          <nav aria-label="RNN resources" className="flex flex-wrap gap-5 text-sm text-[#ffad94]">
            <Link href="/admin/tv">Producer studio →</Link>
            <Link href="/tv/newsroom">Staff newsroom →</Link>
            <Link href="/ai#math">Study assistant →</Link>
          </nav>
        </section>
      </div>
    </main>
  );
}
