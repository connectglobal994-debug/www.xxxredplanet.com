'use client';

import { createContext, useContext, useState, useRef, useCallback, type ReactNode } from 'react';
import type { Track } from '@/lib/tracks';
import { afterTrack, insertNext, type RepeatMode } from '@/lib/musicLibrary';

interface PlayerContextType {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  isBuffering: boolean;
  volume: number;
  queue: Track[];
  repeat: RepeatMode;
  hasError: boolean;
  playTrack: (track: Track) => void;
  playSelection: (tracks: Track[], first: Track) => void;
  togglePlay: () => void;
  seekTo: (seconds: number) => void;
  setVolume: (vol: number) => void;
  nextTrack: () => void;
  prevTrack: () => void;
  setPlaylist: (tracks: Track[]) => void;
  playAfterCurrent: (track: Track) => void;
  removeFromQueue: (id: string) => void;
  clearUpcoming: () => void;
  cycleRepeat: () => void;
  closePlayer: () => void;
}

const PlayerContext = createContext<PlayerContextType | undefined>(undefined);

export function PlayerProvider({ children }: { children: ReactNode }) {
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.8);
  const [queue, setQueue] = useState<Track[]>([]);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [hasError, setHasError] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const playAttempt = useRef(0);
  const active = useRef<Track | null>(null);
  const catalogue = useRef<Track[]>([]);

  // TV can refresh its catalogue without overwriting a listener's queue or starting a download.
  const setPlaylist = useCallback((tracks: Track[]) => { catalogue.current = tracks; }, []);

  function resetPlayback() {
    setCurrentTime(0);
    setDuration(0);
    setHasError(false);
    setIsBuffering(false);
    setIsPlaying(false);
  }

  function closePlayer() {
    playAttempt.current++;
    active.current = null;
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    resetPlayback();
    setCurrentTrack(null);
    setQueue([]);
  }

  function start(track: Track, autoplay = true, restart = false) {
    const audio = audioRef.current;
    if (!audio || !track.audioUrl) return;
    const attempt = ++playAttempt.current;
    if (active.current?.id !== track.id || active.current.audioUrl !== track.audioUrl || audio.error) {
      audio.pause();
      resetPlayback();
      audio.src = track.audioUrl;
      audio.volume = volume;
      active.current = track;
      setCurrentTrack(track);
    } else if (audio.ended || restart) {
      audio.currentTime = 0;
      setCurrentTime(0);
    }
    if (!autoplay) return;
    setHasError(false);
    setIsBuffering(true);
    void audio.play().then(() => {
      if (attempt !== playAttempt.current) return;
      setIsPlaying(!audio.paused);
      setIsBuffering(false);
    }).catch(() => {
      // Switching songs or pausing aborts a pending play. Don't flag the next song as broken.
      if (attempt !== playAttempt.current) return;
      setIsPlaying(false);
      setIsBuffering(false);
      setHasError(true);
    });
  }

  function playSelection(tracks: Track[], first: Track) {
    setQueue(tracks.some(t => t.id === first.id) ? tracks : [first, ...tracks]);
    start(first, true, true);
  }
  function playTrack(track: Track) { playSelection(catalogue.current, track); }

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (!audio.paused) {
      playAttempt.current++;
      audio.pause();
      setIsPlaying(false);
      setIsBuffering(false);
    } else start(currentTrack);
  }

  function playAfterCurrent(track: Track) {
    setQueue(previous => insertNext(previous, currentTrack, track));
    if (!currentTrack) start(track, false);
  }

  function seekTo(seconds: number) {
    if (!audioRef.current || !duration || !Number.isFinite(seconds)) return;
    const time = Math.max(0, Math.min(seconds, duration));
    audioRef.current.currentTime = time;
    setCurrentTime(time);
  }

  function setVolume(value: number) {
    if (!audioRef.current || !Number.isFinite(value)) return;
    const level = Math.max(0, Math.min(value, 1));
    audioRef.current.volume = level;
    setVolumeState(level);
  }

  function step(direction: 1 | -1) {
    const index = queue.findIndex(t => t.id === currentTrack?.id);
    const target = queue[(index + direction + queue.length) % queue.length];
    if (target) start(target, true, true);
  }

  function ended() {
    setIsPlaying(false);
    setIsBuffering(false);
    const next = currentTrack && afterTrack(queue, currentTrack, repeat);
    if (next) start(next, true, true);
  }

  return (
    <PlayerContext.Provider value={{
      currentTrack, isPlaying, currentTime, duration, isBuffering, volume, queue, repeat, hasError,
      playTrack, playSelection, togglePlay, seekTo, setVolume, setPlaylist, playAfterCurrent,
      nextTrack: () => step(1), prevTrack: () => currentTime > 3 ? seekTo(0) : step(-1),
      removeFromQueue: id => { if (id !== currentTrack?.id) setQueue(list => list.filter(item => item.id !== id)); },
      clearUpcoming: () => setQueue(list => list.slice(0, list.findIndex(item => item.id === currentTrack?.id) + 1)),
      cycleRepeat: () => setRepeat(mode => mode === 'off' ? 'all' : mode === 'all' ? 'one' : 'off'),
      closePlayer,
    }}>
      {children}
      <audio ref={audioRef} preload="metadata"
        onTimeUpdate={e => setCurrentTime(e.currentTarget.currentTime)}
        onDurationChange={e => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onWaiting={e => setIsBuffering(!e.currentTarget.paused)}
        onPlaying={() => { setIsPlaying(true); setIsBuffering(false); setHasError(false); }}
        onPause={() => { setIsPlaying(false); setIsBuffering(false); }}
        onEnded={ended}
        onError={e => { if (e.currentTarget.error && active.current) { setIsPlaying(false); setIsBuffering(false); setHasError(true); } }}
      />
    </PlayerContext.Provider>
  );
}

export function usePlayer() {
  const value = useContext(PlayerContext);
  if (!value) throw new Error('usePlayer requires PlayerProvider');
  return value;
}
