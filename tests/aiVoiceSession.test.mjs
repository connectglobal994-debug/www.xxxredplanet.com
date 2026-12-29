import assert from 'node:assert/strict';
import test from 'node:test';
import {createVoiceSession,spokenParts} from '../components/ai/voiceSession.ts';

function setup(answer=async()=> 'The answer is four.'){
  const mics=[],calls=[],spoken=[],steps=[];
  const session=createVoiceSession({
    language:'en-US',
    microphone(){
      const mic={start(){mic.onstart();},abort(){steps.push('disconnected');mic.onend();}};
      mics.push(mic);return mic;
    },
    say(text,done,fail){spoken.push({text,done,fail});},
    cancel(){steps.push('cancelled');},
  },{
    change(state){steps.push(state);},
    ask(text){calls.push(text);return answer(text);},
    abort(){steps.push('aborted');},
  });
  return {mics,calls,spoken,steps,session};
}
const said=(mic,transcript,isFinal=true)=>mic.onresult({results:[{isFinal,0:{transcript}}]});
const flush=()=>new Promise(resolve=>setImmediate(resolve));

test('voice sends one final transcript per turn and listens again only after speaking the actual reply',async()=>{
  const {session,mics,steps,spoken,calls}=setup();
  assert.equal(mics.length,0);
  session.start();
  said(mics[0],'two plus',false);
  assert.equal(calls.length,0);
  said(mics[0],' two plus two ');
  said(mics[0],'duplicate final result');
  await flush();
  assert.deepEqual(calls,['two plus two']);
  assert.deepEqual(steps,['starting','listening','disconnected','waiting','speaking']);
  assert.equal(spoken[0].text,'The answer is four.');
  assert.equal(mics.length,1);
  spoken[0].done();
  assert.equal(mics.length,2);
  session.end();
  said(mics[1],'late event');
  assert.equal(calls.length,1);
  assert.equal(steps.at(-1),'idle');
});
test('ending while waiting aborts the request and ignores any late reply',async()=>{
  const {session,mics,steps,spoken}=setup();
  session.start();said(mics[0],'question');session.end();
  await flush();
  assert.deepEqual(steps.slice(-2),['aborted','idle']);
  assert.equal(spoken.length,0);
  assert.equal(mics.length,1);
});
test('read aloud never opens the microphone and can stop mid-answer',()=>{
  const {session,mics,steps,spoken}=setup();
  const text='Here is a complete sentence. '.repeat(24).trim();
  assert.equal(spokenParts(text).join(' '),text);
  session.read(text);
  assert.equal(spoken.length,1);
  session.end();spoken[0].done();
  assert.equal(mics.length,0);
  assert.equal(spoken.length,1);
  assert.deepEqual(steps,['reading','cancelled','idle']);
});
test('a denied mic, failed request or failed playback ends without retry',async()=>{
  for(const scenario of ['denied','failed','playback']){
    const {session,mics,steps,spoken,calls}=setup(async()=>scenario==='failed'?undefined:'reply');
    session.start();
    if(scenario==='denied')mics[0].onerror({error:'not-allowed'});
    else said(mics[0],'question');
    await flush();
    if(scenario==='playback')spoken[0].fail();
    assert.equal(steps.at(-1),'idle');
    assert.equal(calls.length,scenario==='denied'?0:1);
    assert.equal(spoken.length,scenario==='playback'?1:0);
    assert.equal(mics.length,1);
  }
});
