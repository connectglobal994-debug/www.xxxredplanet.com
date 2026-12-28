import {NextRequest, NextResponse} from 'next/server';
import {getVerifiedRedPlanetRoles} from '@/lib/roleAuthorization';
import {getAuthenticatedUserId} from '@/lib/supabaseUser';
import {supabaseAdmin,hasSupabaseAdminConfig} from '@/lib/supabaseAdmin';
import {privateHeaders,sameOrigin} from '@/lib/workspaceData';
import {boundedJson, InputError, UUID} from '@/lib/knowledgeIngestion';
import {labSubmission,labDecision,LabInputError,labTasks,maxAttempts,type LabEntry} from '@/lib/aiLab';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const table='rp_ai_lab_entries';
const fields='id,task_key,attempt,accuracy,relevance,care,critique,correction,share_allowed,status,rating,feedback,created_at';
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:privateHeaders});
const conflict=()=>reply({error:'This assignment changed or is unavailable. Refresh your queue.'},409);
const unavailable=()=>reply({error:'The evaluation service is unavailable. Refresh to check your work before retrying.'},503);
const forbidden=()=>reply({error:'Administrator access required.'},403);
const originError=()=>reply({error:'Invalid request origin.'},403);
const signIn=()=>reply({error:'Sign in to open your assignments.'},401);

async function reviewer(request:NextRequest) {
  const identity=await getVerifiedRedPlanetRoles(request);
  return identity?.roles.some(r=>r==='administrator'||r==='platform_owner') ? identity.userId : null;
}

export async function GET(request:NextRequest) {
  const queue=request.nextUrl.searchParams.get('review')==='1';
  const user=queue?await reviewer(request):await getAuthenticatedUserId(request);
  if (!user||!UUID.test(user)) return queue?forbidden():signIn();
  if (!hasSupabaseAdminConfig()) return unavailable();
  const params=new URLSearchParams({
    select:fields, author_id:(queue?'neq.':'eq.')+user,
    order:queue?'created_at.asc,id.asc':'attempt.desc,created_at.desc',
    task_key:'in.('+labTasks.map(t=>t.key).join(',')+')',
    limit:queue?'10':String(labTasks.length*maxAttempts),
  });
  if (queue) params.set('status','eq.pending');
  try {
    const items=await supabaseAdmin<LabEntry[]>(table+'?'+params,{signal:AbortSignal.timeout(8000)});
    return reply({items});
  } catch {return unavailable();}
}

function failure(error:unknown) {
  if (error instanceof InputError || error instanceof LabInputError) return reply({error:error.message},400);
  if (error instanceof Error && error.message.startsWith('Supabase request failed (409)')) return conflict();
  return unavailable();
}

export async function POST(request:NextRequest) {
  if (!sameOrigin(request)) return originError();
  const user=await getAuthenticatedUserId(request);
  if (!user||!UUID.test(user)) return signIn();
  if (!hasSupabaseAdminConfig()) return unavailable();
  try {
    const row=labSubmission(await boundedJson(request,16_384));
    if (row.attempt>1) {
      const previous=new URLSearchParams({select:'id',author_id:'eq.'+user,task_key:'eq.'+row.task_key,
        attempt:'eq.'+(row.attempt-1),status:'eq.revise',limit:'1'});
      const eligible=await supabaseAdmin<{id:string}[]>(table+'?'+previous,{signal:AbortSignal.timeout(8000)});
      if (!eligible.length) return conflict();
    }
    await supabaseAdmin(table,{method:'POST',headers:{Prefer:'return=minimal'},signal:AbortSignal.timeout(8000),
      body:JSON.stringify({...row,author_id:user})});
    return reply({status:'pending'},201);
  } catch(error) {return failure(error);}
}

export async function PATCH(request:NextRequest) {
  if (!sameOrigin(request)) return originError();
  const user=await reviewer(request);
  if (!user) return forbidden();
  if (!hasSupabaseAdminConfig()) return unavailable();
  try {
    const {id,...decision}=labDecision(await boundedJson(request,8192));
    const params=new URLSearchParams({id:'eq.'+id,status:'eq.pending',author_id:'neq.'+user,select:'id'});
    if (decision.make_draft) params.set('share_allowed','eq.true');
    // The trigger uses the original immutable correction. Draft creation and the review commit together.
    const rows=await supabaseAdmin<{id:string}[]>(table+'?'+params,{method:'PATCH',signal:AbortSignal.timeout(8000),
      headers:{Prefer:'return=representation'},body:JSON.stringify({...decision,reviewer_id:user})});
    return rows.length ? reply({status:decision.status,draft:decision.make_draft}) : conflict();
  } catch(error) {return failure(error);}
}
