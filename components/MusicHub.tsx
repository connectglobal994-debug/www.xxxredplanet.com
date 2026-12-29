'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePlayer } from '@/context/PlayerContext';
import { PACKS,packs } from '@/lib/studioOrder';
import MusicHubDownloads from './MusicHubDownloads';
import { albumKey, groupAlbums, isMusicUUID, matchesTrack, readSavedTracks, SAVED_TRACKS_KEY, shuffledTracks } from '@/lib/musicLibrary';
import type { Track } from '@/lib/tracks';
import styles from './MusicHub.module.css';

function Cover({ track, large=false }: { track: Track; large?:boolean }) {
  if (!track.coverUrl) return <span className={styles.sleeve} aria-hidden>RP</span>;
  return <Image src={track.coverUrl} alt="" fill sizes={large ? "180px" : "64px"} unoptimized={!track.coverUrl.startsWith('/covers/')} />;
}

export default function MusicHub({ listening = false }: { listening?: boolean }) {
  const { currentTrack, isPlaying, playSelection, togglePlay, playAfterCurrent } = usePlayer();
  const [tracks, setTracks] = useState<Track[]>([]);
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [retry, setRetry] = useState(0);
  const [album,setAlbum]=useState('');
  const [offset,setOffset]=useState(0);
  const [total,setTotal]=useState(0);
  const [partial,setPartial]=useState(false);
  const [query, setQuery] = useState('');
  const [saved, setSaved] = useState<string[]>([]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [focusId, setFocusId] = useState('');
  const [feedback, setFeedback] = useState('');
  const [credits,setCredits]=useState<Record<string,{profileId:string;name:string;role:string}[]>>({});
  useEffect(()=>{
    const controller=new AbortController();
    const ids=tracks.map(t=>t.id).filter(isMusicUUID);
    async function refresh(){
      const grouped:typeof credits={};
      for(let n=0;n<ids.length;n+=80){
        const response=await fetch('/api/music/credits?view=public&tracks='+ids.slice(n,n+80).join(','),{cache:'no-store',signal:controller.signal});
        if(!response.ok)throw Error('Credit lookup failed');
        const payload=await response.json();
        for(const row of payload.credits){
          if(isMusicUUID(row.trackId)&&isMusicUUID(row.profileId))(grouped[row.trackId]??=[]).push(row);
        }
      }
      if(!controller.signal.aborted)setCredits(grouped);
    }
    const update=()=>{void refresh().catch(()=>{if(!controller.signal.aborted)setCredits({});});};
    update();
    window.addEventListener('focus',update);
    return()=>{controller.abort();window.removeEventListener('focus',update);};
  },[tracks]);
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
    const params=new URLSearchParams({limit:'80',offset:String(offset)});
    if (album) params.set('album',album);
    else if (query) params.set('q',query);
    const timer=window.setTimeout(()=>void fetch('/api/tracks?'+params,{cache:'no-store',signal:controller.signal})
      .then(async response => {
        if (!response.ok) throw new Error('Catalogue unavailable');
        const data = await response.json();
        if (!Array.isArray(data.tracks)) throw new Error('Invalid catalogue');
        if (!controller.signal.aborted) {
          const list:Track[]=data.tracks.filter((item:Track)=>item?.id&&item.audioUrl);
          const id = window.location.hash.slice(1);
          if (!album && !query && offset===0 && isMusicUUID(id) && !list.some(t=>t.id===id)) {
            const found=await fetch('/api/tracks?id='+id,{cache:'no-store',signal:controller.signal}).then(r=>r.json()).catch(()=>null);
            if (found?.tracks?.[0]?.id===id) list.unshift(found.tracks[0]);
          }
          if (controller.signal.aborted) return;
          setTracks(last=>[...new Map([...(offset?last:[]),...list].map(t=>[t.id,t])).values()]);
          setTotal(data.totalTracks??list.length);
          setPartial(Boolean(data.cataloguePartial));
          setStatus('ready');
        }
      }).catch(() => { if (!controller.signal.aborted) setStatus('error'); }),query ? 250 : 0);
    return () => {clearTimeout(timer);controller.abort();};
  }, [retry,album,offset,query]);

  useEffect(() => {
    function followLink() {
      let id = '';
      try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
      if (id === 'studios') { document.getElementById(id)?.scrollIntoView(); return; }
      if (!tracks.some(t => t.id === id) || album || query || offset) return;
      setFocusId(id);
      setQuery('');
      setFavoritesOnly(false);
      requestAnimationFrame(() => document.getElementById('track-' + id)?.focus({ preventScroll: true }));
    }
    followLink();
    window.addEventListener('hashchange', followLink);
    return () => window.removeEventListener('hashchange', followLink);
  }, [tracks,album,query,offset]);

  function save(group: Track[]) {
    const ids = new Set(group.map(t=>t.id));
    const removing = group.every(t=>saved.includes(t.id));
    const rest = saved.filter(id=>!ids.has(id));
    const updated = removing ? rest : [...ids, ...rest];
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

  function explore(id='',term='') {
    setQuery(term);
    setAlbum(id);
    setFocusId('');
    if (id || term) setFavoritesOnly(false);
    if (offset || id!==album || term!==query) {
      setOffset(0);setTracks([]);setStatus('loading');setPartial(false);
    }
  }
  const albums=groupAlbums(tracks);
  const selected=albums.find(a=>a.id===album);
  const lineup=selected?.tracks??tracks;
  const visible = lineup.filter(t => (!favoritesOnly || saved.includes(t.id)) && matchesTrack(t, query));
  const lead = visible.find(t => t.id === focusId) ?? visible.find(t => t.id === currentTrack?.id)
    ?? visible.find(t => t.featured) ?? visible[0];
  const playingLead = lead && currentTrack?.id === lead.id && isPlaying;
  const savedCount = saved.length;
  const shelf:Track[]=[];
  const seen=new Set<string>();
  for(const t of visible) {
    const key=albumKey(t)||t.id;
    if(!seen.has(key)) {shelf.push(t);seen.add(key);}
    if(shelf.length===14) break;
  }
  function play(track: Track) {
    setFocusId('');
    if (currentTrack?.id === track.id) togglePlay();
    else playSelection(visible, track);
  }

  return (
    <main className={styles.hub}>
      <div className={styles.wrap}>
        <nav className={styles.nav} aria-label="Music">
          <span>RED <b>PLANET</b>   /   STUDIO</span>
          <Link href={listening ? '/music#studios' : '/listen'}>{listening ? 'Artist studio' : 'Listen'}</Link>
          <Link href="/music/submit">Submit music ↗</Link>
        </nav>
        <section className={styles.hero} aria-label="Featured release">
          <div className={styles.lead}>
            <div className={styles.meter} aria-hidden>{[21,38,25,49,65,34,80,46,94,57,67,31,61,25,45,74,54,38,61,24,38,21].map((height,i)=><i key={i} style={{height:height+'%'}}/>)}</div>
            <p className={styles.kicker}>{playingLead ? 'Now playing' : selected ? 'Album session' : lead ? 'Studio spotlight' : 'Red Planet Records'}</p>
            <h1>{(selected ? lead?.album : lead?.title) ?? (listening ? 'Listen' : 'Music studio')}</h1>
            {lead && <p>{lead.artist}{lead.genre && '  /  ' + lead.genre}</p>}
            <div className={styles.actions}>
              {selected && selected.tracks[0] ? <button className={styles.primary}
                onClick={()=>playSelection(selected.tracks,selected.tracks[0]!)}>▶  Play album</button> : lead && <button className={styles.primary} onClick={() => play(lead)}>{playingLead ? 'Ⅱ  Pause' : '▶  Play track'}</button>}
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
        {!album && shelf.length>0 && <section className={styles.shelf}>
          <header><h2>{favoritesOnly?'Your library':query?'Search results':'On the turntable'}</h2>
            <a href="#catalogue">Track list ↓</a></header>
          <div className={styles.rail}>{shelf.map(t=>{
            const key=albumKey(t);
            return <button key={key||t.id} onClick={()=>{
              if (key) {explore(key);document.getElementById('catalogue')?.scrollIntoView();}
              else play(t);
            }} aria-label={(key?'Open album '+t.album:currentTrack?.id===t.id&&isPlaying?'Pause '+t.title:'Play '+t.title)}>
              <span className={styles.cover}><Cover track={t} large/><em>{key?'ALBUM':currentTrack?.id===t.id&&isPlaying?'Ⅱ':'▶'}</em></span>
              <strong>{key?t.album:t.title}</strong><small>{t.artist}</small>
            </button>;
          })}</div>
        </section>}
        <section id="catalogue" aria-label="Music catalogue" className={styles.catalogue}>
          <div className={styles.tools}>
            <button aria-pressed={!favoritesOnly&&!album} onClick={() => { explore();setFavoritesOnly(false); }}>Releases</button>
            <button aria-pressed={favoritesOnly} onClick={() => {if(album||query)explore();setFavoritesOnly(true);}}>Saved · {savedCount}</button>
            <input type="search" value={query} maxLength={120} onChange={e => explore('',e.target.value)} placeholder="Track, artist, album or genre" aria-label="Search releases" />
          </div>
          {album && <div className={styles.collection}>
            <button onClick={()=>explore()}>← Back to releases</button>
            {selected && <><h2>{selected.tracks[0]?.album}</h2>
              <p>{selected.tracks[0]?.artist} · {selected.tracks.length} published</p>
              <div className={styles.actions}>
                <button className={styles.primary} onClick={()=>playSelection(selected.tracks,selected.tracks[0]!)}>▶ Play album</button>
                <button onClick={()=>save(selected.tracks)}>{selected.tracks.every(t=>saved.includes(t.id))?'Unsave album':'Save album'}</button>
                {selected.tracks[0]?.albumId && <MusicHubDownloads key={album} albumId={album}/>}
              </div></>}
          </div>}
          {partial&&<p role="alert">Some releases are unavailable. <button onClick={()=>setRetry(r=>r+1)}>Retry catalogue</button></p>}
          <div className={styles.summary}>
            <span>{status === 'ready' ? visible.length + (visible.length === 1 ? ' track' : ' tracks') : ''}{favoritesOnly ? ' · Saved on this device' : ''}</span>
            <span role="status">{feedback}</span>
          </div>
          {manualLink && <label>Copy this share link <input readOnly value={manualLink} onFocus={e => e.target.select()} /></label>}
          {status === 'loading' && <p role="status">Loading the catalogue…</p>}
          {status === 'error' && <p role="alert">The catalogue could not be loaded. <button onClick={() => { setStatus('loading'); setRetry(value => value + 1); }}>Try again</button></p>}
          {status === 'ready' && !visible.length && <p>{!tracks.length ? 'No playable releases are available.' : query ? 'No tracks match your search.' : savedCount&&offset+80<total ? 'Load more releases below to find earlier saves.' : savedCount?'Your saved tracks are unavailable.':'Save a release with the heart button to find it here.'}
            {(favoritesOnly || query) && <button onClick={() => { explore(); setFavoritesOnly(false); }}>Show all tracks</button>}
          </p>}
          {visible.map(track => {
            const active = currentTrack?.id === track.id;
            const isSaved = saved.includes(track.id);
            const playing = active && isPlaying;
            return <article className={styles.row} key={track.id} data-selected={lead?.id === track.id} id={'track-' + track.id} tabIndex={-1}>
              <button className={styles.song} aria-label={(playing ? 'Pause ' : 'Play ') + track.title} onClick={() => play(track)}>
                <span className={styles.thumbnail}><Cover track={track} /></span>
                <span><strong>{selected&&track.trackNumber?track.trackNumber+' · ':''}{track.title}</strong><small>{track.artist}</small></span>
                <span aria-hidden>{playing ? 'Ⅱ' : '▶'}</span>
              </button>
              <span className={styles.duration}>{!selected&&albumKey(track)&&<button className={styles.albumLink} onClick={()=>explore(albumKey(track))}>{track.album} ↗</button>}{/^\d+:\d{2}$/.test(track.duration) ? track.duration : '—'}</span>
              <div className={styles.rowActions}>
                <button aria-label={(isSaved ? 'Unsave ' : 'Save ') + track.title} aria-pressed={isSaved} onClick={() => save([track])}>{isSaved ? '♥' : '♡'}</button>
                <button disabled={active} onClick={() => { playAfterCurrent(track); setFeedback(currentTrack ? 'Up next · ' + track.title : 'Queued · ' + track.title); }}>
                  {active ? playing ? 'Playing' : 'Selected' : currentTrack ? 'Play next' : 'Queue'}
                </button>
                <button onClick={() => void share(track)} aria-label={'Share ' + track.title}>Share ↗</button>
              </div>
              {!!credits[track.id]?.length&&<div className="col-span-full flex flex-wrap gap-x-4 gap-y-2 text-xs text-neutral-300">
                {credits[track.id]?.map(c=><Link key={c.profileId+c.role} className="hover:underline break-words" href={'/collaborations?profile='+c.profileId+'#directory'}>
                  {c.role} · <strong className="text-[#ff9f93]">{c.name} ↗</strong></Link>)}
              </div>}
            </article>;
          })}
          {status==='ready'&&offset+80<total&&<button className={styles.more}
            onClick={()=>{setStatus('loading');setOffset(n=>n+80);}}>Load more releases ↓</button>}
        </section>

        <section className={styles.studio} id="studios" aria-label="Artist studio">
          <p className={styles.kicker}>Artist studio</p>
          <h2>Plan your next release</h2>
          <div className={styles.services}>
            {packs.map(key=><Link key={key} href={'/music/submit#'+key}>
              <strong>{PACKS[key].label} · ${PACKS[key].cents/100} ↗</strong>
              <span>{PACKS[key].detail}</span>
            </Link>)}
          </div>
          <div className={styles.resources}>
            <Link href="/growth#connection-planner"><strong>Promote a project ↗</strong><span>Plan a campaign for your release or brand, choose channels and request a quote.</span></Link>
            <a href="/collaborations?source=music#directory"><strong>Find collaborators ↗</strong><span>Pitch a feature, co-production or licensing partnership to Red Planet.</span></a>
          </div>
          <p>Preview prices in USD. Editorial approval required. Live charges and automated payouts are off.</p>
        </section>
      </div>
    </main>
  );
}
