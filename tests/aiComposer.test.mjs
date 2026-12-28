import test from 'node:test';
import assert from 'node:assert/strict';
import {readInlinePhoto,openAIInput} from '../lib/aiPhoto.ts';
import {voiceWav,VOICE_RATE} from '../lib/aiVoice.ts';
import {FILE_LIMITS,requiredUploadTier,MIB,MODEL_AUDIO_BYTES,voiceClock,PRO_AUDIO_BYTES,STANDARD_AUDIO_BYTES,STANDARD_VOICE_SECONDS,PRO_VOICE_SECONDS,attachmentValid,requiresProAudio,imageProcessingAllowed,PHOTO_BYTES,PHOTO_EDGE} from '../lib/aiAttachments.ts';
import {destinationForQuestion,savedDestination} from '../lib/aiShortcuts.ts';

test('voice notes fit the plan limits and a larger audio file requires Pro',()=>{
  assert.equal(voiceClock(PRO_VOICE_SECONDS),'20:00');
  assert.equal(voiceClock(STANDARD_VOICE_SECONDS),'2:00');
  assert.equal(voiceClock(65.4),'1:05');
  assert.ok(PRO_VOICE_SECONDS*VOICE_RATE*2+44<=PRO_AUDIO_BYTES);
  assert.ok(STANDARD_VOICE_SECONDS*VOICE_RATE*2+44<=STANDARD_AUDIO_BYTES);
  for(const [name,mime] of [['voice.wav','audio/wav'],['note.webm','audio/webm'],['file.m4a','audio/mp4']]){
    assert.equal(attachmentValid(name,mime,STANDARD_AUDIO_BYTES),true);
    assert.equal(attachmentValid(name,mime,STANDARD_AUDIO_BYTES+1),false);
    assert.equal(requiresProAudio(mime,STANDARD_AUDIO_BYTES+1),false);
    assert.equal(requiredUploadTier(mime,STANDARD_AUDIO_BYTES+1),'basic');
    assert.equal(requiresProAudio(mime,6*MIB+1),true);
    assert.equal(attachmentValid(name,mime,PRO_AUDIO_BYTES,true),true);
    assert.equal(attachmentValid(name,mime,PRO_AUDIO_BYTES+1,true),false);
  }
  assert.equal(attachmentValid('bad.mp4','video/mp4',PRO_AUDIO_BYTES,true),false);
  assert.equal(attachmentValid('sample.jpg','image/jpeg',100,true),false);
});

test('voice encoder produces a standard, clipped mono PCM wave',()=>{
  const bytes=Buffer.from(voiceWav(Float32Array.from([-2,-1,0,0.5,1,2])));
  assert.equal(bytes.subarray(0,4).toString(),'RIFF');
  assert.equal(bytes.subarray(8,12).toString(),'WAVE');
  assert.equal(bytes.readUInt16LE(22),1);
  assert.equal(bytes.readUInt32LE(24),VOICE_RATE);
  assert.equal(bytes.readUInt16LE(34),16);
  assert.equal(bytes.readUInt32LE(40),12);
  assert.deepEqual(Array.from({length:6},(_,i)=>bytes.readInt16LE(44+i*2)),[-32768,-32768,0,16384,32767,32767]);
});

test('image analysis requires a verified Pro tier, a compatible provider and strict opt-in',()=>{
  for(const provider of ['openai','gemini']){
    assert.equal(imageProcessingAllowed(provider,'true',true,'pro'),true);
    for(const tier of ['free','basic','Pro',null,undefined])assert.equal(imageProcessingAllowed(provider,'true',true,tier),false);
    assert.equal(imageProcessingAllowed(provider,'false',true,'pro'),false);
    assert.equal(imageProcessingAllowed(provider,'true','true','pro'),false);
  }
  assert.equal(imageProcessingAllowed('anthropic','true',true,'pro'),false);
});

test('photo envelope rejects remote addresses, arbitrary data, oversized frames and bad lengths',()=>{
  const jpeg=Buffer.from('ffd8ffc0000b080001000101011100ffda0008010100003f0000ffd9','hex');
  const data=jpeg.toString('base64');
  const photo=readInlinePhoto(data,PHOTO_BYTES,PHOTO_EDGE);
  assert.deepEqual(photo,{mimeType:'image/jpeg',data});
  assert.equal(readInlinePhoto(data,10,PHOTO_EDGE),null);
  const giant=Buffer.from(jpeg);giant.writeUInt16BE(PHOTO_EDGE+1,7);
  const invalidLength=Buffer.from(jpeg);invalidLength.writeUInt16BE(0xffff,4);
  for(const bad of ['https://example.com/image.jpg','data:image/jpeg;base64,'+data,Buffer.from('<svg/>').toString('base64'),'',data+' ',null,{},giant.toString('base64'),invalidLength.toString('base64')]){
    assert.equal(readInlinePhoto(bad,PHOTO_BYTES,PHOTO_EDGE),null);
  }
  const history=[{role:'user',content:'hi'},{role:'assistant',content:'hello'},{role:'user',content:'describe this'}];
  const parts=openAIInput(history,photo);
  assert.deepEqual(parts.slice(0,2),history.slice(0,2));
  assert.deepEqual(parts.at(-1).content,[{type:'input_text',text:'describe this'},{type:'input_image',image_url:'data:image/jpeg;base64,'+data}]);
  assert.equal(openAIInput(history,null),history);
  assert.equal(history.at(-1).content,'describe this');
});

test('local workspace shortcuts only link to specific internal destinations',()=>{
  for(const [q,path] of [['Where can I submit music?','/music/submit'],['How can I upgrade?','/membership'],['Show me jobs','/jobs'],['Where can I promote my brand?','/growth']]){
    assert.equal(destinationForQuestion(q).path,path);
    assert.equal(savedDestination(path).path,path);
  }
  assert.equal(destinationForQuestion('Write a song about jobs'),null);
  for(const uri of ['https://example.com','javascript:alert(1)','//example.com','/account?next=https://example.com',null])assert.equal(savedDestination(uri),null);
});

test('attachment and recorder limits agree across all plans and formats',()=>{
  for(const [tier,minutes,audio,text] of [['free',2,2,10],['basic',6,6,15],['pro',20,20,20]]){
    const limits=FILE_LIMITS[tier];
    assert.equal(limits.voice,minutes*60);
    for(const [name,mime,limit] of [['note.wav','audio/wav',audio],['readme.md','text/markdown',text],['a.mp4','video/mp4',6]]){
      assert.equal(attachmentValid(name,mime,limit*MIB,tier),true);
      assert.equal(attachmentValid(name,mime,limit*MIB+1,tier),false);
    }
    const bytes=Buffer.from(voiceWav(new Float32Array(limits.voice*VOICE_RATE)));
    assert.ok(bytes.length<=Math.min(limits.audio,MODEL_AUDIO_BYTES));
    assert.equal(bytes.readUInt16LE(34),minutes>10?8:16);
    assert.equal(bytes.readUInt32LE(40),bytes.length-44);
  }
});
