import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { hasSupabaseAdminConfig, supabaseAdmin } from '@/lib/supabaseAdmin';
import { databaseTargetAllowed } from '@/lib/deploymentDatabase.mjs';
import { isPublicSupabaseKey } from '@/lib/publicSupabaseKey';
import { encodedTVPath, tvStorageUrl, tvProgramReleased, selectTVProgram, publicStoryUrl, verifiedLiveUrl } from '@/lib/tvPlaybackPolicy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_ORIGINS = new Set(['https://xxxredplanet.com', 'https://www.xxxredplanet.com']);
const SUPABASE_URL = process.env.SUPABASE_URL?.endsWith('/') ? process.env.SUPABASE_URL.slice(0, -1) : process.env.SUPABASE_URL;
const PUBLIC_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
const VIDEO_BUCKET = 'rp-tv-media';

type ChannelRow = { id: string; slug: string; title: string; description: string | null; category: string; channel_type: 'on_demand' | 'scheduled' | 'live' };
type ProgramRow = { id: string; channel_id: string; title: string; description: string | null; media_asset_id: string | null; poster_asset_id: string | null; program_type: string; published_at: string | null; scheduled_at: string | null };
type TvArticleRow = { id: string; title: string; slug: string; category: string; summary: string; source_name: string | null; source_url: string | null; published_at: string | null };
type NewsArticleRow = { id: string; title: string; summary: string; url: string; source: string; category: string; published_at: string | null };
type MediaAssetRow = { id: string; object_path: string; mime_type: string; media_type: 'video' | 'image' | 'audio' | 'document'; };

function cors(request: NextRequest, response: NextResponse) {
  response.headers.set('Vary', 'Origin');
  const origin = request.headers.get('origin');
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    response.headers.set('Access-Control-Allow-Headers', 'apikey, authorization, content-type');
    response.headers.set('Access-Control-Max-Age', '86400');
  }
  return response;
}
function json(request: NextRequest, body: unknown, status = 200) {
  return cors(request, NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } }));
}
export async function OPTIONS(request: NextRequest) { return cors(request, new NextResponse(null, { status: 204 })); }

function publicHeaders() {
  const key = PUBLIC_KEY || '';
  return { apikey: key, ...(key.startsWith('sb_') ? {} : { Authorization: 'Bearer ' + key }) };
}
async function publicRows<T>(path: string): Promise<T[]> {
  if (!SUPABASE_URL || !PUBLIC_KEY) throw new Error('Public Supabase configuration is unavailable.');
  const response = await fetch(SUPABASE_URL + '/rest/v1/' + path, {
    headers: publicHeaders(), cache: 'no-store', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('Public TV query failed (' + response.status + ').');
  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) throw new Error('Invalid TV response.');
  return rows as T[];
}
async function signTVAsset(objectPath: string): Promise<string | null> {
  if (!SUPABASE_URL || !hasSupabaseAdminConfig()) return null;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  const safePath = encodedTVPath(objectPath);
  if (!safePath) return null;
  const response = await fetch(SUPABASE_URL + '/storage/v1/object/sign/' + VIDEO_BUCKET + '/' + safePath, {
    method: 'POST', headers: { apikey: key, ...(key.startsWith('sb_') ? {} : { Authorization: 'Bearer ' + key }), 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 3600 }), cache: 'no-store', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) { console.error('TV media signing failed:', response.status); return null; }
  const body = await response.json().catch(() => ({})) as { signedURL?: unknown; signedUrl?: unknown };
  const signed = typeof body.signedURL === 'string' ? body.signedURL : typeof body.signedUrl === 'string' ? body.signedUrl : null;
  if (!signed) return null;
  return tvStorageUrl(signed, SUPABASE_URL, objectPath,'sign');
}

export async function GET(request: NextRequest) {
  if (!SUPABASE_URL || !PUBLIC_KEY || !isPublicSupabaseKey(PUBLIC_KEY) ||
    !databaseTargetAllowed(process.env, new URL(request.url).hostname)) return json(request, { status: 'not_configured', message: 'TV public catalogue configuration is unavailable.' }, 503);
  try {
    // News, on-demand media and live video can fail independently.
    const unavailable = new Set<'tvNews' | 'news' | 'media' | 'live'>();
    const [channels, programs, tvArticles, newsArticles] = await Promise.all([
      publicRows<ChannelRow>('tv_channels?select=id,slug,title,description,category,channel_type&status=eq.published&order=created_at.asc&limit=100'),
      publicRows<ProgramRow>('tv_programs?select=id,channel_id,title,description,media_asset_id,poster_asset_id,program_type,published_at,scheduled_at&status=eq.published&order=published_at.desc&limit=200'),
      publicRows<TvArticleRow>('tv_articles?select=id,title,slug,category,summary,source_name,source_url,published_at&status=eq.published&order=published_at.desc&limit=50').catch(() => { unavailable.add('tvNews'); return []; }),
      publicRows<NewsArticleRow>('news_articles?select=id,title,summary,url,source,category,published_at&published=eq.true&order=published_at.desc&limit=50').catch(() => { unavailable.add('news'); return []; }),
    ]);

    // Approved private media can be signed when the privileged Production key exists.
    // Public catalogue and schedule reads do not depend on that credential.
    const channelIds = new Set(channels.map(c => c.id));
    const eligible = programs.filter(p => channelIds.has(p.channel_id));
    const now = Date.now();
    const assetIds = [...new Set(eligible.filter(p => tvProgramReleased(p, now)).flatMap((program) => [program.media_asset_id, program.poster_asset_id])
      .filter((id): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)))];
    const assetUrls = new Map<string, {url:string;type:string}>();
    if (assetIds.length && hasSupabaseAdminConfig()) {
      const assets = await supabaseAdmin<MediaAssetRow[]>('media_assets?select=id,object_path,mime_type,media_type'
        + '&id=in.(' + assetIds.join(',') + ')&department=eq.tv&moderation_status=eq.approved&visibility=eq.public',
        { signal: AbortSignal.timeout(10000) }
      ).catch(() => { unavailable.add('media'); return []; });
      const signed = await Promise.all(assets.filter((asset) =>
        (asset.media_type === 'video' && asset.mime_type.startsWith('video/'))
        || (asset.media_type === 'image' && asset.mime_type.startsWith('image/'))
      ).map(async (asset) => [asset.id, await signTVAsset(asset.object_path).catch(()=>null), asset.media_type] as const));
      for (const [id, url, type] of signed) {
        if (url) assetUrls.set(id, { url, type });
        else unavailable.add('media');
      }
    }

    const media = (id: string | null, type: string) => {
      const asset = id ? assetUrls.get(id) : undefined;
      return asset?.type === type ? asset.url : null;
    };
    const providerEnabled = Boolean(process.env.MUX_TOKEN_ID && process.env.MUX_TOKEN_SECRET && process.env.MUX_WEBHOOK_SIGNING_SECRET);
    type LiveRow = { channel_id: string; status: string; playback_id: string; playback_policy: string; test_mode: boolean };
    let streams: LiveRow[] = [];
    if (providerEnabled && hasSupabaseAdminConfig() && channels.some(c => c.channel_type === 'live')) {
      streams = await supabaseAdmin<LiveRow[]>(
        'rp_tv_live_streams?provider=eq.mux&status=eq.active&select=channel_id,status,playback_id,playback_policy,test_mode&limit=100',
        { signal: AbortSignal.timeout(10000) }
      ).catch(() => { unavailable.add('live'); return []; });
    }
    const publicPrograms = eligible.map((program) => ({
      id: program.id, channelId: program.channel_id, title: program.title, description: program.description,
      programType: program.program_type, publishedAt: program.published_at, scheduledAt: program.scheduled_at,
      mediaUrl: tvProgramReleased(program, now) ? media(program.media_asset_id, 'video') : null,
      posterUrl: tvProgramReleased(program, now) ? media(program.poster_asset_id, 'image') : null,
    }));
    const publicChannels = channels.map((channel) => {
      const channelPrograms = publicPrograms.filter((program) => program.channelId === channel.id);
      const live = channel.channel_type === 'live';
      const currentProgram = selectTVProgram(channelPrograms, live, now);
      const stream = live ? streams.find(s => s.channel_id === channel.id) : undefined;
      const videoUrl = live
        ? (currentProgram && verifiedLiveUrl(stream, process.env.VERCEL_ENV === 'preview', providerEnabled))
        : currentProgram?.mediaUrl ?? null;
      return {
        id: channel.id, slug: channel.slug, title: channel.title,
        subtitle: currentProgram?.title ?? channel.description ?? '', description: channel.description,
        category: channel.category, channelType: channel.channel_type,
        videoUrl, testStream: Boolean(videoUrl && stream?.test_mode),
        posterUrl: currentProgram?.posterUrl ?? null, currentProgram, programs: channelPrograms,
      };
    });

    const tvFeed = tvArticles.map((article) => ({
      id: 'tv-' + article.id, title: article.title, slug: article.slug, category: article.category,
      summary: article.summary, source: article.source_name,
      sourceUrl: publicStoryUrl(article.source_url), publishedAt: article.published_at,
    }));
    const newsFeed = newsArticles.map((article) => ({
      id: 'news-' + article.id, title: article.title, slug: article.id, category: article.category,
      summary: article.summary, source: article.source, sourceUrl: publicStoryUrl(article.url),
      publishedAt: article.published_at,
    }));
    const seen = new Set<string>();
    const articles = [...tvFeed, ...newsFeed]
      .sort((a, b) => Date.parse(b.publishedAt ?? '') - Date.parse(a.publishedAt ?? ''))
      .filter((article) => {
        const raw = (article.sourceUrl || article.title).trim().toLowerCase();
        const key = raw.endsWith('/') ? raw.slice(0, -1) : raw;
        if (seen.has(key)) return false;
        seen.add(key); return true;
      }).slice(0, 50);

    return json(request, {
      status: 'ok', unavailable: [...unavailable], channels: publicChannels, programs: publicPrograms, articles,
      counts: { channels: publicChannels.length, programs: publicPrograms.length, articles: articles.length },
      liveProvider: providerEnabled ? 'configured' : 'requires-configuration',
      mediaSigning: hasSupabaseAdminConfig() ? 'available' : 'requires-production-secret',
      timestamp: new Date().toISOString(),
    });
  } catch {
    console.error('TV catalogue retrieval failed');
    return json(request, { status: 'unavailable', message: 'TV catalogue is temporarily unavailable.' }, 503);
  }
}
