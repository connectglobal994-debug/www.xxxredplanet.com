import test from 'node:test';
import assert from 'node:assert/strict';
import {approvedReviewPrice,reviewState,reviewMetadata,matchesReview} from '../lib/musicReviewRules.ts';

const order={id:'order',price_id:'price_feedback',user_id:'artist',submission_id:'track',session_id:'cs_test_review'};
const price={id:order.price_id,livemode:false,type:'one_time',unit_amount:1000,currency:'usd',active:true,billing_scheme:'per_unit',tax_behavior:'inclusive'};
const session={id:order.session_id,livemode:false,mode:'payment',metadata:reviewMetadata(order),client_reference_id:order.id,
  amount_total:1000,amount_subtotal:1000,currency:'usd',line_items:{has_more:false,data:[{price,quantity:1,amount_total:1000}]},
  payment_intent:'pi_review',payment_status:'paid',status:'complete'};
const intent={id:session.payment_intent,livemode:false,currency:'usd',amount:1000,status:'succeeded',amount_received:1000,
  metadata:session.metadata,latest_charge:{payment_intent:session.payment_intent,paid:true,livemode:false,currency:'usd',amount:1000,amount_refunded:0,disputed:false}};

test('review uses the exact inclusive single US dollar price in test mode',()=>{
  assert.ok(approvedReviewPrice(price,price.id));
  for(const change of [{id:'price_other'},{type:'recurring'},{unit_amount:2000},{tax_behavior:'exclusive'},{currency:'eur'},{active:false},{livemode:true}])
    assert.equal(approvedReviewPrice({...price,...change},price.id),false);
});
test('session is bound to a single order, user and submission',()=>{
  assert.ok(matchesReview(session,order));
  for(const change of [{id:'cs_live_other'},{mode:'subscription'},{livemode:true},{amount_total:1050},{currency:'eur'},{client_reference_id:'foreign'}])
    assert.equal(matchesReview({...session,...change},order),false);
  for(const field of Object.keys(session.metadata))
    assert.equal(matchesReview({...session,metadata:{...session.metadata,[field]:'foreign'}},order),false);
});
test('a paid redirect without verified line items and successful intent cannot mark an order paid',()=>{
  assert.equal(reviewState(session,order,null),null);
  assert.equal(reviewState(session,{...order,session_id:null},intent),null);
  assert.equal(reviewState({...session,line_items:{has_more:false,data:[]}},order,intent),null);
  for(const change of [{livemode:true},{id:'pi_other'},{latest_charge:null},{amount_received:900}])
    assert.equal(reviewState(session,order,{...intent,...change}),null);
  assert.equal(reviewState(session,order,intent),'test_paid');
});
test('asynchronous payments, expiry, disputes and partial refunds are distinct',()=>{
  assert.equal(reviewState({...session,status:'expired'},order,null),'expired');
  assert.equal(reviewState(session,order,{...intent,status:'processing'}),'pending');
  assert.equal(reviewState(session,order,{...intent,status:'requires_payment_method'}),'test_failed');
  const charge=changes=>({...intent,latest_charge:{...intent.latest_charge,...changes}});
  assert.equal(reviewState(session,order,charge({amount_refunded:100})),'test_refunded');
  assert.equal(reviewState(session,order,charge({disputed:true})),'test_disputed');
});
