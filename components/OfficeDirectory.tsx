'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { SOCIAL_LINKS } from '@/lib/socialLinks';
import { providers, contactHref, parseContact, type Office, type OfficeContact, type Provider } from '@/lib/officeContacts';

const field = 'block mt-1.5 w-full rounded-xl border border-white/15 bg-[#101620] px-3 py-2.5 text-sm text-white focus:border-cyan-300 focus:outline-none';
const secondary = 'rounded-lg border border-white/15 px-3 py-2 text-xs font-medium text-neutral-200 hover:border-white/40 disabled:opacity-50';
const labels: Record<string, string> = {
  'Instagram (WIN Official Channel)': 'WIN on Instagram',
  'Instagram (Pillar Alliance)': 'Pillar Alliance',
  'WhatsApp Direct': 'WhatsApp',
  'Email Uplink': 'Email Red Planet',
};
const empty = { platform: 'facebook' as Provider, label: '', address: '', id: '' };

export function OfficeLinks({office}: {office: Office}) {
  const youtube = office === 'win' ? '@kidsoulwin' : '@deblaq443';
  const links = SOCIAL_LINKS.filter(item => item.url && (item.handle === youtube || labels[item.platform]) &&
    (office === 'win' || item.handle !== '@wwwinana'));
  return <section aria-label="Red Planet links" className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
    <p className="text-xs uppercase tracking-[.16em] text-neutral-400">Official links</p>
    {links.map(item => {
      const channel = item.handle === youtube;
      return <a key={item.platform} href={channel ? 'https://www.youtube.com/' + youtube : item.url!}
        rel="noopener noreferrer" target="_blank" className="text-neutral-100 decoration-white/30 underline-offset-4 hover:underline">
        {channel ? 'YouTube ' + youtube : labels[item.platform]} <span aria-hidden="true" className="text-cyan-200">↗</span>
      </a>;
    })}
  </section>;
}

export default function OfficeDirectory({office}: {office: Office}) {
  const [contacts, setContacts] = useState<OfficeContact[]>([]);
  const [draft, setDraft] = useState<OfficeContact | null>(null);
  const [confirmId, setConfirmId] = useState('');
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const [pending, setPending] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const endpoint = '/api/office/contacts?office=' + office;
  const name = office === 'deblaq' ? 'Deblaq' : 'WIN';

  useEffect(() => {
    const controller = new AbortController();
    setReady(false);
    setProblem('');
    async function load() {
      try {
        const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal });
        const body = await response.json();
        if (!response.ok || !Array.isArray(body.contacts)) throw Error();
        if (controller.signal.aborted) return;
        setContacts(body.contacts.filter((row: OfficeContact) => parseContact(row) && typeof row.id === 'string'));
        setTruncated(body.truncated === true);
        setReady(true);
      } catch {
        if (!controller.signal.aborted) setProblem('Could not load your private contacts. Check your session and try again.');
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, attempt]);

  function edit(item: OfficeContact | null) {
    setDraft(item);
    setConfirmId('');
    setMessage('');
    setProblem('');
  }

  async function write(method: 'POST' | 'PATCH' | 'DELETE', id: string, input?: object) {
    if (pending) return;
    setPending(true);
    setMessage('');
    setProblem('');
    try {
      const response = await fetch(endpoint + (id ? '&id=' + encodeURIComponent(id) : ''), {
        method, headers: { 'Content-Type': 'application/json' }, body: input ? JSON.stringify(input) : undefined,
      });
      const data = await response.json();
      if (!response.ok) { setProblem(data.error || 'Your change could not be confirmed.'); return; }
      if (method === 'DELETE' && data.removed === id) {
        setContacts(old => old.filter(row => row.id !== id));
        setMessage('Contact removed.');
        if (truncated) setAttempt(old => old + 1);
      } else if (data.contact?.id && parseContact(data.contact)) {
        setContacts(old => [data.contact, ...old.filter(row => row.id !== id)]);
        setMessage('Saved to your ' + name + ' directory.');
        setQuery('');
      } else { throw Error(); }
      setDraft(null);
      setConfirmId('');
    } catch { setProblem('Save status unknown. Refresh before trying again.'); }
    finally { setPending(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    const input = parseContact(draft);
    if (!input) { setProblem('Use a short name and a valid public profile or business contact. Remove any tracking parameters.'); return; }
    void write(draft.id ? 'PATCH' : 'POST', draft.id, input);
  }

  const visible = contacts.filter(row => [row.label, row.platform, row.address].join(' ').toLowerCase().includes(query.toLowerCase().trim()));
  return <section id="directory" className="mt-6 scroll-mt-24 rounded-3xl border border-white/10 bg-[#131822] p-5 md:p-7">
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="mb-1 text-xs font-semibold uppercase tracking-[.18em] text-cyan-200">{name} office · Private</p>
            <h2 className="text-2xl font-semibold tracking-tight">Accounts & contacts</h2></div>
          {ready && !draft && <button type="button" disabled={pending} onClick={() => edit(empty)}
            className="rounded-xl bg-cyan-200 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-white disabled:opacity-50">+ Add contact</button>}
        </div>
        <p className="mt-2 text-sm leading-6 text-neutral-400">Only you can see entries you save here. Adding a profile creates a shortcut and gives no posting access.</p>
        {!ready && !problem && <p role="status" className="mt-4 text-sm">Loading contacts…</p>}
        {ready && draft && <form onSubmit={submit} autoComplete="off" className="mt-5 rounded-2xl border border-cyan-300/20 bg-black/15 p-4">
          <fieldset disabled={pending} className="grid gap-4 text-sm text-neutral-300 sm:grid-cols-2">
            <legend className="mb-3 font-semibold text-white">{draft.id ? 'Edit contact' : 'New contact'}</legend>
            <label>Contact type<select className={field} value={draft.platform} onChange={e => edit({...draft, platform: e.target.value as Provider, address: ''})}>
              {Object.entries(providers).map(([key, value]) => <option key={key} value={key}>{value.name}</option>)}
            </select></label>
            <label>Name<input required className={field} placeholder="Booking team" maxLength={48} value={draft.label} onChange={e => setDraft({...draft, label:e.target.value})}/></label>
            <label className="sm:col-span-2">{providers[draft.platform].hint}
              <input required className={field} type={draft.platform === 'email' ? 'email' : ['whatsapp','phone'].includes(draft.platform) ? 'tel' : 'text'}
                autoCapitalize="none" spellCheck={false} maxLength={254} value={draft.address} onChange={e => setDraft({...draft, address:e.target.value})}/></label>
            <p className="text-xs leading-5 text-amber-100 sm:col-span-2">Use public handles and business contacts only. Keep passwords, codes and API keys out of the directory.</p>
            <div className="flex gap-3 sm:col-span-2"><button className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black">{pending ? 'Saving…' : 'Save contact'}</button>
              <button type="button" className={secondary} onClick={() => edit(null)}>Cancel</button></div>
          </fieldset>
        </form>}
        {problem && <p role="alert" className="mt-3 text-sm text-amber-200">{problem} {!ready && <button className={secondary} onClick={() => setAttempt(n => n + 1)}>Retry</button>}</p>}
        {message && <p role="status" className="mt-3 text-sm text-emerald-200">{message}</p>}
        {ready && contacts.length > 0 && !draft && <input type="search" aria-label="Search contacts" className={field+' mt-5'} placeholder="Find a name, platform or address" value={query} onChange={e => { setConfirmId(''); setQuery(e.target.value); }}/>}
        {ready && !draft && !visible.length && <p className="mt-5 rounded-xl border border-dashed border-white/20 p-4 text-sm leading-6 text-neutral-300">
          {contacts.length ? 'No matching contacts.' : 'Add a Facebook page, Instagram profile, YouTube channel, TikTok account, WhatsApp number, phone or email.'}</p>}
        {truncated && <p className="mt-3 text-xs text-neutral-300">Showing the latest 200 contacts.</p>}
        {!draft && <ul className="mt-3 divide-y divide-white/10">{visible.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <a className="group min-w-0 flex-1 break-words" target="_blank" rel="noopener noreferrer" href={contactHref(row) ?? undefined}>
            <span className="font-medium group-hover:underline">{row.label} ↗</span>
            <span className="mt-1 block text-sm text-neutral-400">{providers[row.platform].name} · {row.address}</span>
          </a>
          <div className="flex flex-wrap gap-2">
            {confirmId === row.id ? <><button className={secondary+' text-red-200'} disabled={pending} onClick={() => void write('DELETE',row.id)}>Confirm removal</button>
              <button className={secondary} disabled={pending} onClick={() => setConfirmId('')}>Cancel</button></> :
              <><button className={secondary} disabled={pending} onClick={() => edit(row)}>Edit</button>
                <button className={secondary} disabled={pending} onClick={() => setConfirmId(row.id)}>Remove</button></>}
          </div></li>)}</ul>}
      </div>
      <aside className="border-t border-white/10 pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
        <h3 className="text-base font-semibold">Help & approvals</h3>
        <div className="mt-2 divide-y divide-white/10">
          {[
            ['/growth/connections','Social accounts','Check connections and submit a post for review.'],
            ['/automations#connections','Connected services','Admins can authorize supported providers on their own sign-in pages.'],
            ['/automations','Workflow approvals','Review requests before they run.'],
            ['/ai','Ask Red Planet AI','Get help with planning and writing.'],
          ].map(([url,title,detail]) => <Link key={url} href={url!} className="block py-3 text-sm text-cyan-200 hover:text-white">
            {title} →<span className="mt-1 block text-xs leading-5 text-neutral-400">{detail}</span></Link>)}
        </div>
      </aside>
    </div>
  </section>;
}
