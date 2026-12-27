import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const source = read('public/account-recovery.js').replace(/^import .*\n/, '');
const origin = 'https://www.xxxredplanet.com';
const code = '?code=mock-single-use-code';

function browser({ exchangeError, redirectType = 'recovery', expired = false, updateError, requestError, otpError } = {}) {
  let now = Date.now();
  let count = 0;
  const saved = new Map([['regular-session', 'existing-user']]);
  const log = [];
  const window = {
    location: { origin },
    crypto: { subtle: {}, randomUUID: () => String(++count) },
    localStorage: {
      getItem: key => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
      removeItem: key => saved.delete(key),
    },
    setTimeout: () => 1, clearTimeout() {}, addEventListener() {}, removeEventListener() {},
  };
  const fetch = async path => {
    log.push(['fetch', path]);
    return Response.json({ url: 'https://test.supabase.co', anonKey: 'test-public' });
  };
  const createClient = (_url, _key, { auth: options }) => {
    const { storage, storageKey } = options;
    assert.equal(options.flowType, 'pkce');
    assert.equal(options.detectSessionInUrl, false);
    assert.equal(options.autoRefreshToken, false);
    assert.equal(storage.getItem(storageKey), null);
    const verifier = storageKey + '-code-verifier';
    return { auth: {
      async resetPasswordForEmail(email, { redirectTo }) {
        log.push(['request', email, redirectTo]);
        storage.setItem(verifier, JSON.stringify('mock-verifier/recovery'));
        return { error: requestError };
      },
      async exchangeCodeForSession(value) {
        log.push(['exchange', value]);
        assert.equal(storage.getItem(verifier), JSON.stringify('mock-verifier/recovery'));
        storage.removeItem(verifier);
        const user = { id: 'recovery-user' };
        const session = {
          user, access_token: 'mock-access', refresh_token: 'mock-refresh',
          expires_at: Math.floor(now / 1000) + (expired ? -1 : 3600),
        };
        storage.setItem(storageKey, JSON.stringify(session));
        return { data: { session, user, redirectType }, error: exchangeError };
      },
      async verifyOtp({token_hash, type}) {
        log.push(['verifyOtp', type, token_hash]);
        if (otpError) return {error: otpError};
        const user = {id: 'recovery-user'};
        const session = {user,access_token:'mock-access',refresh_token:'mock-refresh',expires_at:Math.floor(now/1000)+(expired?-1:3600)};
        storage.setItem(storageKey,JSON.stringify(session));
        return {data:{session,user}};
      },
      async updateUser(input) {
        log.push(['update', Object.keys(input)]);
        assert.equal(JSON.parse(storage.getItem(storageKey)).user.id, 'recovery-user');
        return { data: { user: { id: 'recovery-user' } }, error: updateError };
      },
      async signOut({ scope }) { log.push(['logout', scope]); },
    } };
  };
  vm.runInNewContext(source, { window, fetch, createClient, URL, URLSearchParams, Date: { now: () => now } });
  const start = (search = '', hash = '') => window.rpStartRecovery(search, hash);
  const send = async () => (await start()).request(' TEST@example.com ');
  return { start, send, log, saved, advance: ms => { now += ms; } };
}

test('sign-in links to recovery and clears the callback before loading its SDK', () => {
  assert.match(read('app/account/page.tsx'), /href="\/account\/recover"/);
  const page = read('app/account/recover/page.tsx');
  assert.ok(page.includes("window.history.replaceState(window.history.state, '', '/account/recover')"));
  assert.ok(page.indexOf('replaceState') < page.indexOf('appendChild'));
  assert.match(page, /autoComplete="new-password"/);
  assert.doesNotMatch(source, /getSession\(|\/api\/account\/session|console\.|user_roles|signInWithPassword/);
});

test('only a new recovery exchange enables one password update and keeps the ordinary session separate', async () => {
  const { start, send, log, saved } = browser();
  assert.equal(await send(), 'sent');
  assert.deepEqual(log[1], ['request', 'test@example.com', origin + '/account/recover']);
  assert.doesNotMatch(JSON.stringify([...saved]), /test@example|mock-access|mock-refresh/i);
  const flow = await start(code);
  assert.equal(flow.mode, 'password');
  assert.deepEqual([...saved], [['regular-session', 'existing-user']]);
  assert.equal(await flow.update('new-test-password'), true);
  assert.equal(await flow.update('other-test-password'), false);
  assert.equal((await start(code)).mode, 'invalid');
  assert.deepEqual(log.filter(([type]) => type === 'update'), [['update', ['password']]]);
  assert.deepEqual(log.filter(([type]) => type === 'logout'), [['logout', 'local']]);
  assert.deepEqual([...saved], [['regular-session', 'existing-user']]);
});

test('existing logins, flags, implicit hashes and unbound codes do not authorize updates', async () => {
  const { start, log } = browser();
  for (const [search, hash] of [[''], ['?type=recovery'], ['?admin=1'], ['', '#access_token=mock&type=recovery'], [code]]) {
    const flow = await start(search, hash);
    assert.equal(flow.update, undefined);
  }
  assert.equal(log.some(([type]) => type === 'exchange'), false);
});

test('invalid callbacks, unrelated exchanges and expired verifiers fail closed', async () => {
  for (const options of [{ exchangeError: { status: 400 } }, { redirectType: 'signin' }, { expired: true }]) {
    const { start, send } = browser(options);
    await send();
    const result = await start(code);
    assert.equal(result.mode, 'invalid');
    assert.equal(result.update, undefined);
  }
  const { start, send, advance, log } = browser();
  await send();
  assert.equal((await start(code + '&code=second')).mode, 'invalid');
  assert.equal((await start(code + '&error=denied')).mode, 'invalid');
  advance(3600001);
  assert.equal((await start(code)).mode, 'invalid');
  assert.equal(log.some(([type]) => type === 'exchange'), false);
});

test('expired or dismissed forms refuse submission and failed changes require fresh verification', async () => {
  for (const reason of ['timeout', 'cancel', 'failure']) {
    const { start, send, advance, log } = browser({ updateError: { message: 'private upstream text' } });
    await send();
    const flow = await start(code);
    if (reason === 'timeout') advance(600001);
    if (reason === 'cancel') flow.close();
    assert.equal(await flow.update('mock-password'), false);
    assert.equal(await flow.update('mock-password'), false);
    assert.equal(log.filter(([type]) => type === 'update').length, reason === 'failure' ? 1 : 0);
  }
});

test('invalid email is rejected and provider throttling is never retried automatically', async () => {
  const { start, send, log, saved } = browser({ requestError: { status: 429 } });
  assert.equal(await (await start()).request('invalid'), 'invalid');
  assert.equal(await send(), 'limited');
  assert.equal(log.filter(([type]) => type === 'request').length, 1);
  assert.equal(saved.size, 1);
});

const recoveryHash = 'a'.repeat(56);
test('hash links never consume recovery credentials when opened or previewed; verify only on explicit confirmation', async () => {
  const { start, log, saved } = browser();
  const url = '?token_hash='+recoveryHash+'&type=recovery';
  const preview = await start(url), flow = await start(url);
  assert.equal(preview.mode,'confirm');
  assert.equal(flow.mode,'confirm');
  assert.equal(log.some(([name])=>name==='verifyOtp'),false);
  const reset = await flow.confirm();
  assert.equal(reset.mode,'password');
  assert.equal((await flow.confirm()).mode,'invalid');
  assert.equal(await reset.update('valid-password-fixture'),true);
  assert.equal(log.filter(([name])=>name==='verifyOtp').length,1);
  assert.deepEqual([...saved],[['regular-session','existing-user']]);
});
test('recovery hashes fail closed for wrong type, duplicate or invalid credentials, and expired provider sessions', async () => {
  let fixture=browser();
  for(const query of ['?token_hash='+recoveryHash+'&type=email','?token_hash='+recoveryHash+'&type=recovery&code=mock','?token_hash=short&type=recovery','?token_hash='+recoveryHash+'&type=recovery&type=email']){
    assert.equal((await fixture.start(query)).mode,'invalid');
  }
  assert.equal(fixture.log.some(([name])=>name==='verifyOtp'),false);
  for(const options of [{otpError:{status:400}},{expired:true}]){
    fixture=browser(options);
    const flow=await fixture.start('?token_hash='+recoveryHash+'&type=recovery');
    assert.equal((await flow.confirm()).mode,'invalid');
    assert.equal(fixture.log.some(([name])=>name==='update'),false);
  }
});
