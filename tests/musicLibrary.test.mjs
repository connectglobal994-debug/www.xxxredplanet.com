import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { afterTrack, formatMusicTime, insertNext, matchesTrack, readSavedTracks, shuffledTracks } from '../lib/musicLibrary.ts';
import { musicDeliveryUrl, storagePath } from '../lib/musicStorage.ts';

const a = { id: 'a', title: 'Song', artist: 'Test Artist', genre: 'Soul' };
const b = { id: 'b' };
const c = { id: 'c' };

test('play next reorders without duplicate entries or mutating the source', () => {
  const source = Object.freeze([a, b, c]);
  assert.deepEqual(insertNext(source, a, c), [a, c, b]);
  assert.deepEqual(insertNext(source, b, a), [b, a, c]);
  assert.equal(insertNext(source, a, a), source);
  assert.deepEqual(insertNext([], null, c), [c]);
  assert.deepEqual(shuffledTracks(source, () => 0), [b, c, a]);
});

test('queue stops by default and repeats only on request', () => {
  assert.equal(afterTrack([a,b], a, 'off'), b);
  assert.equal(afterTrack([a,b], b, 'off'), null);
  assert.equal(afterTrack([a,b], b, 'all'), a);
  assert.equal(afterTrack([a,b], b, 'one'), b);
  assert.equal(afterTrack([a,b], c, 'all'), null);
});

test('search and saved IDs tolerate missing fields and invalid browser state', () => {
  assert.equal(matchesTrack(a, '  aRTist '), true);
  assert.equal(matchesTrack(a, 'soul'), true);
  assert.equal(matchesTrack(b, 'soul'), false);
  assert.deepEqual(readSavedTracks('["a","a",null,"",12,{},"b"]'), ['a','b']);
  assert.deepEqual(readSavedTracks('bad-json'), []);
  assert.deepEqual(readSavedTracks(null), []);
  assert.equal(formatMusicTime(125.9), '2:05');
  assert.equal(formatMusicTime(NaN), '0:00');
});

const project = 'https://project.example';
const path = 'artist/submission/audio.mp3';
const upload = '/object/upload/sign/rp-music-private/' + path;
const publish = '/object/sign/rp-music-public/' + path;

test('accepts project-scoped signed storage paths with embedded or separate tokens', () => {
  assert.equal(musicDeliveryUrl(project, path, 'upload', upload, 'abc'), project + '/storage/v1' + upload + '?token=abc');
  const url = project + '/storage/v1' + publish + '?token=xyz';
  assert.equal(musicDeliveryUrl(project, path, 'publish', publish + '?token=xyz'), url);
  assert.equal(musicDeliveryUrl(project, path, 'publish', url), url);
  assert.equal(storagePath('artist/cover art.jpg'), 'artist/cover%20art.jpg');
});

test('never hands out links for another project, account, object, bucket or unsigned path', () => {
  for (const invalid of [upload, publish, upload.replace('artist', 'other'), upload.replace('audio.mp3', 'artwork.png'),
    'https://external.example/storage/v1' + upload, upload.replace('private', 'public')]) {
    assert.equal(musicDeliveryUrl(project, path, 'upload', invalid, invalid === upload ? undefined : 'abc'), null);
  }
  assert.equal(storagePath('artist/../other'), null);
  assert.equal(storagePath('artist//other'), null);
});

test('uploaded catalogue references bundled audio and artwork', () => {
  const tracks = JSON.parse(readFileSync(new URL('../data/uploaded-tracks.json', import.meta.url), 'utf8'));
  for (const track of tracks) {
    for (const key of ['audioUrl', 'coverUrl']) {
      assert.ok(statSync(new URL('../public' + track[key], import.meta.url)).size > 0);
    }
  }
});
