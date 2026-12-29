import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {randomUUID} from 'node:crypto';
import {NextRequest} from 'next/server.js';

Object.assign(process.env,{VERCEL_ENV:'preview',SUPABASE_URL:'https://fixture.invalid',
  SUPABASE_SECRET_KEY:'sb_secret_fixture',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture'});
const hook=registerHooks({resolve(specifier,context,next){
  if(specifier.startsWith('@/lib/'))return {shortCircuit:true,url:new URL('../'+specifier.slice(2)+'.ts',import.meta.url).href};
  return next(specifier==='next/server'?'next/server.js':specifier,context);
}});
const api=await import('../app/api/collaborations/promotion/route.ts');
hook.deregister();
const origin='https://redplanet.invalid',user=randomUUID(),inquiryId=randomUUID(),id=randomUUID(),channelId=randomUUID();
const draft={action:'save',id,inquiryId,revision:0,caption:' An approved artist spotlight. '};
const queue={action:'queue',id,inquiryId,revision:1,channelId};
function req(body,source=origin){
  return new NextRequest(origin+'/api/collaborations/promotion?page=1',{method:body?'POST':'GET',
    headers:{origin:source,authorization:'Bearer fixture','content-type':'application/json'},body:JSON.stringify(body)});
}
function fixture(t,role='marketing_manager'){
  const calls=[],state={conflict:false};
  t.mock.method(globalThis,'fetch',async(url,options={})=>{
    const u=new URL(url);
    if(u.pathname==='/auth/v1/user')return Response.json({id:user});
    if(u.pathname==='/rest/v1/user_roles')return Response.json([{role}]);
    calls.push({path:u.pathname,params:u.searchParams,body:options.body&&JSON.parse(options.body)});
    if(u.pathname==='/rest/v1/collaboration_inquiries'){
      return Response.json([{id:inquiryId,display_name:'Test',inquiry_type:'artist',drafts:[],
        email:'hidden@example.invalid',message:'Private',staff_notes:'Private'}]);
    }
    if(u.pathname==='/rest/v1/rpc/rp_collaboration_campaign'){
      const body=calls.at(-1).body;
      return Response.json(state.conflict?null:{id,state:{save:'draft',queue:'queued',discard:'cancelled'}[body.p_action],
        revision:body.p_revision+1});
    }
    throw Error('Unexpected call');
  });
  return {calls,state};
}

for(const role of ['member','artist','editor','moderator']){
  test(role+' cannot view campaign opt-ins or write a draft',async t=>{
    const {calls}=fixture(t,role);
    assert.equal((await api.GET(req())).status,403);
    assert.equal((await api.POST(req(draft))).status,403);
    assert.equal(calls.length,0);
  });
}
for(const role of ['marketing_manager','social_manager','administrator','platform_owner']){
  test(role+' sees only consenting listings with private campaign drafts, excluding contact and proposal fields',async t=>{
    const {calls}=fixture(t,role);
    const result=await api.GET(req());
    assert.equal(result.status,200);
    assert.match(result.headers.get('cache-control'),/no-store/);
    const {params}=calls[0];
    for(const flag of ['marketing_opt_in','listed','list_publicly'])assert.equal(params.get(flag),'eq.true');
    assert.equal(params.get('status'),'eq.accepted');
    assert.equal(params.get('drafts.state'),'eq.draft');
    assert.equal(params.get('offset'),'50');
    assert.doesNotMatch(params.get('select'),/staff_notes|contact|email|message/);
    assert.deepEqual((await result.json()).profiles,[{id:inquiryId,display_name:'Test',inquiry_type:'artist',draft:null}]);
  });
}
test('save a private draft without a channel, then request review using the stored revision',async t=>{
  const {calls}=fixture(t);
  assert.equal((await (await api.POST(req(draft))).json()).state,'draft');
  assert.equal((await (await api.POST(req(queue))).json()).state,'queued');
  assert.deepEqual(calls.map(c=>c.body),[
    {p_actor:user,p_id:id,p_inquiry:inquiryId,p_revision:0,p_action:'save',p_caption:draft.caption.trim(),p_channel:null},
    {p_actor:user,p_id:id,p_inquiry:inquiryId,p_revision:1,p_action:'queue',p_caption:null,p_channel:channelId},
  ]);
  assert.ok(calls.every(c=>c.path==='/rest/v1/rpc/rp_collaboration_campaign'));
});
test('reject forged actions and status, stale requests, disconnected destinations and cross-site writes',async t=>{
  const {calls,state}=fixture(t);
  assert.equal((await api.POST(req(draft,'https://elsewhere.invalid'))).status,403);
  for(const patch of [{action:'publish'},{channelId:''},{caption:'replacement'},{status:'published'},
    {actor:randomUUID()},{revision:0},{revision:1.5},{id:'bad'}]){
    assert.equal((await api.POST(req({...queue,...patch}))).status,400);
  }
  for(const caption of ['  ','x'.repeat(5001),'x'.repeat(35000)]){
    assert.equal((await api.POST(req({...draft,caption}))).status,400);
  }
  assert.equal(calls.length,0);
  state.conflict=true;
  assert.equal((await api.POST(req(queue))).status,409);
  assert.equal(calls.length,1);
});
test('discard a saved draft without scheduling any post',async t=>{
  const {calls}=fixture(t);
  const r=await api.POST(req({action:'discard',id,inquiryId,revision:2}));
  assert.equal((await r.json()).state,'cancelled');
  assert.equal(calls[0].body.p_channel,null);
  assert.equal(calls[0].body.p_caption,null);
});
