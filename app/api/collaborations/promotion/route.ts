import {NextRequest,NextResponse} from 'next/server';
import {getVerifiedRedPlanetRoles} from '@/lib/roleAuthorization';
import {supabaseAdmin} from '@/lib/supabaseAdmin';
import {privateHeaders,sameOrigin} from '@/lib/workspaceData';
import {boundedJson,InputError,PAGE_SIZE,pageOffset} from '@/lib/knowledgeIngestion';
import {collaborationId} from '@/lib/collaborations';

export const runtime='nodejs';
export const dynamic='force-dynamic';

const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:privateHeaders});
const denied=()=>json({error:'Marketing staff access required.'},403);
const timeout=()=>AbortSignal.timeout(10000);
async function staff(request:NextRequest){
  const identity=await getVerifiedRedPlanetRoles(request);
  return identity?.roles.some(role=>['social_manager','marketing_manager','administrator','platform_owner'].includes(role))
    ?identity.userId:null;
}
type Candidate={
  id:string;display_name:string;inquiry_type:string;
  drafts:{id:string;caption:string;revision:number}[];
};

export async function GET(request:NextRequest){
  if(!await staff(request))return denied();
  const params=new URLSearchParams({
    select:'id,display_name,inquiry_type,drafts:rp_collaboration_promotions(id,caption,revision)',
    status:'eq.accepted',listed:'eq.true',list_publicly:'eq.true',marketing_opt_in:'eq.true',
    'drafts.state':'eq.draft',order:'display_name.asc,id.asc',limit:String(PAGE_SIZE+1),
    offset:String(pageOffset(request.nextUrl.searchParams.get('page'))),
  });
  try{
    const rows=await supabaseAdmin<Candidate[]>('collaboration_inquiries?'+params,{signal:timeout()});
    const profiles=rows.slice(0,PAGE_SIZE).map(({id,display_name,inquiry_type,drafts})=>({
      id,display_name,inquiry_type,draft:drafts[0]??null,
    }));
    return json({profiles,hasMore:rows.length>PAGE_SIZE});
  }catch{return json({error:'Campaign drafts could not be loaded.'},503);}
}

function campaign(input:Record<string,unknown>){
  const {id,inquiryId,action,revision,channelId,caption}=input;
  const keys=['id','inquiryId','action','revision'];
  if(action==='queue')keys.push('channelId');
  if(action==='save')keys.push('caption');
  if((action!=='save'&&action!=='queue'&&action!=='discard')||Object.keys(input).some(k=>!keys.includes(k))
    ||!collaborationId(id)||!collaborationId(inquiryId)||typeof revision!=='number'||!Number.isSafeInteger(revision)
    ||revision<(action==='save'?0:1)||revision>2147483646)
    throw new InputError('Refresh and choose a valid draft.');
  if(action==='save'&&(typeof caption!=='string'||!caption.trim()||caption.length>5000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(caption)))
    throw new InputError('Use 1 to 5,000 characters in the caption.');
  if(action==='queue'&&!collaborationId(channelId))throw new InputError('Select a destination account.');
  return {p_id:id,p_action:action,p_inquiry:inquiryId,p_revision:revision,
    p_caption:typeof caption==='string'?caption.trim():null,p_channel:channelId??null};
}

export async function POST(request:NextRequest){
  if(!sameOrigin(request))return json({error:'Invalid request origin.'},403);
  const actor=await staff(request);
  if(!actor)return denied();
  try{
    const data=campaign(await boundedJson(request,32768));
    const result=await supabaseAdmin<{state:string;revision:number;id:string}|null>('rpc/rp_collaboration_campaign',{
      method:'POST',signal:timeout(),body:JSON.stringify({...data,p_actor:actor}),
    });
    if(!result)return json({error:'Refresh the planner. Check the draft, permissions and destination before retrying.'},409);
    return json({id:result.id,state:result.state,revision:result.revision});
  }catch(error){
    if(error instanceof InputError)return json({error:error.message},400);
    return json({error:'Could not confirm this action. Refresh the planner before retrying.'},503);
  }
}
