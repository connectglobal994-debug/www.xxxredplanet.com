import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playableCatalogue, listeningSet, musicRequest, starterDraft } from '../lib/musicAssistant.ts';
import { validatedMessages } from '../lib/aiModelAccess.ts';

const track = {
  id: 'entry-01', title: 'Opener', artist: 'Example', genre: 'Pop',
  audioUrl: 'https://example.invalid/signed?token=fixture',
  coverUrl: 'https://example.invalid/image', description: 'Excluded metadata',
};

test('listening set stays within the loaded catalogue and prefers related titles', () => {
  const other = { ...track, id: 'b', artist: 'Other', genre: 'Jazz' };
  const sameGenre = { ...other, id: 'c', genre: 'Pop' };
  const sameArtist = { ...track, id: 'd', genre: 'Soul' };
  const source = Object.freeze([other, sameGenre, track, sameArtist]);
  assert.deepEqual(listeningSet(source, track.id), [track, sameArtist, sameGenre]);
  assert.deepEqual(listeningSet([track], 'no-longer-available'), [track]);
  assert.deepEqual(listeningSet([], ''), []);
});

test('malformed and duplicate entries do not enter playback', () => {
  assert.deepEqual(playableCatalogue(null), []);
  assert.deepEqual(playableCatalogue([null, {}, { ...track, audioUrl: '//bad.invalid' },
    { ...track, audioUrl: 'data:text/html,invalid' }, track, track,
    { ...track, id: 'b', audioUrl: '/audio/song.mp3' }]).map(item => item.id), [track.id, 'b']);
});

test('no chat request without consent or with private-looking fields', () => {
  assert.equal(musicRequest('win', true, [track], '', false), null);
  for (const text of ['https://example.invalid/', 'token=fixture', 'password: example', 'Bearer example',
    'person@example.invalid', 'sk-fictional', '+1 202 555 0183', 'x'.repeat(401)]) {
    assert.equal(musicRequest('deblaq', true, [track], text, true), null);
    assert.equal(musicRequest('tv', false, [{ ...track, artist: text }], '', true), null);
  }
});

test('chat receives a bounded text prompt with credits, never storage URLs, IDs or media', () => {
  const body = musicRequest('tv', false, [track], 'Warm mood', true);
  assert.equal(body.allowExternalLLM, true);
  assert.equal(body.answerDepth, 'concise');
  assert.deepEqual(validatedMessages(body.messages), body.messages);
  const prompt = body.messages[0].content;
  for (const expected of ['Warm mood', 'Opener', 'Example', 'RNN TV', 'running order']) assert.ok(prompt.includes(expected));
  assert.doesNotMatch(JSON.stringify(body), /entry-01|https:|token|Excluded metadata|coverUrl|audioUrl/);
});

test('drafting remains available without playable releases and respects office context', () => {
  assert.match(starterDraft('win', false, [track]), /repeat/);
  assert.match(starterDraft('deblaq', false, [track]), /rights/);
  assert.match(starterDraft('tv', false, [track]), /Cue/);
  for (const location of ['win', 'deblaq', 'tv']) {
    assert.match(starterDraft(location, true, []), /\[track title\]/);
    assert.match(musicRequest(location, true, [], '', true).messages[0].content, /placeholders/);
  }
});

test('TV shares its existing catalogue, and drafting cannot publish or store in the browser', () => {
  const source = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  assert.match(source('app/tv/page.tsx'), /<MusicAssistant location="tv" tracks=\{tracks\}/);
  const assistant = source('components/MusicAssistant.tsx');
  assert.match(assistant, /player\.playSelection\(selection, first\)/);
  assert.match(assistant, /if \(tracks !== undefined\) return/);
  assert.doesNotMatch(assistant, /localStorage|sessionStorage|dangerouslySetInnerHTML|\/api\/(?:admin|office|social|tv|automations)\//);
  assert.deepEqual([...assistant.matchAll(/fetch\('([^']+)'/g)].map(m => m[1]).sort(), ['/api/chat', '/api/chat/status', '/api/tracks']);
});
