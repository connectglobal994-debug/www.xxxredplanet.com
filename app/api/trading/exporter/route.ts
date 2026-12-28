import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { NextRequest } from 'next/server';
import { getAuthenticatedUserId } from '@/lib/supabaseUser';
import { privateResponse } from '@/lib/tradingObserver';

export const runtime='nodejs';
export const dynamic='force-dynamic';

export async function GET(request:NextRequest){
  if (!await getAuthenticatedUserId(request)) return privateResponse({error:'Sign in to download the exporter.'},401);
  try {
    const script=await readFile(join(process.cwd(),'integrations/red_planet_bot/mission_export.py'),'utf8');
    return new Response(script,{headers:{'Content-Type':'text/plain; charset=utf-8',
      'Content-Disposition':'attachment; filename="mission_export.py"','X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'}});
  } catch {return privateResponse({error:'Exporter download unavailable.'},503);}
}
