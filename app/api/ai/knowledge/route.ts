import {NextRequest,NextResponse} from 'next/server';
import {randomUUID} from 'node:crypto';
import {getVerifiedRedPlanetRoles} from '@/lib/roleAuthorization';
import {hasSupabaseAdminConfig,supabaseAdmin} from '@/lib/supabaseAdmin';
import {privateHeaders,sameOrigin} from '@/lib/workspaceData';
import {BATCH_PREFIX,BATCH_TAG,UUID,PAGE_SIZE,InputError,boundedJson,cleanValue,validatedText,validatedTitle,validatedTags,validSourceUrl,splitKnowledge,sectionTitle,pageOffset,knowledgeSearch} from '@/lib/knowledgeIngestion';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:privateHeaders});
const metadata='id,title,category,tags,source_type,source_name,source_url,rights_basis,status,created_at,updated_at';
async function admin(request:NextRequest) {
  const identity=await getVerifiedRedPlanetRoles(request);
  return identity?.roles.some(r=>r==='administrator'||r==='platform_owner')?identity:null;
}
function batchFilter(tag:string){return 'cs.{'+tag+'}';}

export async function GET(request:NextRequest){
  if(!await admin(request))return json({error:'Administrator access required.'},403);
  if(!hasSupabaseAdminConfig())return json({error:'AI knowledge database is not configured.'},503);
  const search=request.nextUrl.searchParams, id=search.get('id'),batch=search.get('batch');
  const params=new URLSearchParams({select:metadata,order:'updated_at.desc,id.asc',limit:String(PAGE_SIZE+1),offset:String(pageOffset(search.get('page')))});
  if(id||batch){
    if((id&&!UUID.test(id))||(batch&&!BATCH_TAG.test(batch))||(id&&batch))return json({error:'Invalid knowledge item or import.'},400);
    params.set('select',metadata+',body');params.set('offset','0');params.set('limit',id?'1':'120');
    if(id)params.set('id','eq.'+id);
    if(batch)params.set('tags',batchFilter(batch));
  }else {
    const state=search.get('status');if(state&&['draft','published','archived'].includes(state))params.set('status','eq.'+state);
    const q=knowledgeSearch(search.get('q')??'');if(q)params.set('search_vector','websearch(english).'+q);
  }
  try{
    const rows=await supabaseAdmin<Record<string,unknown>[]>('rp_ai_knowledge?'+params.toString(),{signal:AbortSignal.timeout(10000)});
    if(id||batch)return rows.length?json({items:rows}):json({error:'Knowledge item not found.'},404);
    return json({items:rows.slice(0,PAGE_SIZE),hasMore:rows.length>PAGE_SIZE});
  }catch{return json({error:'Could not load the AI knowledge library.'},503);}
}

export async function POST(request:NextRequest){
  if(!sameOrigin(request))return json({error:'Invalid request origin.'},403);
  const identity=await admin(request);if(!identity)return json({error:'Administrator access required.'},403);
  if(!hasSupabaseAdminConfig())return json({error:'AI knowledge database is not configured.'},503);
  try{
    const input=await boundedJson(request);
    const title=validatedTitle(input.title), content=validatedText(input.body), rightsBasis=cleanValue(input.rightsBasis,500);
    if(!rightsBasis||input.rightsConfirmed!==true)throw new InputError('Confirm permission to store and use this material.');
    const sourceUrl=cleanValue(input.sourceUrl,2048);if(!validSourceUrl(sourceUrl))throw new InputError('Use an HTTPS source URL without embedded credentials.');
    const sections=splitKnowledge(content), batch=BATCH_PREFIX+randomUUID();
    const rows=sections.map((body,index)=>({
      title:sectionTitle(title,index+1,sections.length),body,category:cleanValue(input.category,80)||'General',
      tags:[...validatedTags(input.tags),batch],source_type:sourceUrl?'approved_source':'manual',
      source_name:cleanValue(input.sourceName,160)||null,source_url:sourceUrl||null,
      rights_basis:rightsBasis,status:'draft',created_by:identity.userId,updated_at:new Date().toISOString(),
    }));
    // A single PostgREST multi-row insert is transactional. Nothing is published on upload.
    await supabaseAdmin('rp_ai_knowledge',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(rows),signal:AbortSignal.timeout(20000)});
    return json({ok:true,batch,sections:rows.length,status:'draft'},201);
  }catch(error){
    if(error instanceof InputError)return json({error:error.message},400);
    console.error('AI knowledge import failed');
    return json({error:'Could not save the knowledge document. Check database availability before retrying.'},503);
  }
}

export async function PATCH(request:NextRequest){
  if(!sameOrigin(request))return json({error:'Invalid request origin.'},403);
  const identity=await admin(request);if(!identity)return json({error:'Administrator access required.'},403);
  if(!hasSupabaseAdminConfig())return json({error:'AI knowledge database is not configured.'},503);
  try{
    const input=await boundedJson(request),id=cleanValue(input.id,64),batch=cleanValue(input.batch,64),status=input.status;
    if((!id&&!batch)||(id&&batch)||(id&&!UUID.test(id))||(batch&&!BATCH_TAG.test(batch))||!['draft','published','archived'].includes(String(status)))throw new InputError('Provide a valid item or import and status.');
    if(status==='published'&&input.confirmPublic!==true)throw new InputError('Confirm that every section is approved for public retrieval and external AI context.');
    const params=new URLSearchParams({select:'id,status'});
    if(batch)params.set('tags',batchFilter(batch));else params.set('id','eq.'+id);
    const rows=await supabaseAdmin<{id:string;status:string}[]>('rp_ai_knowledge?'+params.toString(),{
      method:'PATCH',headers:{Prefer:'return=representation'},
      body:JSON.stringify({status,updated_at:new Date().toISOString(),reviewed_by:identity.userId}),signal:AbortSignal.timeout(10000),
    });
    return rows.length?json({ok:true,updated:rows.length}):json({error:'Knowledge item not found.'},404);
  }catch(error){if(error instanceof InputError)return json({error:error.message},400);return json({error:'Could not update the knowledge document.'},503);}
}
