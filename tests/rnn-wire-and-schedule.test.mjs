import test from 'node:test';
import assert from 'node:assert/strict';
import {noaaItems,nasaItems,httpsLink,WIRE_CONFIG} from '../lib/rnnWire.ts';
import {selectCurrentProgram,scheduleState} from '../lib/tvPlaybackPolicy.ts';
import {DEBLAQ_MODULES,WIN_MODULES,DAILY_FLOW,missionTask} from '../lib/officeMission.ts';
const now=Date.parse('2026-12-27T12:00:00Z');
test('NOAA uses explicit UTC, rejects stale content and deduplicates',()=>{
 const item={product_id:'ALTK01',issue_datetime:'2026-12-27 11:00:00.000',message:'ALERT: Test notice'};
 const result=noaaItems([item,item,{...item,issue_datetime:'2025-12-20 11:00:00.000'},{...item,issue_datetime:'2026-12-28 11:00:00.000'}],now);
 assert.equal(result.length,1);assert.equal(result[0].issuedAt,'2026-12-27T11:00:00.000Z');assert.equal(result[0].url,WIRE_CONFIG.noaa.reference);
 assert.throws(()=>noaaItems({},now));
});
test('NASA uses fresh open-event observations and constrained source links',()=>{
 const event={id:'E1',title:'Test natural event',closed:null,geometry:[{date:'2026-12-27T08:00:00Z'}],categories:[{title:'Storms'}],link:'https://malicious.invalid/trap'};
 const result=nasaItems({events:[event,{...event,id:'E2',closed:'2026-12-27T08:01:00Z'},{...event,id:'E3',geometry:[{date:'2025-01-01T00:00:00Z'}]}]},now);
 assert.equal(result.length,1);assert.equal(result[0].url,WIRE_CONFIG.nasa.reference);assert.equal(httpsLink('javascript:alert(1)'),null);
 assert.equal(nasaItems({events:[{...event,link:'https://eonet.gsfc.nasa.gov/api/v3/events/E1'}]},now)[0].url,'https://eonet.gsfc.nasa.gov/api/v3/events/E1');
});
test('scheduled playback chooses latest due start, excludes future/null schedules and missing media',()=>{
 const p=(id,scheduledAt,publishedAt='2026-12-26T10:00:00Z',mediaUrl='https://example.test/video.mp4')=>({id,scheduledAt,publishedAt,mediaUrl});
 const programs=[p('old','2026-12-27T06:00:00Z','2026-12-27T10:00:00Z'),p('latest','2026-12-27T11:00:00Z'),p('future','2026-12-27T13:00:00Z'),p('missing','2026-12-27T11:59:00Z',undefined,null),p('null',null)];
 assert.equal(selectCurrentProgram(programs,'scheduled',now).id,'latest');assert.equal(programs[0].id,'old');
 assert.equal(selectCurrentProgram([programs[2],programs[4]],'scheduled',now),null);assert.equal(scheduleState(programs[2].scheduledAt,now),'upcoming');assert.equal(scheduleState('invalid',now),'unscheduled');
});
test('mission decks map nine engineering responsibilities and leadership tasks',()=>{
 assert.equal(DEBLAQ_MODULES.length,9);assert.equal(DAILY_FLOW.length,9);assert.ok(WIN_MODULES.length>=9);
 assert.equal(new Set(DEBLAQ_MODULES.map(x=>x.title)).size,9);assert.ok([...DEBLAQ_MODULES,...WIN_MODULES].every(x=>x.href.startsWith('/')&&x.task.length>10));
 assert.equal(missionTask('deblaq',DEBLAQ_MODULES[0]).title,'Zadok: Workflow architecture');
 assert.equal(missionTask('win',WIN_MODULES[0]).priority,'normal');
});
