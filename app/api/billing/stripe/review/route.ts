import {NextRequest} from 'next/server';
import {supabaseAdmin} from '@/lib/supabaseAdmin';
import {getAuthenticatedUserId} from '@/lib/supabaseUser';
import {getStripeTestConfig,stripeJson,stripeRequest} from '@/lib/stripeSandbox';
import {isId,isUUID,stripeCheckoutUrl} from '@/lib/stripeSandboxRules';
import {approvedReviewPrice,matchesReview,reviewMetadata,type ReviewCheckout} from '@/lib/musicReviewRules';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const table='rp_review_test_checkouts';
const disabled=()=>stripeJson({eligible:false,testMode:true},200);
async function ownedSubmission(user:string,id:string) {
  const rows=await supabaseAdmin<{id:string}[]>(
    'music_submissions?select=id,artist_profiles!inner(owner_user_id)&status=eq.submitted&id=eq.'+
    id+'&artist_profiles.owner_user_id=eq.'+user+'&limit=1');
  return rows[0]?.id===id;
}
async function readOrder(user:string,id:string) {
  const rows=await supabaseAdmin<ReviewCheckout[]>(table+'?user_id=eq.'+user+'&submission_id=eq.'+id+'&limit=1');
  return rows[0];
}
export async function GET(req:NextRequest){
  const config=getStripeTestConfig(req.nextUrl.origin),price=process.env.STRIPE_TEST_PRICE_REVIEW;
  if(!config||!isId(price,'price_'))return disabled();
  const user=await getAuthenticatedUserId(req),id=req.nextUrl.searchParams.get('submissionId');
  if(!isUUID(id)||!isUUID(user)||!config.allowed.includes(user))return disabled();
  try{
    if(!await ownedSubmission(user,id))return disabled();
    const order=await readOrder(user,id);
    return stripeJson({eligible:true,testMode:true,status:order?.status??null});
  }catch{return stripeJson({eligible:false,testMode:true},503);}
}
export async function POST(req:NextRequest) {
  const config=getStripeTestConfig(req.nextUrl.origin),price=process.env.STRIPE_TEST_PRICE_REVIEW;
  if(!config||!isId(price,'price_')||Object.values(config.prices).includes(price))return stripeJson({error:'Review checkout is unavailable.'},503);
  if(req.nextUrl.origin!==config.siteOrigin||req.headers.get('origin')!==config.siteOrigin||req.headers.get('sec-fetch-site')==='cross-site')return stripeJson({error:'Unapproved origin'},403);
  const user=await getAuthenticatedUserId(req);
  if(!isUUID(user)||!config.allowed.includes(user))return stripeJson({error:'Approved test account required'},403);
  const body=await req.json().catch(()=>null);
  const id=body?.submissionId;
  if(!isUUID(id)||Object.keys(body).length!==1)return stripeJson({error:'One submission is required.'},400);
  try{
    if(!await ownedSubmission(user,id))return stripeJson({error:'Submitted track not found.'},404);
    const terms=await stripeRequest(config.secret,'prices/'+price);
    if(!approvedReviewPrice(terms,price))return stripeJson({error:'Price unavailable.'},503);
    await supabaseAdmin(table+'?on_conflict=submission_id',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},
      body:JSON.stringify({user_id:user,submission_id:id,price_id:price})});
    const order=await readOrder(user,id);
    if(!order||order.price_id!==price||order.status!=='reserved')return stripeJson({error:'Check your existing review.'},409);
    let session;
    if(order.session_id){
      session=await stripeRequest(config.secret,'checkout/sessions/'+encodeURIComponent(order.session_id));
    }else{
      if(Date.now()-Date.parse(order.created_at)>20*3600*1000)return stripeJson({error:'Reservation requires review.'},409);
      const url=config.siteOrigin+'/music/submit';
      const params=new URLSearchParams({mode:'payment','automatic_tax[enabled]':'true','line_items[0][price]':price,'line_items[0][quantity]':'1',
        client_reference_id:order.id,success_url:url+'?review=returned',cancel_url:url+'?review=cancelled',allow_promotion_codes:'false'});
      for(const [key,value] of Object.entries(reviewMetadata(order))){
        params.set('metadata['+key+']',value);
        params.set('payment_intent_data[metadata]['+key+']',value);
      }
      session=await stripeRequest(config.secret,'checkout/sessions',params,'rp_test_review_'+order.id);
      if(!matchesReview(session,order)||!isId(session.id,'cs_test_'))throw new Error();
      const linked=await supabaseAdmin<ReviewCheckout[]>(table+'?id=eq.'+order.id+'&or=(session_id.is.null,session_id.eq.'+session.id+')',
        {method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({session_id:session.id})});
      if(linked.length!==1)throw new Error();
    }
    if(!matchesReview(session,order)||session.status!=='open'||!stripeCheckoutUrl(session.url,session.id))return stripeJson({error:'Review checkout is closed.'},409);
    return stripeJson({url:session.url,testMode:true});
  }catch{return stripeJson({error:'Unable to prepare the test review.'},502);}
}
