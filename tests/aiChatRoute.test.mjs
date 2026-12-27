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
function simulate(t,{tier='pro',reserved=tier,provider='openai'}={}){
  process.env.RP_AI_MODEL_PROVIDER=provider;
  const trace={external:[],persisted:[],reservations:0};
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
      if(pathname==='/rest/v1/rp_ai_knowledge'||pathname==='/rest/v1/memberships')return Response.json([]);
      if(options.body){trace.persisted.push(JSON.parse(options.body));return new Response(null,{status:204});}
    }
    trace.external.push({hostname,payload:options.body&&JSON.parse(options.body)});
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
