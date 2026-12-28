// Only public answer text crosses the stream boundary. Provider diagnostics,
// reasoning, tool inputs and raw event payloads never enter the browser.
import type {AIProviderId} from './aiModelAccess';

export type Citation={start:number;end:number;url:string;title:string};
export type ReplyResult={reply:string;outputLimited:boolean;citations:Citation[]};

// Validate saved metadata as well as the original provider annotation.
export function safeCitations(values:unknown,text:string):Citation[]{
  if(!Array.isArray(values))return [];
  const checked:Citation[]=[];
  for(const item of values.slice(0,40)){
    if(!item||typeof item!=='object')continue;
    const {start,end,url,title}=item;
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<=start||end>text.length||
       typeof url!=='string'||url.length>2048||!url.startsWith('https://'))continue;
    try{
      const parsed=new URL(url);
      if(parsed.username||parsed.password)continue;
      checked.push({start,end,url:parsed.href,title:typeof title==='string'?title.slice(0,180):parsed.hostname});
    }catch{continue;}
  }
  return checked.sort((a,b)=>a.start-b.start).filter((c,i,sorted)=>!i||c.start>=sorted[i-1]!.end);
}

export function webAvailable(provider:unknown,tier:unknown,flag:unknown){
  return provider==='openai'&&tier==='pro'&&flag==='true';
}

// Enforce a bound even if an upstream never ends a line. Split UTF-8
// characters and CRLF boundaries may arrive across independent TCP chunks.
export async function* replyLines(body:ReadableStream<Uint8Array>){
  const reader=body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let carry='',total=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.byteLength;
      if(total>4_000_000)throw Error('Answer stream too large');
      carry+=decoder.decode(value,{stream:true});
      const lines=carry.split('\n');
      carry=lines.pop()??'';
      for(const line of lines)yield line.replace(/\r$/,'');
      if(carry.length>512000)throw Error('Answer event too large');
    }
    carry+=decoder.decode();
    if(carry)yield carry;
  }finally{
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

export async function consumeProvider(body:ReadableStream<Uint8Array>,provider:AIProviderId,
  emit:(text:string)=>void,searching:()=>void):Promise<ReplyResult>{
  let reply='',limited=false,finished=false;
  const annotations:Citation[]=[];
  function append(text:unknown){
    if(typeof text!=='string'||!text)return;
    const part=text.slice(0,20000-reply.length);
    if(part.length<text.length)limited=true;
    if(part){reply+=part;emit(part);}
  }
  for await(const line of replyLines(body)){
    if(!line.startsWith('data:'))continue;
    const data=line.slice(5).trim();
    if(!data||data==='[DONE]')continue;
    const event=JSON.parse(data);
    if(event.error||event.type==='error'||event.type==='response.failed')throw Error('Provider stopped');
    if(provider==='openai'){
      if(event.type==='response.web_search_call.searching')searching();
      if(event.type==='response.output_text.delta'||event.type==='response.refusal.delta')append(event.delta);
      if(event.type==='response.completed'||event.type==='response.incomplete'){
        limited ||= event.type==='response.incomplete';
        let offset=0;
        for(const message of event.response?.output??[]){
          if(message.type!=='message')continue;
          for(const part of message.content??[]){
            if(part.type!=='output_text'||typeof part.text!=='string')continue;
            // Only link annotations matching the exact text shown to the user.
            if(reply.slice(offset,offset+part.text.length)===part.text){
              for(const mark of part.annotations??[]){
                if(mark.type!=='url_citation'||!Number.isInteger(mark.start_index)||!Number.isInteger(mark.end_index))continue;
                annotations.push({start:offset+mark.start_index,end:offset+mark.end_index,url:mark.url,title:mark.title});
              }
            }
            offset+=part.text.length;
          }
        }
        finished=true;
      }
    }else if(provider==='anthropic'){
      if(event.type==='content_block_delta'&&event.delta?.type==='text_delta')append(event.delta.text);
      if(event.type==='message_delta'&&event.delta?.stop_reason==='max_tokens')limited=true;
      finished=event.type==='message_stop';
    }else{
      const candidate=event.candidates?.[0];
      for(const part of candidate?.content?.parts??[])if(!part.thought)append(part.text);
      if(candidate?.finishReason){
        if(!['STOP','MAX_TOKENS'].includes(candidate.finishReason))throw Error('Generation stopped');
        limited ||= candidate.finishReason==='MAX_TOKENS';
        finished=true;
      }
    }
    if(finished)break;
  }
  if(!finished||!reply.trim())throw Error('Incomplete answer');
  return {reply,outputLimited:limited,citations:safeCitations(annotations,reply)};
}
