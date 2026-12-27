import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeContactPhone,masterList,masterPath,matchesMaster,projectInput,MAX_TRACK_BYTES,MAX_PROJECT_BYTES} from '../lib/creatorProjects.ts';
const owner='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
const first={title:'Track one',name:'one.wav',mime:'audio/wav',size:1000},second={title:'Track two',name:'two.mp3',mime:'audio/mpeg',size:2000};
const input={id,title:'Original album',artist:'Original artist',kind:'album',interest:'project_quote',rights:true,tracks:[first,second]};
test('owner-scoped paths and actual ordered album manifest',()=>{
  const project=projectInput(input);
  assert.deepEqual(project.track_manifest,[first,second]);
  assert.equal(masterPath(owner,id,0,first),owner+'/'+id+'/project-track-1.wav');
  assert.equal(masterPath(owner,id,1,second),owner+'/'+id+'/project-track-2.mp3');
  assert.equal(masterPath('../other',id,0,first),null);
  assert.equal(masterPath(owner,id,23,first),null);
});
test('project limits and explicit upload rights',()=>{
  assert.equal(projectInput({...input,rights:false}),null);
  assert.equal(projectInput({...input,tracks:[first]}),null);
  for(const item of [{...first,name:'../secret.wav'},{...first,name:'one.exe'},{...first,size:MAX_TRACK_BYTES+1},{...first,mime:'image/png'}])assert.equal(masterList([item]),null);
  assert.equal(masterList(Array.from({length:20},()=>({...first,size:Math.floor(MAX_PROJECT_BYTES/20)+1}))),null);
});
test('compare authoritative Storage metadata and restrict optional phone',()=>{
  assert.ok(matchesMaster({metadata:{size:1000,mimetype:'audio/wav'}},first));
  assert.ok(!matchesMaster({metadata:{size:999,mimetype:'audio/wav'}},first));
  assert.ok(!matchesMaster({metadata:{size:1000,mimetype:'audio/mpeg'}},first));
  assert.equal(normalizeContactPhone('+254 700 123 456'),'+254700123456');
  assert.equal(normalizeContactPhone('0700123456'),null);
  assert.equal(normalizeContactPhone('+254700123456;admin=true'),null);
});
