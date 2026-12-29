import {stripeRequest,type TestAttempt} from '@/lib/stripeSandbox';
import {
  isId,record,stripeCheckoutUrl,TEST_AMOUNTS,validPaidTestInvoice,
  validTestSession,validTestSubscription,
} from '@/lib/stripeSandboxRules';

type StripeObject = Record<string,unknown>;
type TestAccess = {tier:'basic'|'pro';expiresAt:string;cancelAtPeriodEnd:boolean};
type Verification = {
  status:'reserved'|'expired'|'checkout_completed'|'test_payment_failed'|'cancelled'|'test_paid'|'needs_review';
  testAccess:TestAccess|null;
  redirect?:string;
};

function sessionMatches(session:StripeObject,a:TestAttempt){
  const amount=TEST_AMOUNTS[a.plan_code];
  return validTestSession(session,a)&&(!a.session_id||a.session_id===session.id)
    &&session.amount_total===amount&&session.amount_subtotal===amount&&session.currency==='usd';
}

export function openCheckout(session:StripeObject,a:TestAttempt,origin:string){
  if(!sessionMatches(session,a)||session.status!=='open'||session.payment_status!=='unpaid'
    ||session.success_url!==origin+'/membership?stripe=returned'
    ||session.cancel_url!==origin+'/membership?stripe=cancelled'
    ||!stripeCheckoutUrl(session.url)||new URL(session.url).pathname!=='/c/pay/'+session.id)return null;
  return session.url;
}

// 2024-06-20: latest_invoice.charge, and billing dates on the subscription.
// Check every read against Stripe, independently of return URLs and webhooks.
// Never write a production membership or grant model credits from test data.
function verifiedPeriod(sub:StripeObject,a:TestAttempt,now:number):TestAccess|null {
  const invoice=record(sub.latest_invoice);
  if(!isId(sub.id,'sub_')||!validPaidTestInvoice(invoice,a.plan_code,sub.id)||
    invoice.customer!==sub.customer||invoice.paid_out_of_band!==false)return null;
  const charge=record(invoice.charge);
  const amount=TEST_AMOUNTS[a.plan_code];
  if(!isId(charge.id,'ch_')||charge.livemode!==false||charge.invoice!==invoice.id
    ||charge.customer!==sub.customer||charge.amount!==amount||charge.amount_captured!==amount
    ||charge.currency!=='usd'||charge.status!=='succeeded'||charge.paid!==true
    ||charge.disputed!==false||charge.refunded!==false||charge.amount_refunded!==0)return null;
  const line=record((record(invoice.lines).data as unknown[])[0]);
  const period=record(line.period);
  const {current_period_start:start,current_period_end:end,cancel_at:cancelAt}=sub;
  if(typeof start!=='number'||typeof end!=='number'||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)
    ||start>now||end<=now||end-start>32*86400||period.start!==start||period.end!==end
    ||record(line.price).id!==a.price_id)return null;
  if(cancelAt!=null&&(typeof cancelAt!=='number'||!Number.isSafeInteger(cancelAt)||cancelAt<=now))return null;
  const until=typeof cancelAt==='number'?Math.min(end,cancelAt):end;
  return {tier:a.plan_code==='basic_monthly'?'basic':'pro',expiresAt:new Date(until*1000).toISOString(),
    cancelAtPeriodEnd:sub.cancel_at_period_end===true||until<end};
}

export async function verifyTestMembership(secret:string,a:TestAttempt,origin:string):Promise<Verification>{
  const review:Verification={status:'needs_review',testAccess:null};
  if(!a.session_id){
    const age=Date.now()-Date.parse(a.created_at);
    return a.status==='reserved'&&age>=-60000&&age<20*3600000?{status:'reserved',testAccess:null}:review;
  }
  if(!isId(a.session_id,'cs_test_'))return review;
  const session=await stripeRequest(secret,'checkout/sessions/'+encodeURIComponent(a.session_id)+'?expand[]=subscription.latest_invoice.charge');
  if(!sessionMatches(session,a))return review;
  if(session.status==='expired'&&!session.subscription&&!a.subscription_id)return {status:'expired',testAccess:null};
  if(session.status==='open'&&!a.subscription_id){
    const redirect=openCheckout(session,a,origin);
    return redirect?{status:'reserved',testAccess:null,redirect}:review;
  }
  if(session.status!=='complete')return review;
  const sub=record(session.subscription);
  if(!validTestSubscription(sub,a)||!isId(session.customer,'cus_')||sub.customer!==session.customer
    ||(a.subscription_id&&a.subscription_id!==sub.id))return review;
  if(sub.status==='canceled'||sub.status==='incomplete_expired')return {status:'cancelled',testAccess:null};
  if(sub.status==='past_due'||sub.status==='unpaid')return {status:'test_payment_failed',testAccess:null};
  if(session.payment_status!=='paid'||sub.status==='incomplete')return {status:'checkout_completed',testAccess:null};
  if(sub.status!=='active'||sub.pause_collection!=null)return review;
  const testAccess=verifiedPeriod(sub,a,Math.floor(Date.now()/1000));
  return testAccess?{status:'test_paid',testAccess}:review;
}
