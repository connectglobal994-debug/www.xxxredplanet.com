import test from 'node:test';
import assert from 'node:assert/strict';
import {adminCountQueries,parseExactCount,readAdminCounts} from '../lib/adminOverview.ts';

test('count headers report zero correctly and reject unavailable/malformed totals',()=>{
 assert.equal(parseExactCount('0-0/12'),12);
 assert.equal(parseExactCount('*/0'),0);
 for(const invalid of [null,'','0-0/*','1/2','0-0/-1','0-0/999999999999999999999999'])assert.equal(parseExactCount(invalid),null);
});
test('dashboard reads only fixed counts, reports partial errors as unavailable not zero',async()=>{
 const calls=[];
 const result=await readAdminCounts(async path=>{calls.push(path);if(path.includes('archived'))throw Error('failed');return path.includes('eq.false')?0:7;});
 assert.deepEqual(calls,Object.values(adminCountQueries));
 assert.deepEqual(result,{knowledgeDrafts:7,knowledgePublished:7,knowledgeArchived:null,academyDrafts:0,academyPublished:7});
});
