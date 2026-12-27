// Stable, bounded history pages. Cursor values are validated before building PostgREST predicates.
type HistoryColumn = 'created_at' | 'updated_at';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
export type HistoryCursor = { timestamp: string; id: string };
export function parseHistoryCursor(value: string): HistoryCursor | null {
  const parts = value.split('~');
  if (parts.length !== 2) return null;
  const [timestamp, id] = parts;
  if (!timestamp || !id || !STAMP.test(timestamp) || !Number.isFinite(Date.parse(timestamp)) || !UUID.test(id)) return null;
  return {timestamp,id};
}
export function historyQuery(column: HistoryColumn, pageSize: number, cursor: HistoryCursor | null) {
  if (column !== 'created_at' && column !== 'updated_at') throw new Error('Invalid history column');
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new Error('Invalid history page size');
  const params = new URLSearchParams({order:column + '.desc,id.desc',limit:String(pageSize+1)});
  if (cursor) {
    if (!parseHistoryCursor(cursor.timestamp+'~'+cursor.id)) throw new Error('Invalid history cursor');
    const time='"'+cursor.timestamp+'"';
    params.set('or','('+column+'.lt.'+time+',and('+column+'.eq.'+time+',id.lt.'+cursor.id+'))');
  }
  return params;
}
export function historyPage<T extends {id:string; created_at?:string; updated_at?:string}>(rows:T[], column:HistoryColumn, pageSize:number) {
  const items=rows.slice(0,pageSize);
  const last=items.at(-1);
  const key=last ? last[column]+'~'+last.id : '';
  return {items,nextCursor:rows.length>pageSize&&parseHistoryCursor(key)?key:null};
}
export function mergeUniqueHistory<T extends {id:string}>(first: T[], second:T[]) {
  const seen=new Set<string>();
  return [...first,...second].filter(item=>{if(seen.has(item.id))return false; seen.add(item.id);return true;});
}
