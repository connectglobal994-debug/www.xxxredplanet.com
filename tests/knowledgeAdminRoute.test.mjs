import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {NextRequest} from 'next/server.js';
Object.assign(process.env,{
 VERCEL_ENV:'preview',SUPABASE_URL:'https://fixture.invalid',
 SUPABASE_SECRET_KEY:'sb_secret_fixture',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
});
const hook=registerHooks({resolve(specifier,context,next){
 if(specifier.startsWith('@/lib/'))return {shortCircuit:true,url:new URL('../'+specifier.slice(2)+'.ts',import.meta.url).href};
 return next(specifier==='next/server'?'next/server.js':specifier,context);
}});
const knowledge=await import('../app/api/ai/knowledge/route.ts');
const academy=await import('../app/api/academy/materials/route.ts');
hook.deregister();
const userId='11111111-1111-4111-8111-111111111111';
const doc={title:'Test knowledge',body:'A verified reference for training. '.repeat(300),category:'Test',rightsBasis:'Original fixture',rightsConfirmed:true,status:'published'};
const request=(route,method,body,origin='https://redplanet.test')=>new NextRequest('https://redplanet.test/api/'+route,{method,headers:{'content-type':'application/json',authorization:'Bearer fixture',origin},body:JSON.stringify(body)});
function mock(t,role='administrator'){
 const writes=[];
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  const u=new URL(url);
  if(u.pathname==='/auth/v1/user')return Response.json({id:userId});
  if(u.pathname==='/rest/v1/user_roles')return Response.json([{role}]);
  if(u.pathname==='/rest/v1/rp_ai_knowledge'||u.pathname==='/rest/v1/rp_training_materials'){
   writes.push({url:u,method:options.method,body:options.body?JSON.parse(options.body):null});
   if(!options.method||options.method==='GET')return Response.json([]);
   return options.method==='PATCH'?Response.json([{id:userId,status:'published'}]):new Response(null,{status:201});
  }
  throw Error('Unexpected fetch');
 });
 return writes;
}
test('only an authorized administrator can import and imports remain draft even if requested published',async t=>{
 const writes=mock(t,'administrator');
 const response=await knowledge.POST(request('ai/knowledge','POST',doc));
 assert.equal(response.status,201);
 const result=await response.json();assert.ok(result.sections>1);
 assert.equal(writes.length,1);assert.ok(writes[0].body.every(row=>row.status==='draft'&&row.created_by===userId&&row.tags.includes(result.batch)));
});
test('member and cross-origin requests cannot write either library',async t=>{
 const writes=mock(t,'member');
 assert.equal((await knowledge.POST(request('ai/knowledge','POST',doc))).status,403);
 assert.equal((await academy.POST(request('academy/materials','POST',{...doc,courseCode:'mission'}))).status,403);
 assert.equal((await knowledge.POST(request('ai/knowledge','POST',doc,'https://other.test'))).status,403);
 assert.equal(writes.length,0);
});
test('publishing an import requires explicit public confirmation and a valid batch ID',async t=>{
 const writes=mock(t);
 const batch='rp-batch:22222222-2222-4222-8222-222222222222';
 assert.equal((await knowledge.PATCH(request('ai/knowledge','PATCH',{batch,status:'published'}))).status,400);
 assert.equal((await knowledge.PATCH(request('ai/knowledge','PATCH',{batch:'rp-batch:bad',status:'published',confirmPublic:true}))).status,400);
 assert.equal(writes.length,0);
 assert.equal((await knowledge.PATCH(request('ai/knowledge','PATCH',{batch,status:'published',confirmPublic:true}))).status,200);
 assert.equal(writes[0].url.searchParams.get('tags'),'cs.{'+batch+'}');
 assert.equal(writes[0].body.reviewed_by,userId);
});
test('academy import must link to a real course and publish only team-visible resources',async t=>{
 const writes=mock(t,'platform_owner');
 assert.equal((await academy.POST(request('academy/materials','POST',{...doc,courseCode:'unknown'}))).status,400);
 assert.equal((await academy.POST(request('academy/materials','POST',{...doc,courseCode:'mission'}))).status,201);
 assert.equal(writes[0].body.published,false);
 assert.equal(writes[0].body.visibility,'team');
 assert.equal((await academy.PATCH(request('academy/materials','PATCH',{id:userId,published:true}))).status,400);
 assert.equal((await academy.PATCH(request('academy/materials','PATCH',{id:userId,published:true,confirmAudience:true}))).status,200);
 assert.equal(writes[1].url.searchParams.get('visibility'),'eq.team');
});

test('draft review requires an administrator and searches with PostgREST web search syntax',async t=>{
 const calls=mock(t);
 const requestUrl='ai/knowledge?status=draft&q=album+pricing';
 assert.equal((await knowledge.GET(request(requestUrl,'GET'))).status,200);
 assert.equal(calls[0].url.searchParams.get('search_vector'),'wfts(english).album OR pricing');
 assert.equal(calls[0].url.searchParams.get('status'),'eq.draft');
 assert.equal(calls[0].url.searchParams.get('select').includes('body'),false);
});
test('members cannot list or review unpublished material',async t=>{
 const calls=mock(t,'member');
 assert.equal((await knowledge.GET(request('ai/knowledge?status=draft','GET'))).status,403);
 assert.equal((await knowledge.GET(request('ai/knowledge?id='+userId,'GET'))).status,403);
 assert.equal(calls.length,0);
});
