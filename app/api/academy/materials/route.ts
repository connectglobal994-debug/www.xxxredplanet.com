import {NextRequest,NextResponse} from 'next/server';
import {getVerifiedRedPlanetRoles} from '@/lib/roleAuthorization';
import {hasSupabaseAdminConfig,supabaseAdmin} from '@/lib/supabaseAdmin';
import {privateHeaders,sameOrigin} from '@/lib/workspaceData';
import {COURSES} from '@/lib/academyCurriculum';
import {ACADEMY_LIMIT,PAGE_SIZE,UUID,InputError,boundedJson,validatedTitle,validatedText,cleanValue,pageOffset} from '@/lib/knowledgeIngestion';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:privateHeaders});
async function admin(request:NextRequest){
  const identity=await getVerifiedRedPlanetRoles(request);
  return identity?.roles.some(r=>r==='administrator'||r==='platform_owner')?identity:null;
}
export async function GET(request:NextRequest){
  if(!await admin(request))return json({error:'Administrator access required.'},403);
  if(!hasSupabaseAdminConfig())return json({error:'Academy storage unavailable.'},503);
  const id=request.nextUrl.searchParams.get('id');
  if(id&&!UUID.test(id))return json({error:'Invalid resource ID.'},400);
  const params=new URLSearchParams({select:'id,title,course_code,published,visibility,created_at'+(id?',body':''),order:'created_at.desc,id.asc',offset:id?'0':String(pageOffset(request.nextUrl.searchParams.get('page'))),limit:id?'1':String(PAGE_SIZE+1)});
  if(id)params.set('id','eq.'+id);
  try{
    const rows=await supabaseAdmin<Record<string,unknown>[]>('rp_training_materials?'+params.toString(),{signal:AbortSignal.timeout(10000)});
    return id&&!rows.length?json({error:'Resource not found.'},404):json({items:rows.slice(0,PAGE_SIZE),hasMore:rows.length>PAGE_SIZE});
  }catch{return json({error:'Could not load Academy resources.'},503);}
}
export async function POST(request:NextRequest){
  if(!sameOrigin(request))return json({error:'Invalid request origin.'},403);
  const identity=await admin(request);if(!identity)return json({error:'Administrator access required.'},403);
  if(!hasSupabaseAdminConfig())return json({error:'Academy storage unavailable.'},503);
  try{
    const input=await boundedJson(request),title=validatedTitle(input.title),body=validatedText(input.body,ACADEMY_LIMIT),course=cleanValue(input.courseCode,80);
    if(!COURSES.some(c=>c.code===course))throw new InputError('Choose an existing Academy course.');
    if(input.rightsConfirmed!==true)throw new InputError('Confirm permission to use this resource.');
    await supabaseAdmin('rp_training_materials',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({title,body,course_code:course,visibility:'team',published:false,created_by:identity.userId}),signal:AbortSignal.timeout(10000)});
    return json({ok:true,status:'draft'},201);
  }catch(error){if(error instanceof InputError)return json({error:error.message},400);return json({error:'Could not save the learning resource.'},503);}
}
export async function PATCH(request:NextRequest){
  if(!sameOrigin(request))return json({error:'Invalid request origin.'},403);
  if(!await admin(request))return json({error:'Administrator access required.'},403);
  if(!hasSupabaseAdminConfig())return json({error:'Academy storage unavailable.'},503);
  try{
    const input=await boundedJson(request),id=cleanValue(input.id,64);
    if(!UUID.test(id)||typeof input.published!=='boolean')throw new InputError('Invalid resource or status.');
    if(input.published&&input.confirmAudience!==true)throw new InputError('Confirm the resource is approved for signed-in learners.');
    // Never widen the visibility of old manager/admin-only material.
    const rows=await supabaseAdmin<{id:string}[]>('rp_training_materials?id=eq.'+id+'&visibility=eq.team&select=id',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({published:input.published}),signal:AbortSignal.timeout(10000)});
    return rows.length?json({ok:true}):json({error:'Member-visible resource not found; restricted material cannot be published here.'},404);
  }catch(error){if(error instanceof InputError)return json({error:error.message},400);return json({error:'Could not update the learning resource.'},503);}
}
