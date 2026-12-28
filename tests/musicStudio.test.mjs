import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { NextRequest } from 'next/server.js';
import { groupAlbums, playbackCredit } from '../lib/musicLibrary.ts';
import { delivery, decide } from '../public/music-review.mjs';

const albumId='66aa6201-ffff-4444-8444-111111111111', id='66aa6201-ffff-4444-8444-111111111112';
const first={title:'First',album:'Session',albumId,trackNumber:1},second={...first,title:'Second',trackNumber:2};

test('album grouping uses public identifiers and the chosen running order',()=>{
  const groups=groupAlbums([second,first,{...first,albumId:id},{album:'Session'},{title:'Single',releaseType:'single',releaseId:id}]);
  assert.equal(groups.length,2);
  assert.deepEqual(groups[0].tracks,[first,second]);
  assert.deepEqual(groups[1].tracks,[{...first,albumId:id}]);
});
test('seeks, duplicate updates and invalid playback clocks do not count as elapsed plays',()=>{
  assert.equal(playbackCredit(0,30,0.1),0);
  assert.equal(playbackCredit(0,0,1),0);
  assert.equal(playbackCredit(2,1,1),0);
  assert.equal(playbackCredit(NaN,30,1),0);
  assert.equal(playbackCredit(2,2.25,1),0.25);
  assert.equal(playbackCredit(2,2.25,0.2),0.2);
});

const file={name:'Approved.mp3',type:'audio/mpeg',size:10};
const item={id,updated_at:'2026-12-28T12:00:00.000Z'};
const cover=delivery({name:'Cover.jpg',type:'image/jpeg',size:10},true);
test('selection requires a supported approved delivery file within limits',()=>{
  assert.equal(delivery(undefined),null);
  for(const changed of [{name:'Broken.exe'},{type:'text/html'},{size:0},{size:104857601}])
    assert.equal(delivery({...file,...changed}),null);
  assert.equal(delivery(file,true),null);
  assert.equal(delivery(file).contentType,'audio/mpeg');
  assert.equal(cover.contentType,'image/jpeg');
});

function staff(outcome='ok') {
  const uploaded=[],removed=[],calls=[];
  const db={storage:{from(bucket){
    assert.equal(bucket,'rp-music-public');
    return {
      upload:async (path,_file,options)=>{
        assert.equal(options.upsert,false);
        if (outcome==='cover'&&path.startsWith('artwork/')) return {error:Error('cover error')};
        uploaded.push(path);return {};
      },
      remove:async paths=>{removed.push(...paths);return {data:paths};}
    };
  }},rpc:async (fn,p)=>{
    assert.equal(fn,'rp_decide_music');calls.push(p);
    if (outcome==='network') throw Error('lost response');
    if (outcome==='rejected') return {status:400,error:Error('changed')};
    return {data:p.p_decision,status:200};
  }};
  return {db,calls,uploaded,removed};
}

test('one version-bound RPC after staging delivery. No reviewer id supplied by browser',async()=>{
  const {db,calls,uploaded,removed}=staff();
  await decide(db,item,'publish','',delivery(file),cover,()=>{});
  assert.deepEqual(calls,[{p_submission:item.id,p_version:item.updated_at,p_decision:'publish',p_note:'',
    p_audio:uploaded[0],p_cover:uploaded[1]}]);
  assert.match(uploaded[0],/^releases\/[a-f0-9-]+\.mp3$/);
  assert.match(uploaded[1],/^artwork\/[a-f0-9-]+\.jpg$/);
  assert.deepEqual(removed,[]);
});

test('non-publishing reviewer decisions require a note and never upload files',async()=>{
  const {db,calls,uploaded}=staff();
  await assert.rejects(()=>decide(db,item,'rejected',' ',null,null,()=>{}));
  await decide(db,item,'needs_changes','Clear samples',delivery(file),cover,()=>{});
  assert.deepEqual(uploaded,[]);
  assert.equal(calls[0].p_note,'Clear samples');
  assert.equal(calls[0].p_audio,null);
});

test('clean staged copies on definitive rejection but preserve them on an ambiguous response',async()=>{
  for(const result of ['cover','rejected','network']) {
    const {db,uploaded,removed}=staff(result);
    await assert.rejects(()=>decide(db,item,'publish','',delivery(file),cover,()=>{}));
    assert.deepEqual(removed,result==='network'?[]:uploaded);
    assert.ok(uploaded.length);
  }
});

const hooks=registerHooks({resolve(name,context,next){
  if(name==='@/lib/tracks'||name==='@/lib/trackStorage')return {shortCircuit:true,
    url:'data:text/javascript,'+encodeURIComponent('export const TRACKS=[],getUploadedTracks=async()=>[];')};
  if(name.startsWith('@/lib/'))return {shortCircuit:true,url:new URL('../'+name.slice(2)+(name.endsWith('.mjs')?'':'.ts'),import.meta.url).href};
  return next(name==='next/server'?'next/server.js':name,context);
}});
const {GET}=await import('../app/api/tracks/route.ts');
hooks.deregister();
const base='https://music-fixture.supabase.co';
Object.assign(process.env,{VERCEL_ENV:'preview',SUPABASE_URL:base,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture'});
const call=search=>GET(new NextRequest('https://preview.invalid/api/tracks?'+search));
test('catalogue pages beyond 500 rows return metadata without mass signing',async t=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async input=>{
    const url=new URL(input);
    assert.equal(url.pathname,'/rest/v1/rp_public_music_catalogue');
    assert.equal(url.searchParams.get('offset'),'800');calls++;
    return Response.json([{track_id:id,album_id:albumId,track_title:'Song',release_title:'Session',track_number:2,
      release_type:'album',artist_name:'Artist',audio_delivery_path:'releases/fixture.mp3'}],{headers:{'Content-Range':'800-800/801'}});
  });
  const page=await (await call('limit=80&offset=800')).json();
  assert.equal(page.totalTracks,801);
  assert.equal(calls,1);
  assert.equal(page.tracks[0].audioUrl,'/api/tracks?deliver='+id+'&asset=audio');
  assert.equal(page.tracks[0].albumId,albumId);
  assert.equal(page.tracks[0].trackNumber,2);
  assert.doesNotMatch(JSON.stringify(page),/fixture\.mp3|token=/);
});

test('delivery only signs published paths and uses a fresh no-store 307 per media request',async t=>{
  let published=false,signs=0;
  t.mock.method(globalThis,'fetch',async input=>{
    const url=new URL(input);
    if(url.pathname==='/rest/v1/rp_public_music_catalogue'){
      assert.equal(url.searchParams.get('track_id'),'eq.'+id);
      return Response.json(published?[{audio_delivery_path:'releases/fixture.mp3'}]:[]);
    }
    assert.equal(url.pathname,'/storage/v1/object/sign/rp-music-public/releases/fixture.mp3');
    return Response.json({signedURL:'/object/sign/rp-music-public/releases/fixture.mp3?token=fixture'+(++signs)});
  });
  const query='deliver='+id+'&asset=audio';
  assert.equal((await call('deliver=../broken&asset=audio')).status,400);
  assert.equal((await call(query)).status,404);assert.equal(signs,0);
  published=true;
  for(const n of [1,2]){
    const response=await call(query);
    assert.equal(response.status,307);
    assert.match(response.headers.get('cache-control'),/no-store/);
    assert.equal(response.headers.get('location'),base+'/storage/v1/object/sign/rp-music-public/releases/fixture.mp3?token=fixture'+n);
  }
});
