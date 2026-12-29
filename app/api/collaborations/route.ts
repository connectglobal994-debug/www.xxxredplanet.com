import {NextRequest,NextResponse} from 'next/server';
import {getVerifiedRedPlanetRoles} from '@/lib/roleAuthorization';
import {getAuthenticatedUserId} from '@/lib/supabaseUser';
import {supabaseAdmin} from '@/lib/supabaseAdmin';
import {boundedJson,InputError} from '@/lib/knowledgeIngestion';
import {privateHeaders,sameOrigin} from '@/lib/workspaceData';
import {collaborationId,CollaborationInputError,readDecision,readProposal,safeSocialUrl,statuses,type Profile,type Proposal} from '@/lib/collaborations';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:privateHeaders});
const reject=(error:string,status=400)=>json({error},status);
const unavailable=()=>reject('Collaborations could not be loaded. Refresh before retrying.',503);
const projection='id,contact_name,organization,email,inquiry_type,subject,message,status,created_at,updated_at,display_name,bio,social_url,list_publicly,marketing_opt_in,source,campaign,listed,reply';
const staffRoles=['administrator','platform_owner','editor','moderator'];
const rpc=<T,>(name:string,params:unknown)=>supabaseAdmin<T>('rpc/'+name,{
  method:'POST',body:JSON.stringify(params),signal:AbortSignal.timeout(10000)
});

export async function GET(req:NextRequest){
  const params=req.nextUrl.searchParams,view=params.get('view')??'directory',page=Number(params.get('page')??0);
  if(!['mine','review','directory'].includes(view)||!Number.isInteger(page)||page<0||page>10000)return reject('Invalid page.');
  try{
    if(view==='directory'){
      const id=params.get('id'),q=(params.get('q')??'').trim();
      if((id!==null&&!collaborationId(id))||q.length>80||q.includes('\0'))return reject('Invalid profile search.');
      const rows=await rpc<Profile[]>('rp_collaboration_directory',{p_id:id,p_search:q,p_offset:page*24});
      // Even an accidentally expanded backend projection cannot expose the private pitch.
      const profiles=rows.slice(0,24).map(({id,display_name,category,bio,social_url})=>({
        id,display_name,category,bio,social_url:social_url&&safeSocialUrl(social_url)?social_url:null
      }));
      return json({profiles,hasMore:rows.length>24});
    }
    const actor=await getVerifiedRedPlanetRoles(req);
    if(!actor)return reject('Sign in to view proposals.',401);
    const staff=actor.roles.some(r=>staffRoles.includes(r)),review=view==='review';
    if(review&&!staff)return reject('Reviewer access required.',403);
    const status=params.get('status');
    const columns=projection+',discussion'+(review?',staff_notes':'');
    const query=new URLSearchParams({select:columns,limit:'25',offset:String(page*24),order:'created_at.desc,id.desc'});
    if(!review)query.set('user_id','eq.'+actor.userId);
    if(status&&status!=='all'){
      if(!statuses.some(s=>s===status))return reject('Invalid status.');
      query.set('status','eq.'+status);
    }
    const rows=await supabaseAdmin<Proposal[]>('collaboration_inquiries?'+query,{signal:AbortSignal.timeout(10000)});
    const proposals=rows.slice(0,24).map(row=>Object.fromEntries(columns.split(',').map(k=>[k,row[k as keyof Proposal]])));
    return json({staff,proposals,hasMore:rows.length>24});
  }catch{return unavailable();}
}

async function change(req:NextRequest,submit:boolean){
  if(!sameOrigin(req))return reject('Open this form on Red Planet.',403);
  try{
    const actor=await getAuthenticatedUserId(req);
    if(!actor)return reject('Sign in before changing a proposal.',401);
    const input=await boundedJson(req,32768);
    const data=submit?readProposal(input):readDecision(input);
    // Actor identity only comes from Supabase. The transaction checks reviewer
    // roles, owner, consent and the version of the row under a lock.
    const state=!submit&&input.action==='answer'
      ?await rpc<string>('rp_collaboration_answer',{p_actor:actor,p_data:data})
      :await rpc<string>('rp_collaboration_change',{p_actor:actor,p_action:submit?'submit':input.action,p_data:data});
    if(state==='ok'||state==='exists')return json({ok:true,id:data.id},submit&&state==='ok'?201:200);
    if(state==='limit')return reject('You can send five proposals per hour and keep up to twenty active. Check your proposals.',429);
    if(state==='forbidden')return reject('Only another authorized reviewer can decide this proposal.',403);
    if(state==='unavailable')return reject('Proposal unavailable.',404);
    if(state==='consent')return reject('Listing requires an accepted proposal and the applicant’s permission.',409);
    if(state==='conflict')return reject('Check for an existing submission or public profile. Each account can list one profile.',409);
    if(state==='stale')return reject('This proposal changed or was withdrawn. Refresh and review it again.',409);
    return unavailable();
  }catch(e){
    if(e instanceof CollaborationInputError||e instanceof InputError)return reject(e.message);
    return unavailable();
  }
}
export const POST=(req:NextRequest)=>change(req,true);
export const PATCH=(req:NextRequest)=>change(req,false);
