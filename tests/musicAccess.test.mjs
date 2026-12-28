import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { NextRequest } from 'next/server.js';
import { PRODUCTION_DATABASE_HOST } from '../lib/deploymentDatabase.mjs';
import { readFileSync } from 'node:fs';

// No network. The production target check still runs against simulated fetch.
const db='https://'+PRODUCTION_DATABASE_HOST,origin='https://studio.invalid';
const album='bb9ea75c-b948-45d2-8fce-4cdb01edc946',user='04ffd72c-eccc-4fdf-b7fb-6ca71ef3fab6';
const track='04ffd72c-eccc-4fdf-b7fb-6ca71ef3fab7';
const file='releases/'+track+'.mp3';
const one={position_no:1,expected:1,title:'Sample',delivery_path:file};
Object.assign(process.env,{SUPABASE_URL:db,SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
  SUPABASE_SECRET_KEY:'sb_secret_fixture',VERCEL_ENV:'production',RP_STUDIO_DOWNLOADS_ENABLED:'false'});
const hook=registerHooks({resolve(name,context,next){
  if(name.startsWith('@/lib/'))return {shortCircuit:true,
    url:new URL('../'+name.slice(2)+(name.endsWith('.mjs')?'':'.ts'),import.meta.url).href};
  return next(name==='next/server'?'next/server.js':name,context);
}});
const {GET}=await import('../app/api/music/downloads/route.ts');
const {POST}=await import('../app/api/music/plays/route.ts');
hook.deregister();

const account={cookie:'rp_access_token=fixture'};
const download=(params='albumId='+album,signed=true)=>GET(new NextRequest(origin+'/api/music/downloads?'+params,
  {headers:signed?account:{}}));
const play=(body={trackId:track},headers={})=>POST(new NextRequest(origin+'/api/music/plays',{
  method:'POST',body:JSON.stringify(body),headers:{origin,'content-type':'application/json',...account,...headers}
}));

function setup(t,rows=[]){
  const rpc=[],signed=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    const {pathname,origin:host}=new URL(url);
    assert.equal(host,db);
    if(pathname==='/auth/v1/user')return Response.json({id:user});
    const body=JSON.parse(options.body);
    if(pathname.startsWith('/rest/v1/rpc/')){
      rpc.push([pathname.split('/').pop(),body]);
      return Response.json(rows);
    }
    signed.push(body.expiresIn);
    assert.equal(pathname,'/storage/v1/object/sign/rp-music-public/'+file);
    assert.equal(options.headers.apikey,'sb_publishable_fixture');
    return Response.json({signedURL:'/object/sign/rp-music-public/'+file+'?token=fixture'});
  });
  return {rpc,signed};
}

test('plays use the verified account, reject caller identity, cross-site, oversized and invalid events',async t=>{
  const {rpc}=setup(t);
  assert.equal((await play(undefined,{cookie:''})).status,401);
  assert.equal((await play(undefined,{origin:'https://unrelated.invalid'})).status,403);
  for(const body of [null,{trackId:'bad'},{trackId:track,listener:user},{trackId:track,amount:10},{trackId:'x'.repeat(257)}])
    assert.equal((await play(body)).status,400);
  const p=await play();
  assert.equal(p.status,204);
  assert.deepEqual(rpc,[['rp_music_play',{p_listener:user,p_track:track}]]);
});

test('downloads require one album id, authenticated account, production and a separately configured feature',async t=>{
  const {rpc,signed}=setup(t,[one]);
  assert.equal((await download(undefined,false)).status,401);
  assert.equal((await download('albumId='+album+'&buyer='+user)).status,400);
  assert.equal((await download()).status,403);
  process.env.RP_STUDIO_DOWNLOADS_ENABLED='true';
  process.env.VERCEL_ENV='preview';
  assert.equal((await download()).status,403);
  process.env.VERCEL_ENV='production';
  process.env.RP_STUDIO_DOWNLOADS_ENABLED='false';
  assert.deepEqual([rpc,signed],[[],[]]);
});

test('future verified access is all-or-nothing, buyer bound, short-lived and limited to published delivery copies',async t=>{
  const rows=[];
  const {rpc,signed}=setup(t,rows);
  process.env.RP_STUDIO_DOWNLOADS_ENABLED='true';
  try {
    assert.equal((await download()).status,403);
    for(const change of [{expected:2},{position_no:2},{delivery_path:'private/master.mp3'},{delivery_path:'../file.mp3'}]){
      rows[0]={...one,...change};
      assert.equal((await download()).status,403);
    }
    assert.deepEqual(signed,[]);
    rows[0]=one;
    const result=await download();
    assert.equal(result.status,200);
    assert.match(result.headers.get('cache-control'),/private, no-store/);
    const data=await result.json();
    assert.equal(data.files.length,1);
    assert.match(data.files[0].url,/download=Red-Planet-1.mp3/);
    assert.deepEqual(signed,[120]);
    assert.equal(rpc.length,6);
    for(const entry of rpc)assert.deepEqual(entry,['rp_album_delivery',{p_album:album,p_buyer:user}]);
  }finally{process.env.RP_STUDIO_DOWNLOADS_ENABLED='false';}
});

test('database checks published track and daily uniqueness, live buyer identity, opt-in, order and completeness',()=>{
  const sql=readFileSync(new URL('../supabase/migrations/20261229021000_studio_signals.sql',import.meta.url),'utf8');
  for(const check of ['on conflict(track_id,play_day,listener) do nothing','r.published','ac.revoked_at is null',
    'ac.buyer=p_buyer',"o.status='paid'","o.manifest->'downloads'='true'::jsonb",'ac.receipt_ref<>o.session_id',
    's.track_number=song.ordinality','d.required=(select count(*) from deliveries)','from public,anon,authenticated'])
    assert.ok(sql.includes(check));
});
