import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { NextRequest } from 'next/server.js';

Object.assign(process.env, { VERCEL_ENV:'preview', SUPABASE_URL:'https://fixture.invalid', SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture' });
const hook = registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('@/lib/')) return { shortCircuit:true, url:new URL('../'+specifier.slice(2)+'.ts', import.meta.url).href };
  return next(specifier === 'next/server' ? 'next/server.js' : specifier, context);
} });
const routes = await import('../app/api/office/contacts/route.ts');
hook.deregister();

const owner = '11111111-1111-4111-8111-111111111111';
const row = '22222222-2222-4222-8222-222222222222';
const origin = 'https://example.test';
const contact = { label:'Producer', platform:'instagram', address:'team' };
function call(method, { body, office='win', id, authenticated=true, site=origin } = {}) {
  const url = new URL('/api/office/contacts', origin);
  url.searchParams.set('office', office);
  if (id) url.searchParams.set('id', id);
  return routes[method](new NextRequest(url, { method, headers:{
    origin:site, 'content-type':'application/json', ...(authenticated ? { authorization:'Bearer test' } : {})
  }, body:body && JSON.stringify(body) }));
}

test('guests and cross-site mutations cannot access the directory', async t => {
  const remote = t.mock.method(globalThis, 'fetch', async () => { throw Error('remote'); });
  assert.equal((await call('GET',{authenticated:false})).status,401);
  for (const method of ['POST','PATCH','DELETE']) assert.equal((await call(method,{site:'https://other.invalid'})).status,403);
  assert.equal(remote.mock.callCount(),0);
});

test('all reads, edits and deletions use the verified user, typed office and validated record ID', async t => {
  const queries = [];
  t.mock.method(globalThis,'fetch',async (url, init) => {
    const target = new URL(url);
    if (target.pathname === '/auth/v1/user') return Response.json({id:owner});
    assert.equal(init.headers.get('Authorization'),'Bearer test');
    queries.push({ url:target, body:init.body && JSON.parse(init.body) });
    return Response.json([{id:row,...contact}]);
  });
  const body = {...contact, address:'@team', password:'ignored', user_id:row, office:'deblaq'};
  assert.equal((await call('POST',{body})).status,201);
  assert.deepEqual(queries.shift().body,{...contact,user_id:owner,office:'win'});
  for (const method of ['GET','PATCH','DELETE']) {
    const res = await call(method,{office:'deblaq',id:row,body:method==='PATCH'?body:undefined});
    assert.equal(res.status,200);
    assert.match(res.headers.get('cache-control'), /private, no-store/);
    const request = queries.shift();
    assert.equal(request.url.searchParams.get('user_id'),'eq.'+owner);
    assert.equal(request.url.searchParams.get('office'),'eq.deblaq');
    if (method !== 'GET') assert.equal(request.url.searchParams.get('id'),'eq.'+row);
    if (method === 'PATCH') assert.deepEqual(request.body,contact);
  }
  assert.equal((await call('GET',{office:'other'})).status,400);
  assert.equal((await call('PATCH',{id:'bad',body})).status,400);
  assert.equal((await call('POST',{body:{...body,address:'https://other.invalid'}})).status,400);
  assert.equal(queries.length,0);
});
