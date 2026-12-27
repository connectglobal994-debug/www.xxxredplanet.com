import test from 'node:test';
import assert from 'node:assert/strict';
import {musicExtension,musicMime,verifyMusicObject,MUSIC_AUDIO_MAX,MUSIC_ARTWORK_MAX} from '../lib/musicFormats.ts';
test('normalize supported browser audio and artwork MIME aliases, preserving format correspondence',()=>{
 assert.equal(musicExtension('RELEASE.MP3'),'mp3');
 assert.equal(musicMime('audio','mp3','Audio/MP3; charset=binary'),'audio/mpeg');
 assert.equal(musicMime('audio','wav','audio/x-wav'),'audio/wav');
 assert.equal(musicMime('audio','m4a','audio/x-m4a'),'audio/mp4');
 assert.equal(musicMime('audio','flac','audio/x-flac'),'audio/flac');
 assert.equal(musicMime('artwork','jpg','image/pjpeg'),'image/jpeg');
 assert.equal(musicMime('artwork','png','image/x-png'),'image/png');
 assert.equal(musicMime('audio','mp3','audio/wav'),null);
 assert.equal(musicMime('audio','mp3','application/octet-stream'),null);
 assert.equal(musicMime('audio','mp3',''),null);
 assert.equal(musicMime('audio','mp4','video/mp4'),null);
 assert.equal(musicExtension('../master.mp3'),'');
 assert.equal(musicMime('audio','constructor','audio/mpeg'),null);
});
test('Supabase object-info metadata variants accept known audio and artwork',()=>{
 for(const info of [{size:100,content_type:'audio/mpeg'},{size:100,contentType:'audio/mpeg'},{size:100,mimetype:'audio/mpeg'},{content_length:'100',metadata:{content_type:'audio/mp3'}},{metadata:{size:100,mimetype:'audio/mpeg'}}]){
  assert.deepEqual(verifyMusicObject(info,'audio','mp3'),{ok:true,size:100,mime:'audio/mpeg'});
 }
 assert.deepEqual(verifyMusicObject({size:512,content_type:'image/webp'},'artwork','webp'),{ok:true,size:512,mime:'image/webp'});
});
test('storage verification rejects incorrect or absent MIME, conflicting metadata and size violations',()=>{
 for(const info of [{size:100,content_type:'audio/wav'},{size:100,content_type:'application/octet-stream'},{size:100},{size:100,content_type:'audio/mpeg',metadata:{mimetype:'image/png'}}]){
  assert.deepEqual(verifyMusicObject(info,'audio','mp3'),{ok:false,reason:'format'});
 }
 for(const size of [0,-1,0.5,MUSIC_AUDIO_MAX+1,true,'invalid'])assert.deepEqual(verifyMusicObject({size,content_type:'audio/mpeg'},'audio','mp3'),{ok:false,reason:'size'});
 assert.deepEqual(verifyMusicObject({size:MUSIC_ARTWORK_MAX+1,mimetype:'image/png'},'artwork','png'),{ok:false,reason:'size'});
});
