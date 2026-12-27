import {NextRequest} from 'next/server';
import {creatorAccess,privateReply,sameOrigin} from '@/lib/privateCreatorAccess';
import {normalizeContactPhone} from '@/lib/creatorProjects';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const table='/rest/v1/rp_private_contact_details';
export async function GET(request:NextRequest){
  const access=await creatorAccess(request);
  if(!access)return privateReply({error:'Sign in to manage your private contact details.'},401);
  try{
    const response=await access.call(table+'?select=phone_number&user_id=eq.'+access.owner+'&limit=1');
    if(!response.ok)throw Error();
    const rows=await response.json();
    return privateReply({phone:rows[0]?.phone_number??''});
  }catch{return privateReply({error:'Private contact storage is not ready. Please try later.'},503);}
}
export async function PUT(request:NextRequest){
  if(!sameOrigin(request))return privateReply({error:'Cross-origin request denied.'},403);
  const access=await creatorAccess(request);
  if(!access)return privateReply({error:'Sign in to manage your private contact details.'},401);
  const body=await request.json().catch(()=>null);
  const phone=normalizeContactPhone(body?.phone);
  if(!phone)return privateReply({error:'Enter a phone number in international format, starting with + and your calling code.'},400);
  try{
    const result=await access.call(table+'?on_conflict=user_id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({user_id:access.owner,phone_number:phone,updated_at:new Date().toISOString()})});
    if(!result.ok)throw Error();
    return privateReply({phone});
  }catch{return privateReply({error:'Your phone could not be saved.'},503);}
}
export async function DELETE(request:NextRequest){
  if(!sameOrigin(request))return privateReply({error:'Cross-origin request denied.'},403);
  const access=await creatorAccess(request);
  if(!access)return privateReply({error:'Sign in to manage your private contact details.'},401);
  try{
    const result=await access.call(table+'?user_id=eq.'+access.owner,{method:'DELETE'});
    return result.ok?privateReply({phone:''}):privateReply({error:'Phone could not be removed.'},503);
  }catch{return privateReply({error:'Phone could not be removed.'},503);}
}
