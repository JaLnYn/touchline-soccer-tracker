import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeScan} from '../server-utils.mjs';
import {emptyGoals,addGoalMark,cleanSavedGoals,makeScanRequest,readBackupSetup,toClipRange,describeGoalOverlay} from '../public/goal-setup.js';
import {parseTime} from '../public/domain.js';
const box=[.1,.2,.3,.4];
test('marks for both goals retain their own timestamps; re-marking does not overwrite another view',()=>{
 let goals=addGoalMark(emptyGoals(),'a',0,box);
 goals=addGoalMark(goals,'b',94,box);goals=addGoalMark(goals,'a',20,box);
 assert.deepEqual(goals.map(g=>g.anchors.map(a=>a.time)),[[0,20],[94]]);
 goals=addGoalMark(goals,'a',20.1,[.2,.3,.4,.5]);assert.equal(goals[0].anchors.length,2);
 assert.equal(goals[0].anchors[1].time,20.1);
 assert.deepEqual(cleanSavedGoals([{id:'a',anchors:[{time:NaN,box}]}]),emptyGoals());
});
test('clip-time ranges match the player and keep goal references from outside the scan',()=>{
 let goals=addGoalMark(emptyGoals(),'a',0,box);goals=addGoalMark(goals,'b',94,box);
 const request=makeScanRequest(goals,'00:00','05:00',900,300,parseTime);
 assert.equal(request.start,0);assert.equal(request.length,300);assert.equal(request.goals.length,2);
 assert.deepEqual(makeScanRequest(goals,'01:00','02:00',900,300,parseTime).goals.map(g=>g.id),['a','b']);
 assert.throws(()=>makeScanRequest(goals,'05:01','06:00',900,300,parseTime),/within/);
 assert.throws(()=>makeScanRequest(goals,'00:00','10:01',900,1000,parseTime),/10 minutes/);
 assert.equal(makeScanRequest(goals,'02:00','03:00',900,300,parseTime).goals.length,2);
});
test('server validates multi-goal requests and rejects invalid areas, ranges and duplicate goal identities',()=>{
 const goals=[{id:'a',anchors:[{time:20,box},{time:0,box}]},{id:'b',anchors:[{time:94,box}]}];
 const request=normalizeScan({start:0,length:300,goals});assert.equal(request.goals.length,2);assert.deepEqual(request.goals[0].anchors.map(a=>a.time),[0,20]);
 assert.throws(()=>normalizeScan({start:0,length:601,goals}),/ten minutes/);
 assert.equal(normalizeScan({start:100,length:100,goals}).goals.length,2);
 assert.throws(()=>normalizeScan({start:0,goals:[goals[0],goals[0]]}),/distinct/);
 assert.throws(()=>normalizeScan({start:0,goals:[{id:'a',anchors:[{time:0,box:[.1,.2,.1,.4]}]}]}),/rectangle/);
 assert.equal(normalizeScan({start:94,goalBox:box}).goals[0].anchors[0].time,94);
});

test('JSON backups restore both goal areas and scan range; older event-only exports remain supported',()=>{
 let goals=addGoalMark(emptyGoals(),'a',0,box);goals=addGoalMark(goals,'b',94,box);
 const setup=readBackupSetup({goals,range:{start:'15:00',end:'20:00'}},900,300,parseTime);
 assert.deepEqual(setup.goals,goals);assert.equal(setup.range.end,'05:00');assert.equal(setup.range.basis,'clip');
 assert.equal(readBackupSetup(undefined,900,300,parseTime),null);
 assert.throws(()=>readBackupSetup({goals,range:{start:'15:00',end:'25:00'}},900,300,parseTime),/does not fit/);
 assert.throws(()=>readBackupSetup({goals:[{id:'b',anchors:[{time:400,box}]}],range:{start:'15:00',end:'20:00'}},900,300,parseTime),/outside/);
});

test('reported 0:01 to 4:49 clip range works, while legacy recording-time setups migrate',()=>{
 const goals=addGoalMark(emptyGoals(),'b',94,box);
 const request=makeScanRequest(goals,'0:01','4:49',900,300,parseTime);
 assert.equal(request.start,1);assert.equal(request.length,288);assert.equal(request.goals[0].id,'b');
 assert.deepEqual(toClipRange({start:'15:00',end:'20:00'},900,parseTime),{basis:'clip',start:'00:00',end:'05:00'});
 assert.deepEqual(toClipRange({start:'0:01',end:'4:49'},900,parseTime),{basis:'clip',start:'0:01',end:'4:49'});
 assert.deepEqual(toClipRange({basis:'clip',start:'16:00',end:'20:00'},900,parseTime),{basis:'clip',start:'16:00',end:'20:00'});
 const restored=readBackupSetup({goals,range:{basis:'clip',start:'0:01',end:'4:49'}},900,300,parseTime);
 assert.equal(restored.range.start,'0:01');
});

test('a 0:00 reference still applies when a scan starts at 0:01',()=>{
 const goals=addGoalMark(emptyGoals(),'a',0,box);
 const request=makeScanRequest(goals,'0:01','4:49',900,300,parseTime);
 assert.equal(request.goals[0].anchors[0].time,0);
 assert.equal(normalizeScan(request).goals[0].anchors[0].time,0);
});

test('a selected reference is not presented as live tracking on the following frame',()=>{
 const goals=addGoalMark(emptyGoals(),'a',0,box);
 const analysis={status:'complete',coverage:{start:1,end:289},goalCalibrations:[{id:'b',anchors:[{time:144,box}]}],frames:[{time:1,goals:[{id:'b',state:'searching',goalBox:null}]}]};
 const paused=describeGoalOverlay(goals,analysis,0,true);assert.equal(paused.mode,'reference');assert.equal(paused.referenceMarks.length,1);
 const playing=describeGoalOverlay(goals,analysis,.1,false);assert.equal(playing.mode,'stale');assert.equal(playing.referenceMarks.length,0);assert.match(playing.message,/saved scan includes Goal B only/);
 const noScan=describeGoalOverlay(goals,null,.1,false);assert.equal(noScan.mode,'setup');assert.equal(noScan.tracked.length,0);
});
test('saved detected boxes are labelled as scan results independently of reference previews',()=>{
 const goals=addGoalMark(emptyGoals(),'b',144,box);
 const analysis={status:'complete',coverage:{start:1,end:289},goalCalibrations:goals.filter(g=>g.anchors.length),frames:[{time:35,goals:[{id:'b',state:'tracked',goalBox:box}]}]};
 const state=describeGoalOverlay(goals,analysis,35,false);assert.equal(state.mode,'result');assert.equal(state.tracked.length,1);assert.equal(state.referenceMarks.length,0);
});
