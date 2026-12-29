import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {NextRequest} from 'next/server.js';

const user='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
const origin='https://redplanet-preview-sample-connectglobal994-debug.vercel.app';
const sid='cs_test_fixture',redirect='https://checkout.stripe.com/g/pay/'+sid+'#test';
Object.assign(process.env,{
  RP_STRIPE_TEST_ENABLED:'true',VERCEL_ENV:'preview',STRIPE_TEST_SECRET_KEY:'sk_test_fixture_1234567890',
  STRIPE_TEST_WEBHOOK_SECRET:'whsec_fixture_1234567890',STRIPE_TEST_PRICE_RECOMMENDED:'price_basic_fixture',
  STRIPE_TEST_PRICE_PRO:'price_pro_fixture',SUPABASE_URL:'https://jizyoxviuaegmihezaih.supabase.co',
  SUPABASE_SECRET_KEY:'sb_secret_fixture',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
  VERCEL_URL:new URL(origin).hostname, RP_STRIPE_TEST_SITE_URL:'https://fallback.vercel.app',RP_STRIPE_TEST_USER_IDS:user,
});
const hook=registerHooks({resolve(name,context,next){
  if(name.startsWith('@/'))return {shortCircuit:true,url:new URL('../'+name.slice(2)+'.ts',import.meta.url).href};
  return next(name==='next/server'?'next/server.js':name,context);
}});
const {POST}=await import('../app/api/billing/stripe/checkout/route.ts');
const {GET}=await import('../app/api/billing/stripe/status/route.ts');
hook.deregister();

function fixture(t,plan='basic_monthly'){
  const amount=plan==='basic_monthly'?2000:4200;
  const price={id:plan==='basic_monthly'?'price_basic_fixture':'price_pro_fixture',livemode:false,
    active:true,tax_behavior:'inclusive',type:'recurring',currency:'usd',unit_amount:amount,
    recurring:{interval:'month',interval_count:1,usage_type:'licensed'},billing_scheme:'per_unit'};
  const attempt={id,user_id:user,plan_code:plan,price_id:price.id,session_id:null,subscription_id:null,status:'reserved',created_at:new Date().toISOString()};
  const metadata={rp_attempt_id:id,rp_user_id:user,rp_plan:plan,rp_price:price.id};
  const session={id:sid,client_reference_id:id,metadata,livemode:false,mode:'subscription',
    amount_total:amount,amount_subtotal:amount,currency:'usd',status:'open',payment_status:'unpaid',
    success_url:origin+'/membership?stripe=returned',cancel_url:origin+'/membership?stripe=cancelled',url:redirect};
  const customer='cus_fixture',now=Math.floor(Date.now()/1000),period={start:now-60,end:now+29*86400};
  const charge={id:'ch_fixture',livemode:false,invoice:'in_fixture',customer,amount,amount_captured:amount,
    status:'succeeded',currency:'usd',paid:true,disputed:false,refunded:false,amount_refunded:0};
  const invoice={id:'in_fixture',customer,livemode:false,subscription:'sub_fixture',currency:'usd',status:'paid',
    paid:true,paid_out_of_band:false,amount_paid:amount,amount_due:amount,total:amount,charge,
    lines:{has_more:false,data:[{type:'subscription',proration:false,quantity:1,amount,currency:'usd',price,period}]}};
  const sub={id:'sub_fixture',metadata:{...metadata},customer,livemode:false,status:'active',current_period_start:period.start,
    current_period_end:period.end,items:{has_more:false,data:[{quantity:1,price}]},latest_invoice:invoice};
  function complete(){
    attempt.session_id=sid;
    Object.assign(session,{status:'complete',payment_status:'paid',subscription:sub,customer,url:null});
  }
  const db={user,attempt,creates:[],retire:[]};
  t.mock.method(globalThis,'fetch',async(url,options={})=>{
    const {hostname,pathname,searchParams}=new URL(url);
    if(hostname==='api.stripe.com'){
      if(pathname==='/v1/prices/'+price.id)return Response.json(price);
      if(pathname==='/v1/checkout/sessions'){db.creates.push(options);return Response.json(session);}
      if(pathname==='/v1/checkout/sessions/'+sid&&searchParams.get('expand[]')==='subscription.latest_invoice.charge')return Response.json(session);
    }
    if(hostname==='jizyoxviuaegmihezaih.supabase.co'){
      if(pathname==='/auth/v1/user')return Response.json({id:db.user});
      if(pathname==='/rest/v1/rpc/rp_reserve_ai_test'){
        const req=JSON.parse(options.body);
        if(req.p_user!==user||req.p_price!==price.id||req.p_plan!==plan)throw new Error('Invalid reservation');
        if(req.p_retire){
          db.retire.push(req.p_retire);
          const fresh='33333333-3333-4333-8333-333333333333';
          db.attempt={...attempt,id:fresh,status:'reserved',session_id:null};
          Object.assign(session,{status:'open',id:'cs_test_new',payment_status:'unpaid',
            client_reference_id:fresh,metadata:{...metadata,rp_attempt_id:fresh},url:redirect.replace(sid,'cs_test_new')});
        }
        return Response.json([db.attempt]);
      }
      if(pathname==='/rest/v1/rp_stripe_test_checkouts'){
        if(options.method==='PATCH'&&searchParams.get('id')==='eq.'+db.attempt.id){
          Object.assign(db.attempt,JSON.parse(options.body));
          return Response.json([db.attempt]);
        }
        if(searchParams.get('retired_at')==='is.null'&&searchParams.get('user_id')==='eq.'+user)return Response.json([db.attempt]);
      }
    }
    throw new Error('Unexpected external request');
  });
  return {db,price,attempt,session,charge,invoice,sub,complete};
}
const post=(body={plan:'basic_monthly'},source=origin)=>POST(new NextRequest(origin+'/api/billing/stripe/checkout',{
  method:'POST',headers:{origin:source,authorization:'Bearer fixture','content-type':'application/json'},body:JSON.stringify(body),
}));
const status=async(source=origin)=>GET(new NextRequest(source+'/api/billing/stripe/status?stripe=returned&paid=true',{
  headers:{authorization:'Bearer fixture'},
})).then(r=>r.json());

for(const plan of ['basic_monthly','pro_monthly']){
  test(plan+' links and resumes one checkout, then verifies a paid test period without a webhook',async t=>{
    const {db,attempt,complete,sub}=fixture(t,plan);
    assert.deepEqual(await (await post({plan})).json(),{url:redirect,testMode:true});
    assert.equal(attempt.session_id,sid);
    assert.equal((await post({plan})).status,200);
    assert.equal(db.creates.length,1);
    const {body,headers}=db.creates[0];
    assert.equal(headers['Idempotency-Key'],'rp_test_checkout_'+id);
    assert.equal(body.get('success_url'),origin+'/membership?stripe=returned');
    assert.equal(body.get('cancel_url'),origin+'/membership?stripe=cancelled');
    assert.equal(body.get('metadata[rp_user_id]'),user);
    assert.equal(body.get('subscription_data[metadata][rp_user_id]'),user);
    assert.equal(body.get('line_items[0][price]'),attempt.price_id);
    assert.equal((await status()).testAccess,null);
    complete();
    const verified=await status();
    assert.deepEqual(verified.testAccess,{tier:plan.split('_')[0],expiresAt:new Date(sub.current_period_end*1000).toISOString(),cancelAtPeriodEnd:false});
    assert.equal(verified.attempt.status,'test_paid');
    assert.equal(JSON.stringify(verified).includes(sid),false);
    assert.equal((await post({plan})).status,409);
    assert.equal(db.creates.length,1);
  });
}
test('forged origin, account, price, URL, session and old reservations fail closed',async t=>{
  const {db,price,attempt,session}=fixture(t);
  assert.equal((await post({plan:'basic_monthly',amount:1})).status,400);
  assert.equal((await post(undefined,'https://other.example')).status,403);
  assert.equal((await status('https://other.example')).eligible,false);
  db.user=id;
  assert.equal((await post()).status,403);
  assert.equal((await status()).eligible,false);
  db.user=user;
  price.unit_amount=1;
  assert.equal((await post()).status,503);
  price.unit_amount=2000;
  attempt.created_at='2020-01-01';
  assert.equal((await post()).status,409);
  assert.equal(db.creates.length,0);
  attempt.created_at=new Date().toISOString();
  session.url='https://checkout.stripe.com/c/pay/cs_test_another';
  assert.equal((await post()).status,502);
  assert.equal(attempt.session_id,null);
});
test('database paid flags never override canceled, stale, unpaid, disputed, refunded or mismatched test periods',async t=>{
  const {attempt,charge,sub,session,invoice,complete}=fixture(t);
  complete();
  attempt.status='test_paid';
  assert.equal((await status()).attempt.status,'test_paid');
  for(const [object,key,bad] of [
    [sub,'status','canceled'],[sub,'status','past_due'],[sub,'cancel_at',1],[sub,'current_period_end',1],
    [sub.metadata,'rp_user_id',id],[session,'id','cs_test_wrong'],[session,'payment_status','unpaid'],
    [session,'livemode',true],[invoice,'paid_out_of_band',true],[invoice,'amount_paid',1],
    [charge,'disputed',true],[charge,'amount_refunded',1],[charge,'paid',false],[charge,'customer','cus_other'],
    [attempt,'user_id',id],[attempt,'subscription_id','sub_other'],
  ]){
    const saved=object[key];
    object[key]=bad;
    assert.equal((await status()).testAccess,null,key);
    object[key]=saved;
  }
  sub.cancel_at_period_end=true;
  assert.equal((await status()).testAccess.cancelAtPeriodEnd,true);
});
for(const terminal of ['expired','canceled']){
  test('verified '+terminal+' checkout can be replaced, preserving the old attempt',async t=>{
    const {db,session,sub,attempt,complete}=fixture(t);
    attempt.session_id=sid;
    if(terminal==='canceled'){complete();sub.status=terminal;}
    else session.status='expired';
    assert.equal((await post()).status,200);
    assert.deepEqual(db.retire,[id]);
    assert.equal(attempt.session_id,sid);
    assert.equal(db.attempt.session_id,'cs_test_new');
  });
}
