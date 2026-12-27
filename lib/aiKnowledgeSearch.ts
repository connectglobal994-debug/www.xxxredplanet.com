// Query-aware excerpts from approved published knowledge. No extra model requests.
const STOP=new Set('about after again also and are can could did does for from give have help how into its just more please show that the their them then there these this those what when where which who why with would you your tell explain'.split(' '));
export function knowledgeTerms(question:string):string[]{
  return [...new Set((question.toLowerCase().match(/[\p{L}\p{N}]{3,40}/gu)??[]).filter(term=>!STOP.has(term)))].slice(0,8);
}
export function knowledgeFilter(question:string):string|null{
  const terms=knowledgeTerms(question);
  // Only literal normalized words enter the PostgREST websearch operator.
  return terms.length?'wfts(english).'+terms.map(term=>'"'+term+'"').join(' OR '):null;
}
export function relevantKnowledgeExcerpt(body:string,question:string,max=2600):string{
  if(body.length<=max)return body;
  const terms=knowledgeTerms(question);
  if(!terms.length)return body.slice(0,max);
  const width=Math.max(100,max-6);
  let best=0,score=-1;
  for(let start=0;start<body.length;start+=Math.floor(width/2)){
    const end=Math.min(start+width,body.length);
    const words=new Set(body.slice(start,end).toLowerCase().match(/[\p{L}\p{N}]{3,40}/gu)??[]);
    const value=terms.reduce((sum,term)=>sum+Number(words.has(term)),0);
    if(value>score){score=value;best=start;}
    if(end===body.length)break;
  }
  const end=Math.min(best+width,body.length);
  return (best?'…\n':'')+body.slice(best,end)+(end<body.length?'\n…':'');
}
