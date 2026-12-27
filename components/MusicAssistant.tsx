'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePlayer } from '@/context/PlayerContext';
import { listeningSet, musicDesks, musicRequest, playableCatalogue, starterDraft, trackLabel, type MusicLocation } from '@/lib/musicAssistant';
import type { Track } from '@/lib/tracks';

type Props = {
  location: MusicLocation;
  tracks?: Track[];
  catalogueState?: 'loading' | 'ready' | 'unavailable';
};

const field = 'w-full min-w-0 rounded-xl border border-white/15 bg-[#101520] p-3 text-sm text-white focus:border-cyan-300';
const link = 'text-cyan-200 underline-offset-4 hover:underline';

function PlaySet({ selection }: { selection: Track[] }) {
  const player = usePlayer();
  const first = selection[0];
  if (!first) return null;
  const active = player.currentTrack && player.queue.length === selection.length &&
    selection.every((track, i) => track.audioUrl === player.queue[i]?.audioUrl && track.id === player.queue[i]?.id);
  const playing = active && player.isPlaying;
  return <button type="button" onClick={() => active ? player.togglePlay() : player.playSelection(selection, first)}
    className="inline-flex min-h-11 items-center gap-2 rounded-full bg-cyan-200 px-5 text-sm font-semibold text-slate-950 hover:bg-cyan-100">
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 fill-current">
      <path d={playing ? 'M3 2h4v12H3zm6 0h4v12H9z' : 'M3 1v14l11-7z'} />
    </svg>
    {playing ? 'Pause' : active ? 'Resume' : selection.length > 1 ? 'Play set' : 'Play track'}
  </button>;
}

type Access = 'loading' | 'guest' | 'paused' | 'ready';

function DraftDesk({ location, selection, access, onGuest, busy, setBusy }: {
  location: MusicLocation;
  selection: Track[];
  access: Access;
  onGuest: () => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
}) {
  const [intro, setIntro] = useState(true);
  const [brief, setBrief] = useState('');
  const [consent, setConsent] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');

  async function generate() {
    if (busy || access !== 'ready' || !consent) return;
    const request = musicRequest(location, intro, selection, brief, consent);
    setConsent(false);
    if (!request) {
      setError('Check the brief and credits. Remove links, contact details, long codes or credentials before sending.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/chat', {
        method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
      });
      if (response.status === 401) { onGuest(); return; }
      const result = await response.json();
      if (!response.ok || result.mode !== 'model' || typeof result.reply !== 'string' || !result.reply.trim()) {
        setError(response.status === 429 ? 'AI usage limit reached. Try again after the reset.' : 'AI could not finish this draft. Please try again later.');
        return;
      }
      setDraft(result.reply);
      if (result.saved === false) setError('The answer could not be saved to chat history.');
    } catch { setError('Could not confirm the result. Check AI chat history before trying again.'); }
    finally { setBusy(false); }
  }

  return <div className="min-w-0 space-y-3 p-5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-lg font-semibold">Writing assistant</h3>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Draft type">
        {[true, false].map(option => <button key={String(option)} type="button" aria-pressed={intro === option} disabled={busy}
          onClick={() => { if (intro !== option) { setIntro(option); setDraft(''); setConsent(false); setError(''); } }}
          className={'rounded-full border px-3 py-2 text-xs font-semibold ' + (intro === option ? 'border-cyan-200/35 bg-cyan-300/10 text-cyan-100' : 'border-white/10 text-neutral-300 hover:border-white/40')}>
          {option ? 'Host intro' : musicDesks[location].task}
        </button>)}
      </div>
    </div>
    <div aria-live="polite" className="rounded-xl bg-black/25 p-4">
      <p className="mb-2 text-xs font-semibold text-cyan-200">{draft ? 'AI draft · review before use' : 'Starter template'}</p>
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-neutral-100">{draft || starterDraft(location, intro, selection)}</p>
    </div>
    {access === 'ready' ? <form className="space-y-3" onSubmit={event => { event.preventDefault(); void generate(); }}>
      <label className="block text-xs font-medium text-neutral-300">Optional brief
        <textarea className={field + ' mt-1 block'} rows={2} value={brief} maxLength={400} disabled={busy}
          placeholder="Try a warm tone for a Nairobi audience. Leave out private details and passwords."
          onChange={event => { setBrief(event.target.value); setConsent(false); }} />
      </label>
      <label className="flex items-start gap-2 text-xs leading-relaxed text-neutral-300">
        <input type="checkbox" className="mt-1 size-4 shrink-0 accent-cyan-300" required disabled={busy}
          checked={consent} onChange={event => setConsent(event.target.checked)} />
        Send the task, brief and selected track credits to the external AI provider and save this exchange in my chat history. Plan limits apply.
      </label>
      <button disabled={!consent || busy} className="rounded-xl border border-cyan-200/40 px-4 py-2.5 text-sm font-semibold text-cyan-100 hover:bg-cyan-200/10 disabled:opacity-50">
        {busy ? 'Writing…' : 'Generate AI draft'}
      </button>
    </form> : <p className="text-sm text-neutral-300">
      {access === 'guest' ? <Link className={link} href="/account">Sign in to use AI drafting →</Link> :
        access === 'loading' ? 'Checking AI access…' : 'AI drafting is unavailable. You can still use the starter template.'}
    </p>}
    {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
  </div>;
}

export default function MusicAssistant({ location, tracks, catalogueState }: Props) {
  const [local, setLocal] = useState<Track[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [access, setAccess] = useState<Access>('loading');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/chat/status', { cache: 'no-store', signal: controller.signal })
      .then(async res => {
        if (res.status === 401) return setAccess('guest');
        setAccess(res.ok && (await res.json()).modelModeAvailable === true ? 'ready' : 'paused');
      })
      .catch(() => { if (!controller.signal.aborted) setAccess('paused'); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (tracks !== undefined) return;
    const controller = new AbortController();
    fetch('/api/tracks', { cache: 'no-store', signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw Error();
        const body = await res.json();
        if (!Array.isArray(body.tracks)) throw Error();
        setLocal(body.tracks);
        setState('ready');
      })
      .catch(() => { if (!controller.signal.aborted) setState('unavailable'); });
    return () => controller.abort();
  }, [tracks]);

  const status = tracks === undefined ? state : catalogueState ?? 'ready';
  const catalogue = playableCatalogue(tracks ?? local);
  const selection = listeningSet(catalogue, selected);
  const first = selection[0];
  return <section id="music-assistant" aria-label="Music intelligence"
    className="mt-6 grid min-w-0 scroll-mt-24 overflow-hidden rounded-2xl border border-white/10 bg-[#141923] font-sans text-white md:grid-cols-[2fr_3fr]">
    <div className={'min-w-0 space-y-4 bg-gradient-to-br p-5 sm:p-6 ' + (location === 'win' ? 'from-[#482333] to-[#1e1622]' : 'from-[#18394a] to-[#141c29]')}>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.18em] text-cyan-200">{musicDesks[location].name} · Music intelligence</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">Listening room</h2>
      </div>
      {first ? <>
        <label className="block text-xs text-neutral-200">Opening track
          <select disabled={busy} className={field + ' mt-1 block truncate'} value={first.id} onChange={event => setSelected(event.target.value)}>
            {catalogue.map(track => <option key={track.id} value={track.id}>{trackLabel(track)}</option>)}
          </select>
        </label>
        {selection.length > 1 && <div>
          <p className="text-xs text-neutral-300">Up next</p>
          {selection.slice(1).map(track => <p key={track.id} className="mt-1 break-words text-sm">{trackLabel(track)}</p>)}
        </div>}
      </> : <p className="text-sm text-neutral-300">{status === 'loading' ? 'Loading published tracks…' :
        status === 'unavailable' ? 'The catalogue is unavailable. Refresh the page to try again.' : 'No published tracks yet. You can still prepare a draft.'}</p>}
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <PlaySet selection={selection} />
        <Link href="/listen" className={link}>All releases →</Link>
      </div>
      <p className="text-xs leading-relaxed text-neutral-300">Playback is for you. Nothing here goes on air or posts to social accounts.</p>
    </div>
    {status === 'loading'
      ? <p className="p-6 text-sm text-neutral-300">Preparing the writing assistant…</p>
      : <DraftDesk key={JSON.stringify([location, ...selection.map(t => t.id)])} location={location}
          selection={selection} access={access} onGuest={() => setAccess('guest')} busy={busy} setBusy={setBusy} />}
  </section>;
}
