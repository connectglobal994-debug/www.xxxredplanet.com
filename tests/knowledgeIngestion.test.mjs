import test from 'node:test';
import assert from 'node:assert/strict';
import {KNOWLEDGE_LIMIT,ACADEMY_LIMIT,MAX_JSON_BYTES,splitKnowledge,validatedText,validatedTags,sectionTitle,knowledgeSearch,teamSearch,rankReferences,referenceExcerpt,boundedJson,validSourceUrl} from '../lib/knowledgeIngestion.ts';
import {COURSES,passedCourse} from '../lib/academyCurriculum.ts';
test('large documents import into searchable, bounded sections without losing words',()=>{
 const content=Array.from({length:10000},(_,i)=>'Reference_'+i+' verified content.').join(' ').slice(0,KNOWLEDGE_LIMIT);
 const sections=splitKnowledge(content);
 assert.ok(sections.length>60&&sections.length<=120);
 assert.ok(sections.every(s=>s.length>=30&&s.length<=7000));
 assert.equal(sections.join(' ').replace(/\s+/g,' '),content.trim().replace(/\s+/g,' '));
 assert.ok(sections.at(-1).includes(content.slice(-25)));
});
test('UTF-8 uploads enforce size, valid text, safe tags and source URLs',()=>{
 assert.throws(()=>validatedText('a'.repeat(KNOWLEDGE_LIMIT+1)));
 assert.throws(()=>validatedText('a'.repeat(ACADEMY_LIMIT+1),ACADEMY_LIMIT));
 assert.throws(()=>validatedText('x'.repeat(40)+'\0'));
 assert.deepEqual(validatedTags(['useful','rp-batch:abc','useful','RP-BATCH:xxx']),['useful']);
 assert.ok(validSourceUrl('https://example.test/source'));
 assert.ok(!validSourceUrl('http://example.test')&&!validSourceUrl('https://user:password@example.test'));
 assert.ok(sectionTitle('x'.repeat(180),1,102).length<=180);
 const s=splitKnowledge('🎼'.repeat(4800));
 assert.equal(s.join(''),'🎼'.repeat(4800));
});
test('search normalizes words and rejects filter injection syntax',()=>{
 const q=knowledgeSearch('Please explain carbon credits or (status.eq.draft)');
 assert.match(q,/carbon OR credits/);
 assert.ok(!/[(),.]/.test(q));
 assert.ok(!teamSearch('quoted*, (filter) %').includes('%'));
 assert.equal(knowledgeSearch('please explain what'), '');
});
test('rank relevance and retrieve older document content past beginning',()=>{
 const query='neural retraining';
 const rows=[{title:'General',body:'some neural words'},{title:'Neural retraining',body:'neural retraining steps'}];
 assert.equal(rankReferences(rows,query)[0].title,'Neural retraining');
 const body='x'.repeat(10000)+' neural retraining supported reference '+ 'y'.repeat(6000);
 assert.ok(referenceExcerpt(body,query).includes('neural retraining'));
 assert.ok(referenceExcerpt(body,query).length<=3002);
});
test('bounded JSON rejects scalar, invalid UTF-8, and oversized bodies',async()=>{
 const req=(body,headers={'content-type':'application/json'})=>new Request('https://example.test',{method:'POST',headers,body});
 await assert.rejects(boundedJson(req('[]')));
 await assert.rejects(boundedJson(req('null')));
 await assert.rejects(boundedJson(req(JSON.stringify({body:'a'.repeat(MAX_JSON_BYTES)}))));
 await assert.rejects(boundedJson(req(new Uint8Array([0xff,0xff]))));
 assert.deepEqual(await boundedJson(req('{"title":"Test"}')),{title:'Test'});
});
test('new Academy courses have stable unique codes and validated answer keys',()=>{
 assert.ok(COURSES.length>=11);
 assert.equal(new Set(COURSES.map(c=>c.code)).size,COURSES.length);
 for(const c of COURSES){assert.ok(passedCourse(c.code,c.correct));assert.equal(passedCourse(c.code,-1),false);}
});
