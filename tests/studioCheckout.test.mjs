import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {createHmac} from 'node:crypto';
import {NextRequest} from 'next/server.js';
import {studioMeta} from '../lib/studioOrder.ts';

const user='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
const origin='https://rp-studio-test.vercel.app',secret='whsec_fixture_1234567890';
Object.assign(process.env,{
  RP_STRIPE_TEST_ENABLED:'true',VERCEL_ENV:'preview',STRIPE_TEST_SECRET_KEY:'sk_test_fixture_1234567890',
  STRIPE_TEST_WEBHOOK_SECRET:secret,STRIPE_TEST_PRICE_RECOMMENDED:'price_basic_fixture',
  STRIPE_TEST_PRICE_PRO:'price_pro_fixture',SUPABASE_URL:'https://jizyoxviuaegmihezaih.supabase.co',
  SUPABASE_SECRET_KEY:'sb_secret_fixture',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
  RP_STRIPE_TEST_SITE_URL:origin,RP_STRIPE_TEST_USER_IDS:user,
});
const hook=registerHooks({resolve(name,context,next){
  if(name.startsWith('@/lib/'))return {shortCircuit:true,url:new URL('../'+name.slice(2)+'.ts',import.meta.url).href};
  return next(name==='next/server'?'next/server.js':name,context);
}});
const {POST:checkout}=await import('../app/api/billing/stripe/studio/route.ts');
const {POST:webhook}=await import('../app/api/billing/stripe/webhook/route.ts');
hook.deregister();
const sid='cs_test_studio',redirect='https://checkout.stripe.com/c/pay/'+sid+'#test';
function pretend(t,pack='album',cents=1000){
  const order={id,user_id:user,pack,cents,status:'draft',session_id:null,checkout_started_at:null,created_at:'2020-01-01T00:00:00Z'};
  const session={id:sid,livemode:false,mode:'payment',client_reference_id:id,metadata:studioMeta(order),
    amount_total:cents,amount_subtotal:cents,currency:'usd',status:'open',url:redirect,payment_intent:'pi_studio',
    line_items:{has_more:false,data:[{quantity:1,amount_total:cents,
      price:{unit_amount:cents,currency:'usd',type:'one_time',livemode:false,tax_behavior:'inclusive'}}]}};
  const intent={id:'pi_studio',currency:'usd',amount:cents,amount_received:cents,status:'succeeded',
    metadata:session.metadata,livemode:false,latest_charge:{paid:true,amount:cents,payment_intent:'pi_studio',
      amount_refunded:0,currency:'usd',livemode:false,disputed:false}};
  const creates=[],rpc=[];
  const db={loseRace:false};
  t.mock.method(globalThis,'fetch',async(url,options={})=>{
    const {hostname,pathname,searchParams}=new URL(url);
    if(hostname==='api.stripe.com'){
      if(pathname==='/v1/checkout/sessions'){creates.push(options);return Response.json(session);}
      if(pathname==='/v1/checkout/sessions/'+sid)return Response.json(session);
      if(pathname==='/v1/payment_intents/pi_studio')return Response.json(intent);
    }
    if(hostname==='jizyoxviuaegmihezaih.supabase.co'){
      if(pathname==='/auth/v1/user')return Response.json({id:user});
      if(pathname==='/rest/v1/rpc/rp_studio_advance'){
        const body=JSON.parse(options.body);
        assert.deepEqual(body,{p_pack:pack,p_user:user});
        order.advance=true;session.metadata=studioMeta(order);intent.metadata=session.metadata;
        return Response.json(id);
      }
      if(pathname==='/rest/v1/rp_studio_orders'){
        if(db.draft&&searchParams.get('id')==='eq.'+db.draft.id)return Response.json([db.draft]);
        if(searchParams.get('advance')==='eq.true')return Response.json(order.advance&&!order.redeemed_by&&order.status==='test_paid'?[order]:[]);
        if(searchParams.get('id')!=='eq.'+id||searchParams.get('user_id')!=='eq.'+order.user_id)return Response.json([]);
        if(options.method==='PATCH'){
          if(db.loseRace)order.status='rehearsal';
          if(searchParams.get('status')!=='eq.'+order.status)return Response.json([]);
          Object.assign(order,JSON.parse(options.body));
        }
        return Response.json([order]);
      }
      if(pathname==='/rest/v1/rpc/rp_finish_studio'){
        const record=JSON.parse(options.body);
        if(rpc.some(e=>e.p_event===record.p_event))return Response.json(false);
        if(record.p_state==='redeem')order.redeemed_by=record.p_order;
        else order.status=record.p_state;
        rpc.push(record);
        return Response.json(true);
      }
    }
    throw Error('Unexpected call');
  });
  return {order,session,intent,creates,rpc,db};
}
function post(data={id},source=origin){
  return checkout(new NextRequest(origin+'/api/billing/stripe/studio',{method:'POST',
    headers:{origin:source,authorization:'Bearer fixture','content-type':'application/json'},body:JSON.stringify(data)}));
}
function send(type,object,valid=true){
  const ts=Math.floor(Date.now()/1000);
  const raw=JSON.stringify({type,id:'evt_'+type.replaceAll('.','_'),created:ts,livemode:false,data:{object}});
  const sig=createHmac('sha256',secret).update(ts+'.'+raw).digest('hex');
  return webhook(new NextRequest(origin+'/api/billing/stripe/webhook',{method:'POST',
    headers:{'stripe-signature':'t='+ts+',v1='+(valid?sig:'invalid')},body:raw}));
}
for(const [pack,cents] of [['single',500],['album',1000],['double',2000]]){
  test(pack+' uses a server-priced single inclusive line and reuses an existing test session',async t=>{
    const {creates,order,rpc}=pretend(t,pack,cents);
    assert.equal((await post({id,cents:1})).status,400);
    assert.equal((await post({id},'https://example.org')).status,403);
    assert.deepEqual(await (await post()).json(),{url:redirect,testMode:true});
    assert.equal(order.status,'checkout');
    assert.ok(Date.now()-Date.parse(order.checkout_started_at)<60000);
    assert.equal(order.session_id,sid);
    assert.equal((await post()).status,200);
    assert.equal(creates.length,1);
    const params=creates[0].body;
    assert.equal(params.get('line_items[0][price_data][unit_amount]'),String(cents));
    assert.equal(params.get('line_items[0][price_data][tax_behavior]'),'inclusive');
    assert.equal(params.get('automatic_tax[enabled]'),'true');
    assert.equal(params.get('line_items[0][price_data][product_data][tax_code]'),'txcd_10000000');
    assert.equal(params.get('payment_intent_data[metadata][rp_user]'),user);
    assert.equal(creates[0].headers['Idempotency-Key'],'rp_studio_test_'+id);
    assert.equal(rpc.length,0);
  });
}
test('cross-account orders, old unlinked attempts and a concurrent rehearsal cannot open Stripe',async t=>{
  const {order,creates,db}=pretend(t);
  order.user_id=id;
  assert.equal((await post()).status,404);
  order.user_id=user;order.status='checkout';order.checkout_started_at='2020-01-01';
  assert.equal((await post()).status,409);
  order.status='draft';order.checkout_started_at=null;db.loseRace=true;
  assert.equal((await post()).status,409);
  assert.equal(creates.length,0);
});
test('signed settlement rechecks actual totals, deduplicates via RPC, then records refund and dispute',async t=>{
  const {session,intent,rpc}=pretend(t);
  await post();
  session.status='complete';session.payment_status='paid';
  const kind='checkout.session.completed';
  assert.equal((await send(kind,session,false)).status,400);
  intent.amount=1;
  assert.equal((await send(kind,session)).status,409);
  assert.equal(rpc.length,0);
  intent.amount=1000;
  assert.equal((await send(kind,session)).status,200);
  assert.equal((await (await send(kind,session)).json()).recorded,false);
  intent.latest_charge.amount_refunded=100;
  assert.equal((await send('charge.refunded',{payment_intent:intent.id})).status,200);
  intent.latest_charge.disputed=true;
  assert.equal((await send('charge.dispute.created',{payment_intent:intent.id})).status,200);
  assert.deepEqual(rpc.map(e=>e.p_state),['test_paid','refunded','disputed']);
  for(const e of rpc)assert.deepEqual([e.p_order,e.p_user,e.p_session,e.p_intent],[id,user,sid,intent.id]);
});
test('an expired checkout with no payment intent never marks the release paid',async t=>{
  const {session,rpc}=pretend(t);
  await post();session.status='expired';session.payment_intent=null;
  assert.equal((await send('checkout.session.expired',session)).status,200);
  assert.equal(rpc[0].p_state,'expired');
  assert.equal(rpc[0].p_intent,null);
});
test('lost linking response retries with the same key and rejects a foreign checkout URL',async t=>{
  const {session,order,creates}=pretend(t);
  session.url='https://checkout.stripe.com/c/pay/cs_test_other';
  assert.equal((await post()).status,409);
  assert.equal(order.session_id,null);
  assert.equal(order.status,'checkout');
  session.url=redirect;
  assert.equal((await post()).status,200);
  assert.equal(creates.length,2);
  assert.equal(creates[0].headers['Idempotency-Key'],creates[1].headers['Idempotency-Key']);
  assert.equal(creates[0].body.toString(),creates[1].body.toString());
  session.amount_total=1;
  assert.equal((await post()).status,409);
  assert.equal(creates.length,2);
});
test('production config cannot authorize the studio checkout or webhook',async t=>{
  const {session,rpc,creates}=pretend(t);
  process.env.VERCEL_ENV='production';
  try{
    assert.equal((await post()).status,503);
    assert.equal((await send('checkout.session.completed',session)).status,503);
    assert.equal(rpc.length+creates.length,0);
  }finally{
    process.env.VERCEL_ENV='preview';
  }
});

test('a browser return cannot grant payment, and server verification reads the stored checkout and charge',async t=>{
  const {rpc,session,intent}=pretend(t);
  assert.equal((await post({verify:id,paid:true})).status,400);
  assert.equal((await post({verify:id})).status,409);
  await post();
  assert.equal((await (await post({verify:id})).json()).state,'checkout');
  assert.equal(rpc.length,0);
  session.status='complete';session.payment_status='paid';
  intent.latest_charge.amount=1;
  assert.equal((await post({verify:id})).status,409);
  assert.equal(rpc.length,0);
  intent.latest_charge.amount=1000;
  assert.deepEqual(await (await post({verify:id})).json(),{state:'test_paid',advance:false});
  assert.equal((await post({verify:id})).status,200);
  assert.equal(rpc.length,1);
  assert.equal(rpc[0].p_user,user);
  assert.equal(rpc[0].p_session,sid);
});

test('a prepaid album stays account-bound, requires verification, and replaces a second checkout',async t=>{
  const {db,session,order,rpc,creates}=pretend(t);
  const draft='33333333-3333-4333-8333-333333333333';
  db.draft={...order,id:draft};
  assert.equal((await post({advance:'album',cents:1})).status,400);
  assert.equal((await post({advance:'bogus'})).status,400);
  const r=await post({advance:'album'});
  assert.equal((await r.json()).url,redirect);
  assert.equal(creates[0].body.get('metadata[rp_credit]'),'yes');
  assert.equal((await post({redeem:draft})).status,409);
  session.status='complete';session.payment_status='paid';
  assert.deepEqual(await (await post({verify:id})).json(),{state:'test_paid',advance:true});
  assert.equal((await post({id:draft})).status,409);
  db.draft.pack='single';db.draft.cents=500;
  assert.equal((await post({redeem:draft})).status,409);
  db.draft.pack='album';db.draft.cents=1000;
  assert.deepEqual(await (await post({redeem:draft})).json(),{submitted:true,usedCredit:true});
  assert.equal((await post({redeem:draft})).status,409);
  assert.equal(creates.length,1);
  assert.deepEqual(rpc.map(e=>e.p_state),['test_paid','redeem']);
  assert.equal(rpc[1].p_event,'credit_'+id);
});

test('refund before redemption blocks usage even when the webhook has not arrived',async t=>{
  const {db,session,order,rpc,intent}=pretend(t);
  const draft='33333333-3333-4333-8333-333333333333';
  db.draft={...order,id:draft};
  await post({advance:'album'});
  session.status='complete';session.payment_status='paid';
  await post({verify:id});
  intent.latest_charge.amount_refunded=1000;
  assert.equal((await post({redeem:draft})).status,409);
  assert.deepEqual(rpc.map(e=>e.p_state),['test_paid','refunded']);
});

test('Stripe hosted /g/pay/ checkout is accepted only for the matching test session',async t=>{
  const {session}=pretend(t);
  session.url=redirect.replace('/c/pay/','/g/pay/');
  assert.equal((await (await post()).json()).url,session.url);
  session.url=session.url.replace(sid,'cs_test_foreign');
  assert.equal((await post()).status,409);
});
