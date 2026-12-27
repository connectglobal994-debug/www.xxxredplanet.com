'use client';
import {useEffect,useState} from 'react';

export default function MusicReviewCheckout({submissionId}:{submissionId:string}) {
  const [available,setAvailable]=useState(false);
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    let timer:ReturnType<typeof setTimeout>|undefined;
    let checks=0;
    const returned=new URLSearchParams(window.location.search).get('review')==='returned';
    const check=()=>{void fetch('/api/billing/stripe/review?submissionId='+encodeURIComponent(submissionId),{cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(data=>{
        if(active){setAvailable(data?.eligible===true);const pending=returned&&data?.eligible&&['reserved','pending'].includes(data.status);
          setStatus(pending?'pending':data?.status??'');
          if(pending&&++checks<6)timer=setTimeout(check,3000);}
      }).catch(()=>{if(active)setAvailable(false);});
    };
    check();
    return ()=>{active=false;clearTimeout(timer);};
  },[submissionId]);
  async function openReview(){
    setBusy(true);setError('');
    try {
      const response=await fetch('/api/billing/stripe/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({submissionId})});
      const data=await response.json();
      if(!response.ok||data.testMode!==true)throw new Error();
      const url=new URL(data.url);
      if(url.origin!=='https://checkout.stripe.com'||!url.pathname.startsWith('/c/pay/cs_test_'))throw new Error();
      window.location.assign(url.href);
    }catch{setError('Unable to open Stripe test checkout. Refresh to check the review status.');}
    finally{setBusy(false);}
  }
  return <section className="mt-4 space-y-2 rounded-xl border border-white/15 p-4 text-sm">
    <h3 className="font-semibold text-white">Optional written review · $10 USD</h3>
    <p className="text-neutral-300">One track, one written review. Includes applicable tax. Submission is free. Feedback does not guarantee release or promotion.</p>
    {available ? (!status||status==='reserved'?
      <button type="button" disabled={busy} onClick={()=>void openReview()} className="rounded-lg bg-white px-4 py-2 font-bold text-black">{busy?'Opening…':'Test $10 review in Stripe'}</button>
      : <p role="status">Test review · {status.replaceAll('_',' ')}. No real order was placed.</p>) :
      <a className="inline-block font-semibold text-cyan-300 underline" href={'mailto:redplanetcodes@gmail.com?subject=Written%20track%20review&body='+encodeURIComponent('I would like to request written feedback for my submission '+submissionId+'. Please confirm availability and next steps.')}>Ask about a review by email</a>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
