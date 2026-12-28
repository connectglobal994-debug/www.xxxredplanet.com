import {recordStudioEvent} from '@/lib/studioCheckout';
import {stripeRequest,stripeJson} from '@/lib/stripeSandbox';
import {supabaseAdmin} from '@/lib/supabaseAdmin';
import {isId,isUUID,record} from '@/lib/stripeSandboxRules';
import {reviewState, type ReviewCheckout} from '@/lib/musicReviewRules';

export const reviewEvents=new Set(['checkout.session.completed','checkout.session.expired','checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed','charge.refunded','charge.dispute.created']);

export async function recordReviewEvent(config:{secret:string;allowed:string[]},event:Record<string,unknown>){
  const object=record(record(event.data).object);
  const chargeEvent=String(event.type).startsWith('charge.');
  if(chargeEvent&&!isId(object.payment_intent,'pi_'))return stripeJson({received:true,ignored:true});
  const intent=chargeEvent ? await stripeRequest(config.secret,'payment_intents/'+object.payment_intent+'?expand[]=latest_charge'):null;
  const metadata=record((intent??object).metadata);
  if(metadata.rp_kind==='studio_submission')return recordStudioEvent(config,event,intent);
  if(metadata.rp_kind!=='music_review')return null;
  if(!isUUID(metadata.rp_review))return stripeJson({error:'Invalid review.'},400);
  const rows=await supabaseAdmin<ReviewCheckout[]>('rp_review_test_checkouts?id=eq.'+metadata.rp_review+'&limit=1');
  const order=rows[0];
  // Reconcile against the original test order even after a price or tester changes.
  if(!order||
    !isId(order.session_id,'cs_test_')||(!chargeEvent&&object.id!==order.session_id))return stripeJson({error:'Review mismatch.'},409);
  const session=await stripeRequest(config.secret,'checkout/sessions/'+order.session_id+'?expand[]=line_items');
  const pi=isId(session.payment_intent,'pi_')?session.payment_intent:null;
  const payment=intent??(pi?await stripeRequest(config.secret,'payment_intents/'+pi+'?expand[]=latest_charge'):null);
  const state=reviewState(session,order,payment);
  if(!state)return stripeJson({error:'Unconfirmed review.'},409);
  const recorded=await supabaseAdmin('rpc/rp_review_test_event',{method:'POST',body:JSON.stringify({
    p_checkout:order.id,p_event:event.id,p_session:session.id,p_intent:pi,p_state:state
  })});
  return stripeJson({received:true,recorded});
}
