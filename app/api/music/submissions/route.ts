import { NextRequest, NextResponse } from 'next/server';
import { PRIVATE_MUSIC as PRIVATE_BUCKET } from '@/lib/musicStorage';
import { getAuthenticatedUserId } from '@/lib/supabaseUser';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AUDIO_EXTENSIONS = new Set(['mp3','wav','m4a','mp4','aac','ogg','flac','webm']);
const IMAGE_EXTENSIONS = new Set(['jpg','jpeg','png','webp']);

type SubmissionBody = {
  submissionId?: unknown;
  artistName?: unknown;
  title?: unknown;
  submissionType?: unknown;
  description?: unknown;
  genre?: unknown;
  releaseDate?: unknown;
  audioPath?: unknown;
  artworkPath?: unknown;
  rightsDeclaration?: unknown;
  aiAssistanceDisclosed?: unknown;
  sampleDisclosure?: unknown;
  contributorCredits?: unknown;
  action?: unknown;
};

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

async function verifyPrivateObject(url: string, anon: string, token: string, objectPath: string, maxBytes: number, expectedTypes: string[]) {
  // Storage RLS ensures a caller can inspect only their own uploaded objects.
  const response = await fetch(
    url + '/storage/v1/object/info/' + PRIVATE_BUCKET + '/' + encodePath(objectPath),
    {
      headers: { apikey: anon, Authorization: 'Bearer ' + token },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) return { ok: false as const, error: 'Uploaded file was not found in private music storage.' };
  const info = await response.json().catch(() => ({})) as {
    size?: unknown; contentLength?: unknown; mimetype?: unknown; contentType?: unknown; metadata?: { size?: unknown; mimetype?: unknown; contentType?: unknown };
  };
  const sizeValue = Number(info.size ?? info.contentLength ?? info.metadata?.size ?? 0);
  const mime = String(info.mimetype ?? info.contentType ?? info.metadata?.mimetype ?? info.metadata?.contentType ?? '').split(';')[0]?.trim().toLowerCase();
  if (!Number.isFinite(sizeValue) || sizeValue <= 0 || sizeValue > maxBytes) {
    return { ok: false as const, error: 'Uploaded file is empty or exceeds its size limit.' };
  }
  if (!mime || !expectedTypes.includes(mime)) return { ok: false as const, error: 'Uploaded file type does not match the declared format.' };
  return { ok: true as const, size: sizeValue };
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

export async function POST(request: NextRequest) {
  const userId = await getAuthenticatedUserId(request);
  if (!userId || !UUID.test(userId)) return jsonError('Sign in before submitting music.', 401);
  // Use the artist session and RLS for every profile, submission and storage action.
  const { url, anon } = env();
  const token = getAccessToken(request);
  if (!url || !anon || !token) return jsonError('Music submission configuration is incomplete.', 503);

  let body: SubmissionBody;
  try { body = await request.json() as SubmissionBody; }
  catch { return jsonError('A valid JSON request is required.', 400); }

  const submissionId = typeof body.submissionId === 'string' ? body.submissionId : '';
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const artistName = typeof body.artistName === 'string' ? body.artistName.trim() : '';
  const submissionType = typeof body.submissionType === 'string' ? body.submissionType : 'single';
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 3000) : '';
  const genre = typeof body.genre === 'string' ? body.genre.trim().slice(0, 100) : '';
  const releaseDate = typeof body.releaseDate === 'string' && body.releaseDate ? body.releaseDate : null;
  const audioPath = typeof body.audioPath === 'string' ? body.audioPath : '';
  const artworkPath = typeof body.artworkPath === 'string' && body.artworkPath ? body.artworkPath : null;
  const action = body.action === 'submit' ? 'submit' : 'draft';

  if (!UUID.test(submissionId) || title.length < 2 || title.length > 160 || artistName.length < 2 || artistName.length > 120) {
    return jsonError('Submission ID, artist name and a valid track title are required.', 400);
  }
  if (!['single','ep','album','demo','other'].includes(submissionType)) {
    return jsonError('Choose a valid submission type.', 400);
  }
  if (body.rightsDeclaration !== true) {
    return jsonError('Confirm that you own or have permission to submit this audio and artwork.', 400);
  }
  if (releaseDate && (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate) || Number.isNaN(Date.parse(releaseDate)))) {
    return jsonError('Release date must be a valid calendar date.', 400);
  }

  const audioMatch = audioPath.match(new RegExp('^' + userId + '/' + submissionId + '/audio\\.([a-z0-9]+)$'));
  const artworkMatch = artworkPath
    ? artworkPath.match(new RegExp('^' + userId + '/' + submissionId + '/artwork\\.([a-z0-9]+)$'))
    : null;
  const audioExtension = audioMatch?.[1] ?? '';
  if (!audioExtension || !AUDIO_EXTENSIONS.has(audioExtension)) return jsonError('Audio upload path is invalid. Prepare a fresh upload and try again.', 400);
  const artworkExtension = artworkMatch?.[1] ?? '';
  if (artworkPath && (!artworkExtension || !IMAGE_EXTENSIONS.has(artworkExtension))) return jsonError('Artwork upload path is invalid.', 400);

  const credits = Array.isArray(body.contributorCredits)
    ? body.contributorCredits.filter((value): value is Record<string, unknown> =>
        typeof value === 'object' && value !== null && !Array.isArray(value)
      ).slice(0, 30)
    : [];
  const aiAssistanceDisclosed = body.aiAssistanceDisclosed === true;
  const sampleDisclosure = typeof body.sampleDisclosure === 'string' ? body.sampleDisclosure.trim().slice(0, 1200) : null;

  let insertAttempted = false;
  try {
    const audioCheck = await verifyPrivateObject(url, anon, token, audioPath, 50 * 1024 * 1024,
      ['audio/mpeg','audio/wav','audio/x-wav','audio/mp4','audio/x-m4a','audio/aac','audio/ogg','audio/flac','audio/webm']);
    if (!audioCheck.ok) return jsonError(audioCheck.error, 400);

    if (artworkPath) {
      const artworkCheck = await verifyPrivateObject(url, anon, token, artworkPath, 8 * 1024 * 1024,
        ['image/jpeg','image/png','image/webp']);
      if (!artworkCheck.ok) {
        return jsonError(artworkCheck.error, 400);
      }
    }

    const existingProfiles = await userRest<Array<{ id: string; artist_name: string }>>(
      url, anon, token,
      'artist_profiles?select=id,artist_name&owner_user_id=eq.' + userId + '&limit=1',
    );
    const existingProfile = existingProfiles[0];
    let artistProfileId = existingProfile?.id;
    if (!artistProfileId) {
      const createdProfiles = await userRest<Array<{ id: string }>>(
        url, anon, token, 'artist_profiles',
        {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ owner_user_id: userId, artist_name: artistName }),
        },
      );
      artistProfileId = createdProfiles[0]?.id;
    } else if (existingProfile && existingProfile.artist_name !== artistName) {
      await userRest(url, anon, token, 'artist_profiles?id=eq.' + artistProfileId, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ artist_name: artistName, updated_at: new Date().toISOString() }),
      });
    }
    if (!artistProfileId) throw new Error('Could not create the artist profile.');

    insertAttempted = true;
    await userRest(url, anon, token, 'music_submissions', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        id: submissionId,
        artist_profile_id: artistProfileId,
        title,
        submission_type: submissionType,
        status: 'draft',
        description: description || null,
        genre: genre || null,
        release_date: releaseDate,
        audio_object_path: audioPath,
        artwork_object_path: artworkPath,
        rights_declaration: true,
        ai_assistance_disclosed: aiAssistanceDisclosed,
        contributor_credits: credits,
        sample_disclosure: sampleDisclosure,
      }),
    });

    if (action === 'submit') {
      try {
        const sent = await submitDraft(url, anon, token, artistProfileId, submissionId);
        if (!sent) throw new Error('No draft was transitioned.');
      } catch (error) {
        console.warn('Music submission saved as draft after submit transition failed:', error instanceof Error ? error.message : 'unknown error');
        return NextResponse.json({
          ok: true,
          submissionId,
          status: 'draft',
          message: 'Your music files and draft are saved, but the submission step did not complete. You can submit it again from your artist workspace.',
        }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
      }
    }

    return NextResponse.json({
      ok: true,
      submissionId,
      status: action === 'submit' ? 'submitted' : 'draft',
      message: action === 'submit' ? 'Your music has been submitted for review.' : 'Your draft has been saved privately.',
    }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Music submission save failed:', error instanceof Error ? error.message : 'unknown error');
    // An interrupted database response can arrive after commit. Never discard media on an uncertain write.
    return NextResponse.json({
      preserveUploads: insertAttempted,
      error: insertAttempted ? 'Save could not be confirmed. Refresh your submissions before trying again.' : 'Your submission could not be saved. Please try again.',
    }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}

async function submitDraft(url: string, anon: string, token: string, profileId: string, submissionId: string) {
  const timestamp = new Date().toISOString();
  const changed = await userRest<Array<{ id: string }>>(url, anon, token,
    'music_submissions?id=eq.' + submissionId + '&artist_profile_id=eq.' + profileId +
      '&status=eq.draft&rights_declaration=is.true&select=id', {
      method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ status: 'submitted', submitted_at: timestamp, updated_at: timestamp }),
    });
  return changed?.[0]?.id === submissionId;
}

export async function PATCH(request: NextRequest) {
  const userId = await getAuthenticatedUserId(request);
  if (!userId || !UUID.test(userId)) return jsonError('Sign in before submitting a draft.', 401);
  const { url, anon } = env();
  const token = getAccessToken(request);
  if (!url || !anon || !token) return jsonError('Music account configuration is incomplete.', 503);
  const body = await request.json().catch(() => null);
  const id = body?.submissionId;
  if (typeof id !== 'string' || !UUID.test(id)) return jsonError('Choose a saved draft.', 400);
  try {
    const profiles = await userRest<Array<{id: string}>>(url, anon, token,
      'artist_profiles?select=id&owner_user_id=eq.' + userId + '&limit=1');
    const profileId = profiles[0]?.id;
    if (!profileId) return jsonError('Artist profile unavailable.', 404);
    const drafts = await userRest<Array<{audio_object_path: string}>>(url, anon, token,
      'music_submissions?select=audio_object_path&id=eq.' + id + '&artist_profile_id=eq.' + profileId +
      '&status=eq.draft&rights_declaration=is.true&limit=1');
    const path = drafts[0]?.audio_object_path;
    const prefix = userId + '/' + id + '/audio.';
    if (!path || !path.startsWith(prefix) || !AUDIO_EXTENSIONS.has(path.slice(prefix.length))) {
      return jsonError('No eligible private draft was found.', 404);
    }
    const check = await verifyPrivateObject(url, anon, token, path, 50 * 1024 * 1024,
      ['audio/mpeg','audio/wav','audio/x-wav','audio/mp4','audio/x-m4a','audio/aac','audio/ogg','audio/flac','audio/webm']);
    if (!check.ok) return jsonError(check.error, 400);
    if (!await submitDraft(url, anon, token, profileId, id)) return jsonError('Draft status changed. Refresh the list.', 409);
    return NextResponse.json({ status: 'submitted', submissionId: id }, { headers: { 'Cache-Control': 'no-store' } });
  } catch { return jsonError('Submission could not be confirmed. Refresh the list before trying again.', 503); }
}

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
