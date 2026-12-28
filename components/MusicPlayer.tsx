'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePlayer } from '@/context/PlayerContext';
import { formatMusicTime } from '@/lib/musicLibrary';
import styles from './MusicPlayer.module.css';

export default function MusicPlayer() {
  const player = usePlayer();
  const { currentTrack, queue, isPlaying, isBuffering, hasError, duration, currentTime, volume, repeat } = player;
  const [open, setOpen] = useState(false);
  const queueButton = useRef<HTMLButtonElement>(null);
  const previousVolume = useRef(0.8);
  if (!currentTrack) return null;
  const upcoming = queue.slice(queue.findIndex(item => item.id === currentTrack.id) + 1);
  const title = isPlaying ? 'Pause' : hasError ? 'Retry playback' : 'Play';
  const position = formatMusicTime(currentTime) + ' / ' + formatMusicTime(duration);

  return (
    <aside className={styles.dock} aria-label="Music player" onKeyDown={e => {
      if (open && e.key === 'Escape') { setOpen(false); queueButton.current?.focus(); }
    }}>
      <input className={styles.seek} type="range" aria-label="Seek" aria-valuetext={position}
        value={Math.min(currentTime, duration)} min={0} max={duration || 1} step={0.1}
        disabled={!duration} onChange={e => player.seekTo(Number(e.target.value))} />
      <div className={styles.bar}>
        <div className={styles.metadata}>
          <span className={styles.sleeve} aria-hidden>
            {currentTrack.coverUrl ? <Image unoptimized alt="" fill src={currentTrack.coverUrl} /> : 'RP'}
          </span>
          <Link href={'/music#' + encodeURIComponent(currentTrack.id)} className={styles.track}>{currentTrack.title}</Link>
          <span className={styles.artist}>{currentTrack.artist}</span>
          <span className={styles.time}>{position}</span>
          <span role="status">{hasError ? 'Playback failed. Try again.' : isBuffering ? 'Buffering…' : ''}</span>
        </div>
        <div className={styles.controls}>
          <button onClick={player.prevTrack} aria-label="Previous track or restart"><svg viewBox="0 0 20 20"><path d="M3 3h2v14H3zM17 3 6 10l11 7z"/></svg></button>
          <button className={styles.play} onClick={player.togglePlay} aria-label={title}><svg viewBox="0 0 20 20"><path d={isPlaying ? 'M4 3h4v14H4zM12 3h4v14h-4z' : 'M5 2v16l13-8z'}/></svg></button>
          <button onClick={player.nextTrack} aria-label="Next track"><svg viewBox="0 0 20 20"><path d="M15 3h2v14h-2zM3 3v14l11-7z"/></svg></button>
        </div>
        <div className={styles.controls}>
          <div className={styles.volume}>
            <button onClick={() => { if (volume > 0) previousVolume.current = volume; player.setVolume(volume ? 0 : previousVolume.current); }}>{volume ? 'Mute' : 'Unmute'}</button>
            <input type="range" min={0} max={1} step={0.01} value={volume} onChange={e => player.setVolume(Number(e.target.value))} aria-label="Volume" />
          </div>
          <button ref={queueButton} aria-expanded={open} aria-controls="music-queue" onClick={() => setOpen(!open)}>Queue · {upcoming.length}</button>
          <button aria-label="Close player and clear queue" onClick={() => { setOpen(false); player.closePlayer(); }}><svg viewBox="0 0 20 20"><path stroke="currentColor" strokeWidth="1.8" d="m4 4 12 12M4 16 16 4"/></svg></button>
        </div>
      </div>
      <section hidden={!open} id="music-queue" className={styles.queue} aria-label="Queue">
        <div><strong>Up next</strong><button onClick={player.cycleRepeat}>Repeat · {repeat}</button>
          <button disabled={!upcoming.length} onClick={player.clearUpcoming}>Clear</button>
        </div>
        {!upcoming.length && <p>Use “Play next” on a release to add it here.</p>}
        {upcoming.map((item, i) => (
          <div key={item.id}>
            <button onClick={() => player.playSelection(queue, item)} aria-label={'Play ' + item.title}>{item.title}</button>
            {i > 0 && <button onClick={() => player.playAfterCurrent(item)} aria-label={'Move ' + item.title + ' to front'}>Move up</button>}
            <button onClick={() => player.removeFromQueue(item.id)} aria-label={'Remove ' + item.title}>Remove</button>
          </div>
        ))}
        <Link href="/listen" onClick={() => setOpen(false)}>Browse music →</Link>
      </section>
    </aside>
  );
}
