export const creditRoles=['Featured artist','Producer','Songwriter','Composer','Vocalist','Musician','Recording engineer','Mixing engineer','Mastering engineer'] as const;
export type CreditRole=typeof creditRoles[number];
export type CreditDecision='accept'|'decline'|'revoke'|'withdraw';
export type CreditChange=
  | {action:'request';order:string;track:string;profile:string;role:CreditRole}
  | {action:CreditDecision;credit:string};
export type PublicMusicCredit={trackId:string;profileId:string;name:string;role:CreditRole;title:string;artist:string};
export type PrivateMusicCredit={
  id:string;name:string;artist:string;title:string;role:CreditRole;
  status:'pending'|'accepted'|'declined'|'withdrawn'|'revoked';
};
export type CreditPage={
  tracks:{id:string;title:string;album:string}[];
  credits:PrivateMusicCredit[];
  hasMore:boolean;
};

export function creditId(v:unknown):v is string{
  return typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
}

// Only the server can resolve the requester, artist name and recipient account.
export function creditChange(input:unknown):CreditChange|null{
  if(!input||typeof input!=='object'||Array.isArray(input))return null;
  const {action,credit,order,track,profile,role}=input as Record<string,unknown>;
  if(action==='request'&&Object.keys(input).length===5&&creditId(order)&&creditId(track)&&creditId(profile)&&
    creditRoles.some(r=>r===role)){
    return {action,order,track,profile,role:role as CreditRole};
  }
  if(Object.keys(input).length===2&&creditId(credit)&&
    (action==='accept'||action==='decline'||action==='revoke'||action==='withdraw'))return {action,credit};
  return null;
}

export function creditSelection(params:URLSearchParams){
  const tracks=params.get('tracks'),profile=params.get('profile');
  if(params.size!==2)return null;
  if(profile&&creditId(profile))return {p_tracks:null,p_profile:profile};
  if(!tracks||tracks.length>3700)return null;
  const ids=tracks.split(',');
  if(ids.length>100||!ids.every(creditId))return null;
  return {p_tracks:[...new Set(ids)],p_profile:null};
}
