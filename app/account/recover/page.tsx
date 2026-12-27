'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';

type Recovery =
  | { mode: 'email'; request: (address: string) => Promise<'invalid' | 'limited' | 'unavailable' | 'sent'> }
  | { mode: 'confirm'; confirm: () => Promise<Recovery> }
  | { mode: 'password'; update: (password: string) => Promise<boolean>; close: () => void }
  | { mode: 'invalid' | 'unavailable' | 'failed' | 'done' | 'sent' };
type RecoveryWindow = Window & {
  rpStartRecovery?: (search: string, hash: string) => Promise<Recovery>;
};

async function begin(): Promise<Recovery> {
  const { search, hash } = window.location;
  // Keep recovery state on the canonical production origin. Never forward to a supplied URL.
  if (window.location.hostname === 'xxxredplanet.com') {
    window.location.replace('https://www.xxxredplanet.com/account/recover' + search + hash);
    return { mode: 'unavailable' };
  }
  if (search || hash) window.history.replaceState(window.history.state, '', '/account/recover');
  const browser = window as RecoveryWindow;
  if (!browser.rpStartRecovery) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.type = 'module';
      script.referrerPolicy = 'no-referrer';
      script.src = '/account-recovery.js';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Recovery unavailable'));
      document.head.appendChild(script);
    });
  }
  if (!browser.rpStartRecovery) return { mode: 'unavailable' };
  return browser.rpStartRecovery(search, hash);
}

const field = 'mt-2 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-3 text-base text-white focus:border-neonCyan';
const submitButton = 'w-full rounded-xl bg-marsRed px-5 py-3 text-sm font-semibold disabled:opacity-50';

export default function RecoverAccountPage() {
  const pending = useRef<Promise<Recovery> | null>(null);
  const [flow, setFlow] = useState<Recovery | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    // React Strict Mode can start this effect twice. Exchange a code once.
    pending.current ??= begin();
    pending.current.then(result => {
      if (active) setFlow(result);
    }).catch(() => {
      if (active) setFlow({ mode: 'unavailable' });
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (flow?.mode === 'password') return flow.close;
    return undefined;
  }, [flow]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !flow) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setBusy(true);
    try {
      if (flow.mode === 'email') {
        const result = await flow.request(String(data.get('email') || ''));
        if (result === 'sent') setFlow({ mode: 'sent' });
        if (result === 'invalid') setError('Enter a valid email address.');
        if (result === 'limited') setError('Too many requests. Wait a few minutes before trying again.');
        if (result === 'unavailable') setError('Could not request a link. Allow site storage and try again later.');
      } else if (flow.mode === 'password') {
        const password = String(data.get('password') || '');
        if (password !== data.get('confirm')) {
          setError('Both passwords must match.');
          return;
        }
        form.reset();
        setFlow({ mode: await flow.update(password) ? 'done' : 'failed' });
      }
    } catch {
      setFlow({ mode: 'unavailable' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-obsidian px-4 py-10 text-white sm:py-16">
      <meta name="referrer" content="no-referrer" />
      <section className="mx-auto max-w-lg space-y-5 rounded-2xl border border-white/15 border-t-marsRed/70 bg-[#111116] p-6 shadow-2xl sm:p-9">
        <p className="text-xs uppercase tracking-[0.25em] text-neonCyan">Red Planet Account</p>
        <h1 className="text-3xl font-semibold tracking-tight">
          {flow?.mode === 'confirm' ? 'Confirm password recovery' : flow?.mode === 'password' ? 'Choose a new password' : flow?.mode === 'done' ? 'Password changed' : flow?.mode === 'sent' ? 'Check your email' : 'Reset your password'}
        </h1>
        {!flow && <p role="status">Checking recovery options…</p>}
        {flow?.mode === 'email' && (
          <form onSubmit={submit} method="post" className="space-y-4">
            <p className="text-sm leading-6 text-neutral-300">Enter the email for your Red Planet account. Open the newest link on this device in the same browser and profile.</p>
            <label className="block text-sm">Account email
              <input type="email" name="email" autoComplete="email" required maxLength={254} className={field} />
            </label>
            <button type="submit" disabled={busy} className={submitButton}>{busy ? 'Requesting…' : 'Email me a reset link'}</button>
          </form>
        )}
        {flow?.mode === 'confirm' && <div className="space-y-4">
          <p className="text-sm leading-6 text-neutral-300">Your recovery link has opened safely. Continue only if you requested this password reset.</p>
          <button type="button" disabled={busy} className={submitButton} onClick={async () => {
            if (busy) return;
            setBusy(true);
            try { setFlow(await flow.confirm()); } catch { setFlow({mode:'invalid'}); } finally { setBusy(false); }
          }}>{busy?'Verifying…':'Verify recovery link'}</button>
        </div>}
        {flow?.mode === 'password' && (
          <form onSubmit={submit} method="post" className="space-y-4">
            <p className="text-sm leading-6 text-neutral-300">Use a unique password of at least eight characters. Complete this step within ten minutes.</p>
            <label className="block text-sm">New password
              <input type="password" name="password" autoComplete="new-password" required minLength={8} maxLength={128} className={field} />
            </label>
            <label className="block text-sm">Confirm new password
              <input type="password" name="confirm" autoComplete="new-password" required minLength={8} maxLength={128} className={field} />
            </label>
            <button type="submit" disabled={busy} className={submitButton}>{busy ? 'Saving…' : 'Save new password'}</button>
          </form>
        )}
        {flow?.mode === 'sent' && <p role="status">If the address has an account, look for a reset link in your inbox or spam folder. Open only the newest link. If asked, verify the recovery link before choosing your new password. Keep it private.</p>}
        {flow?.mode === 'done' && <p role="status">Sign in with your new password. Your permissions stay the same.</p>}
        {flow?.mode === 'invalid' && <p role="alert">This recovery link is invalid, expired, already used, or missing its browser verification. Request a fresh link. Do not reuse the old email.</p>}
        {flow?.mode === 'failed' && <p role="alert">We could not confirm the password change. Try signing in or request a new link and choose a different password.</p>}
        {flow?.mode === 'unavailable' && <p role="alert">Password recovery is unavailable. Check your connection and try again later.</p>}
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        {flow && ['invalid', 'failed', 'unavailable', 'sent'].includes(flow.mode) && (
          <a className="block text-sm text-neonCyan hover:underline" href="/account/recover">Request a new link</a>
        )}
        <div className="flex flex-wrap justify-between gap-3 border-t border-white/10 pt-4 text-sm text-neonCyan">
          <a className="hover:underline" href="/account">Member sign-in</a>
          <a className="hover:underline" href="/admin">Administrator sign-in</a>
        </div>
      </section>
    </main>
  );
}
