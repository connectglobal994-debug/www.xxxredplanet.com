import type { ReactNode } from 'react';
import {safeCitations} from '@/lib/aiReplyStream';

export default function AnswerText({content,citations}:{content:string;citations?:unknown}){
  const links=safeCitations(citations,content);
  const result:ReactNode[]=[];
  let offset=0;
  for(const link of links){
    if(link.start<offset)continue;
    result.push(content.slice(offset,link.start));
    result.push(<a key={link.start} href={link.url} rel="noopener noreferrer" target="_blank"
      className="text-neonCyan underline underline-offset-4" title={link.title}>
      {content.slice(link.start,link.end)} ↗
    </a>);
    offset=link.end;
  }
  result.push(content.slice(offset));
  return <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{result}</div>;
}
