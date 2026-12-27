import test from 'node:test';
import assert from 'node:assert/strict';
import {historyPage,historyQuery,parseHistoryCursor,mergeUniqueHistory} from '../lib/aiHistory.ts';
import {catalogueReleases,catalogueArtists,trackReleaseKey} from '../lib/musicDiscovery.ts';
const a='11111111-1111-4111-8111-111111111111';
const b='22222222-2222-4222-8222-222222222222';
const c='33333333-3333-4333-8333-333333333333';
const stamp='2026-12-27T10:01:02.123456+00:00';
test('history cursor preserves database timestamp precision and deterministic tie breaking',()=>{
  const cursor=parseHistoryCursor(stamp+'~'+b);
  assert.deepEqual(cursor,{timestamp:stamp,id:b});
  const q=historyQuery('created_at',2,cursor);
  assert.equal(q.get('order'),'created_at.desc,id.desc');
  assert.equal(q.get('limit'),'3');
  assert.equal(q.get('or'),'(created_at.lt."'+stamp+'",and(created_at.eq."'+stamp+'",id.lt.'+b+'))');
  assert.equal(new URLSearchParams(q.toString()).get('or'),q.get('or'));
  const rows=[c,b,a].map(id=>({id,created_at:stamp}));
  assert.deepEqual(historyPage(rows,'created_at',2),{items:rows.slice(0,2),nextCursor:stamp+'~'+b});
  assert.equal(historyPage(rows.slice(0,2),'created_at',2).nextCursor,null);
});
test('cursor rejects malformed or injected query syntax; duplicates are removed',()=>{
  for(const bad of ['',stamp+'~'+b+',owner_user_id.neq.'+a,'2026-12-27~'+a,stamp+'~'+a+'~'+b,'invalid~'+a])assert.equal(parseHistoryCursor(bad),null);
  assert.throws(()=>historyQuery('created_at',1000,null));
  assert.deepEqual(mergeUniqueHistory([{id:a},{id:b}],[{id:b},{id:c}]),[{id:a},{id:b},{id:c}]);
});
const track=(id,extra={})=>({id,title:id,artist:'Producer A',album:'Singles',audioUrl:'/sample.wav',...extra});
test('album grouping uses real release identity and preserves track order',()=>{
  const source=[track('second',{releaseId:a,releaseType:'album',trackNumber:2,album:'Project'}),track('first',{releaseId:a,releaseType:'album',trackNumber:1,album:'Project'}),track('other',{releaseId:b,releaseType:'album',trackNumber:1,album:'Project',artist:'Producer B'}),track('legacy1'),track('legacy2')];
  const groups=catalogueReleases(source);
  assert.equal(groups.length,4);
  assert.deepEqual(groups[0].tracks.map(item=>item.id),['first','second']);
  assert.equal(groups[0].type,'album');
  assert.notEqual(groups[0].key,groups[1].key);
  assert.equal(trackReleaseKey(source[3]),'track:legacy1');
  assert.deepEqual(catalogueArtists(source),['Producer A','Producer B']);
  assert.equal(source[0].id,'second');
});

import {knowledgeFilter,relevantKnowledgeExcerpt} from '../lib/aiKnowledgeSearch.ts';
test('approved knowledge uses supported PostgREST operator and excerpts relevant later sections',()=>{
  assert.equal(knowledgeFilter('How can I explain royalty splits?'),'wfts(english)."royalty" OR "splits"');
  assert.equal(knowledgeFilter('what are the'),null);
  assert.ok(!knowledgeFilter('royalty),or=(status.eq.draft)').includes('),'));
  const text='Unrelated introduction. '.repeat(350)+'Royalties and splits are described in this section. Royalty splits use written agreements. '+'Other text. '.repeat(350);
  const snippet=relevantKnowledgeExcerpt(text,'royalty splits',600);
  assert.ok(snippet.includes('Royalty splits'));assert.ok(snippet.length<=600);assert.notEqual(snippet,text.slice(0,600));
});
