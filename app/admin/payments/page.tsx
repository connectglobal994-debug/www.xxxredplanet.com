'use client';

import Link from 'next/link';
import {useCallback,useEffect,useState} from 'react';

const checks = {
  recommended:'Recommended · $20 per month', pro:'Pro · $42 per month',
  feedback:'Optional written feedback · $10 once', storage:'Test payment records',
  tax:'Stripe Tax settings active'
};
type Status = {preview:boolean; configured:boolean; checks:Record<keyof typeof checks,boolean>|null};

export default function PaymentsAdmin() {
  const [data,setData]=useState<Status|null>(null);
  const [message,setMessage]=useState('Checking access…');
  const refresh=useCallback(async(signal?:AbortSignal)=>{
    setData(null);
    setMessage('Checking access…');
    try {
      await fetch('/api/account/session',{cache:'no-store',signal});
      const res=await fetch('/api/admin/payments/status',{cache:'no-store',signal});
      if(!res.ok){
        setMessage(res.status===401?'Sign in to view payment settings.':res.status===403?'Administrator access required.':'Could not check payments. Try again.');
        return;
      }
      const result=await res.json();
      if(!signal?.aborted){setData(result);setMessage('');}
    } catch {if(!signal?.aborted)setMessage('Could not reach the payment service. Try again.');}
  },[]);
  useEffect(()=>{const controller=new AbortController();void refresh(controller.signal);return ()=>controller.abort();},[refresh]);

  return <main className="mx-auto max-w-4xl px-5 py-14 text-white">
    <Link className="text-sm text-neonCyan" href="/admin">← Admin center</Link>
    <div className="my-7 flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-4xl font-bold">Payments</h1>
      <button onClick={()=>void refresh()} className="rounded-full border border-white/25 px-5 py-2 hover:bg-white/10">Refresh checks</button>
    </div>
    <div aria-live="polite">{message && <p>{message}</p>}</div>
    {!data && <Link href="/account?admin=1" className="mt-4 inline-block text-neonCyan underline">Admin sign-in</Link>}
    {data && <div className="space-y-6">
      <section className="rounded-2xl border border-amber-300/25 bg-amber-300/5 p-6">
        <h2 className="text-xl font-bold text-amber-200">Live payments are off</h2>
        <p className="mt-2 text-sm leading-6">Visitors can join for free, submit tracks and enquire about services. No subscriptions, review fees or artist payouts are processed here.</p>
        <a className="mt-4 inline-block text-neonCyan underline" href="https://dashboard.stripe.com/" target="_blank" rel="noreferrer">Check verification and tax registrations in Stripe ↗</a>
      </section>
      <section className="rounded-2xl border border-white/15 p-6">
        <h2 className="text-xl font-bold">Stripe test checkout</h2>
        <p className="mb-5 mt-2 text-sm text-neutral-300">{!data.preview?'Test payments are isolated to the development preview. Open that preview to run these checks.':data.configured?'Checks use the connected Stripe test account. Verify signed webhook delivery separately.':'Set the test credentials, signing secret, price IDs, preview URL and approved test accounts on the development preview.'}</p>
        {Object.entries(checks).map(([key,label])=>{
          const checked=data.checks?.[key as keyof typeof checks];
          return <div className="flex justify-between gap-4 border-t border-white/10 py-3 text-sm" key={key}>
            <span>{label}</span><span className={checked?'text-emerald-300':'text-neutral-300'}>{checked===undefined?'Unchecked':checked?'Verified':'Check setup'}</span>
          </div>;
        })}
        <p className="mt-4 text-sm text-neutral-400">All prices are in USD and include applicable tax. Confirm registrations, completed payments, cancellations, refunds and webhook retries before accepting money.</p>
      </section>
      <nav className="flex flex-wrap gap-6 text-neonCyan"><Link href="/membership">Membership</Link><Link href="/music/submit">Music submissions</Link></nav>
    </div>}
  </main>;
}
