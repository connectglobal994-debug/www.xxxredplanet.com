export type WireSource='noaa'|'nasa';
export type WireItem={id:string;title:string;detail:string;issuedAt:string;source:WireSource;url:string};
export const WIRE_CONFIG={
  noaa:{name:'NOAA Space Weather Prediction Center',url:'https://services.swpc.noaa.gov/products/alerts.json',reference:'https://www.swpc.noaa.gov/products/alerts-watches-and-warnings'},
  nasa:{name:'NASA EONET',url:'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=8&days=7',reference:'https://eonet.gsfc.nasa.gov/'},
} as const;
export type WireFeed={source:WireSource;status:'available'|'unavailable';checkedAt:string;items:WireItem[]};
export function httpsLink(value:unknown):string|null{
  if(typeof value!=='string')return null;
  try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}
}
function record(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==='object'&&!Array.isArray(value);}
function clean(value:unknown,max:number){return typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max):'';}
function timestamp(value:unknown){
  if(typeof value!=='string')return null;
  // SWPC explicitly uses UTC. Do not interpret zone-less feed dates in server local time.
  const iso=/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,3})?$/.test(value)?value.replace(' ','T')+'Z':value;
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(iso))return null;
  const ms=Date.parse(iso);return Number.isFinite(ms)?new Date(ms).toISOString():null;
}
function fresh(issuedAt:string,now:number){const ms=Date.parse(issuedAt);return ms<=now+5*60_000&&ms>=now-8*86400_000;}
function sorted(items:WireItem[]){const seen=new Set<string>();return items.sort((a,b)=>Date.parse(b.issuedAt)-Date.parse(a.issuedAt)).filter(item=>{if(seen.has(item.id))return false;seen.add(item.id);return true;}).slice(0,6);}
export function noaaItems(raw:unknown,now:number):WireItem[]{
  if(!Array.isArray(raw))throw Error('Invalid NOAA payload');
  const items:WireItem[]=[];
  for(const item of raw.slice(0,160)){
    if(!record(item))continue;
    const product=clean(item.product_id,20),issuedAt=timestamp(item.issue_datetime);
    if(!/^[A-Za-z0-9_-]+$/.test(product)||!issuedAt||!fresh(issuedAt,now)||typeof item.message!=='string')continue;
    const headline=item.message.split(/\r?\n/).find(line=>/^(?:(?:CONTINUED|EXTENDED|CANCELLED)\s+)?(?:ALERT|WATCH|WARNING|SUMMARY):/i.test(line.trim()));
    items.push({id:'noaa:'+product+':'+issuedAt,title:clean(headline,180)||'Space weather bulletin '+product,detail:'NOAA bulletin '+product+' · issue time shown. Read the complete official bulletin for validity, conditions and impacts.',issuedAt,source:'noaa',url:WIRE_CONFIG.noaa.reference});
  }
  if(raw.length&&items.length===0&&!raw.some(item=>record(item)&&timestamp(item.issue_datetime)&&typeof item.message==='string'))throw Error('Unrecognized NOAA records');
  return sorted(items);
}
export function nasaItems(raw:unknown,now:number):WireItem[]{
  if(!record(raw)||!Array.isArray(raw.events))throw Error('Invalid NASA EONET payload');
  const items:WireItem[]=[];
  for(const item of raw.events.slice(0,40)){
    if(!record(item)||item.closed!==null||!Array.isArray(item.geometry))continue;
    const id=clean(item.id,100),title=clean(item.title,180);
    if(!id||!title)continue;
    const stamps=item.geometry.map(g=>record(g)?timestamp(g.date):null).filter((v):v is string=>v!==null&&fresh(v,now)).sort().reverse();
    const issuedAt=stamps[0];if(!issuedAt)continue;
    const categories=Array.isArray(item.categories)?item.categories.filter(record).map(c=>clean(c.title,70)).filter(Boolean).slice(0,3).join(', '):'';
    const candidate=httpsLink(item.link);
    const url=candidate&&new URL(candidate).hostname==='eonet.gsfc.nasa.gov'?candidate:WIRE_CONFIG.nasa.reference;
    items.push({id:'nasa:'+id,title,detail:(categories||'Natural event')+' · NASA-curated event metadata; observation time shown.',issuedAt,source:'nasa',url});
  }
  return sorted(items);
}
