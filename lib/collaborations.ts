export const kinds=['artist','producer','label','brand','organization','technology','media','creator','other'] as const;
export const statuses=['new','reviewing','awaiting_reply','in_discussion','accepted','declined','closed','withdrawn'] as const;
export type Profile={id:string;display_name:string;category:string;bio:string;social_url:string|null;slug?:string};
export type Proposal={
 id:string;contact_name:string;organization:string|null;email:string;inquiry_type:string;subject:string;message:string;
 status:string;created_at:string;updated_at:string;display_name:string|null;bio:string|null;social_url:string|null;
 list_publicly:boolean;marketing_opt_in:boolean;source:string|null;campaign:string|null;listed:boolean;
 staff_notes?:string|null;reply:string|null;
 discussion?:{question:string;answer:string;answered_at:string}[];
};
export const collaborationId=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
export class CollaborationInputError extends Error {}

export function safeSocialUrl(value:string){
  if(typeof value!=='string'||value.length>320||!/^https:\/\//i.test(value)||/[\s\\%?#]/.test(value))return false;
  try{
    const u=new URL(value);
    if(u.protocol!=='https:'||u.port||u.username||u.password)return false;
    const site=u.hostname.replace(/^www\./,''),path=u.pathname;
    if(site==='open.spotify.com')return /^\/artist\/[a-zA-Z0-9]{22}\/?$/.test(path);
    if(site==='linkedin.com')return /^\/(in|company)\/[a-zA-Z0-9_-]{1,100}\/?$/.test(path);
    if(site==='youtube.com')return /^\/(?:@|channel\/|c\/|user\/)[\w.-]{1,100}\/?$/.test(path);
    if(site==='tiktok.com')return /^\/@[\w.-]{1,64}\/?$/.test(path);
    return ['instagram.com','facebook.com','x.com','soundcloud.com'].includes(site)&&
      /^\/[\w.-]{1,90}\/?$/.test(path)&&!/^\/(?:share|intent|redirect|login|sharer.php|l.php|accounts|explore|messages|settings)\/?$/i.test(path);
  }catch{return false;}
}

type Fields=Record<string,unknown>;
function checkKeys(input:Fields,allowed:string[]){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!allowed.includes(k)))
    throw new CollaborationInputError('Unexpected proposal fields. Refresh this page and try again.');
  if(!collaborationId(input.id))throw new CollaborationInputError('Invalid proposal identifier.');
}
function field(value:unknown,label:string,max:number,min=0){
  if(value==null&&!min)return '';
  const v=typeof value==='string'?value.trim():null;
  if(v===null||v.length>max||Array.from(v).length<min||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v))
    throw new CollaborationInputError('Check '+label+' ('+min+'–'+max+' characters).');
  return v;
}
function tag(value:unknown){
  return typeof value==='string'&&/^[a-z0-9_-]{1,60}$/i.test(value)?value:null;
}
export function readProposal(x:Fields){
  checkKeys(x,['id','contact_name','email','organization','subject','message','inquiry_type','list_publicly','marketing_opt_in','display_name','bio','social_url','source','campaign']);
  const email=field(x.email,'email',254,5);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new CollaborationInputError('Enter a valid contact email.');
  if(!kinds.some(k=>k===x.inquiry_type))throw new CollaborationInputError('Choose a proposal type.');
  if(typeof x.list_publicly!=='boolean'||typeof x.marketing_opt_in!=='boolean')throw new CollaborationInputError('Choose your visibility and marketing preferences.');
  const display=x.list_publicly?field(x.display_name,'display name',80,2):null;
  const bio=x.list_publicly?field(x.bio,'public bio',600,15):null;
  if(display&&bio&&/\S+@\S+\.\S+|https?:\/\//i.test(display+' '+bio))throw new CollaborationInputError('Keep email and website links out of the public name and bio. Use the social profile field.');
  const link=field(x.social_url,'social profile',320);
  if(link&&!safeSocialUrl(link))throw new CollaborationInputError('Use a direct HTTPS profile link without tracking parameters.');
  return {id:x.id,contact_name:field(x.contact_name,'contact name',120,2),email,
    organization:field(x.organization,'organization',160)||null,inquiry_type:x.inquiry_type,
    subject:field(x.subject,'subject',160,3),message:field(x.message,'proposal',5000,20),
    list_publicly:x.list_publicly,marketing_opt_in:x.marketing_opt_in,display_name:display,bio,social_url:link||null,
    source:tag(x.source),campaign:tag(x.campaign)};
}
export function readDecision(x:Fields){
  const review=x?.action==='review';
  checkKeys(x,['action','id','updated_at',...(review?['status','staff_notes','reply','listed']:x?.action==='answer'?['answer']:[])]);
  if(typeof x.updated_at!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(x.updated_at)||
    !Number.isFinite(Date.parse(x.updated_at)))throw new CollaborationInputError('Refresh this proposal before updating it.');
  const ref={id:x.id,updated_at:x.updated_at};
  if(x.action==='answer')return {...ref,answer:field(x.answer,'your reply',1200,1)};
  if(!review){
    if(x.action!=='withdraw'&&x.action!=='unlist'&&x.action!=='revoke_marketing')throw new CollaborationInputError('Choose a valid action.');
    return {...ref,action:x.action};
  }
  if(!statuses.some(k=>k===x.status)||x.status==='withdrawn'||typeof x.listed!=='boolean'||(x.listed&&x.status!=='accepted'))
    throw new CollaborationInputError('Only accepted proposals can be listed.');
  const reply=field(x.reply,'reply',1200)||null;
  if(x.status==='awaiting_reply'&&!reply)throw new CollaborationInputError('Include a question for the applicant.');
  return {...ref,action:'review',status:x.status,listed:x.listed,staff_notes:field(x.staff_notes,'private notes',2000)||null,reply};
}
