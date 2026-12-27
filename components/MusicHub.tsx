'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePlayer } from '@/context/PlayerContext';
import { matchesTrack, readSavedTracks, SAVED_TRACKS_KEY, shuffledTracks } from '@/lib/musicLibrary';
import type { Track } from '@/lib/tracks';
import {catalogueArtists,catalogueReleases,trackReleaseKey} from '@/lib/musicDiscovery';
import styles from './MusicHub.module.css';

function Cover({ track }: { track: Track }) {
  if (!track.coverUrl) return <span className={styles.sleeve} aria-hidden>RP</span>;
  return <Image src={track.coverUrl} alt="" fill sizes="64px" unoptimized={!track.coverUrl.startsWith('/covers/')} />;
}

export default function MusicHub({ listening = false }: { listening?: boolean }) {
  const { currentTrack, isPlaying, playSelection, togglePlay, playAfterCurrent } = usePlayer();
  const [tracks, setTracks] = useState<Track[]>([]);
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState('');
  const [saved, setSaved] = useState<string[]>([]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [releaseKey,setReleaseKey]=useState('');
  const [artistFilter,setArtistFilter]=useState('');
  const [focusId, setFocusId] = useState('');
  const [feedback, setFeedback] = useState('');
  const [manualLink, setManualLink] = useState('');

  useEffect(() => {
    const refresh = () => {
      try { setSaved(readSavedTracks(localStorage.getItem(SAVED_TRACKS_KEY))); }
      catch { setFeedback('Storage unavailable. Saved tracks will last until you leave this page.'); }
    };
    refresh();
    const onStorage = (event: StorageEvent) => { if (!event.key || event.key === SAVED_TRACKS_KEY) refresh(); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/tracks?limit=200', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Catalogue unavailable');
        const data = await response.json();
        if (!Array.isArray(data.tracks)) throw new Error('Invalid catalogue');
        if (!controller.signal.aborted) {
          setTracks(data.tracks.filter((item: Track) => item?.id && item.audioUrl));
          setStatus('ready');
        }
      }).catch(() => { if (!controller.signal.aborted) setStatus('error'); });
    return () => controller.abort();
  }, [retry]);

  useEffect(() => {
    function followLink() {
      let id = '';
      try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
      if (id === 'studios') { document.getElementById(id)?.scrollIntoView(); return; }
      if (!tracks.some(t => t.id === id)) return;
      setFocusId(id);
      setQuery('');
      setFavoritesOnly(false);setReleaseKey('');setArtistFilter('');
      requestAnimationFrame(() => document.getElementById('track-' + id)?.focus({ preventScroll: true }));
    }
    followLink();
    window.addEventListener('hashchange', followLink);
    return () => window.removeEventListener('hashchange', followLink);
  }, [tracks]);

  function save(track: Track) {
    const removing = saved.includes(track.id);
    const updated = removing ? saved.filter(id => id !== track.id) : [track.id, ...saved];
    setSaved(updated);
    try {
      localStorage.setItem(SAVED_TRACKS_KEY, JSON.stringify(updated));
      setFeedback(removing ? 'Removed from saved tracks.' : 'Saved on this device.');
    } catch { setFeedback('Storage unavailable. Changes only apply to this page.'); }
  }

  async function share(track: Track) {
    const url = window.location.origin + '/music#' + encodeURIComponent(track.id);
    setManualLink('');
    try {
      if (navigator.share) await navigator.share({ title: track.title + ' · Red Planet', url });
      else {
        await navigator.clipboard.writeText(url);
        setFeedback('Link copied for ' + track.title + '.');
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setManualLink(url);
    }
  }

  const releases=catalogueReleases(tracks);
  const artists=catalogueArtists(tracks);
  const selectedRelease=releases.find(release=>release.key===releaseKey);
  const catalogue=selectedRelease?selectedRelease.tracks:tracks;
  const visible = catalogue.filter(t => (!favoritesOnly || saved.includes(t.id)) && (!artistFilter||t.artist?.trim()===artistFilter) && matchesTrack(t, query));
  const lead = visible.find(t => t.id === focusId) ?? visible.find(t => t.id === currentTrack?.id)
    ?? visible.find(t => t.featured) ?? visible[0];
  const playingLead = lead && currentTrack?.id === lead.id && isPlaying;
  const savedCount = tracks.filter(t => saved.includes(t.id)).length;
  function play(track: Track) {
    setFocusId('');
    if (currentTrack?.id === track.id) togglePlay();
    else playSelection(visible, track);
  }

  return (
    <main className={styles.hub}>
      <div className={styles.wrap}>
        <nav className={styles.nav} aria-label="Music">
          <span>Red Planet Music</span>
          <Link href={listening ? '/music#studios' : '/listen'}>{listening ? 'Artist studio' : 'Listen'}</Link>
          <Link href="/music/submit">Submit music ↗</Link>
        </nav>
        <section className={styles.hero} aria-label="Featured release">
          <div className={styles.lead}>
            <p className={styles.kicker}>{playingLead ? 'Now playing' : lead ? 'In focus' : 'Red Planet Records'}</p>
            <h1>{lead?.title ?? (listening ? 'Listen' : 'The catalogue')}</h1>
            {lead && <p>{lead.artist}{lead.genre && '  /  ' + lead.genre}</p>}
            <div className={styles.actions}>
              {lead && <button className={styles.primary} onClick={() => play(lead)}>{playingLead ? 'Ⅱ  Pause' : '▶  Play track'}</button>}
              {visible.length > 1 && <button onClick={() => {
                const mix = shuffledTracks(visible);
                const first = mix[0];
                if (first) { setFocusId(''); playSelection(mix, first); }
              }}>Shuffle</button>}
              <a href="#studios">For artists ↓</a>
            </div>
          </div>
          <div aria-hidden className={styles.record}>
            <div className={styles.vinyl} data-spinning={Boolean(playingLead)} />
            <div className={styles.album}>
              {lead?.coverUrl ? <Image src={lead.coverUrl} alt="" fill sizes="(max-width: 600px) 120px, 235px" unoptimized={!lead.coverUrl.startsWith('/covers/')} /> :
                <><span>RP</span><small>Red Planet Records</small></>}
            </div>
          </div>
        </section>
        <section aria-label="Music catalogue" className={styles.catalogue}>
          <div className={styles.tools}>
            <button aria-pressed={!favoritesOnly} onClick={() => setFavoritesOnly(false)}>Releases</button>
            <button aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly(true)}>Saved · {savedCount}</button>
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Track, artist, album or genre" aria-label="Search releases" />
          </div>
          {status==='ready'&&tracks.length>0&&<div className={styles.discovery}>
            <label>Artist<select aria-label="Filter by artist" value={artistFilter} onChange={e=>{setArtistFilter(e.target.value);setReleaseKey('');}}><option value="">All artists</option>{artists.map(artist=><option key={artist} value={artist}>{artist}</option>)}</select></label>
            <label>Release<select aria-label="Filter by release" value={releaseKey} onChange={e=>{setReleaseKey(e.target.value);setArtistFilter('');setQuery('');}}><option value="">All releases</option>{releases.map(release=><option key={release.key} value={release.key}>{release.title} · {release.artist}{release.type!=='track'?' · '+release.type.toUpperCase():''}</option>)}</select></label>
            {(artistFilter||releaseKey)&&<button onClick={()=>{setArtistFilter('');setReleaseKey('');}}>Clear filters</button>}
          </div>}
          {selectedRelease&&<div className={styles.releasePanel}><span className={styles.releaseCover}><Cover track={selectedRelease.tracks[0]!}/></span><div><small>{selectedRelease.type==='track'?'Track':selectedRelease.type.toUpperCase()} · {selectedRelease.tracks.length} playable tracks</small><h2>{selectedRelease.title}</h2><p>{selectedRelease.artist}</p></div><button disabled={!visible.length} onClick={()=>{const first=visible[0];if(first){setFocusId('');playSelection(visible,first);}}}>▶ Play release</button></div>}
          <div className={styles.summary}>
            <span>{status === 'ready' ? visible.length + (visible.length === 1 ? ' track' : ' tracks') : ''}{favoritesOnly ? ' · Saved on this device' : ''}</span>
            <span role="status">{feedback}</span>
          </div>
          {manualLink && <label>Copy this share link <input readOnly value={manualLink} onFocus={e => e.target.select()} /></label>}
          {status === 'loading' && <p role="status">Loading the catalogue…</p>}
          {status === 'error' && <p role="alert">The catalogue could not be loaded. <button onClick={() => { setStatus('loading'); setRetry(value => value + 1); }}>Try again</button></p>}
          {status === 'ready' && !visible.length && <p>{!tracks.length ? 'No playable releases are available.' : query || artistFilter || releaseKey ? 'No tracks match your filters.' : 'Save a release with the heart button to find it here.'}
            {(favoritesOnly || query || artistFilter || releaseKey) && <button onClick={() => { setQuery(''); setFavoritesOnly(false); setArtistFilter('');setReleaseKey(''); }}>Show all tracks</button>}
          </p>}
          {visible.map(track => {
            const active = currentTrack?.id === track.id;
            const isSaved = saved.includes(track.id);
            const playing = active && isPlaying;
            return <article className={styles.row} key={track.id} data-selected={lead?.id === track.id} id={'track-' + track.id} tabIndex={-1}>
              <button className={styles.song} aria-label={(playing ? 'Pause ' : 'Play ') + track.title} onClick={() => play(track)}>
                <span className={styles.thumbnail}><Cover track={track} /></span>
                <span><strong>{selectedRelease&&track.trackNumber?track.trackNumber+'. ':''}{track.title}</strong><small>{track.artist}{track.releaseId&&track.album&&!selectedRelease?' · '+track.album:''}</small></span>
                <span aria-hidden>{playing ? 'Ⅱ' : '▶'}</span>
              </button>
              <span className={styles.duration}>{/^\d+:\d{2}$/.test(track.duration) ? track.duration : '—'}</span>
              <div className={styles.rowActions}>
                <button aria-label={(isSaved ? 'Unsave ' : 'Save ') + track.title} aria-pressed={isSaved} onClick={() => save(track)}>{isSaved ? '♥' : '♡'}</button>
                <button disabled={active} onClick={() => { playAfterCurrent(track); setFeedback(currentTrack ? 'Up next · ' + track.title : 'Queued · ' + track.title); }}>
                  {active ? playing ? 'Playing' : 'Selected' : currentTrack ? 'Play next' : 'Queue'}
                </button>
                {track.releaseId&&!selectedRelease&&<button onClick={()=>{setReleaseKey(trackReleaseKey(track));setArtistFilter('');setQuery('');setFavoritesOnly(false);}}>Release</button>}
                <button onClick={() => void share(track)} aria-label={'Share ' + track.title}>Share ↗</button>
              </div>
            </article>;
          })}
        </section>

        <section className={styles.studio} id="studios" aria-label="Artist studio">
          <p className={styles.kicker}>Artist studio</p>
          <h2>Plan your next release</h2>
          <div className={styles.services}>
            <Link href="/music/submit"><strong>Submit a track ↗</strong><span>Send a private master for free. Optional written review is a $10 USD one-time pilot.</span></Link>
            <Link href="/growth#connection-planner"><strong>Promote a project ↗</strong><span>Plan a campaign for your release or brand, choose channels and request a quote.</span></Link>
            <a href="/collaborations.html#inquiry"><strong>Find collaborators ↗</strong><span>Pitch a feature, co-production or licensing partnership to Red Planet.</span></a>
          </div>
          <p>Publication requires editorial approval. Payment does not guarantee placement. Streaming royalties and automated artist payouts are not active.</p>
        </section>
      </div>
    </main>
  );
}
