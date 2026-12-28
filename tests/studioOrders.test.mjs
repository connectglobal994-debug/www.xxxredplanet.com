import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {registerHooks} from 'node:module';
import {NextRequest} from 'next/server.js';
import {parseOrder} from '../lib/studioOrder.ts';

const user=randomUUID(), origin='https://studio-preview.vercel.app',db='https://jizyoxviuaegmihezaih.supabase.co';
Object.assign(process.env,{VERCEL_ENV:'preview',SUPABASE_URL:db,SUPABASE_SECRET_KEY:'sb_secret_fixture',
  SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture'});
const hook=registerHooks({resolve(name,ctx,next){
 if(name.startsWith('@/lib/'))return {shortCircuit:true,url:new URL('../'+name.slice(2)+'.ts',import.meta.url).href};
 return next(name==='next/server'?'next/server.js':name,ctx);
}});
const studio=await import('../app/api/music/orders/route.ts');
const sign=await import('../app/api/music/submissions/upload-url/route.ts');
const legacy=await import('../app/api/music/submissions/route.ts');
hook.deregister();
function manifest(pack='single',songs=1){
 return {id:randomUUID(),artist:'New artist',pack,ai:false,rights:true,downloads:false,date:'2027-01-01',
   genre:'Jazz',notes:'Credit',disclosure:'',albums:Array.from({length:pack==='double'?2:1},(_,k)=>({
    id:randomUUID(),title:'Vol '+k,art:null,tracks:Array.from({length:songs},(_,n)=>{
       const id=randomUUID();return {id,title:'Song '+n,path:user+'/'+id+'/audio.mp3'};
    })}))};
}
function req(body,from=origin,auth=true){
 const headers={origin:from,'content-type':'application/json'};
 if(auth)headers.authorization='Bearer fixture';
 return new NextRequest(origin+'/api/music/orders',{method:body?'POST':'GET',body:JSON.stringify(body),headers});
}
test('server calculates three package totals, including 20 independent masters',()=>{
 for(const [pack,n,cents] of [['single',1,500],['album',10,1000],['double',10,2000]]){
   const v=manifest(pack,n);const r=parseOrder(v,user);
   assert.equal(r.cents,cents);assert.equal(r.albums.flatMap(a=>a.tracks).length,pack==='double'?20:n);
 }
});
test('rejects client pricing, foreign files, missing rights, repeated IDs and invalid release sizes',()=>{
 const m=manifest('album',2);
 for(const obj of [{...m,cents:10},{...m,status:'paid'},{...m,rights:false},{...m,date:'2026-02-31'},manifest('single',2),manifest('album',11),manifest('double',0)])
   assert.throws(()=>parseOrder(obj,user));
 assert.throws(()=>parseOrder(m,randomUUID()));
 m.albums[0].tracks[1]=m.albums[0].tracks[0];
 assert.throws(()=>parseOrder(m,user));
});
test('only a signed-in artist can use the preview and no legacy free submission is accepted',async t=>{
 assert.equal((await studio.POST(req(manifest(),origin,false))).status,401);
 assert.equal((await studio.POST(req(manifest(),'https://other.invalid'))).status,403);
 t.mock.method(globalThis,'fetch',async()=>Response.json({id:user}));
 assert.equal((await legacy.PATCH(req({submissionId:randomUUID()}))).status,409);
 assert.equal((await legacy.POST(req({action:'submit'}))).status,409);
 process.env.VERCEL_ENV='production';
 try{assert.equal((await studio.POST(req(manifest()))).status,503);}
 finally{process.env.VERCEL_ENV='preview';}
});
test('mocked signed upload, private save, history and deliberate submission without charging',async t=>{
 const m=manifest('double',10);
 const track=m.albums[0].tracks[0];
 let submitted=false,saved=false;
 const order={id:m.id,user_id:user,pack:m.pack,cents:2000,manifest:m,status:'draft'};
 t.mock.method(globalThis,'fetch',async(target,options={})=>{
   const url=new URL(target);
   assert.equal(url.origin,db);
   if(url.pathname==='/auth/v1/user')return Response.json({id:user});
   if(url.pathname.startsWith('/storage/v1/object/upload/sign/')){
     assert.equal(options.headers.Authorization,'Bearer fixture');
     return Response.json({url:url.pathname.replace('/storage/v1','')+'?token=fake'});
   }
   if(url.pathname.endsWith('/artist_profiles'))return Response.json([]);
   if(url.pathname.endsWith('/rpc/rp_stage_studio')){
     const {p_user,p_manifest}=JSON.parse(options.body);
     assert.equal(p_user,user);assert.equal(p_manifest.cents,2000);saved=true;return Response.json(m.id);
   }
   if(url.pathname.endsWith('/rp_studio_orders')){
     assert.equal(url.searchParams.get('user_id'),'eq.'+user);
     return Response.json([order]);
   }
   if(url.pathname.endsWith('/rpc/rp_finish_studio')){
     const data=JSON.parse(options.body);
     assert.equal(data.p_user,user);assert.equal(data.p_order,m.id);assert.equal(data.p_state,'rehearsal');
     assert.equal(data.p_session,null);submitted=true;return Response.json(true);
   }
   throw Error('unexpected request');
 });
 const info={submissionId:track.id,mediaType:'audio',fileName:'sample.mp3',contentType:'audio/mpeg',size:52428800};
 assert.equal((await sign.POST(req({...info,size:52428801}))).status,413);
 const intent=await (await sign.POST(req(info))).json();
 assert.equal(intent.objectPath,track.path);
 assert.equal(new URL(intent.uploadUrl).origin,db);
 assert.equal((await studio.POST(req(m))).status,201);assert.equal(saved,true);assert.equal(submitted,false);
 const result=await (await studio.GET(req())).json();
 assert.equal(result.orders[0].songs,20);assert.equal(JSON.stringify(result).includes(track.path),false);
 assert.equal((await studio.POST(req({id:m.id,action:'rehearse',paid:true}))).status,400);
 assert.deepEqual(await (await studio.POST(req({id:m.id,action:'rehearse'}))).json(),{submitted:true,paid:false});
 assert.equal(submitted,true);
});

test('legacy billing links match the server price book',async ()=>{
 const {readFileSync}=await import('node:fs');
 const {PACKS}=await import('../lib/studioOrder.ts');
 const page=readFileSync(new URL('../public/payments.html',import.meta.url),'utf8');
 for(const [key,p] of Object.entries(PACKS)){
   assert.ok(page.includes('href="/music/submit#'+key+'"><strong>'+p.label+' · $'+p.cents/100+'</strong>'));
 }
});
