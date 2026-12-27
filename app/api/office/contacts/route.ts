import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/supabaseUser';
import { isOffice, parseContact, type OfficeContact } from '@/lib/officeContacts';
import { workspaceRest, privateHeaders, sameOrigin } from '@/lib/workspaceData';

export const dynamic = 'force-dynamic';
const uuid = /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: privateHeaders });
const fields = 'id,platform,label,address';
const unavailable = () => json({ error: 'Your contacts are unavailable. Refresh to check your saved entries.' }, 503);

async function handle(request: NextRequest) {
  if (request.method !== 'GET' && !sameOrigin(request)) return json({ error: 'Invalid origin.' }, 403);
  const user = await getAuthenticatedUserId(request);
  if (!user || !uuid.test(user)) return json({ error: 'Sign in again to manage contacts.' }, 401);
  const params = new URL(request.url).searchParams;
  const office = params.get('office');
  if (!isOffice(office)) return json({ error: 'Select an office.' }, 400);
  const scoped = 'rp_office_contacts?user_id=eq.' + user + '&office=eq.' + office;
  try {
    if (request.method === 'GET') {
      const rows = await workspaceRest<OfficeContact[]>(request, scoped + '&select=' + fields + '&order=created_at.desc,id.desc&limit=201');
      return json({ contacts: rows.slice(0, 200), truncated: rows.length > 200 });
    }
    const id = params.get('id');
    if (request.method !== 'POST' && (!id || !uuid.test(id))) return json({ error: 'Choose a saved contact.' }, 400);
    if (request.method === 'DELETE') {
      const removed = await workspaceRest<{id: string}[]>(request, scoped + '&id=eq.' + id + '&select=id', {
        method: 'DELETE', headers: { Prefer: 'return=representation' }
      });
      return removed[0] ? json({ removed: removed[0].id }) : json({ error: 'Contact not found.' }, 404);
    }
    const input = parseContact(await request.json().catch(() => null));
    if (!input) return json({ error: 'Check the name and contact format. Use only a public handle or business contact.' }, 400);
    const create = request.method === 'POST';
    const rows = await workspaceRest<OfficeContact[]>(request,
      (create ? 'rp_office_contacts?' : scoped + '&id=eq.' + id + '&') + 'select=' + fields,
      { method: request.method, headers: { Prefer: 'return=representation' },
        body: JSON.stringify(create ? { ...input, user_id: user, office } : input) });
    return rows[0] ? json({ contact: rows[0] }, create ? 201 : 200) : json({ error: 'Contact not found.' }, 404);
  } catch { return unavailable(); }
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
