import { NextRequest, NextResponse } from 'next/server';
import { PRIVATE_MUSIC as PRIVATE_BUCKET } from '@/lib/musicStorage';
import { getAuthenticatedUserId } from '@/lib/supabaseUser';


export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

function encodePath(path: string) {
  return path.split('/').map(encodeURIComponent).join('/');
}

function env() {
  return {
    url: process.env.SUPABASE_URL?.endsWith('/') ? process.env.SUPABASE_URL.slice(0, -1) : process.env.SUPABASE_URL,
    anon: process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLIC_KEY || process.env.SUPABASE_ANON_KEY,
  };
}

function getAccessToken(request: NextRequest) {
  const authorization = request.headers.get('authorization');
  return authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
    ?? request.cookies.get('rp_access_token')?.value
    ?? null;
}

async function userRest<T>(url: string, anon: string, token: string, path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('apikey', anon);
  headers.set('Authorization', 'Bearer ' + token);
  headers.set('Content-Type', 'application/json');
  const response = await fetch(url + '/rest/v1/' + path, {
    ...init, headers, cache: 'no-store', signal: AbortSignal.timeout(10000),
  });
  const raw = await response.text();
  if (!response.ok) throw new Error('Artist request failed (' + response.status + ')');
  return (raw ? JSON.parse(raw) : undefined) as T;
}

export async function GET(request: NextRequest) {
  const userId = await getAuthenticatedUserId(request);
  if (!userId || !UUID.test(userId)) return jsonError('Sign in to view your music submissions.', 401);
  const { url, anon } = env();
  const token = getAccessToken(request);
  if (!url || !anon || !token) return jsonError('Music account configuration is incomplete.', 503);
  try {
    const profiles = await userRest<Array<{ id: string }>>(
      url, anon, token,
      'artist_profiles?select=id&owner_user_id=eq.' + userId + '&limit=1',
    );
    if (!profiles[0]) {
      return NextResponse.json({ submissions: [] }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const submissions = await userRest<Array<{
      id: string; title: string; submission_type: string; status: string;
      created_at: string; submitted_at: string | null; review_notes: string | null;
    }>>(
      url, anon, token,
      'music_submissions?select=id,title,submission_type,status,created_at,submitted_at,review_notes'
        + '&artist_profile_id=eq.' + profiles[0].id + '&order=created_at.desc&limit=50',
    );
    return NextResponse.json({ submissions }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Music submission history read failed:', error instanceof Error ? error.message : 'unknown error');
    return jsonError('Could not load your artist submissions.', 503);
  }
}

// All new packages, including singles, go through Studio. Keep legacy history and draft removal.
export async function POST(request: NextRequest) {
  if (!await getAuthenticatedUserId(request)) return jsonError('Sign in before submitting music.', 401);
  return jsonError('Open Music Studio to choose your release package.', 409);
}
export const PATCH = POST;

export async function DELETE(request: NextRequest) {
  const userId = await getAuthenticatedUserId(request);
  if (!userId || !UUID.test(userId)) return jsonError('Sign in to delete your private music draft.', 401);

  const { url, anon } = env();
  const token = getAccessToken(request);
  if (!url || !anon || !token) return jsonError('Music account configuration is incomplete.', 503);

  let body: { submissionId?: unknown };
  try { body = await request.json() as { submissionId?: unknown }; }
  catch { return jsonError('A valid JSON request is required.', 400); }

  const submissionId = typeof body.submissionId === 'string' ? body.submissionId : '';
  if (!UUID.test(submissionId)) return jsonError('A valid submission ID is required.', 400);

  try {
    // RLS returns only submissions the signed-in artist is allowed to read.
    const rows = await userRest<Array<{
      id: string;
      artist_profile_id: string;
      audio_object_path: string | null;
      artwork_object_path: string | null;
      status: string;
    }>>(
      url, anon, token,
      'music_submissions?select=id,artist_profile_id,audio_object_path,artwork_object_path,status'
        + '&id=eq.' + submissionId + '&limit=1',
    );
    const submission = rows[0];
    if (!submission) return jsonError('This submission was not found in your account.', 404);
    if (!['draft', 'needs_changes', 'rejected', 'withdrawn'].includes(submission.status)) {
      return jsonError('Only unpublished drafts or rejected/withdrawn submissions can be deleted. Contact the review team for a submitted or published release.', 409);
    }

    const profiles = await userRest<Array<{ id: string }>>(
      url, anon, token,
      'artist_profiles?select=id&owner_user_id=eq.' + userId + '&limit=1',
    );
    if (!profiles.some((profile) => profile.id === submission.artist_profile_id)) {
      return jsonError('This submission does not belong to your artist account.', 404);
    }

    // Bind the delete to the state we just inspected. Never remove media when RLS denies a row delete.
    const removed = await userRest<Array<{ id: string; audio_object_path: string | null; artwork_object_path: string | null }>>(
      url, anon, token, 'music_submissions?id=eq.' + submissionId + '&artist_profile_id=eq.' + submission.artist_profile_id
        + '&status=eq.' + submission.status + '&select=id,audio_object_path,artwork_object_path',
      { method: 'DELETE', headers: { Prefer: 'return=representation' } },
    );
    const deleted = removed?.[0];
    if (deleted?.id !== submissionId) return jsonError('Draft changed or could not be deleted. Please refresh.', 409);
    let cleaned = true;
    for (const path of [deleted.audio_object_path, deleted.artwork_object_path]) {
      if (!path) continue;
      const prefix = userId + '/' + submissionId + '/';
      if (!path.startsWith(prefix) || !/^(audio|artwork)\.[a-z0-9]+$/.test(path.slice(prefix.length))) {
        cleaned = false;
        continue;
      }
      const result = await fetch(url + '/storage/v1/object/' + PRIVATE_BUCKET + '/' + encodePath(path), {
        method: 'DELETE', headers: { apikey: anon, Authorization: 'Bearer ' + token },
        cache: 'no-store', signal: AbortSignal.timeout(10000),
      }).catch(() => null);
      if (!result?.ok && result?.status !== 404) cleaned = false;
    }
    return NextResponse.json(
      { ok: true, submissionId, message: cleaned ? 'Your draft and files were deleted.' :
        'Your draft was deleted. Contact support to confirm private file removal.' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Music submission deletion failed:', error instanceof Error ? error.message : 'unknown error');
    return jsonError('The music draft could not be deleted. Please try again.', 503);
  }
}
