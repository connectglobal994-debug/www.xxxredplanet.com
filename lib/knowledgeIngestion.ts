// Shared, deterministic import and retrieval limits. No model calls or file execution.
export const KNOWLEDGE_LIMIT = 300_000;
export const ACADEMY_LIMIT = 30_000;
export const MAX_JSON_BYTES = 1_500_000;
export const PAGE_SIZE = 50;
export const BATCH_PREFIX = 'rp-batch:';
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const BATCH_TAG = /^rp-batch:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class InputError extends Error {}
export function cleanValue(value: unknown, max: number) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
export function validatedText(value: unknown, max = KNOWLEDGE_LIMIT) {
  if (typeof value !== 'string') throw new InputError('Provide UTF-8 text content.');
  const text = value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (text.length < 30) throw new InputError('Enter at least 30 characters of content.');
  if (text.length > max) throw new InputError('Content exceeds the ' + max.toLocaleString('en-US') + '-character limit. Split the file before importing.');
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new InputError('The file contains binary or unsupported control characters.');
  return text;
}
export function validatedTitle(value: unknown) {
  if (typeof value !== 'string' || value.trim().length < 3 || value.trim().length > 180) throw new InputError('Provide a title between 3 and 180 characters.');
  return value.trim();
}
export function validSourceUrl(value: string) {
  if (!value) return true;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; }
  catch { return false; }
}
export function validatedTags(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string').map(v=>v.trim().slice(0,40)).filter(v=>v && !v.toLowerCase().startsWith(BATCH_PREFIX)))].slice(0,19) : [];
}
// Keep whole words where possible, preserve all non-boundary content, and ensure
// each database row satisfies its minimum-length constraint (Unicode code points).
export function splitKnowledge(text: string): string[] {
  const points = Array.from(validatedText(text));
  const sections: string[] = [];
  let start = 0;
  while (start < points.length) {
    let end = Math.min(start + 3400, points.length);
    if (end < points.length) {
      const earliest = end - 450;
      while (end > earliest && !/\s/u.test(points[end] ?? "")) end--;
      if (end === earliest) end = Math.min(start+3400,points.length);
    }
    const section = points.slice(start,end).join('').trim();
    if (section) {
      if (Array.from(section).length < 30 && sections.length) sections[sections.length-1] = (sections[sections.length-1] ?? '') + '\n' + section;
      else sections.push(section);
    }
    start = end;
  }
  if (!sections.length || sections.some(s=>Array.from(s).length<30 || s.length>10000)) throw new InputError('Content cannot be divided into valid searchable sections.');
  return sections;
}
export function sectionTitle(title: string, part: number, total: number) {
  if (total === 1) return title;
  const suffix = ' · Part ' + part + '/' + total;
  return Array.from(title).slice(0,180-suffix.length).join('')+suffix;
}
export async function boundedJson(request: Request, limit = MAX_JSON_BYTES): Promise<Record<string,unknown>> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new InputError('Send a JSON request.');
  const declared=Number(request.headers.get('content-length')||0);
  if(declared>limit) throw new InputError('The upload exceeds the request size limit.');
  const reader=request.body?.getReader();
  if(!reader)throw new InputError('A JSON request body is required.');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let bytes=0,raw='';
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      bytes+=value.byteLength;
      if(bytes>limit){await reader.cancel();throw new InputError('The upload exceeds the request size limit.');}
      raw+=decoder.decode(value,{stream:true});
    }
    raw+=decoder.decode();
    const parsed:unknown=JSON.parse(raw);
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new InputError('Expected a JSON object.');
    return parsed as Record<string,unknown>;
  }catch(e){if(e instanceof InputError)throw e;throw new InputError('A valid UTF-8 JSON object is required.');}
  finally{reader.releaseLock();}
}
export function pageOffset(value: string|null) {
  const page=Number(value??'0');
  return Number.isSafeInteger(page)&&page>=0&&page<=10000?page*PAGE_SIZE:0;
}

const STOP=new Set('about after again also and are ask can could did does for from give have help how into its just more please show that the their them then there these this those what when where which who why will with would you your tell explain study one concept question practice teach lesson'.split(' '));
export function queryTerms(query: string, limit=12) {
  return [...new Set(query.slice(0,1000).toLowerCase().match(/[\p{L}\p{N}]{3,40}/gu)??[])].filter(term=>!STOP.has(term)).slice(0,limit);
}
export function knowledgeSearch(query:string) {
  return queryTerms(query).join(' OR ');
}
export function teamSearch(query:string) {
  const terms=queryTerms(query,6);
  return terms.length?'('+terms.flatMap(t=>['title.ilike.*'+t+'*','course_code.ilike.*'+t+'*','body.ilike.*'+t+'*']).join(',')+')':'';
}
type Reference={title:string;body:string;course_code?:string};
export function rankReferences<T extends Reference>(rows:T[],query:string,limit=4) {
  const terms=queryTerms(query);
  return rows.map((row,index)=>{
    const title=row.title.toLowerCase(),body=row.body.toLowerCase(),code=(row.course_code??'').toLowerCase();
    const score=terms.reduce((sum,t)=>sum+(title.includes(t)?8:0)+(code.includes(t)?6:0)+(body.includes(t)?2:0),0);
    return {row,score,index};
  }).sort((a,b)=>b.score-a.score||a.index-b.index).slice(0,limit).map(r=>r.row);
}
// Retrieve the most relevant window instead of dropping everything after 5,000 characters.
export function referenceExcerpt(body:string,query:string,max=3000) {
  if(body.length<=max)return body;
  const lower=body.toLowerCase(), terms=queryTerms(query);
  const candidates=[0,...terms.map(t=>lower.indexOf(t)).filter(p=>p>=0).map(p=>Math.max(0,p-250))];
  let best=0, bestScore=-1;
  for(const pos of candidates){
    const end=Math.min(lower.length,pos+max);
    const window=lower.slice(pos,end);
    const score=terms.reduce((n,t)=>n+(window.includes(t)?1:0),0);
    if(score>bestScore){best=pos;bestScore=score;}
  }
  const end=Math.min(body.length,best+max);
  return (best>0?'…':'')+body.slice(best,end)+(end<body.length?'…':'');
}
