import {NextRequest} from 'next/server';
import {creatorAccess,privateReply,sameOrigin} from '@/lib/privateCreatorAccess';
import {CREATOR_UUID,masterList,masterPath,matchesMaster,projectInput,type CreatorProject} from '@/lib/creatorProjects';
import {musicDeliveryUrl,PRIVATE_MUSIC,storagePath} from '@/lib/musicStorage';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const table='/rest/v1/rp_creator_projects';
const fields='id,title,artist_name,release_type,service_interest,track_manifest,created_at';
type Access=NonNullable<Awaited<ReturnType<typeof creatorAccess>>>;
async function ownProject(access:Access,id:unknown):Promise<CreatorProject|null>{
  if(typeof id!=='string'||!CREATOR_UUID.test(id))return null;
  const response=await access.call(table+'?select='+fields+'&id=eq.'+id+'&owner_user_id=eq.'+access.owner+'&limit=1');
  if(!response.ok)throw Error('Project lookup failed');
  const rows=await response.json() as CreatorProject[];
  const row=rows[0];const tracks=masterList(row?.track_manifest);
  return row&&tracks?{...row,track_manifest:tracks}:null;
}
async function inspect(access:Access,path:string,master:CreatorProject['track_manifest'][number]){
  const encoded=storagePath(path);if(!encoded)throw Error('Invalid object path');
  const response=await access.call('/storage/v1/object/info/'+PRIVATE_MUSIC+'/'+encoded);
  if(response.status===404)return 'missing' as const;
  if(!response.ok){
    // Older Storage responses can wrap a 404 in HTTP 400.
    const detail=await response.json().catch(()=>null);
    if(response.status===400&&String(detail?.statusCode??'')==='404')return 'missing' as const;
    throw Error('Storage inspection failed');
  }
  return matchesMaster(await response.json(),master)?'ready' as const:'mismatch' as const;
}
export async function GET(request:NextRequest){
  const access=await creatorAccess(request);
  if(!access)return privateReply({error:'Sign in to open your private creator projects.'},401);
  try{
    const response=await access.call(table+'?select='+fields+'&owner_user_id=eq.'+access.owner+'&order=created_at.desc&limit=50');
    if(!response.ok)throw Error();
    const rows=await response.json() as CreatorProject[];
    return privateReply({projects:rows.filter(row=>masterList(row.track_manifest))});
  }catch{return privateReply({error:'Creator project storage is not ready.'},503);}
}
export async function POST(request:NextRequest){
  if(!sameOrigin(request))return privateReply({error:'Cross-origin request denied.'},403);
  const access=await creatorAccess(request);
  if(!access)return privateReply({error:'Sign in to create a project.'},401);
  const project=projectInput(await request.json().catch(()=>null));
  if(!project)return privateReply({error:'Provide release details, authorized masters in order, and valid file details. Albums and EPs require at least two tracks.'},400);
  try{
    const response=await access.call(table+'?select='+fields,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({...project,owner_user_id:access.owner})});
    if(!response.ok){
      if(response.status===409){
        // An existing ID is never overwritten; a retry can resume by loading the list.
        return privateReply({error:'This project ID already exists. Refresh your projects to resume.'},409);
      }
      throw Error();
    }
    const rows=await response.json() as CreatorProject[];
    if(!rows[0])throw Error();
    return privateReply({project:rows[0]},201);
  }catch{return privateReply({error:'Could not confirm project creation. Refresh your projects before retrying.'},503);}
}
export async function PUT(request:NextRequest){
  if(!sameOrigin(request))return privateReply({error:'Cross-origin request denied.'},403);
  const access=await creatorAccess(request);
  if(!access)return privateReply({error:'Sign in to upload project files.'},401);
  const body=await request.json().catch(()=>null);
  const position=body?.position;
  if(typeof position!=='number'||!Number.isInteger(position)||position<0)return privateReply({error:'Invalid track position.'},400);
  try{
    const project=await ownProject(access,body?.projectId);
    const master=project?.track_manifest[position];
    if(!project||!master)return privateReply({error:'Project track not found.'},404);
    const path=masterPath(access.owner,project.id,position,master);
    if(!path)return privateReply({error:'Invalid project track.'},400);
    const current=await inspect(access,path,master);
    if(current==='ready')return privateReply({uploaded:true});
    if(current==='mismatch')return privateReply({error:'The stored file does not match your manifest. Contact support; existing masters will not be overwritten.'},409);
    const response=await access.call('/storage/v1/object/upload/sign/'+PRIVATE_MUSIC+'/'+storagePath(path),{method:'POST',body:'{}'});
    const result=await response.json().catch(()=>null);
    const uploadUrl=response.ok?musicDeliveryUrl(access.url,path,'upload',result?.url,result?.token):null;
    return uploadUrl?privateReply({uploaded:false,uploadUrl}):privateReply({error:'Secure upload link unavailable.'},502);
  }catch{return privateReply({error:'Could not prepare private storage. Retry the same project.'},503);}
}
export async function PATCH(request:NextRequest){
  if(!sameOrigin(request))return privateReply({error:'Cross-origin request denied.'},403);
  const access=await creatorAccess(request);
  if(!access)return privateReply({error:'Sign in to check uploaded masters.'},401);
  const body=await request.json().catch(()=>null);
  try{
    const project=await ownProject(access,body?.projectId);
    if(!project)return privateReply({error:'Project not found.'},404);
    const missing:number[]=[];
    for(let start=0;start<project.track_manifest.length;start+=4){
      const batch=project.track_manifest.slice(start,start+4);
      const results=await Promise.all(batch.map(async(master,offset)=>{
        const index=start+offset,path=masterPath(access.owner,project.id,index,master);
        return path&&await inspect(access,path,master)==='ready'?null:index+1;
      }));
      missing.push(...results.filter((item):item is number=>item!==null));
    }
    return privateReply({ready:missing.length===0,missing,projectId:project.id});
  }catch{return privateReply({error:'Could not verify all stored files. Try again; your draft is preserved.'},503);}
}
