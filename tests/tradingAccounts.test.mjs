import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { NextRequest } from 'next/server.js';
import { botAccess, validateResearchReport } from '../lib/tradingTelemetryContract.ts';
import { observerSecret } from '../lib/tradingObserver.ts';

const owner = '11111111-1111-4111-8111-111111111111', workspace = '22222222-2222-4222-8222-222222222222';
const account = '33333333-3333-4333-8333-333333333333', other = '44444444-4444-4444-8444-444444444444';
const origin = 'https://redplanet-preview-abc123xyz-connectglobal994-debug.vercel.app';
const master = 'bc'.repeat(32), database = 'https://jizyoxviuaegmihezaih.supabase.co';
Object.assign(process.env, {
  VERCEL_ENV: 'preview', SUPABASE_URL: database, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
  SUPABASE_SECRET_KEY: 'test-only', RP_OBSERVER_MASTER_KEY: master,
});
const hooks = registerHooks({ resolve(name, context, next) {
  if (name.startsWith('@/lib/')) return { shortCircuit: true,
    url: new URL('../' + name.slice(2) + (name.endsWith('.mjs') ? '' : '.ts'), import.meta.url).href };
  return next(name === 'next/server' ? 'next/server.js' : name, context);
} });
const { GET, POST } = await import('../app/api/trading/accounts/route.ts');
hooks.deregister();

function call(body, { signed = true, source = origin } = {}) {
  return (body ? POST : GET)(new NextRequest(origin + '/api/trading/accounts', {
    method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { origin: source, 'content-type': 'application/json', ...(signed && { cookie: 'rp_access_token=fixture' }) },
  }));
}
const iso = time => new Date(time).toISOString();
const licence = { account_id: account, entitlement: 'hosted_demo', valid_from: iso(0),
  valid_until: iso(Date.now() + 86400000), revoked_at: null };
function mock(t, { exists = true, enabled = false } = {}) {
  const writes = [], row = { id: account, slot: 1, observer_nonce: null, report_seq: -1, report: null };
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const { origin: host, pathname, searchParams: query } = new URL(url);
    assert.equal(host, database);
    if (pathname === '/auth/v1/user') {
      assert.equal(init.headers.Authorization, 'Bearer fixture');
      return Response.json({ id: owner });
    }
    const body = init.body && JSON.parse(init.body);
    if (pathname === '/rest/v1/trading_workspaces') {
      if (init.method === 'POST') {
        assert.equal(query.get('on_conflict'), 'user_id');
        assert.match(init.headers.get('Prefer'), /ignore-duplicates/);
        writes.push(body);
        exists = true;
        return new Response(null, { status: 201 });
      }
      assert.equal(query.get('user_id'), 'eq.' + owner);
      return Response.json(exists ? [{ id: workspace, environment: 'demo', bot_enabled: enabled }] : []);
    }
    if (pathname === '/rest/v1/rp_bot_licenses') {
      assert.equal(query.get('account_id'), 'in.(' + account + ')');
      return Response.json([licence]);
    }
    assert.equal(pathname, '/rest/v1/rp_bot_accounts');
    if (init.method === 'POST') {
      writes.push(body);
      return Response.json([{ id: account }]);
    }
    assert.equal(query.get('workspace_id'), 'eq.' + workspace);
    if (!body) return Response.json([row]);
    assert.equal(init.method, 'PATCH');
    if (query.get('id') !== 'eq.' + account) return Response.json([]);
    if ('report_seq' in body) {
      assert.equal(query.get('report_seq'), 'lt.' + body.report_seq);
      if (body.report_seq <= row.report_seq) return Response.json([]);
    }
    if ('observer_nonce' in body) {
      assert.equal(query.get('observer_nonce'), body.observer_nonce ? 'is.null' : 'not.is.null');
      if (Boolean(row.observer_nonce) === Boolean(body.observer_nonce)) return Response.json([]);
    }
    writes.push(body);
    Object.assign(row, body);
    return Response.json([{ id: account }]);
  });
  return { writes, row };
}

test('anonymous reads and mutations, foreign origins and credential fields fail before storage', async t => {
  const remote = t.mock.method(globalThis, 'fetch', async () => { throw Error('unexpected request'); });
  const create = { action: 'create', slot: 1 };
  assert.equal((await call(undefined, { signed: false })).status, 401);
  assert.equal((await call(create, { signed: false })).status, 401);
  assert.equal((await call(create, { source: 'https://other.invalid' })).status, 403);
  for (const extra of [{ password: 'fixture' }, { slot: 6 }, { user_id: other }, { bot_enabled: true }])
    assert.equal((await call({ ...create, ...extra })).status, 400);
  assert.equal(remote.mock.callCount(), 0);
});

test('first slot creates a disabled owner workspace and demo interest never submits broker data', async t => {
  const { writes } = mock(t, { exists: false });
  assert.equal((await call({ action: 'create', slot: 1 })).status, 201);
  assert.equal((await call({ action: 'request', account: other })).status, 409);
  for (const action of ['request', 'withdraw']) assert.equal((await call({ action, account })).status, 200);
  assert.deepEqual(writes, [{ user_id: owner, environment: 'demo', bot_enabled: false }, { workspace_id: workspace, slot: 1 },
    { demo_link_requested: true }, { demo_link_requested: false }]);
});

test('an enabled workspace cannot display or accept demo data', async t => {
  const { writes } = mock(t, { enabled: true });
  assert.equal((await call()).status, 403);
  assert.equal((await call({ action: 'pair', account })).status, 403);
  assert.deepEqual(writes, []);
});

test('pairing fails closed without the master, returns a secret only once, and can be revoked', async t => {
  const { row, writes } = mock(t);
  const pair = { action: 'pair', account };
  delete process.env.RP_OBSERVER_MASTER_KEY;
  try { assert.equal((await call(pair)).status, 503); }
  finally { process.env.RP_OBSERVER_MASTER_KEY = master; }
  assert.equal(writes.length, 0);
  const res = await call(pair);
  assert.match(res.headers.get('cache-control'), /private, no-store/);
  assert.deepEqual(await res.json(), { ok: true, workspace, secret: observerSecret(master, workspace, account, row.observer_nonce) });
  assert.equal((await call(pair)).status, 409);
  const result = await (await call()).json();
  assert.equal(result.accounts[0].paired, true);
  assert.doesNotMatch(JSON.stringify(result), /nonce|secret/i);
  assert.equal((await call({ action: 'revoke', account })).status, 200);
  assert.equal(row.observer_nonce, null);
  assert.equal(row.observer_seq, -1);
});

test('manual Stage 6 imports are bound, ordered and independent of the automatic heartbeat', async t => {
  const { writes } = mock(t);
  const build = sequence => ({
    account_id: account, stage: '6.3.3', passed: 148, total: 160, observed_at: null,
    balance: null, equity: null, currency: null, positions: null,
    telemetry: { schema_version: 'rp-telemetry-v1', workspace_id: workspace, mode: 'backtest',
      sequence, emitted_at: iso(sequence), status: 'degraded', dry_run: true,
      broker_connected: false, order_execution_enabled: false },
  });
  const sequence = Date.now(), report = build(sequence);
  const submit = data => call({ action: 'import', account, report: data });
  for (const change of [{ account_id: other }, { password: 'fixture' }, { passed: 161 }, { balance: 100 }, {total:180},
    {telemetry:{...report.telemetry,sequence:Number.MAX_SAFE_INTEGER}},
    {telemetry:{...report.telemetry,status:'healthy'}},
    ...[{ workspace_id: other }, { mode: 'live' }, { order_execution_enabled: true }, { token: 'fixture' }]
      .map(fields => ({ telemetry: { ...report.telemetry, ...fields } }))]) {
    assert.equal((await submit({ ...report, ...change })).status, 400);
  }
  assert.equal((await submit(build(sequence - 180000))).status, 400);
  assert.equal(validateResearchReport(report, workspace, account, sequence), null);
  assert.equal((await submit(report)).status, 200);
  for (const time of [sequence, sequence - 1]) assert.equal((await submit(build(time))).status, 409);
  assert.deepEqual(writes, [{ report, report_seq: sequence }]);
  assert.deepEqual((await (await call()).json()).accounts[0].report, report);
});

test('only current, matching bot licences appear and no licence grants execution or billing', async t => {
  mock(t);
  const linked = (await (await call()).json()).accounts[0];
  assert.deepEqual(linked.access, { licence: 'hosted_demo', expires: licence.valid_until,
    checkoutAvailable: false, brokerAccess: false, executionAvailable: false });
  for (const change of [{ revoked_at: iso(0) }, { account_id: other }, { valid_until: iso(0) },
    { valid_from: licence.valid_until }, { entitlement: 'pro_monthly' }])
    assert.equal(botAccess(account, [{ ...licence, ...change }]).licence, null);
});
