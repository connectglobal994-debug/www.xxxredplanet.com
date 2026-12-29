'use client';

import Link from 'next/link';
import {useEffect,useState} from 'react';
import {PACKS,packs,type Pack} from '@/lib/studioOrder';

export type StudioReceipt={id:string;titles:string[];songs:number;pack:Pack;cents:number;status:string;advance:boolean;used:boolean;created_at:string};
export type StudioLibrary={artist:string|null;orders:StudioReceipt[];checkout:boolean};
export function availableCredit(lib:StudioLibrary,pack:Pack){
  return lib.orders.find(o=>o.pack===pack&&o.advance&&!o.used&&o.status==='test_paid');
}
export async function studioBilling(action:{advance:Pack}|{id:string}|{verify:string}|{redeem:string}){
  const res=await fetch('/api/billing/stripe/studio',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(action),cache:'no-store',signal:AbortSignal.timeout(45000)});
  const result=await res.json().catch(()=>null);
  if(!res.ok||!result)throw Error(result?.error||'Check your order history before retrying.');
  if('advance' in action||'id' in action){
    const target=new URL(result.url);
    if(result.testMode!==true||target.origin!=='https://checkout.stripe.com'||target.username||target.password||
      !/^\/c\/pay\/cs_test_[A-Za-z0-9_]+$/.test(target.pathname))throw Error('Could not confirm the test checkout page.');
    location.assign(target.href);
    return 'Opening Stripe test checkout…';
  }
  if('redeem' in action){
    if(!result.submitted||!result.usedCredit)throw Error('Check your remaining credits.');
    return 'Credit used. Your release is in editorial review.';
  }
  if(result.state==='test_paid')return result.advance?'Payment verified. Your credit is on this account.':'Payment verified. Your release is in editorial review.';
  if(result.state==='checkout')return 'Checkout is still open. Resume it in Studio orders.';
  if(result.state==='pending')return 'Stripe is processing the payment. Check again in a moment.';
  return 'Check the updated payment status in Studio orders.';
}

export default function StudioBilling(){
  const [lib,setLib]=useState<StudioLibrary|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    const abort=new AbortController();
    fetch('/api/music/orders',{signal:abort.signal,cache:'no-store'}).then(async r=>{
      if(!r.ok)throw Error();
      const data=await r.json();
      if(!abort.signal.aborted)setLib(data);
    }).catch(()=>{if(!abort.signal.aborted)setError('Studio orders are unavailable on this site.');});
    return()=>abort.abort();
  },[]);
  async function buy(pack:Pack){
    setBusy(true);setError('');
    try{await studioBilling({advance:pack});}catch(e){setError(e instanceof Error?e.message:'Checkout unavailable.');}
    finally{setBusy(false);}
  }
  return <section className="space-y-3 rounded-xl border border-white/15 bg-black/25 p-4 text-sm" id="studio-billing">
    <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">Music submissions</h2>
      <Link className="text-neonCyan underline" href="/music/submit">Open Studio</Link></div>
    {!lib&&!error&&<p>Checking orders…</p>}
    {lib&&<>
      <p className="text-xs text-neutral-300">Prepay for one package or pay when you submit. A credit stays on this account until you use it for a matching release. Test mode only.</p>
      {!lib.checkout&&<p className="text-xs text-amber-200">Checkout is unavailable for this account. You can save private drafts.</p>}
      {packs.map(pack=>{
        const current=lib.orders.find(o=>o.advance&&!o.used&&o.pack===pack&&['draft','checkout','pending','test_paid'].includes(o.status));
        return <div key={pack} className="flex items-center justify-between gap-2 border-t border-white/10 pt-2">
          <span>{PACKS[pack].label} · ${PACKS[pack].cents/100}</span>
          {current?.status==='test_paid'?<Link className="text-emerald-300 underline" href={'/music/submit#'+pack}>Use credit</Link>:
            current?.status==='pending'?<Link href="/music/submit">Processing</Link>:
            <button type="button" disabled={!lib.checkout||busy} onClick={()=>void buy(pack)} className="rounded-lg border border-white/20 px-3 py-1.5 text-xs disabled:opacity-50">{current?'Resume checkout':'Prepay'}</button>}
        </div>;
      })}
      {lib.orders.length>0&&<details><summary className="cursor-pointer">Recent orders</summary>
        {lib.orders.slice().sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,8).map(o=>
          <p key={o.id} className="mt-2 break-words text-xs text-neutral-300">{o.created_at.slice(0,10)} · {o.advance?PACKS[o.pack].label+' credit':o.titles.join(' / ')} · ${o.cents/100} · {o.status==='test_paid'?o.advance?o.used?'Used':'Available':'Verified':o.status.replaceAll('_',' ')}</p>)}
      </details>}
    </>}
    {error&&<p role="alert" className="text-xs text-rose-300">{error}</p>}
  </section>;
}
