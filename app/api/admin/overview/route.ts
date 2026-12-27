import {NextRequest,NextResponse} from 'next/server';
import {getVerifiedRedPlanetRoles} from '@/lib/roleAuthorization';
import {databaseTargetAllowed} from '@/lib/deploymentDatabase.mjs';
import {isPublicSupabaseKey} from '@/lib/publicSupabaseKey';
import {readAdminCounts,parseExactCount} from '@/lib/adminOverview';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store, max-age=0, must-revalidate','Vary':'Cookie, Authorization'};
export async function GET(request:NextRequest){
  const identity=await getVerifiedRedPlanetRoles(request);
  if(!identity?.roles.some(r=>r==='administrator'||r==='platform_owner'))return NextResponse.json({error:'Administrator access required.'},{status:403,headers});
  const url=process.env.SUPABASE_URL?.replace(/\/$/,'');
  const key=process.env.SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_ANON_KEY;
  const token=request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]||request.cookies.get('rp_access_token')?.value;
  if(!url||!key||!isPublicSupabaseKey(key)||!token||!databaseTargetAllowed(process.env,new URL(request.url).hostname))return NextResponse.json({error:'Administrator data unavailable.'},{status:503,headers});
  // No individual rows or service-role credential: the caller's JWT and RLS
  // authorize aggregate counts. No arbitrary table/filter from the request.
  const counts=await readAdminCounts(async path=>{
    const r=await fetch(url+'/rest/v1/'+path,{method:'HEAD',headers:{apikey:key,Authorization:'Bearer '+token,Prefer:'count=exact',Range:'0-0'},cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!r.ok&&r.status!==416)return null;
    return parseExactCount(r.headers.get('content-range'));
  });
  return NextResponse.json({counts,checkedAt:new Date().toISOString()},{headers});
}
