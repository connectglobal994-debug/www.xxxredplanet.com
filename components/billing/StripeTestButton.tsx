'use client';

import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {PAID_PLANS} from '@/supabase/functions/_shared/membership-catalog';

type Plan=typeof PAID_PLANS[number]['code'];
type TestStatus={
  authenticated:boolean; configured:boolean; eligible:boolean; testMode:true;
  attempt:{plan:Plan;status:string;hasSession:boolean}|null;
  testAccess:{tier:'basic'|'pro';expiresAt:string;cancelAtPeriodEnd:boolean}|null;
};
type Billing={
  state:TestStatus|null; error:string; checking:boolean; busy:Plan|null; returned:string|null;
  refresh:()=>void; start:(plan:Plan)=>Promise<void>;
};
const Context=createContext<Billing|null>(null);
const label=(code:Plan)=>PAID_PLANS.find(p=>p.code===code)?.label||'Paid';
const retryable=(s:string)=>s==='cancelled'||s==='expired';

// For non-billable preview features only. Server model usage has separate entitlement checks.
export function useMembershipPreview(){
  const billing=useContext(Context);
  return billing?.state?.eligible&&!billing.checking?billing.state.testAccess:null;
}

async function readStatus(signal:AbortSignal){
  const request=async()=>{
    const response=await fetch('/api/billing/stripe/status',{cache:'no-store',signal});
    const status=await response.json();
    if(!response.ok||status.testMode!==true)throw new Error('Billing verification failed');
    return status as TestStatus;
  };
  const status=await request();
  if(!status.authenticated&&status.configured){
    // Access cookies may expire during hosted Checkout. Refresh once on the server.
    const response=await fetch('/api/account/session',{cache:'no-store',signal});
    if(response.ok&&(await response.json()).authenticated)return request();
  }
  return status;
}

export function MembershipBillingProvider({children}:{children:ReactNode}){
  const [state,setState]=useState<TestStatus|null>(null);
  const [checking,setChecking]=useState(true);
  const [busy,setBusy]=useState<Plan|null>(null);
  const [revision,setRevision]=useState(0);
  const [error,setError]=useState('');
  const [returned,setReturned]=useState<string|null>(null);
  const refresh=()=>setRevision(v=>v+1);
  useEffect(()=>{
    const controller=new AbortController();
    const query=new URLSearchParams(window.location.search).get('stripe');
    const restore=(e:PageTransitionEvent)=>{if(e.persisted){setBusy(null);refresh();}};
    window.addEventListener('pageshow',restore);
    let timer:ReturnType<typeof setTimeout>;
    async function check(retries:number){
      try{
        const current=await readStatus(controller.signal);
        if(controller.signal.aborted)return;
        setState(current);
        setReturned(query);
        setError('');
        if(current.testAccess){
          const remaining=Date.parse(current.testAccess.expiresAt)-Date.now();
          timer=setTimeout(refresh,Math.max(1000,Math.min(remaining,30*60*1000)));
        }
        if(query==='returned'&&current.eligible&&retries>0&&current.attempt?.status==='checkout_completed'){
          timer=setTimeout(()=>void check(retries-1),3000);
          return;
        }
      }catch{
        if(controller.signal.aborted)return;
        setState(null);
        setError('We could not verify billing. Check again before starting another payment.');
      }
      setChecking(false);
    }
    setChecking(true);
    void check(3);
    return ()=>{controller.abort();clearTimeout(timer);window.removeEventListener('pageshow',restore);};
  },[revision]);
  async function start(plan:Plan){
    if(busy||!state?.eligible)return;
    setBusy(plan);
    setError('');
    try{
      const response=await fetch('/api/billing/stripe/checkout',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan}),
      });
      const data=await response.json();
      if(!response.ok||data.testMode!==true||typeof data.url!=='string'){
        setError(typeof data.error==='string'?data.error:'Unable to open test checkout.');
        setBusy(null);
        return;
      }
      const url=new URL(data.url);
      if(url.origin!=='https://checkout.stripe.com'||url.username||url.password||!/^\/c\/pay\/cs_test_[a-zA-Z0-9_]+$/.test(url.pathname))throw new Error();
      window.location.assign(url.href);
    }catch{
      setError('We could not open Stripe. Check your account status before trying again.');
      setBusy(null);
    }
  }
  return <Context.Provider value={{state,error,checking,busy,returned,refresh,start}}>{children}</Context.Provider>;
}

function description(state:TestStatus,returned:string|null){
  if(!state.authenticated)return 'Sign in to check billing for your AI membership.';
  if(!state.eligible)return 'Paid memberships are open for enquiries. Live checkout is off.';
  const {attempt,testAccess}=state;
  if(!attempt)return 'Choose an AI membership to test checkout on this account.';
  const name=label(attempt.plan);
  if(testAccess){
    const date=new Date(testAccess.expiresAt).toLocaleDateString(undefined,{dateStyle:'medium'});
    return name+' test payment verified. '+(testAccess.cancelAtPeriodEnd?'Access ends ':'Current billing period ends ')+date+'.';
  }
  switch(attempt.status){
    case 'reserved':return (returned==='cancelled'?'You left checkout. ':'')+'Resume '+name+' test checkout from AI plans.';
    case 'checkout_completed':return 'Waiting for Stripe to confirm the payment. Check again shortly.';
    case 'test_payment_failed':return name+' payment failed. Your test subscription needs attention.';
    case 'expired':return 'Checkout expired. You can choose another plan.';
    case 'cancelled':return 'Test subscription cancelled. You can start another checkout.';
    default:return 'We could not confirm an active paid period. Contact support to review your test checkout.';
  }
}

function LiveUsage(){
  const [text,setText]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    void fetch('/api/chat/status',{cache:'no-store',signal:controller.signal})
      .then(async response=>{
        if(!response.ok)throw new Error();
        const {usage,modelModeAvailable,modelNotice}=await response.json();
        const plan=usage?.tier==='basic'?'Recommended':usage?.tier==='pro'?'Pro':usage?.tier==='free'?'Free':null;
        const planText=plan?'Current AI plan · '+plan+'. ':'';
        setText(planText+(modelModeAvailable&&usage
          ?usage.dayUsed+' of '+usage.dayLimit+' daily requests used.'
          :modelNotice||'Live AI is unavailable.'));
      }).catch(()=>{if(!controller.signal.aborted)setText('Could not verify live AI access.');});
    return ()=>controller.abort();
  },[]);
  return text?<p className="mt-2 text-sm text-neutral-200">{text}</p>:null;
}

export function MembershipBillingStatus({compact=false}:{compact?:boolean}){
  const billing=useContext(Context);
  if(!billing)return <MembershipBillingProvider><MembershipBillingStatus compact={compact}/></MembershipBillingProvider>;
  const {state,error,checking,busy,returned,refresh}=billing;
  return <section aria-label="AI membership billing" className={'rounded-2xl border border-white/15 bg-white/[0.035] text-left text-sm text-neutral-300 '+(compact?'p-3':'p-5')}>
    <h2 className="font-bold text-white">AI membership{state?.eligible?' · Stripe test mode':''}</h2>
    <p className="mt-1" role="status">{checking?'Checking your account…':state?description(state,returned):null}</p>
    {!compact&&!checking&&state?.authenticated&&<LiveUsage/>}
    {state?.eligible&&<p className="mt-2 text-xs text-amber-200">Simulation only. No real charges or extra live AI credits.</p>}
    {error&&<p role="alert" className="mt-2 text-red-300">{error}</p>}
    <div className="mt-3 flex flex-wrap gap-4 text-xs font-semibold text-neonCyan">
      {state&&!state.authenticated&&<a href="/account">Sign in</a>}
      {state?.testAccess&&<a href="/ai#assistant">Open AI</a>}
      <a href="/membership#plans">View AI plans</a>
      {(state?.eligible||error)&&<button type="button" disabled={checking||!!busy} onClick={refresh} className="disabled:opacity-50">Check payment</button>}
    </div>
  </section>;
}

export default function StripeTestButton({plan}:{plan:Plan}){
  const billing=useContext(Context);
  if(!billing?.state?.eligible)return null;
  const {state,busy,checking,start}=billing;
  const attempt=state.attempt;
  const canStart=!attempt||retryable(attempt.status);
  const canResume=attempt?.plan===plan&&attempt.status==='reserved';
  if(!canStart&&!canResume)return null;
  return <button type="button" disabled={!!busy||checking} onClick={()=>void start(plan)}
    className="w-full rounded-xl bg-marsRed px-4 py-3 text-sm font-bold disabled:opacity-50">
    {busy===plan?'Preparing Stripe…':canResume?'Resume test checkout':'Try Stripe test checkout'}
  </button>;
}
