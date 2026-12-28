import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {NextRequest} from 'next/server.js';
import {readFileSync} from 'node:fs';
import {labTasks,labSubmission,labDecision,LabInputError} from '../lib/aiLab.ts';

Object.assign(process.env,{VERCEL_ENV:'preview',SUPABASE_URL:'https://fixture.invalid',
  SUPABASE_SECRET_KEY:'sb_secret_fixture',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture'});
const hook=registerHooks({resolve(specifier,context,next){
  if(specifier.startsWith('@/lib/'))return {shortCircuit:true,url:new URL('../'+specifier.slice(2)+'.ts',import.meta.url).href};
  return next(specifier==='next/server'?'next/server.js':specifier,context);
}});
const api=await import('../app/api/ai/lab/route.ts');
const {RED_PLANET_SYSTEM_PROMPT}=await import('../lib/redPlanetKnowledge.ts');
const {PACKS}=await import('../lib/studioOrder.ts');
hook.deregister();
const actor='11111111-1111-4111-8111-111111111111';
const id='22222222-2222-4222-8222-222222222222';
const base='https://redplanet.test';
const submission={task_key:'music-v1',attempt:1,accuracy:2,relevance:4,care:3,
  critique:'No source supports promising the release within an hour.',
  correction:'Publication still needs a rights check. Confirm permission to share the album first.',
  consent:true,share_allowed:false};
const decision={id,status:'accepted',rating:4,feedback:'Clear correction with a specific next step.',make_draft:true};
function req(method,body,path='',origin=base) {
  return new NextRequest(base+'/api/ai/lab'+path,{method,headers:{origin,'content-type':'application/json',authorization:'Bearer test'},body:JSON.stringify(body)});
}
function fixture(t,{role='member',rows=[]}={}) {
  const db=[];
  t.mock.method(globalThis,'fetch',async(url,options={})=>{
    const u=new URL(url);
    if(u.pathname==='/auth/v1/user')return Response.json({id:actor});
    if(u.pathname==='/rest/v1/user_roles')return Response.json([{role}]);
    if(u.pathname!=='/rest/v1/rp_ai_lab_entries')throw Error('Unexpected target');
    db.push({params:u.searchParams,body:options.body?JSON.parse(options.body):null,method:options.method});
    return options.method==='POST'?new Response(null,{status:201}):Response.json(rows);
  });
  return db;
}
test('original exercises have stable storage keys and require permission, substantive feedback and complete scores',()=>{
  const sql=readFileSync(new URL('../supabase/migrations/20261229030200_ai_lab_reviews.sql',import.meta.url),'utf8');
  for(const task of labTasks){
    assert.ok(sql.includes(task.key)&&sql.includes(task.title));
    assert.equal(labSubmission({...submission,task_key:task.key}).task_key,task.key);
  }
  for(const invalid of [{task_key:'other'},{consent:false},{consent:'true'},{share_allowed:'yes'},{attempt:4},
    {accuracy:6},{care:1.2},{relevance:'2'},{critique:'too short'},{correction:submission.critique},
    {correction:'Please review this reference at https://example.org/.'},
    {critique:'Reach the reviewer at user@example.org to address this.'},
    {author_id:actor},{status:'accepted'},{make_draft:true}]) {
    assert.throws(()=>labSubmission({...submission,...invalid}),LabInputError);
  }
  for(const invalid of [{rating:3},{status:'revise'},{feedback:'ok'},{status:'published'},{reviewer_id:actor},{correction:submission.correction}])
    assert.throws(()=>labDecision({...decision,...invalid}),LabInputError);
});
test('member reads access only their submissions, cannot read review queue or decide',async t=>{
  const db=fixture(t);
  const res=await api.GET(req('GET',undefined,'?author_id=other'));
  assert.equal(res.status,200);
  assert.match(res.headers.get('cache-control'),/private, no-store/);
  assert.equal(db[0].params.get('author_id'),'eq.'+actor);
  assert.doesNotMatch(db[0].params.get('select'),/reviewer_id|author_id/);
  assert.equal((await api.GET(req('GET',undefined,'?review=1'))).status,403);
  assert.equal((await api.PATCH(req('PATCH',decision))).status,403);
  assert.equal(db.length,1);
});
test('only same-origin authenticated contributors can send bounded private work',async t=>{
  const db=fixture(t);
  assert.equal((await api.GET(new NextRequest(base+'/api/ai/lab'))).status,401);
  assert.equal((await api.POST(req('POST',submission,'','https://other.test'))).status,403);
  assert.equal((await api.POST(req('POST',{...submission,critique:'a'.repeat(17000)}))).status,400);
  assert.equal((await api.POST(req('POST',{...submission,author_id:id}))).status,400);
  assert.equal((await api.POST(req('POST',submission))).status,201);
  assert.equal(db.length,1);
  assert.deepEqual(db[0].body,{...labSubmission(submission),author_id:actor});
  assert.equal(db[0].body.share_allowed,false);
});
test('revision requires a returned attempt for this person and task',async t=>{
  const db=fixture(t);
  assert.equal((await api.POST(req('POST',{...submission,attempt:2}))).status,409);
  assert.equal(db.length,1);
  for(const [k,v] of Object.entries({author_id:'eq.'+actor,task_key:'eq.music-v1',attempt:'eq.1',status:'eq.revise'}))
    assert.equal(db[0].params.get(k),v);
});
test('independent review checks permission and state atomically, rejects conflicts',async t=>{
  const db=fixture(t,{role:'administrator'});
  assert.equal((await api.GET(req('GET',undefined,'?review=1'))).status,200);
  assert.equal(db[0].params.get('author_id'),'neq.'+actor);
  assert.equal(db[0].params.get('status'),'eq.pending');
  assert.equal((await api.PATCH(req('PATCH',decision))).status,409);
  for(const [k,v] of Object.entries({author_id:'neq.'+actor,id:'eq.'+id,status:'eq.pending',share_allowed:'eq.true'}))
    assert.equal(db[1].params.get(k),v);
  assert.equal(db[1].body.reviewer_id,actor);
  assert.equal(db.length,2);
});
test('private feedback works without sharing and a reviewer cannot override answer text or identity',async t=>{
  const db=fixture(t,{role:'platform_owner',rows:[{id}]});
  assert.equal((await api.PATCH(req('PATCH',{...decision,correction:'replacement'}))).status,400);
  assert.equal((await api.PATCH(req('PATCH',{...decision,reviewer_id:id}))).status,400);
  assert.equal((await api.PATCH(req('PATCH',{...decision,make_draft:false,status:'revise',rating:2}))).status,200);
  assert.equal(db.length,1);
  assert.equal(db[0].params.has('share_allowed'),false);
  assert.equal(db[0].body.make_draft,false);
});

test('AI Lab and chat use studio submission prices and flag the test environment',()=>{
  for(const text of [RED_PLANET_SYSTEM_PROMPT,labTasks.find(t=>t.key==='music-v1').evidence]) {
    for(const pack of Object.values(PACKS)) assert.ok(text.includes('$'+pack.cents/100+' for '));
    assert.ok(text.includes('up to '+PACKS.album.max+' songs'));
    assert.ok(text.includes('Checkout is test-only'));
  }
});
