export const PRIVATE_MUSIC = 'rp-music-private';
export const PUBLIC_MUSIC = 'rp-music-public';

export function storagePath(path: string) {
  const parts = path.split('/');
  return path.length <= 1024 && parts.every(part => part && part !== '.' && part !== '..' && !part.includes('\\'))
    ? parts.map(encodeURIComponent).join('/') : null;
}

export function musicDeliveryUrl(project: string, path: string, purpose: 'publish' | 'upload', signed: unknown, token?: unknown) {
  const encoded = storagePath(path);
  if (typeof signed !== 'string' || !encoded) return null;
  try {
    const base = new URL(project);
    const value = signed.replace(/^\/?object\//, '/storage/v1/object/');
    const result = new URL(value, base);
    const prefix = purpose === 'publish' ? 'sign/' + PUBLIC_MUSIC : 'upload/sign/' + PRIVATE_MUSIC;
    if (result.origin !== base.origin || result.username || result.password || result.hash ||
      result.pathname !== '/storage/v1/object/' + prefix + '/' + encoded) return null;
    if (typeof token === 'string' && token.length) result.searchParams.set('token', token);
    return result.searchParams.get('token') ? result.toString() : null;
  } catch { return null; }
}
