export const providers = {
  facebook: { name: 'Facebook', hint: 'Page name or facebook.com page URL' },
  instagram: { name: 'Instagram', hint: '@handle or Instagram profile URL' },
  youtube: { name: 'YouTube', hint: '@handle or YouTube channel URL' },
  tiktok: { name: 'TikTok', hint: '@handle or TikTok profile URL' },
  whatsapp: { name: 'WhatsApp', hint: 'Phone with country code, e.g. +254…' },
  phone: { name: 'Phone', hint: 'Phone with country code, e.g. +254…' },
  email: { name: 'Email', hint: 'name@example.com' },
} as const;

export type Office = 'deblaq' | 'win';
export type Provider = keyof typeof providers;
export type ContactInput = { platform: Provider; label: string; address: string };
export type OfficeContact = ContactInput & { id: string };
export function isOffice(value: unknown): value is Office {
  return value === 'deblaq' || value === 'win';
}

const hosts = {facebook:'facebook.com', instagram:'instagram.com', youtube:'youtube.com', tiktok:'tiktok.com'};
const credential = /(?:\b(?:password|passcode|authorization|bearer|api[ _-]?key|access[ _-]?token)\b|^(?:sb_secret_|sk-|gh[pousr]_|github_pat_|eyJ[A-Za-z0-9_-]{12,}\.))/i;

// Store only a typed address. Never use an arbitrary URL supplied by a user or the database.
function normalize(platform: Provider, raw: string): string | null {
  if (!raw || raw.length > 254 || credential.test(raw) || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  if (platform === 'phone' || platform === 'whatsapp') {
    const number = raw.replace(/[ ()-]/g, '');
    return /^\+[1-9]\d{7,14}$/.test(number) ? number : null;
  }
  if (platform === 'email') {
    return /^[\w.+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/i.test(raw) ? raw : null;
  }
  let handle = raw;
  const host = hosts[platform];
  if (platform === 'youtube' && /^channel\/UC[\w-]{22}$/.test(raw)) return raw;
  if (raw.includes('/')) {
    const match = raw.match(/^(?:https:\/\/)?(?:www\.|m\.)?([a-z.]+)\/([^\s#%\\]+?)\/?$/i);
    if (!match || match[1]?.toLowerCase() !== host || !match[2]) return null;
    handle = match[2];
  }
  if (platform === 'facebook' && /^profile\.php\?id=\d{5,24}$/.test(handle)) return handle;
  if (platform === 'youtube' && /^channel\/UC[\w-]{22}$/.test(handle)) return handle;
  handle = handle.replace(/^@/, '');
  if (credential.test(handle) || /^(?:login|logout|recover|redirect|share|oauth|accounts|settings|watch|reel|p|channel|profile\.php)$/i.test(handle)) return null;
  const patterns = {
    facebook: /^[a-z0-9][a-z0-9.]{0,49}$/i,
    instagram: /^[\w.]{1,30}$/,
    tiktok: /^[\w.]{1,24}$/,
    youtube: /^[\w.-]{3,30}$/,
  };
  return patterns[platform].test(handle) && !handle.includes('..') && !handle.endsWith('.') ? handle : null;
}

export function parseContact(value: unknown): ContactInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { platform, label, address } = value as Record<string, unknown>;
  if (typeof platform !== 'string' || !Object.hasOwn(providers, platform) ||
    typeof label !== 'string' || typeof address !== 'string') return null;
  const name = label.trim();
  if (!name || name.length > 48 || !/^[\p{L}\p{M}\p{N} .&'’()_-]+$/u.test(name) || credential.test(name)) return null;
  const normalized = normalize(platform as Provider, address.trim());
  return normalized ? { platform: platform as Provider, label: name, address: normalized } : null;
}

export function contactHref(contact: ContactInput): string | null {
  const item = parseContact(contact);
  if (!item) return null;
  const {platform, address} = item;
  if (platform === 'email') return 'mailto:' + address;
  if (platform === 'whatsapp') return 'https://wa.me/' + address.slice(1);
  if (platform === 'phone') return 'tel:' + address;
  const prefix = platform === 'tiktok' || (platform === 'youtube' && !address.startsWith('channel/')) ? '@' : '';
  return 'https://www.' + hosts[platform] + '/' + prefix + address;
}
