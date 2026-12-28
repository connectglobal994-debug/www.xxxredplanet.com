import type { Track } from './tracks';

export type RepeatMode = 'off' | 'all' | 'one';

export function matchesTrack(track: Track, term: string) {
  const query = term.toLowerCase().trim();
  return !query || [track.title, track.artist, track.album, track.genre, track.description]
    .some(value => value?.toLowerCase().includes(query));
}

// Only public catalogue identifiers are persisted. Never cache expiring delivery URLs or private masters.
export const SAVED_TRACKS_KEY = 'rp.music.saved.v1';
export function readSavedTracks(value: string | null): string[] {
  try {
    const ids: unknown = JSON.parse(value ?? '[]');
    return Array.isArray(ids) ? [...new Set(ids.filter((id): id is string =>
      typeof id === 'string' && id.length > 0 && id.length <= 160))] : [];
  } catch { return []; }
}

export function insertNext(queue: Track[], current: Track | null, track: Track): Track[] {
  if (!current) return [track];
  if (current.id === track.id) return queue;
  const ordered = queue.filter(item => item.id !== track.id);
  const index = ordered.findIndex(item => item.id === current.id);
  if (index < 0) return [current, track, ...ordered];
  return [...ordered.slice(0, index + 1), track, ...ordered.slice(index + 1)];
}

export function afterTrack(queue: Track[], current: Track, repeat: RepeatMode): Track | null {
  if (repeat === 'one') return current;
  const index = queue.findIndex(item => item.id === current.id);
  if (index === -1) return null;
  return queue[index + 1] ?? (repeat === 'all' ? queue[0] ?? null : null);
}

export function shuffledTracks(tracks: Track[], random = Math.random) {
  const result = tracks.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

export function formatMusicTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

export function isMusicUUID(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
}

export function albumKey(track: Track) {
  if (isMusicUUID(track.albumId)) return track.albumId;
  if ((track.releaseType === 'album' || track.releaseType === 'ep') && isMusicUUID(track.releaseId)) return track.releaseId;
  return '';
}
export function groupAlbums(tracks: Track[]) {
  const groups = new Map<string, Track[]>();
  for (const track of tracks) {
    const key = albumKey(track);
    if (key) {
      const list = groups.get(key) ?? [];
      list.push(track);
      groups.set(key,list);
    }
  }
  return Array.from(groups, ([id, members]) => ({
    id, tracks: members.sort((a,b)=>(a.trackNumber ?? Infinity)-(b.trackNumber ?? Infinity) || a.title.localeCompare(b.title)),
  }));
}

// Count ordinary playback between updates. A seek, pause, replay or a stalled
// network connection cannot turn one jump in media time into 30 seconds of plays.
export function playbackCredit(previous: number, current: number, elapsed: number) {
  const delta = current - previous;
  if (![previous,current,elapsed].every(Number.isFinite) || delta<=0 || elapsed<=0 || delta>elapsed+0.5) return 0;
  return Math.min(delta,elapsed);
}
