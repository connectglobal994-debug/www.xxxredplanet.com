import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {randomUUID} from 'node:crypto';
import {NextRequest} from 'next/server.js';
import {readProposal,readDecision,safeSocialUrl} from '../lib/collaborations.ts';
Object.assign(process.env,{VERCEL_ENV:'preview',SUPABASE_URL:'https://fixture.invalid',
  SUPABASE_SECRET_KEY:'sb_secret_fixture',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture'});
const hook=registerHooks({resolve(name,ctx,next){
  if(name.startsWith('@/lib/'))return {shortCircuit:true,url:new URL('../'+name.slice(2)+'.ts',import.meta.url).href};
  return next(name==='next/server'?'next/server.js':name,ctx);
}});
const api=await import('../app/api/collaborations/route.ts');
hook.deregister();
const user=randomUUID(),id=randomUUID(),origin='https://preview.invalid';
const draft={id,contact_name:'Private name',organization:'Label',email:'private@example.invalid',
  inquiry_type:'producer',subject:'Working together',message:'A collaboration for the next album.',
  list_publicly:true,display_name:'Producer',bio:'I record and mix new artists.',
  social_url:'https://www.instagram.com/producer',marketing_opt_in:false,source:'instagram',campaign:'music_2026'};
const decision={action:'review',id,updated_at:'2026-12-29T10:00:11.123123+00:00',status:'accepted',listed:true,reply:'Thanks',staff_notes:'Private'};
function req(view='',data=null,opts={}){
  const headers={origin:opts.origin??origin,'content-type':'application/json'};
  if(!opts.guest)headers.authorization='Bearer fixture';
  return new NextRequest(origin+'/api/collaborations?view='+view,{method:data?data.action?'PATCH':'POST':'GET',headers,body:data?JSON.stringify(data):undefined});
}
function fixture(t,role='member'){
  const calls=[],state={status:'ok'};
  t.mock.method(globalThis,'fetch',async(target,init={})=>{
    const {pathname,searchParams}=new URL(target);
    if(pathname.endsWith('/auth/v1/user'))return Response.json({id:user});
    if(pathname.endsWith('/user_roles'))return Response.json([{role}]);
    calls.push({pathname,searchParams,body:init.body?JSON.parse(init.body):null});
    if(pathname.endsWith('/rp_collaboration_change')||pathname.endsWith('/rp_collaboration_answer'))return Response.json(state.status);
    if(pathname.endsWith('/rp_collaboration_directory')||pathname.endsWith('/collaboration_inquiries'))
      return Response.json([{...draft,category:'producer',user_id:user,discussion:[{question:'When?',answer:'Next week'}],...decision}]);
    throw Error('Unexpected request');
  });
  return {calls,state};
}

test('only profile links are accepted, hidden fields cannot override review status or ownership',()=>{
  for(const link of ['https://instagram.com/user','https://www.tiktok.com/@profile','https://youtube.com/@test',
    'https://open.spotify.com/artist/5VR9yzCuxgSNH2zUDseFD8'])assert.ok(safeSocialUrl(link));
  for(const link of ['https://x.com.attacker.invalid/test','https://name@x.com/user','http://instagram.com/user',
    'https://facebook.com/l.php?target=attacker','javascript:alert(1)','https://instagram.com/name?token=x'])assert.equal(safeSocialUrl(link),false);
  for(const values of [{status:'accepted'},{user_id:user},{listed:true},{staff_notes:'x'},{marketing_opt_in:'yes'},
    {email:'bad'},{bio:'Contact my private@example.com today'},{message:'brief'}])assert.throws(()=>readProposal({...draft,...values}));
  assert.equal(readProposal({...draft,list_publicly:false}).display_name,null);
  assert.equal(readProposal({...draft,source:'x@spam.com'}).source,null);
  assert.throws(()=>readDecision({...decision,status:'declined'}));
  assert.throws(()=>readDecision({...decision,action:'withdraw'}));
});
test('directory visitors see only approved display fields and safe search parameters',async t=>{
  const {calls}=fixture(t);
  const data=await (await api.GET(req('directory&q=studio&page=1',null, {guest:true}))).json();
  assert.deepEqual(Object.keys(data.profiles[0]).sort(),['bio','category','display_name','id','social_url']);
  assert.deepEqual(calls[0].body,{p_id:null,p_search:'studio',p_offset:24});
  assert.equal((await api.GET(req('directory&id=invalid'))).status,400);
  assert.equal((await api.GET(req('mine',null,{guest:true}))).status,401);
});
test('owner history and staff reply are private, notes are reserved for staff',async t=>{
  const {calls}=fixture(t);
  assert.equal((await api.GET(req('review'))).status,403);
  const result=await (await api.GET(req('mine&user_id='+randomUUID()))).json();
  assert.equal(calls[0].searchParams.get('user_id'),'eq.'+user);
  assert.equal(result.proposals[0].staff_notes,undefined);
  assert.equal(result.proposals[0].reply,'Thanks');
  assert.equal(result.proposals[0].discussion[0].answer,'Next week');
  assert.equal(result.staff,false);
});
test('private follow-up needs an open question and permits only a versioned applicant answer',async t=>{
  const {calls,state}=fixture(t);
  const response={id,updated_at:decision.updated_at,action:'answer',answer:' Next week '};
  for(const extra of [{answer:'  '},{answer:'x'.repeat(1201)},{status:'accepted'},{listed:true},{staff_notes:'x'},{updated_at:''}]){
    assert.equal((await api.PATCH(req('',{...response,...extra}))).status,400);
  }
  assert.equal((await api.PATCH(req('',{...decision,listed:false,status:'awaiting_reply',reply:''}))).status,400);
  assert.equal((await api.PATCH(req('',response,{guest:true}))).status,401);
  assert.equal((await api.PATCH(req('',response))).status,200);
  assert.ok(calls[0].pathname.endsWith('/rp_collaboration_answer'));
  assert.deepEqual(calls[0].body,{p_actor:user,p_data:{id,updated_at:decision.updated_at,answer:'Next week'}});
  state.status='stale';
  assert.equal((await api.PATCH(req('',response))).status,409);
});
test('staff may filter the review queue, with separate internal notes and applicant reply',async t=>{
  const {calls}=fixture(t,'editor');
  const data=await (await api.GET(req('review&status=accepted'))).json();
  assert.equal(data.proposals[0].staff_notes,'Private');
  assert.equal(calls[0].searchParams.get('status'),'eq.accepted');
  assert.equal((await api.PATCH(req('',decision))).status,200);
  assert.equal(calls[1].body.p_actor,user);
});
test('requests require authentication and same-origin access. Replays, stale reviews and throttles fail safely',async t=>{
  const {calls,state}=fixture(t);
  assert.equal((await api.POST(req('',draft,{guest:true}))).status,401);
  assert.equal((await api.POST(req('',draft,{origin:'https://other.invalid'}))).status,403);
  assert.equal((await api.POST(req('',{...draft,reviewed_by:user}))).status,400);
  assert.equal(calls.length,0);
  assert.equal((await api.POST(req('',draft))).status,201);
  assert.equal(calls[0].body.p_actor,user);
  assert.equal(calls[0].body.p_action,'submit');
  assert.equal(calls[0].body.p_data.marketing_opt_in,false);
  state.status='exists';assert.equal((await api.POST(req('',draft))).status,200);
  state.status='limit';assert.equal((await api.POST(req('',draft))).status,429);
  for(const [value,code] of [['stale',409],['consent',409],['forbidden',403],['unavailable',404]]){
    state.status=value;assert.equal((await api.PATCH(req('',decision))).status,code);
  }
});
