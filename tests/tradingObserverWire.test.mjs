import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { NextRequest } from 'next/server.js';

const workspace = '11111111-1111-4111-8111-111111111111';
const account = '22222222-2222-4222-8222-222222222222';
const nonce = '33333333-3333-4333-8333-333333333333';
const master = 'ab'.repeat(32);
const database = 'https://jizyoxviuaegmihezaih.supabase.co';
const endpoint = 'https://redplanet-preview-abc123xyz-connectglobal994-debug.vercel.app/api/trading/observer';
Object.assign(process.env, {
  VERCEL_ENV: 'preview', SUPABASE_URL: database,
  SUPABASE_SECRET_KEY: 'test-only', RP_OBSERVER_MASTER_KEY: master,
});
const hook = registerHooks({ resolve(name, context, next) {
  if (name === 'server-only') return { shortCircuit: true, url: 'data:text/javascript,export {}' };
  if (name.startsWith('@/lib/')) {
    const path = name.slice(2) + (name.endsWith('.mjs') ? '' : '.ts');
    return { shortCircuit: true, url: new URL('../' + path, import.meta.url).href };
  }
  return next(name === 'next/server' ? 'next/server.js' : name, context);
} });
const { POST } = await import('../app/api/trading/observer/route.ts');
const { observerSecret } = await import('../lib/tradingObserver.ts');
hook.deregister();

// Mission Control 50.0 uses Python json.dumps(..., separators=(",", ":"))
// and signs those bytes with the UTF-8 text of the 64-character pairing key.
function envelope(sequence) {
  return JSON.stringify({
    telemetry: {
      schema_version: 'rp-telemetry-v1', workspace_id: workspace,
      emitted_at: new Date(sequence).toISOString(), sequence, mode: 'backtest',
      broker_connected: false, dry_run: true, order_execution_enabled: false, status: 'healthy',
    },
    stage: '5.21', integrity: 'VERIFIED',
  });
}
function send(body, signedBody = body, key = observerSecret(master, workspace, account, nonce)) {
  assert.match(key, /^[a-f0-9]{64}$/i);
  const signature = createHmac('sha256', key).update(signedBody).digest('hex');
  return POST(new NextRequest(endpoint, {
    method: 'POST', body, headers: { 'content-type': 'application/json', 'x-rp-signature': signature },
  }));
}
function databaseMock(t, { paired = true, lostRace = false } = {}) {
  const writes = [];
  let last = -1;
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const target = new URL(url);
    assert.equal(target.origin + target.pathname, database + '/rest/v1/rp_bot_accounts');
    const query = target.searchParams;
    assert.equal(query.get('workspace_id'), 'eq.' + workspace);
    if ((init.method ?? 'GET') === 'GET') {
      assert.equal(query.get('observer_nonce'), 'not.is.null');
      return Response.json(paired ? [{
        id: account, workspace_id: workspace, observer_nonce: nonce, observer_seq: last,
        trading_workspaces: { environment: 'demo', bot_enabled: false },
      }] : []);
    }
    assert.equal(init.method, 'PATCH');
    const patch = JSON.parse(init.body);
    writes.push(patch);
    assert.equal(query.get('id'), 'eq.' + account);
    assert.equal(query.get('observer_nonce'), 'eq.' + nonce);
    assert.equal(query.get('observer_seq'), 'lt.' + patch.observer_seq);
    if (lostRace || patch.observer_seq <= last) return Response.json([]);
    last = patch.observer_seq;
    return Response.json([{ id: account }]);
  });
  return writes;
}

test('V50 observer confirms the exact sequence only once and never stores the pairing secret', async t => {
  const writes = databaseMock(t);
  const sequence = Date.now(), body = envelope(sequence);
  const response = await send(body);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, sequence });
  assert.equal((await send(body)).status, 409);
  assert.deepEqual(writes, [{
    observer_seq: sequence, observer_stage: '5.21', observer_integrity: 'VERIFIED',
    observer_at: new Date(sequence).toISOString(),
  }]);
});
test('V50 observer checks exact bytes, account binding and freshness before writing', async t => {
  const writes = databaseMock(t);
  const body = envelope(Date.now());
  assert.equal((await send(body + ' ', body)).status, 401);
  assert.equal((await send(body, body, observerSecret(master, workspace, nonce, account))).status, 401);
  assert.equal((await send(envelope(Date.now() - 180_000))).status, 400);
  assert.equal((await send(body.replace('"dry_run":true', '"dry_run":false'))).status, 400);
  assert.equal(writes.length, 0);
});
test('a disconnected observer cannot write a signed report', async t => {
  const writes = databaseMock(t, { paired: false });
  assert.equal((await send(envelope(Date.now()))).status, 401);
  assert.equal(writes.length, 0);
});
test('a concurrent write or revocation between lookup and update prevents acknowledgement', async t => {
  const writes = databaseMock(t, { lostRace: true });
  assert.equal((await send(envelope(Date.now()))).status, 409);
  assert.equal(writes.length, 1);
});
test('missing observer key disables ingestion before the first database call', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('unexpected call'); });
  delete process.env.RP_OBSERVER_MASTER_KEY;
  t.after(() => { process.env.RP_OBSERVER_MASTER_KEY = master; });
  assert.equal((await send(envelope(Date.now()))).status, 503);
  assert.equal(fetch.mock.callCount(), 0);
});
