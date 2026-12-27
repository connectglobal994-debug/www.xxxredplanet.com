import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/supabaseUser';
import { historyPage, historyQuery, parseHistoryCursor } from '@/lib/aiHistory';
import { isPublicSupabaseKey } from '@/lib/publicSupabaseKey';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const baseUrl = () => process.env.SUPABASE_URL?.replace(/\/$/, '');
const publicKey = () => process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
const tokenOf = (request: NextRequest) =>
  request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  ?? request.cookies.get('rp_access_token')?.value
  ?? null;

export async function GET(request: NextRequest) {
  const userId = await getAuthenticatedUserId(request);
  const url = baseUrl(), key = publicKey(), token = tokenOf(request);
  if (!userId || !token) return NextResponse.json({ error: 'Sign in to load AI conversations.' }, { status: 401 });
  if (!url || !key || !isPublicSupabaseKey(key)) return NextResponse.json({ error: 'AI conversation storage is not configured.' }, { status: 503 });
  const rawCursor=request.nextUrl.searchParams.get('cursor');
  const cursor=rawCursor===null?null:parseHistoryCursor(rawCursor);
  if(rawCursor!==null&&!cursor)return NextResponse.json({error:'Invalid conversation page.'},{status:400});
  const params=historyQuery('updated_at',30,cursor);
  params.set('owner_user_id','eq.'+userId);
  params.set('select','id,title,mode,created_at,updated_at,last_message_at');
  try {
    const response = await fetch(
      url + '/rest/v1/rp_ai_conversations?' + params.toString(),
      { headers: { apikey: key, Authorization: 'Bearer ' + token }, cache: 'no-store', signal: AbortSignal.timeout(8000) },
    );
    if (!response.ok) return NextResponse.json({ error: 'Could not load your saved conversations.' }, { status: 503 });
    const rows=await response.json();
    if(!Array.isArray(rows))throw new Error('Invalid history response');
    const page=historyPage(rows,'updated_at',30);
    return NextResponse.json({ conversations: page.items, nextCursor:page.nextCursor }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'AI conversation storage is temporarily unavailable.' }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const userId = await getAuthenticatedUserId(request);
  const url = baseUrl(), key = publicKey(), token = tokenOf(request);
  if (!userId || !token) return NextResponse.json({ error: 'Sign in to create an AI conversation.' }, { status: 401 });
  if (!url || !key) return NextResponse.json({ error: 'AI conversation storage is not configured.' }, { status: 503 });

  let body: { title?: unknown; mode?: unknown };
  try { body = await request.json() as { title?: unknown; mode?: unknown }; }
  catch { return NextResponse.json({ error: 'A valid JSON request is required.' }, { status: 400 }); }
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 180) : 'New conversation';
  const mode = body.mode === 'model' ? 'model' : 'reference';

  try {
    const response = await fetch(url + '/rest/v1/rp_ai_conversations', {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({ owner_user_id: userId, title: title || 'New conversation', mode }),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return NextResponse.json({ error: 'Could not create your conversation.' }, { status: 503 });
    const rows = await response.json();
    return NextResponse.json({ conversation: rows[0] }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'AI conversation storage is temporarily unavailable.' }, { status: 503 });
  }
}
