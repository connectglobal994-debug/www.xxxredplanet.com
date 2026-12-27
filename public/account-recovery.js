import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0';

// Only the latest PKCE verifier crosses tabs. The recovery session never joins
// the website's account client, browser storage or server cookie bridge.
const pendingKey = 'rp-password-recovery-v1';
const hour = 60 * 60 * 1000;

function consumeVerifier() {
  const raw = window.localStorage.getItem(pendingKey);
  window.localStorage.removeItem(pendingKey);
  const pending = JSON.parse(raw || 'null');
  if (pending?.expires > Date.now() && typeof pending.verifier === 'string') return pending.verifier;
  return null;
}

window.rpStartRecovery = async function startRecovery(search, hash) {
  const response = await fetch('/api/runtime-config', { cache: 'no-store', referrerPolicy: 'no-referrer' });
  const config = await response.json();
  if (!response.ok || !config.url || !config.anonKey || !window.crypto?.subtle) throw new Error('Recovery unavailable');

  // The SDK uses storageKey for cross-tab broadcasts. Give every page its own
  // channel. persistSession enables the custom adapter, backed only by memory.
  const storageKey = 'rp-recovery-' + window.crypto.randomUUID();
  const verifierKey = storageKey + '-code-verifier';
  const memory = new Map();
  const { auth } = createClient(config.url, config.anonKey, {
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: false,
      autoRefreshToken: false,
      persistSession: true,
      storageKey,
      storage: {
        getItem(key) { return memory.get(key) ?? null; },
        setItem(key, value) { memory.set(key, value); },
        removeItem(key) { memory.delete(key); },
      },
    },
  });

  async function request(address) {
    const email = address.trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'invalid';
    try {
      const { error } = await auth.resetPasswordForEmail(email, {
        redirectTo: new URL('/account/recover', window.location.origin).href,
      });
      if (error?.status === 429) return 'limited';
      if (error) return 'unavailable';
      const verifier = memory.get(verifierKey);
      if (!verifier) return 'unavailable';
      window.localStorage.setItem(pendingKey, JSON.stringify({ verifier, expires: Date.now() + hour }));
      return 'sent';
    } catch {
      return 'unavailable';
    } finally {
      memory.clear();
    }
  }

  if (!search && !hash) return { mode: 'email', request };
  const params = new URLSearchParams(search);
  const code = params.get('code');
  const invalid = { mode: 'invalid' };
  if (hash || params.has('error') || params.has('error_code') || params.getAll('code').length !== 1 ||
      !code || !/^[a-zA-Z0-9_-]{1,1024}$/.test(code)) return invalid;

  let deadline;
  try {
    const verifier = consumeVerifier();
    if (!verifier) return invalid;
    memory.set(verifierKey, verifier);
    const { data, error } = await auth.exchangeCodeForSession(code);
    // redirectType is derived by the SDK from its stored verifier, never from
    // a URL flag. No account session is consulted if exchange fails.
    if (error || data?.redirectType !== 'recovery' || !data.session?.access_token ||
        !data.session.refresh_token || !data.user?.id || data.session.user?.id !== data.user.id ||
        !Number.isFinite(data.session.expires_at) || data.session.expires_at * 1000 <= Date.now()) {
      memory.clear();
      return invalid;
    }
    deadline = Math.min(data.session.expires_at * 1000, Date.now() + 10 * 60 * 1000);
  } catch {
    memory.clear();
    return invalid;
  }

  let used = false;
  const close = () => {
    used = true;
    memory.clear();
    window.clearTimeout(timer);
    window.removeEventListener('pagehide', close);
  };
  const timer = window.setTimeout(close, deadline - Date.now());
  window.addEventListener('pagehide', close);

  async function update(password) {
    if (used || Date.now() >= deadline) return false;
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) return false;
    used = true;
    try {
      const { data, error } = await auth.updateUser({ password });
      return !error && Boolean(data?.user?.id);
    } catch {
      return false;
    } finally {
      try { await auth.signOut({ scope: 'local' }); } catch { /* Always erase the in-memory session. */ }
      close();
    }
  }

  return { mode: 'password', update, close };
};
