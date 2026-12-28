import test from 'node:test';
import assert from 'node:assert/strict';
import {consumeProvider,safeCitations,webAvailable} from '../lib/aiReplyStream.ts';
const stream=events=>{
  const bytes=new TextEncoder().encode(events.map(e=>'data: '+JSON.stringify(e)+'\r\n\r\n').join(''));
  return new ReadableStream({start(c){
    for(let i=0;i<bytes.length;i+=3)c.enqueue(bytes.slice(i,i+3));
    c.close();
  }});
};
const events={
  openai:[
    {type:'response.reasoning_summary_text.delta',delta:'PRIVATE'},
    {type:'response.output_text.delta',delta:'Hello 🙂'},
    {type:'response.completed',response:{output:[]}},
  ],
  anthropic:[
    {type:'content_block_delta',delta:{type:'thinking_delta',thinking:'PRIVATE'}},
    {type:'content_block_delta',delta:{type:'text_delta',text:'Hello 🙂'}},
    {type:'message_delta',delta:{stop_reason:'max_tokens'}},
    {type:'message_stop'},
  ],
  gemini:[{candidates:[{content:{parts:[{thought:true,text:'PRIVATE'},{text:'Hello 🙂'}]},finishReason:'STOP'}]}],
};
for(const [provider,fixture] of Object.entries(events)){
  test(provider+' filters private reasoning, handles split UTF-8 and requires a final event',async()=>{
    const pieces=[];
    const result=await consumeProvider(stream(fixture),provider,t=>pieces.push(t),()=>{});
    assert.equal(pieces.join(''),'Hello 🙂');
    assert.equal(result.reply,pieces.join(''));
    assert.equal(result.outputLimited,provider==='anthropic');
    await assert.rejects(consumeProvider(stream(fixture.slice(0,-1)),provider,()=>{},()=>{}));
    await assert.rejects(consumeProvider(stream([{error:'bad'}]),provider,()=>{},()=>{}));
  });
}
test('web search gate and saved inline citations reject wrong plans, bad URLs and malformed ranges',()=>{
  assert.ok(webAvailable('openai','pro','true'));
  for(const args of [['openai','basic','true'],['openai','pro',true],['anthropic','pro','true']])assert.equal(webAvailable(...args),false);
  const citation={start:1,end:4,title:'Data',url:'https://example.org/docs'};
  for(const fields of [{start:-1},{start:2.5},{end:7},{end:0},{url:'javascript:alert(1)'},{url:'https://abc@example.org/'}]){
    assert.deepEqual(safeCitations([{...citation,...fields}],'Hi [1]'),[]);
  }
  assert.deepEqual(safeCitations([citation,citation],'Hi [1]'),[citation]);
});
