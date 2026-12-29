import {supabaseAdmin} from '@/lib/supabaseAdmin';
import {stripeJson,stripeRequest} from '@/lib/stripeSandbox';
import {isId,isUUID,record,stripeCheckoutUrl} from '@/lib/stripeSandboxRules';
import {PACKS,matchesStudio,studioId,studioMeta,studioState,type StudioOrder} from '@/lib/studioOrder';

const select='id,user_id,pack,cents,status,session_id,created_at,checkout_started_at,advance,redeemed_by';
type Reservation=StudioOrder&{checkout_started_at:string|null};
type Row=Record<string,unknown>;
const validSession=(id:unknown):id is string=>isId(id,'cs_test_')&&id.length>8;
const matchOrder=(id:string,user:string)=>'rp_studio_orders?select='+select+'&id=eq.'+id+'&user_id=eq.'+user;

async function readOrder(id:string,user:string){
  const rows=await supabaseAdmin<Reservation[]>(matchOrder(id,user)+'&limit=1',{signal:AbortSignal.timeout(8000)});
  const order=rows[0];
  if(!order||order.id!==id||order.user_id!==user||!Object.hasOwn(PACKS,order.pack)||order.cents!==PACKS[order.pack].cents)return null;
  return order;
}

export function studioParameters(o:StudioOrder,origin:string){
  const back=origin+'/music/submit?studio=';
  const pack=PACKS[o.pack];
  const params=new URLSearchParams({
    mode:'payment',client_reference_id:o.id,
    success_url:back+'returned&order='+o.id,cancel_url:back+'cancelled&order='+o.id,
    'automatic_tax[enabled]':'true',allow_promotion_codes:'false',
    'line_items[0][quantity]':'1',
    'line_items[0][price_data][currency]':'usd',
    'line_items[0][price_data][unit_amount]':String(pack.cents),
    'line_items[0][price_data][tax_behavior]':'inclusive',
    // Automated submission processing. Separate optional editorial advice uses its own product.
    'line_items[0][price_data][product_data][tax_code]':'txcd_10000000',
    'line_items[0][price_data][product_data][name]':'Red Planet Studio · '+pack.label+(o.advance?' prepaid submission credit':' submission')+' (test)',
  });
  for(const [k,v] of Object.entries(studioMeta(o))){
    params.set('metadata['+k+']',v);
    params.set('payment_intent_data[metadata]['+k+']',v);
  }
  return params;
}

// Compare-and-set prevents a checkout from racing a credit redemption.
// Stripe retries use the same key even if the first response or DB write was lost.
export async function startStudioCheckout(config:{secret:string;siteOrigin:string},id:string,user:string){
  const closed=()=>stripeJson({error:'This release is no longer available for test checkout.'},409);
  let order=await readOrder(id,user);
  if(!order)return stripeJson({error:'Release not found.'},404);
  if(order.status==='draft'){
    if(!order.advance&&await findCredit(order))return stripeJson({error:'This package has a prepaid credit. Refresh and use it for this release.'},409);
    if(order.session_id!==null||order.checkout_started_at!==null)return closed();
    await supabaseAdmin(matchOrder(id,user)+'&status=eq.draft&session_id=is.null&checkout_started_at=is.null',{
      method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({status:'checkout',checkout_started_at:new Date().toISOString()}),signal:AbortSignal.timeout(8000),
    });
    order=await readOrder(id,user);
  }
  if(!order||order.status!=='checkout')return closed();
  let session:Row;
  if(order.session_id!==null){
    if(!validSession(order.session_id))return closed();
    session=await stripeRequest(config.secret,'checkout/sessions/'+order.session_id);
  }else{
    // Stay inside Stripe's guaranteed idempotency window for unlinked retries.
    const age=Date.now()-Date.parse(order.checkout_started_at??'');
    if(!Number.isFinite(age)||age< -60000||age>20*3600000)return closed();
    session=await stripeRequest(config.secret,'checkout/sessions',studioParameters(order,config.siteOrigin),'rp_studio_test_'+id);
  }
  if(!matchesStudio(session,order)||!validSession(session.id)||session.status!=='open'||
    !stripeCheckoutUrl(session.url,session.id))return closed();
  if(!order.session_id){
    const linked=await supabaseAdmin<Reservation[]>(matchOrder(id,user)+'&status=eq.checkout&or=(session_id.is.null,session_id.eq.'+session.id+')',{
      method:'PATCH',headers:{Prefer:'return=representation'},
      body:JSON.stringify({session_id:session.id}),signal:AbortSignal.timeout(8000),
    });
    if(linked.length!==1||linked[0]?.session_id!==session.id)return closed();
  }
  return stripeJson({url:session.url,testMode:true});
}

async function findCredit(order:StudioOrder){
  const rows=await supabaseAdmin<Reservation[]>('rp_studio_orders?select='+select+'&user_id=eq.'+order.user_id+
    '&pack=eq.'+order.pack+'&advance=eq.true&status=eq.test_paid&redeemed_by=is.null&limit=1',{signal:AbortSignal.timeout(8000)});
  return rows[0]??null;
}

export async function buyCredit(config:{secret:string;siteOrigin:string},user:string,pack:string){
  const id=await supabaseAdmin<string>('rpc/rp_studio_advance',{method:'POST',signal:AbortSignal.timeout(8000),
    body:JSON.stringify({p_user:user,p_pack:pack})});
  if(!studioId(id))throw Error('Invalid reservation');
  return startStudioCheckout(config,id,user);
}

// The redirect may precede webhook delivery. Use only the account's stored
// Stripe reference and the same settlement checks as the signed webhook.
async function reconcile(secret:string,o:StudioOrder){
  if(!validSession(o.session_id))return null;
  const session=await stripeRequest(secret,'checkout/sessions/'+o.session_id+'?expand[]=line_items');
  if(!matchesStudio(session,o))return null;
  if(session.status==='open')return 'checkout';
  const pi=isId(session.payment_intent,'pi_')?session.payment_intent:null;
  const payment=pi?await stripeRequest(secret,'payment_intents/'+pi+'?expand[]=latest_charge'):null;
  const state=studioState(session,o,payment);
  if(!state)return null;
  if(state!==o.status)await supabaseAdmin('rpc/rp_finish_studio',{method:'POST',signal:AbortSignal.timeout(10000),
    body:JSON.stringify({p_order:o.id,p_user:o.user_id,p_state:state,p_event:'evt_refresh_'+o.session_id+'_'+state,
      p_session:o.session_id,p_intent:pi})});
  return (await readOrder(o.id,o.user_id))?.status??null;
}

export async function verifyStudio(secret:string,id:string,user:string){
  const order=await readOrder(id,user);
  if(!order)return stripeJson({error:'Order unavailable.'},404);
  const state=await reconcile(secret,order);
  if(!state)return stripeJson({error:'Payment could not be verified yet. Refresh your orders.'},409);
  return stripeJson({state,advance:!!order.advance});
}

export async function redeemCredit(secret:string,id:string,user:string){
  const order=await readOrder(id,user);
  const unavailable=()=>stripeJson({error:'No verified credit for this draft. Refresh your orders.'},409);
  if(!order||order.advance||order.status!=='draft'||order.session_id!==null)return unavailable();
  const credit=await findCredit(order);
  if(!credit?.advance||credit.user_id!==user||credit.pack!==order.pack||credit.cents!==order.cents||
    credit.redeemed_by||!studioId(credit.id)||await reconcile(secret,credit)!=='test_paid')return unavailable();
  const queued=await supabaseAdmin<boolean>('rpc/rp_finish_studio',{method:'POST',signal:AbortSignal.timeout(10000),
    body:JSON.stringify({p_order:id,p_user:user,p_state:'redeem',p_session:null,p_intent:null,p_event:'credit_'+credit.id})});
  return queued?stripeJson({submitted:true,usedCredit:true}):unavailable();
}

// Called only by the existing verified test event dispatcher. The signed event
// supplies identifiers, never evidence of payment. Re-read the current objects.
export async function recordStudioEvent(config:{secret:string;allowed:string[]},event:Row,intent:Row|null){
  const object=record(record(event.data).object);
  const meta=record((intent??object).metadata);
  if(event.livemode!==false||!isId(event.id,'evt_')||meta.rp_kind!=='studio_submission'||
    !studioId(meta.rp_order)||!isUUID(meta.rp_user)||!config.allowed.includes(meta.rp_user)){
    return stripeJson({error:'Invalid studio event.'},403);
  }
  const mismatch=()=>stripeJson({error:'Studio payment did not match this order.'},409);
  const o=await readOrder(meta.rp_order,meta.rp_user);
  if(!o||o.pack!==meta.rp_pack||!validSession(o.session_id)||
    (intent?object.payment_intent!==intent.id:object.id!==o.session_id))return mismatch();
  const session=await stripeRequest(config.secret,'checkout/sessions/'+o.session_id+'?expand[]=line_items');
  if(!matchesStudio(session,o))return mismatch();
  const pi=isId(session.payment_intent,'pi_')?session.payment_intent:null;
  if(intent&&intent.id!==pi)return mismatch();
  const payment=intent??(pi?await stripeRequest(config.secret,'payment_intents/'+pi+'?expand[]=latest_charge'):null);
  const state=studioState(session,o,payment);
  if(!state||(event.type==='checkout.session.expired'&&state!=='expired')||
    (event.type==='charge.refunded'&&state!=='refunded'&&state!=='disputed')||
    (event.type==='charge.dispute.created'&&state!=='disputed'))return mismatch();
  const recorded=await supabaseAdmin('rpc/rp_finish_studio',{method:'POST',signal:AbortSignal.timeout(10000),
    body:JSON.stringify({p_order:o.id,p_user:o.user_id,p_state:state,p_event:event.id,p_session:o.session_id,p_intent:pi})});
  return stripeJson({received:true,recorded});
}
