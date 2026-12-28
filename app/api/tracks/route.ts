import { NextRequest, NextResponse } from 'next/server';
import { TRACKS, type Track } from '@/lib/tracks';
import { isMusicUUID } from '@/lib/musicLibrary';
import { getUploadedTracks } from '@/lib/trackStorage';
import { databaseTargetAllowed } from '@/lib/deploymentDatabase.mjs';
import { isPublicSupabaseKey } from '@/lib/publicSupabaseKey';
import { PUBLIC_MUSIC, musicDeliveryUrl, storagePath } from '@/lib/musicStorage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_LIMIT = 200;
const CORS_ALLOWED_ORIGINS = new Set(['https://xxxredplanet.com', 'https://www.xxxredplanet.com']);

type CatalogueRow = {
  album_id?: string | null; track_id: string; release_id: string; track_title: string; track_number: number;
  audio_delivery_path: string; artwork_delivery_path: string | null;
  duration_seconds: number | null; explicit_content: boolean; release_slug: string;
  release_title: string; release_type: 'single' | 'ep' | 'album';
  release_date: string | null; published_at: string | null; artist_name: string;
  genre: string | null; description: string | null;
};

type CatalogueEntry = {
  id: string; title: string; artist: string; album: string; genre: string;
  description: string; releaseDate: string; legacyTrack?: Track; row?: CatalogueRow;
};

function response(request: NextRequest, body: unknown, status = 200) {
  const result = NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
  result.headers.set('Vary', 'Origin');
  const origin = request.headers.get('origin');
  if (origin && CORS_ALLOWED_ORIGINS.has(origin)) {
    result.headers.set('Access-Control-Allow-Origin', origin);
    result.headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    result.headers.set('Access-Control-Allow-Headers', 'apikey, authorization, content-type');
  }
  return result;
}

export async function OPTIONS(request: NextRequest) {
  const result = new NextResponse(null, { status: 204 });
  result.headers.set('Vary', 'Origin');
  const origin = request.headers.get('origin');
  if (origin && CORS_ALLOWED_ORIGINS.has(origin)) {
    result.headers.set('Access-Control-Allow-Origin', origin);
    result.headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    result.headers.set('Access-Control-Allow-Headers', 'apikey, authorization, content-type');
    result.headers.set('Access-Control-Max-Age', '86400');
  }
  return result;
}

function apiHeaders(key: string): HeadersInit {
  return { apikey: key, ...(key.startsWith('sb_') ? {} : { Authorization: 'Bearer ' + key }) };
}

async function signPublishedObject(baseUrl: string, key: string, objectPath: string): Promise<string | null> {
  const safePath = storagePath(objectPath);
  if (!safePath) return null;
  const result = await fetch(baseUrl + '/storage/v1/object/sign/' + PUBLIC_MUSIC + '/' + safePath, {
    method: 'POST', headers: { ...apiHeaders(key), 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 3600 }), cache: 'no-store', signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!result?.ok) return null;
  const body = await result.json().catch(() => ({})) as { signedURL?: unknown; signedUrl?: unknown };
  const signed = typeof body.signedURL === 'string' ? body.signedURL : typeof body.signedUrl === 'string' ? body.signedUrl : null;
  if (!signed) return null;
  return musicDeliveryUrl(baseUrl, objectPath, 'publish', signed);
}

function durationLabel(seconds: number | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return 'Duration pending';
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function legacyEntries(tracks: Track[]): CatalogueEntry[] {
  return tracks.map((track) => ({
    id: track.id, title: track.title, artist: track.artist ?? 'Independent Artist',
    album: track.album ?? '', genre: track.genre ?? 'Unspecified',
    description: track.description ?? '', releaseDate: track.releaseDate ?? '', legacyTrack: track,
  }));
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const project = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLIC_KEY || process.env.SUPABASE_ANON_KEY;
  const configured = project && key && isPublicSupabaseKey(key) && databaseTargetAllowed(process.env, new URL(request.url).hostname);
  // Resolve a fresh storage URL only when the element actually requests media.
  // 307 keeps byte-range seeks at Storage. A queue can outlive a signing window.
  if (searchParams.has('deliver')) {
    const id = searchParams.get('deliver');
    const asset = searchParams.get('asset');
    if (!isMusicUUID(id) || (asset !== 'audio' && asset !== 'artwork')) return response(request, {error:'Invalid media request.'},400);
    if (!configured || !key || !project) return response(request, {error:'Delivery unavailable.'},503);
    try {
      const field = asset === 'audio' ? 'audio_delivery_path' : 'artwork_delivery_path';
      const found = await fetch(project+'/rest/v1/rp_public_music_catalogue?select='+field+'&track_id=eq.'+id+'&limit=1',
        {headers:apiHeaders(key),cache:'no-store',signal:AbortSignal.timeout(7000)});
      if (!found.ok) throw Error();
      const path = (await found.json())?.[0]?.[field];
      if (!path || typeof path !== 'string') return response(request, {error:'Media unavailable.'},404);
      const signed = await signPublishedObject(project,key,path);
      if (!signed) throw Error();
      return new NextResponse(null,{status:307,headers:{Location:signed,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});
    } catch {return response(request,{error:'Could not prepare playback. Please retry.'},503);}
  }
  const album = searchParams.get('album');
  const id = searchParams.get('id');
  if ((album !== null && !isMusicUUID(album)) || (id !== null && !isMusicUUID(id))) return response(request,{error:'Invalid selection.'},400);
  const query = (searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 120);
  const artistFilter = (searchParams.get('artist') ?? '').trim().toLowerCase().slice(0, 120);
  const sort = searchParams.get('sort') ?? 'newest';
  const parsedLimit = Number.parseInt(searchParams.get('limit') ?? '50', 10);
  const parsedOffset = Number.parseInt(searchParams.get('offset') ?? '0', 10);
  const limit = Math.min(Math.max(Number.isFinite(parsedLimit) ? parsedLimit : 50, 1), MAX_LIMIT);
  const offset = Math.max(Number.isFinite(parsedOffset) ? parsedOffset : 0, 0);

  // Blob is optional for read-only bundled playback. No need to log a warning for every visit.
  const uploaded = process.env.NODE_ENV === 'production' && !process.env.BLOB_READ_WRITE_TOKEN ? [] : await getUploadedTracks().catch((error) => {
    console.warn('Blob music manifest unavailable; using verified bundled uploads:', error instanceof Error ? error.message : 'unknown error');
    return [] as Track[];
  });
  const uploadedIds = new Set(uploaded.map((track) => track.id));
  const legacy = [...TRACKS.filter((track) => !uploadedIds.has(track.id)), ...uploaded];

  const legacyFiltered = (album || id ? [] : legacyEntries(legacy)).filter(item =>
    (!artistFilter || item.artist.toLowerCase()===artistFilter) && (!query ||
    [item.artist,item.title,item.album,item.genre,item.description].some(v=>v.toLowerCase().includes(query))));
  // Fetch just the merged page plus the bounded legacy prefix so older releases
  // are reachable without signing or reading the entire catalogue.
  const start = Math.max(0, offset-legacyFiltered.length);
  let count = 0;
  let cataloguePartial = false;
  let rows: CatalogueRow[] = [];
  if (configured && project && key) {
    try {
      const order = sort==='title'?'track_title.asc':sort==='artist'?'artist_name.asc,track_title.asc':
        'release_date.desc.nullslast,published_at.desc.nullslast';
      const params = new URLSearchParams({select:'*',order:order+',track_id.asc',limit:String(limit+legacyFiltered.length),offset:String(start)});
      if (album) params.set('or','(album_id.eq.'+album+',release_id.eq.'+album+')');
      if (id) params.set('track_id','eq.'+id);
      if (artistFilter) params.set('artist_name','ilike.'+artistFilter.replace(/[\\%_*]/g,' '));
      if (query && !album) {
        const term = query.replace(/[^\p{L}\p{N} '-]/gu,' ').trim();
        if (term) params.set('or','('+['track_title','artist_name','genre','release_title','description'].map(k=>k+'.ilike.*'+term+'*').join(',')+')');
      }
      const res = await fetch(project + '/rest/v1/rp_public_music_catalogue?' + params,
        {headers:{...apiHeaders(key),Prefer:'count=exact'},cache:'no-store',signal:AbortSignal.timeout(10000)});
      if (!res.ok) throw Error();
      const data = await res.json();
      if (!Array.isArray(data)) throw Error();
      rows = data;
      count = Number.parseInt(res.headers.get('content-range')?.split('/')[1]??'',10);
      if (!Number.isSafeInteger(count)) count = start+rows.length;
    } catch { cataloguePartial = true; }
  }
  // Keep existing Blob/repository releases visible while the Supabase catalogue is empty.
  // Supabase-published entries take precedence where the same track ID exists.
  const entries = new Map<string, CatalogueEntry>();
  for (const entry of legacyFiltered) entries.set(entry.id, entry);
  for (const row of rows) entries.set(row.track_id, {
    id: row.track_id, title: row.track_title, artist: row.artist_name || 'Red Planet Artist',
    album: row.release_title, genre: row.genre ?? 'Unspecified', description: row.description ?? '',
    releaseDate: row.release_date ?? row.published_at ?? '', row,
  });

  const filtered = [...entries.values()];
  filtered.sort((a, b) => {
    // Preserve the database ordering of equal dates so successive pages agree.
    if (sort === 'artist') return a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title);
    if (sort === 'title') return a.title.localeCompare(b.title);
    return b.releaseDate.localeCompare(a.releaseDate);
  });
  const total = count + legacyFiltered.length;
  const pageEntries = filtered.slice(offset-start,offset-start+limit);
  const tracks = pageEntries.map(entry => {
    if (entry.legacyTrack) return entry.legacyTrack;
    if (!entry.row || !isMusicUUID(entry.row.track_id)) return null;
    const media = '/api/tracks?deliver='+entry.row.track_id+'&asset=';
    const audioUrl = media+'audio';
    const coverUrl = entry.row.artwork_delivery_path ? media+'artwork' : undefined;
    return {
      id: entry.row.track_id, title: entry.row.track_title, duration: durationLabel(entry.row.duration_seconds),
      description: entry.row.description ?? '', audioUrl, coverUrl: coverUrl ?? undefined,
      artist: entry.row.artist_name || 'Red Planet Artist', album: entry.row.release_title,
      genre: entry.row.genre ?? 'Unspecified', releaseDate: entry.row.release_date ?? entry.row.published_at ?? undefined,
      featured: false, streamingStandard: 'Red Planet published delivery', mediaType: 'audio' as const,
      albumId:entry.row.album_id ?? undefined, releaseId:entry.row.release_id,
      explicitContent: entry.row.explicit_content, trackNumber: entry.row.track_number,
      releaseSlug: entry.row.release_slug, releaseType: entry.row.release_type,
    };
  }).filter((track): track is NonNullable<typeof track> => Boolean(track));

  const storage = rows.length && legacy.length ? 'mixed' : rows.length ? 'supabase' : uploaded.length ? 'cloud' : 'bundle';
  return response(request, {
    status: 'success', cataloguePartial, totalTracks: total, returned: tracks.length, limit, offset, tracks, storage,
    message: tracks.length ? undefined : 'No playable releases are published yet.',
    timestamp: new Date().toISOString(),
  });
}
