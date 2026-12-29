export const PACKS = {
  single: {label:'Single', detail:'One song', cents:500, albums:1, max:1},
  album: {label:'Album', detail:'One release · up to 10 songs', cents:1000, albums:1, max:10},
  double: {label:'Two albums', detail:'Up to 10 songs each', cents:2000, albums:2, max:10}
} as const;
export type Pack=keyof typeof PACKS;
export const packs=Object.keys(PACKS) as Pack[];
export function studioId(v:unknown):v is string{
  return typeof v==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
}
function row(v:unknown):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid release.');
  return v as Record<string,unknown>;
}
function text(v:unknown,max:number,min=0){
  if(typeof v!=='string'||v.trim().length<min||v.length>max||v.includes('\0'))throw Error('Check the titles, credits and artist name.');
  return v.trim();
}
export function parseOrder(raw:unknown,user:string){
  const o=row(raw);
  if(!studioId(o.id)||typeof o.pack!=='string'||!Object.hasOwn(PACKS,o.pack)||
    Object.keys(o).some(k=>!['id','pack','artist','albums','genre','date','notes','disclosure','ai','rights','downloads'].includes(k)))
    throw Error('Choose a studio package.');
  const pack=o.pack as Pack,plan=PACKS[pack];
  if(o.rights!==true||typeof o.ai!=='boolean'||typeof o.downloads!=='boolean'||(pack==='single'&&o.downloads))throw Error('Check your release permissions.');
  const date=text(o.date,10);
  if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))throw Error('Choose a valid date.');
  if(!Array.isArray(o.albums)||o.albums.length!==plan.albums)throw Error('Check the number of albums.');
  const ids=new Set([o.id]);
  const albums=o.albums.map(v=>{
    const a=row(v);
    if(!studioId(a.id)||ids.has(a.id)||!Array.isArray(a.tracks)||a.tracks.length<1||a.tracks.length>plan.max)
      throw Error('Add an audio file for each track within the package limit.');
    ids.add(a.id);
    const tracks=a.tracks.map(x=>{
      const t=row(x);
      if(!studioId(t.id)||ids.has(t.id)||typeof t.path!=='string'||!t.path.startsWith(user+'/'+t.id+'/')||
        !/^audio[.](mp3|mp4|m4a|aac|ogg|flac|webm|wav)$/.test(t.path.split('/').slice(2).join('/')))
        throw Error('One of the private audio files is invalid.');
      ids.add(t.id);
      return {id:t.id,title:text(t.title,160,1),path:t.path};
    });
    const art=a.art;
    if(art!==null&&(typeof art!=='string'||!art.startsWith(user+'/'+tracks[0]!.id+'/')||!/^artwork[.](jpeg|jpg|webp|png)$/.test(art.split('/').slice(2).join('/'))))
      throw Error('Cover artwork does not belong to this release.');
    return {id:a.id,title:pack==='single'?tracks[0]!.title:text(a.title,160,1),art,tracks};
  });
  return {id:o.id,pack,cents:plan.cents,artist:text(o.artist,120,2),albums,genre:text(o.genre,100),date,
    notes:text(o.notes,3000),disclosure:text(o.disclosure,1200),ai:o.ai,rights:true,downloads:o.downloads};
}
export type Manifest=ReturnType<typeof parseOrder>;
export type StudioOrder={advance?:boolean;redeemed_by?:string|null;id:string;user_id:string;pack:Pack;cents:number;status:string;session_id:string|null;created_at:string};
export function studioMeta(o:StudioOrder){
  return {rp_kind:'studio_submission',rp_order:o.id,rp_user:o.user_id,rp_pack:o.pack,...(o.advance?{rp_credit:'yes'}:{})};
}
type Row=Record<string,unknown>;
function matches(raw:unknown,o:StudioOrder) {
  const fields=(raw&&typeof raw==='object'?raw:{}) as Row;
  return Object.entries(studioMeta(o)).every(([k,v])=>fields[k]===v);
}
export function matchesStudio(s:Row,o:StudioOrder) {
  return Object.hasOwn(PACKS,o.pack)&&PACKS[o.pack].cents===o.cents&&s.livemode===false&&s.mode==='payment'&&
    typeof s.id==='string'&&/^cs_test_[a-zA-Z0-9_]+$/.test(s.id)&&(!o.session_id||s.id===o.session_id)&&
    s.client_reference_id===o.id&&s.currency==='usd'&&s.amount_total===o.cents&&s.amount_subtotal===o.cents&&matches(s.metadata,o);
}
export function studioState(s:Row,o:StudioOrder,i:Row|null){
  if(!o.session_id||!matchesStudio(s,o))return null;
  if(s.status==='expired')return 'expired';
  if(s.status!=='complete'||!i||s.payment_intent!==i.id||i.livemode!==false||i.amount!==o.cents||
    i.currency!=='usd'||!matches(i.metadata,o))return null;
  const lines=s.line_items as {has_more:boolean;data?:{quantity:number;amount_total:number;price?:Row}[]};
  const line=lines?.data?.[0],price=line?.price;
  if(lines?.has_more!==false||lines.data?.length!==1||line?.quantity!==1||line.amount_total!==o.cents||
    price?.unit_amount!==o.cents||price.currency!=='usd'||price.type!=='one_time'||price.livemode!==false||price.tax_behavior!=='inclusive')return null;
  if(i.status==='canceled'||i.status==='requires_payment_method')return 'failed';
  if(i.status!=='succeeded'||s.payment_status!=='paid')return 'pending';
  const c=i.latest_charge as Row;
  if(i.amount_received!==o.cents||!c||c.paid!==true||c.livemode!==false||c.payment_intent!==i.id||
    c.amount!==o.cents||c.currency!=='usd')return null;
  if(c.disputed===true)return 'disputed';
  if(c.disputed!==false||typeof c.amount_refunded!=='number')return null;
  return c.amount_refunded===0?'test_paid':'refunded';
}
