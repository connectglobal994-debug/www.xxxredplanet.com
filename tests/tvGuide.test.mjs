import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { NextRequest } from 'next/server.js';
import { TV_DESKS, PROPOSED_DAY, tvClock, tvDate, tvHour } from '../lib/tvGuide.ts';
import { publicStoryUrl, verifiedLiveUrl } from '../lib/tvPlaybackPolicy.ts';

test('the draft guide covers all four RNN desks and every Nairobi minute exactly once', () => {
  assert.deepEqual([...new Set(PROPOSED_DAY.map(slot => slot.slug))], Object.keys(TV_DESKS));
  assert.deepEqual(PROPOSED_DAY.map(slot => slot.start), [0, 6, 9, 12, 14, 17, 20]);
  assert.equal(tvHour(24), '00:00');
  const midnight = Date.parse('2026-12-29T00:00:00+03:00');
  for (let minute = 0; minute < 1440; minute++) {
    const clock = tvClock(new Date(midnight + minute * 60000));
    const matches = PROPOSED_DAY.filter(s => minute >= s.start * 60 && minute < s.end * 60);
    assert.equal(matches.length, 1);
    assert.equal(matches[0], PROPOSED_DAY[clock.index]);
  }
  assert.equal(tvClock(new Date(midnight - 1)).next, 0);
  assert.equal(tvClock(new Date(midnight)).time, '00:00');
  assert.equal(tvDate('malformed'), null);
  assert.match(tvDate('2026-12-28T21:00:00Z'), /29 Dec 2026.*00:00 EAT/);
});

test('source links require HTTPS without credentials and live streams require an explicit mode', () => {
  for (const url of ['https://user:pass@fixture.invalid', 'http://fixture.invalid/', 'javascript:test', null]) {
    assert.equal(publicStoryUrl(url), null);
  }
  assert.equal(publicStoryUrl('https://fixture.invalid/story'), 'https://fixture.invalid/story');
  const stream = { status: 'active', playback_policy: 'public', playback_id: 'fixture123' };
  assert.equal(verifiedLiveUrl(stream, false, true), null);
  assert.equal(verifiedLiveUrl({ ...stream, playback_id: undefined, test_mode: false }, true, true), null);
});

// Invoke the real Next handler against isolated responses. No network or account required.
Object.assign(process.env, {
  VERCEL_ENV: 'preview', SUPABASE_URL: 'https://fixture.invalid',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture', SUPABASE_SECRET_KEY: 'sb_secret_fixture',
  MUX_TOKEN_ID: 'fixture', MUX_TOKEN_SECRET: 'fixture', MUX_WEBHOOK_SIGNING_SECRET: 'fixture',
});
const hook = registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'server-only') return { shortCircuit: true, url: 'data:text/javascript,export {}' };
  if (specifier.startsWith('@/lib/')) {
    const path = specifier.slice(2) + (specifier.endsWith('.mjs') ? '' : '.ts');
    return { shortCircuit: true, url: new URL('../' + path, import.meta.url).href };
  }
  return next(specifier === 'next/server' ? 'next/server.js' : specifier, context);
} });
const { GET } = await import('../app/api/tv/route.ts');
hook.deregister();

const asset = '01111111-1111-4111-8111-111111111111';
const video = { id: 'video', channel_id: 'one', media_asset_id: asset, program_type: 'episode',
  scheduled_at: null, published_at: '2020-01-01T10:00:00Z' };
const stream = { channel_id: 'one', playback_policy: 'public', test_mode: true,
  status: 'active', playback_id: 'fixture123' };
async function catalogue(t, { channelType = 'scheduled', programs = [video], errors = [], channels = true } = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async raw => {
    const url = new URL(raw);
    calls.push(url);
    const table = url.pathname.split('/').pop();
    if (errors.includes(table)) return new Response(null, { status: 503 });
    switch (table) {
      case 'tv_channels': return Response.json(channels ? [{ id: 'one', channel_type: channelType }] : []);
      case 'tv_programs': return Response.json(programs);
      case 'tv_articles': return Response.json([]);
      case 'news_articles': return Response.json([{ id: 'news', title: 'Fixture story', url: 'https://fixture.invalid/story' }]);
      case 'rp_tv_live_streams': return Response.json([stream]);
      case 'media_assets': return Response.json([{ id: asset, media_type: 'video', mime_type: 'video/mp4', object_path: 'one/video.mp4' }]);
      case 'video.mp4': return Response.json({ signedURL: '/object/sign/rp-tv-media/one/video.mp4?token=fixture' });
      default: throw new Error('Unexpected request');
    }
  });
  const response = await GET(new NextRequest('https://preview.invalid/api/tv'));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  for (const call of calls.filter(url => /\/(tv_channels|tv_programs|tv_articles)$/.test(url.pathname))) {
    assert.equal(call.searchParams.get('status'), 'eq.published');
  }
  return { ...await response.json(), calls };
}

test('empty production catalogue stays empty and unpublished channel references are never signed', async t => {
  const result = await catalogue(t, { channels: false });
  assert.deepEqual(result.channels, []);
  assert.deepEqual(result.programs, []);
  assert.equal(result.calls.length, 4);
  assert.equal(result.articles.length, 1);
});

test('a news outage preserves eligible TV playback while future programmes sharing the same asset stay locked', async t => {
  const future = '2999-01-01T10:00:00Z';
  const result = await catalogue(t, { errors: ['news_articles'], programs: [
    { ...video, id: 'future', scheduled_at: future }, { ...video, id: 'delayed', published_at: future }, video,
  ] });
  assert.deepEqual(result.unavailable, ['news']);
  assert.equal(result.channels[0].currentProgram.id, 'video');
  assert.match(result.channels[0].videoUrl, /\/rp-tv-media\/one\/video.mp4/);
  assert.equal(result.programs[0].mediaUrl, null);
  assert.equal(result.programs[1].mediaUrl, null);
  const query = result.calls.find(url => url.pathname.endsWith('/media_assets')).searchParams;
  assert.equal(query.get('department'), 'eq.tv');
  assert.equal(query.get('moderation_status'), 'eq.approved');
  assert.equal(query.get('visibility'), 'eq.public');
});

test('a failed media check retains published schedule and editorial data without playback', async t => {
  const result = await catalogue(t, { errors: ['media_assets'] });
  assert.deepEqual(result.unavailable, ['media']);
  assert.equal(result.channels[0].videoUrl, null);
  assert.equal(result.programs.length, 1);
  assert.equal(result.articles.length, 1);
});

test('an active provider without a published live event cannot open the player', async t => {
  const result = await catalogue(t, { channelType: 'live', programs: [] });
  assert.equal(result.channels[0].videoUrl, null);
});

test('a due live event needs no VOD file and preview streams are marked for viewers', async t => {
  const result = await catalogue(t, { channelType: 'live', programs: [
    { ...video, program_type: 'live_event', media_asset_id: null },
  ] });
  assert.equal(result.channels[0].videoUrl, 'https://stream.mux.com/fixture123.m3u8');
  assert.equal(result.channels[0].testStream, true);
});
