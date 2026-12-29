import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {registerHooks} from 'node:module';
import {NextRequest} from 'next/server.js';
import {creditChange,creditRoles} from '../lib/musicCredits.ts';

const user=randomUUID(),order=randomUUID(),track=randomUUID(),profile=randomUUID(),credit=randomUUID();
const origin='https://studio-preview.vercel.app',db='https://jizyoxviuaegmihezaih.supabase.co';
Object.assign(process.env,{VERCEL_ENV:'preview',SUPABASE_URL:db,SUPABASE_SECRET_KEY:'sb_secret_fixture',
  SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture'});
const hook=registerHooks({resolve(name,ctx,next){
  if(name.startsWith('@/lib/'))return {shortCircuit:true,url:new URL('../'+name.slice(2)+'.ts',import.meta.url).href};
  return next(name==='next/server'?'next/server.js':name,ctx);
}});
const {GET,POST}=await import('../app/api/music/credits/route.ts');
hook.deregister();

const request={action:'request',order,track,profile,role:'Producer'};
function req(body,query='',signed=true,from=origin){
  const headers={origin:from,'content-type':'application/json'};
  if(signed)headers.authorization='Bearer fixture';
  return new NextRequest(origin+'/api/music/credits'+query,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined});
}
function stub(t,getResult){
  const calls=[];
  t.mock.method(globalThis,'fetch',async(input,options={})=>{
    const url=new URL(input);
    assert.equal(url.origin,db);
    if(url.pathname==='/auth/v1/user')return Response.json({id:user});
    assert.equal(options.method,'POST');
    assert.equal(options.cache,'no-store');
    assert.ok(url.pathname.startsWith('/rest/v1/rpc/'));
    const call={rpc:url.pathname.split('/').pop(),body:JSON.parse(options.body)};
    calls.push(call);
    return Response.json(getResult(call));
  });
  return calls;
}

test('credit requests have a fixed role vocabulary and cannot assign identities, prices or approvals',()=>{
  for(const role of creditRoles)assert.deepEqual(creditChange({...request,role}),{...request,role});
  for(const patch of [{order:'invalid'},{role:'Label owner'},{profile:null},{user_id:user},{status:'accepted'},
    {role:'Producer\n'},{royalty:1},{marketing_opt_in:true},{credit}]){
    assert.equal(creditChange({...request,...patch}),null);
  }
  for(const action of ['accept','decline','revoke','withdraw']){
    assert.deepEqual(creditChange({action,credit}),{action,credit});
    assert.equal(creditChange({action,credit,profile}),null);
  }
});
test('signed-in requests use the account verified by Supabase and never expose service errors',async t=>{
  const calls=stub(t,()=>credit);
  assert.equal((await POST(req(request,'',false))).status,401);
  assert.equal((await POST(req(request,'',true,'https://other.example'))).status,403);
  assert.equal((await POST(req({...request,extra:'x'.repeat(1200)}))).status,400);
  assert.equal((await POST(req({...request,p_user:randomUUID()}))).status,400);
  assert.equal(calls.length,0);
  assert.deepEqual(await (await POST(req(request))).json(),{id:credit});
  assert.deepEqual(calls[0],{rpc:'rp_music_credit_action',body:{p_user:user,p_action:'request',p_credit:null,
    p_order:order,p_track:track,p_profile:profile,p_role:'Producer'}});
  for(const action of ['accept','decline','revoke','withdraw']){
    assert.equal((await POST(req({action,credit}))).status,200);
    assert.deepEqual(calls.at(-1).body,{p_user:user,p_action:action,p_credit:credit,p_order:null,p_track:null,p_profile:null,p_role:null});
  }
});
test('stale or unauthorized decisions cannot be marked successful',async t=>{
  stub(t,()=>null);
  assert.equal((await POST(req({action:'accept',credit}))).status,409);
  assert.equal((await GET(req(null,'?view=order&order='+order))).status,404);
  assert.equal((await GET(req(null,'?view=inbox',false))).status,401);
  assert.equal((await GET(req(null,'?view=inbox&order='+order))).status,400);
  process.env.VERCEL_ENV='production';
  try{assert.equal((await POST(req(request))).status,503);}
  finally{process.env.VERCEL_ENV='preview';}
});
test('owner view and recipient inbox share only track labels, credit names and decisions',async t=>{
  const safe={id:credit,name:'Collaborator',title:'Example',role:'Producer',artist:'Artist',status:'accepted'};
  const calls=stub(t,({body})=>({credits:[{...safe,owner:user,private_note:'secret'}],hasMore:false,
    tracks:body.p_order?[{id:track,title:'Example',album:'Set',path:'private'}]:[]}));
  const owner=await GET(req(null,'?view=order&order='+order));
  assert.match(owner.headers.get('cache-control'),/no-store/);
  assert.deepEqual(await owner.json(),{hasMore:false,tracks:[{id:track,title:'Example',album:'Set'}],credits:[safe]});
  const inbox=await GET(req(null,'?view=inbox&page=2'));
  assert.deepEqual(await inbox.json(),{hasMore:false,tracks:[],credits:[safe]});
  assert.deepEqual(calls[1],{rpc:'rp_get_music_credits',body:{p_user:user,p_order:null,p_page:2}});
});
test('public credits are a bounded lookup without sign-in and exclude private data',async t=>{
  const published={trackId:randomUUID(),profileId:profile,name:'Public name',role:'Composer',title:'Example',artist:'Artist'};
  const calls=stub(t,()=>[{...published,email:'secret',path:'secret',order_id:order}]);
  for(const suffix of ['','&tracks=bad','&profile=bad','&tracks='+track+'&profile='+profile,'&tracks='+Array(101).fill(track).join(',')]){
    assert.equal((await GET(req(null,'?view=public'+suffix,false))).status,400);
  }
  assert.equal(calls.length,0);
  for(const suffix of ['&profile='+profile,'&tracks='+published.trackId]){
    const page=await GET(req(null,'?view=public'+suffix,false));
    assert.equal(page.status,200);
    assert.match(page.headers.get('cache-control'),/no-store/);
    assert.deepEqual(await page.json(),{credits:[published]});
  }
  assert.deepEqual(calls[0],{rpc:'rp_public_music_credits',body:{p_profile:profile,p_tracks:null}});
  assert.deepEqual(calls[1].body,{p_profile:null,p_tracks:[published.trackId]});
});
