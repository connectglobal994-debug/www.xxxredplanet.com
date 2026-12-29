import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {NextRequest} from 'next/server.js';
import {PLAN_LIMITS} from '../lib/aiModelAccess.ts';

// Resolve project aliases the same way Next does, with synthetic credentials.
// Each test installs a fetch stub before invoking the Next.js handler.
Object.assign(process.env,{
  VERCEL_ENV:'preview',SUPABASE_URL:'https://fixture.invalid',
  SUPABASE_SECRET_KEY:'sb_secret_synthetic',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic',
  RP_AI_MODEL_ENABLED:'true', RP_AI_MULTIMODAL_ENABLED:'true',RP_AI_GLOBAL_DAILY_REQUEST_LIMIT:'40',
  OPENAI_MODEL:'test',GEMINI_MODEL:'test',OPENAI_API_KEY:'synthetic',GEMINI_API_KEY:'synthetic',
});
const hook=registerHooks({resolve(specifier,context,next){
  if(specifier.startsWith('@/lib/'))return {shortCircuit:true,url:new URL('../'+specifier.slice(2)+'.ts',import.meta.url).href};
  return next(specifier==='next/server'?'next/server.js':specifier,context);
}});
const {POST}=await import('../app/api/chat/route.ts');
const {GET}=await import('../app/api/chat/status/route.ts');
const {POST:signUpload}=await import('../app/api/ai/attachments/upload-url/route.ts');
const {POST:finalize}=await import('../app/api/ai/attachments/route.ts');
hook.deregister();

const userId='11111111-1111-4111-8111-111111111111',conversationId='22222222-2222-4222-8222-222222222222';
const photo=Buffer.from('ffd8ffc0000b080001000101011100ffda0008010100003f0000ffd9','hex').toString('base64');
const question={conversationId,messages:[{role:'user',content:'Explain these lines'}],photo,allowExternalLLM:true,allowMediaProcessing:true,mediaProvider:'openai'};
function request(body){
  return new NextRequest('https://redplanet.test/api/chat',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer fixture'},body:JSON.stringify(body)});
}
function simulate(t,{tier='pro',reserved=tier,provider='openai',events=null,member=null,storedSize=0,knowledge=[]}={}){
  process.env.RP_AI_MODEL_PROVIDER=provider;
  const trace={search:[],external:[],persisted:[],reservations:0};
  const access=plan=>({tier:plan,...PLAN_LIMITS[plan],minuteUsed:0,dayUsed:0,resetAt:'2027-01-01T00:00:00Z'});
  t.mock.method(globalThis,'fetch',async(url,options={})=>{
    const {hostname,pathname}=new URL(url);
    if(hostname==='fixture.invalid'){
      if(pathname==='/auth/v1/user')return Response.json({id:userId});
      if(pathname==='/rest/v1/rpc/rp_ai_model_access')return Response.json(access(tier));
      if(pathname==='/rest/v1/rpc/rp_ai_reserve_model'){
        trace.reservations++;
        return Response.json({...access(reserved),allowed:true});
      }
      if(pathname==='/rest/v1/rp_ai_conversations'&&!options.body)return Response.json([{id:conversationId}]);
      if(pathname==='/rest/v1/rp_ai_knowledge'){
        trace.search.push(new URL(url).searchParams);
        return Response.json(knowledge);
      }
      if(pathname==='/rest/v1/rp_training_materials')return Response.json([]);
      if(pathname==='/rest/v1/memberships')return Response.json(member?[{
        status:'active',plan_code:member+'_monthly',current_period_start:'2020-01-01T00:00:00Z',current_period_end:'2099-01-01T00:00:00Z',
      }]:[]);
      if(pathname.startsWith('/storage/v1/object/upload/sign/rp-ai-private/'))return Response.json({url:pathname+'?token=test-only'});
      if(pathname.startsWith('/storage/v1/object/info/rp-ai-private/'))return Response.json({metadata:{mimetype:'audio/wav',size:storedSize}});
      if(pathname==='/rest/v1/rp_ai_attachments'&&options.body){
        trace.persisted.push(JSON.parse(options.body));
        return Response.json([{id:'33333333-3333-4333-8333-333333333333',...JSON.parse(options.body)}]);
      }
      if(options.body){trace.persisted.push(JSON.parse(options.body));return new Response(null,{status:204});}
    }
    trace.external.push({hostname,payload:options.body&&JSON.parse(options.body)});
    if(events)return new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}});
    if(hostname==='api.openai.com')return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'Example answer'}]}]});
    if(hostname==='generativelanguage.googleapis.com')return Response.json({candidates:[{content:{parts:[{text:'Example answer'}]}}]});
    throw Error('Unexpected request');
  });
  return trace;
}
for(const provider of ['openai','gemini']){
  test(provider+' sends a Pro image only in the current turn and omits image bytes from saved history',async t=>{
    const trace=simulate(t,{provider});
    const status=await (await GET(request({}))).json();
    assert.equal(status.imageModeAvailable,true);
    assert.equal(status.mediaModeAvailable,provider==='gemini');
    const response=await POST(request({...question,mediaProvider:provider}));
    assert.equal(response.status,200);
    assert.equal((await response.json()).reply,'Example answer');
    assert.equal(trace.external.length,1);
    assert.equal(trace.reservations,1);
    assert.equal(trace.persisted[0].metadata.photoShared,true);
    assert.equal(JSON.stringify(trace.persisted).includes(photo),false);
    const payload=trace.external[0].payload;
    if(provider==='openai'){
      assert.equal(payload.input.at(-1).content[1].image_url,'data:image/jpeg;base64,'+photo);
      assert.equal(payload.store,false);
    }else assert.deepEqual(payload.contents.at(-1).parts[1].inlineData,{mimeType:'image/jpeg',data:photo});
  });
}
test('unverified tier, stale provider choice, no consent and malformed image never reach the provider',async t=>{
  const trace=simulate(t);
  for(const [changes,status] of [[{allowMediaProcessing:false},403],[{allowExternalLLM:false},403],[{mediaProvider:'gemini'},403],[{photo:'invalid'},400]]){
    assert.equal((await POST(request({...question,...changes}))).status,status);
  }
  assert.equal(trace.external.length,0);
  assert.equal(trace.reservations,0);
  assert.equal(trace.persisted.length,0);
});
test('a forged client plan cannot enable Pro photos or larger private uploads',async t=>{
  const trace=simulate(t,{tier:'basic'});
  assert.equal((await (await GET(request({}))).json()).imageModeAvailable,false);
  assert.equal((await POST(request({...question,tier:'pro'}))).status,403);
  const meta={conversationId,objectPath:userId+'/'+conversationId+'/33333333-3333-4333-8333-333333333333-voice.wav',contentType:'audio/wav',size:4000000,fileName:'voice.wav',tier:'pro'};
  assert.equal((await signUpload(request(meta))).status,403);
  assert.equal((await finalize(request(meta))).status,403);
  assert.equal(trace.external.length,0);
  assert.equal(trace.reservations,0);
});
test('a downgrade between access check and reservation stops media forwarding',async t=>{
  const trace=simulate(t,{reserved:'basic'});
  assert.equal((await POST(request(question))).status,403);
  assert.equal(trace.reservations,1);
  assert.equal(trace.external.length,0);
});
test('workspace shortcuts run without an external model or usage charge',async t=>{
  const trace=simulate(t,{tier:'free'});
  const response=await POST(request({conversationId,messages:[{role:'user',content:'Where can I submit music?'}]}));
  assert.equal(response.status,200);
  assert.equal((await response.json()).destination,'/music/submit');
  assert.equal(trace.external.length,0);
  assert.equal(trace.reservations,0);
});

const webRequest={conversationId,allowExternalLLM:true,stream:true,webSearch:true,messages:[
  {role:'user',content:'prior message'},{role:'assistant',content:'prior reply'},{role:'user',content:'Latest news in Nairobi?'},
]};
test('web search is off by default and disabled on downgrade, old clients and attachments',async t=>{
  const trace=simulate(t,{reserved:'basic'});
  const old=process.env.RP_AI_WEB_SEARCH_ENABLED;
  try{
    delete process.env.RP_AI_WEB_SEARCH_ENABLED;
    assert.equal((await POST(request(webRequest))).status,403);
    process.env.RP_AI_WEB_SEARCH_ENABLED='true';
    assert.equal((await POST(request({...webRequest,stream:false}))).status,403);
    assert.equal((await POST(request({...webRequest,attachmentIds:[userId]}))).status,403);
    assert.equal((await POST(request(webRequest))).status,403);
    assert.equal(trace.reservations,1);
    assert.equal(trace.external.length,0);
  }finally{
    if(old===undefined)delete process.env.RP_AI_WEB_SEARCH_ENABLED;else process.env.RP_AI_WEB_SEARCH_ENABLED=old;
  }
});
test('one standalone Pro search reserves quota, streams public text, persists inline citations and excludes history',async t=>{
  const events=[
    {type:'response.web_search_call.searching'},
    {type:'response.reasoning.delta',delta:'PRIVATE'},
    {type:'response.output_text.delta',delta:'See '},
    {type:'response.output_text.delta',delta:'[1]'},
    {type:'response.completed',response:{output:[{type:'message',content:[
      {type:'output_text',text:'See [1]',annotations:[{type:'url_citation',start_index:4,end_index:7,url:'https://example.org/a',title:'Test'}]},
    ]}]}},
  ];
  const trace=simulate(t,{events});
  const old=process.env.RP_AI_WEB_SEARCH_ENABLED;
  try{
    process.env.RP_AI_WEB_SEARCH_ENABLED='true';
    const r=await POST(request(webRequest));
    const body=await r.text();
    assert.equal(r.status,200);
    assert.match(r.headers.get('content-type'),/ndjson/);
    assert.doesNotMatch(body,/PRIVATE|synthetic/);
    const messages=body.trim().split('\n').map(line=>JSON.parse(line));
    assert.deepEqual(messages.map(m=>m.event),['start','search','text','text','done']);
    assert.equal(messages.at(-1).citations[0].url,'https://example.org/a');
    assert.equal(trace.reservations,1);
    assert.equal(trace.external.length,1);
    const payload=trace.external[0].payload;
    assert.equal(payload.max_tool_calls,1);
    assert.equal(payload.stream,true);
    assert.deepEqual(payload.input,webRequest.messages.slice(-1));
    const assistant=trace.persisted.find(m=>m.role==='assistant');
    assert.deepEqual(assistant.metadata.citations,messages.at(-1).citations);
    assert.equal(assistant.content,'See [1]');
  }finally{
    if(old===undefined)delete process.env.RP_AI_WEB_SEARCH_ENABLED;else process.env.RP_AI_WEB_SEARCH_ENABLED=old;
  }
});
test('truncated provider SSE never persists a successful answer or retries the request',async t=>{
  const trace=simulate(t,{events:[{type:'response.output_text.delta',delta:'Partial'}]});
  const response=await POST(request({...webRequest,webSearch:false}));
  const body=await response.text();
  assert.match(body,/interrupted/);
  assert.equal(trace.persisted.some(m=>m.role==='assistant'),false);
  assert.equal(trace.external.length,1);
  assert.equal(trace.reservations,1);
});

for(const [member,max] of [['basic',6],['pro',20]]){
  test(member+' private voice upload checks ownership and actual storage size before saving',async t=>{
    const size=max*1024*1024;
    const trace=simulate(t,{tier:member,member,storedSize:size});
    const meta={conversationId,contentType:'audio/wav',fileName:'voice.wav',size};
    const signed=await signUpload(request(meta));
    assert.equal(signed.status,200);
    const intent=await signed.json();
    assert.ok(intent.objectPath.startsWith(userId+'/'+conversationId+'/'));
    const info={...meta,objectPath:intent.objectPath};
    assert.equal((await finalize(request({...info,objectPath:intent.objectPath.replace(userId,conversationId)}))).status,403);
    assert.equal((await finalize(request({...info,size:size-1}))).status,400);
    assert.equal(trace.persisted.length,0);
    assert.equal((await finalize(request(info))).status,201);
    assert.equal(trace.persisted[0].byte_size,size);
    assert.equal(trace.persisted[0].owner_user_id,userId);
    assert.equal(trace.external.length,0);
    assert.equal(trace.reservations,0);
    assert.equal((await signUpload(request({...meta,size:size+1}))).status,member==='basic'?403:400);
  });
}

const textQuestion=content=>({conversationId,messages:[{role:'user',content}]});
test('published knowledge reaches reference and model answers through the PostgREST web search operator',async t=>{
  const body='Office opens at noon.';
  const trace=simulate(t,{knowledge:[{body,title:'Reception hours',source_name:'Team guide',source_url:null}]});
  const query=textQuestion('When does the office open?');
  const reference=await (await POST(request(query))).json();
  assert.match(reference.reply,/Office opens at noon/);
  assert.equal(reference.sources[0].title,'Reception hours');
  assert.equal(trace.reservations,0);
  assert.equal(trace.external.length,0);
  const model=await (await POST(request({...query,allowExternalLLM:true,modelProvider:'openai'}))).json();
  assert.equal(model.sources[0].title,'Reception hours');
  assert.match(trace.external[0].payload.instructions,/Office opens at noon/);
  assert.equal(trace.search.length,2);
  for(const params of trace.search){
    assert.equal(params.get('status'),'eq.published');
    assert.equal(params.get('search_vector'),'wfts(english).office OR open');
  }
});
test('a provider change between consent and send requires fresh approval',async t=>{
  const trace=simulate(t);
  const response=await POST(request({...textQuestion('A question'),allowExternalLLM:true,modelProvider:'gemini'}));
  assert.equal(response.status,409);
  assert.equal(trace.reservations,0);
  assert.equal(trace.external.length,0);
});
test('paid membership cannot switch on a paused model, but the studio guide remains usable',async t=>{
  const trace=simulate(t,{tier:'pro'});
  const previous=process.env.RP_AI_MODEL_ENABLED;
  try{
    process.env.RP_AI_MODEL_ENABLED='false';
    const status=await (await GET(request({}))).json();
    assert.equal(status.modelModeAvailable,false);
    assert.match(status.modelNotice,/switched off/);
    const guide=await (await POST(request(textQuestion('How much does it cost to submit an album?')))).json();
    assert.equal(guide.destination,'/music/submit');
    assert.match(guide.reply,/\$5.*single,\s*\$10.*album.*\$20/s);
    assert.equal(trace.reservations,0);
    assert.equal(trace.external.length,0);
  }finally{process.env.RP_AI_MODEL_ENABLED=previous;}
});
