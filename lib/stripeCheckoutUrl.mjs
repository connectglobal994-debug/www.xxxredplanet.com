// Share one browser-safe guard across membership, submission and review checkout.
// A trusted redirect is only a destination. It never establishes payment status.
/**
 * @param {unknown} value
 * @param {unknown} [expectedSession]
 * @returns {value is string}
 */
export function stripeCheckoutUrl(value,expectedSession){
  if(typeof value!=='string')return false;
  try{
    const url=new URL(value);
    if(url.origin!=='https://checkout.stripe.com'||url.username||url.password)return false;
    const match=/^\/(?:c|g)\/pay\/(cs_test_[A-Za-z0-9_]+)$/.exec(url.pathname);
    return !!match&&(expectedSession===undefined||match[1]===expectedSession);
  }catch{return false;}
}
