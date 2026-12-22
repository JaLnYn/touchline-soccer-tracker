import test from 'node:test';
import assert from 'node:assert/strict';
import {shortWindow,planClipCandidates} from '../public/clip-export.js';
import {validateClipRequest} from '../clip-bundle.mjs';

test('short clips keep their requested duration while staying inside video edges',()=>{
 assert.deepEqual(shortWindow(1,15,300),{start:0,end:15});
 assert.deepEqual(shortWindow(299,15,300),{start:285,end:300});
 assert.deepEqual(shortWindow(5,15,10),{start:0,end:10});
 assert.equal(shortWindow(NaN,15,300),null);assert.equal(shortWindow(301,15,300),null);assert.equal(shortWindow(10,60,300),null);
});
test('current playhead exports work without scan results, including missed-ball cases',()=>{
 const clips=planClipCandidates({mode:'current',length:15,time:40,duration:100});
 assert.equal(clips.length,1);assert.equal(clips[0].start,32.5);assert.equal(clips[0].end,47.5);
});
test('near-goal suggestions and reviewed events remain distinct export sources',()=>{
 const analysis={suggestions:[{id:'s',time:20,title:'Ball near Goal A'}]};
 const events=[{id:'e',type:'goal',time:50,player:'Alex'}];
 const suggested=planClipCandidates({mode:'suggestions',length:10,duration:100,analysis,events});
 assert.equal(suggested.length,1);assert.equal(suggested[0].id,'suggestion-s');assert.equal(suggested[0].start,15);
 assert.equal(planClipCandidates({mode:'events',length:10,duration:100,analysis,events})[0].title,'Goal · Alex');
});
test('ball samples group nearby detections and select a clear frame rather than exporting every frame',()=>{
 const analysis={frames:[{time:20,balls:[{confidence:.3}]},{time:20.5,balls:[{confidence:.8}]},{time:40,balls:[{confidence:.6}]},{time:42,balls:[]}]};
 const clips=planClipCandidates({mode:'balls',length:10,duration:100,analysis});
 assert.equal(clips.length,2);assert.equal(clips[0].time,20.5);assert.match(clips[0].detail,/2 sampled frames/);
 assert.equal(planClipCandidates({mode:'balls',length:10,duration:100,analysis:{frames:[]}}).length,0);
});
test('bulk export validates count, source bounds, quality, and deduplicates identical windows',()=>{
 const input={mode:'current',quality:'compact',clips:[{start:0,end:15},{start:0,end:15}]};
 assert.equal(validateClipRequest(input,60).clips.length,1);
 assert.throws(()=>validateClipRequest({...input,clips:[]},60),/1 and 12/);
 assert.throws(()=>validateClipRequest({...input,clips:Array(13).fill({start:0,end:15})},60),/1 and 12/);
 assert.throws(()=>validateClipRequest({...input,clips:[{start:-1,end:5}]},60),/within/);
 assert.throws(()=>validateClipRequest({...input,clips:[{start:50,end:65}]},60),/within/);
 assert.throws(()=>validateClipRequest({...input,clips:[{start:0,end:31}]},60),/30 seconds/);
 assert.throws(()=>validateClipRequest({...input,quality:'unsafe'},60),/quality/);
});
