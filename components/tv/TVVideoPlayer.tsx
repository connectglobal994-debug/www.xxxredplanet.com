'use client';

import { useEffect, useRef } from 'react';

type PlaybackStatus = 'waiting' | 'ready' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error';
type Props = { source: string; poster?: string; title: string; live: boolean; onStatus: (status: PlaybackStatus) => void };

export default function TVVideoPlayer({ source, poster, title, live, onStatus }: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let cancelled = false;
    let failed = false;
    let destroy: (() => void) | undefined;
    const fail = () => {
      if (cancelled) return;
      failed = true;
      onStatus('error');
    };
    const report = () => {
      if (cancelled || failed) return;
      if (video.error) return fail();
      if (video.ended) return onStatus('ended');
      if (video.paused) return onStatus(video.currentTime ? 'paused' : 'ready');
      onStatus(video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA ? 'buffering' : 'playing');
    };
    const events = ['loadedmetadata', 'playing', 'pause', 'waiting', 'ended', 'error'];
    for (const event of events) video.addEventListener(event, report);
    if (!live || video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = source;
      video.load();
    } else {
      void import('hls.js').then(({ default: Hls }) => {
        if (cancelled) return;
        if (!Hls.isSupported()) return fail();
        const hls = new Hls({ enableWorker: false });
        destroy = () => hls.destroy();
        hls.on(Hls.Events.ERROR, (_event: unknown, data: { fatal: boolean }) => { if (data.fatal) fail(); });
        hls.loadSource(source);
        hls.attachMedia(video);
      }).catch(fail);
    }
    return () => {
      cancelled = true;
      for (const event of events) video.removeEventListener(event, report);
      destroy?.();
      video.removeAttribute('src');
      video.load();
    };
  }, [live, source, onStatus]);

  return <video ref={ref} aria-label={title} poster={poster} controls preload="metadata" playsInline className="h-full w-full object-contain" />;
}
