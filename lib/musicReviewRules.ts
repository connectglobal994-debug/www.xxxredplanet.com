export const REVIEW_CENTS = 1000;
type Row = Record<string,unknown>;
function obj(raw: unknown): Row {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Row : {};
}
export type ReviewCheckout = {
  id:string; submission_id:string; user_id:string; price_id:string;
  session_id:string|null; created_at:string; status:string;
};

export function approvedReviewPrice(raw:unknown, id:string) {
  const p=obj(raw);
  return /^price_[a-zA-Z0-9_]+$/.test(id) && p.id===id && p.active===true && p.livemode===false &&
    p.type==='one_time' && p.currency==='usd' && p.unit_amount===REVIEW_CENTS &&
    p.tax_behavior==='inclusive' && p.billing_scheme==='per_unit' && !p.custom_unit_amount;
}
export function reviewMetadata(order: ReviewCheckout) {
  return {rp_kind:'music_review',rp_review:order.id,rp_submission:order.submission_id,rp_user:order.user_id,rp_price:order.price_id};
}
export function matchesReview(raw:unknown,order:ReviewCheckout) {
  const session=obj(raw),metadata=obj(session.metadata);
  return session.livemode===false && session.mode==='payment' && typeof session.id==='string' &&
    /^cs_test_[a-zA-Z0-9_]+$/.test(session.id) && (!order.session_id || order.session_id===session.id) &&
    session.client_reference_id===order.id && session.amount_total===REVIEW_CENTS &&
    session.amount_subtotal===REVIEW_CENTS && session.currency==='usd' &&
    Object.entries(reviewMetadata(order)).every(([key,value])=>metadata[key]===value);
}
// Only authoritative Stripe state counts. Never accept payment status from the return URL.
export function reviewState(session:Row,order:ReviewCheckout,intent:Row|null) {
  if(!order.session_id || !matchesReview(session,order)) return null;
  const items=obj(session.line_items);
  if(items.has_more!==false || !Array.isArray(items.data) || items.data.length!==1) return null;
  const line=obj(items.data[0]);
  if(line.quantity!==1 || obj(line.price).id!==order.price_id || line.amount_total!==REVIEW_CENTS) return null;
  if(session.status==='expired') return 'expired';
  if(session.status!=='complete') return null;
  if(!intent || session.payment_intent!==intent.id || intent.livemode!==false || intent.currency!=='usd' ||
    intent.amount!==REVIEW_CENTS || obj(intent.metadata).rp_review!==order.id) return null;
  if(intent.status==='canceled'||intent.status==='requires_payment_method') return 'test_failed';
  if(session.payment_status!=='paid'||intent.status!=='succeeded') return 'pending';
  const charge=obj(intent.latest_charge);
  if(intent.amount_received!==REVIEW_CENTS||charge.payment_intent!==intent.id||charge.paid!==true ||
    charge.livemode!==false || charge.currency!=='usd' || charge.amount!==REVIEW_CENTS) return null;
  if(charge.disputed===true) return 'test_disputed';
  if(typeof charge.amount_refunded!=='number' || charge.disputed!==false) return null;
  return charge.amount_refunded>0?'test_refunded':'test_paid';
}
