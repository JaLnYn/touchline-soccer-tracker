export const emptyGoals=()=>[{id:'a',anchors:[]},{id:'b',anchors:[]}];
export function validBox(box){return Array.isArray(box)&&box.length===4&&box.every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&box[2]-box[0]>=0.01&&box[3]-box[1]>=0.01;}
export function cleanSavedGoals(value){
  if(!Array.isArray(value))return emptyGoals();
  return emptyGoals().map(slot=>{
    const found=value.find(g=>g?.id===slot.id);
    const anchors=(Array.isArray(found?.anchors)?found.anchors:[]).filter(a=>Number.isFinite(a?.time)&&a.time>=0&&a.time<=14400&&validBox(a.box)).slice(0,40).map(a=>({time:a.time,box:[...a.box]}));
    return {id:slot.id,anchors:[...new Map(anchors.sort((a,b)=>a.time-b.time).map(a=>[a.time,a])).values()]};
  });
}
export function addGoalMark(goals,id,time,box){
  if(!['a','b'].includes(id)||!Number.isFinite(time)||time<0||!validBox(box))throw Error('Select a valid goal mouth and timestamp.');
  const cleaned=cleanSavedGoals(goals);
  const goal=cleaned.find(g=>g.id===id);
  goal.anchors=goal.anchors.filter(a=>Math.abs(a.time-time)>0.25);
  if(goal.anchors.length>=40)throw Error('This goal already has 40 marks. Remove an old mark before adding another.');
  goal.anchors.push({time,box:[...box]});goal.anchors.sort((a,b)=>a.time-b.time);
  return cleaned;
}
export function makeScanRequest(goals,startText,endText,offset,duration,parseTime){
  const start=parseTime(startText),end=parseTime(endText);
  if(!Number.isFinite(start)||!Number.isFinite(end))throw Error('Use the video player clock, for example 0:01 or 4:49.');
  if(!Number.isFinite(duration)||start<0||end>duration+0.1||end<=start)throw Error(`Choose clip times within 00:00–${clipClock(duration)}.`);
  if(end-start>600)throw Error('Select up to 10 minutes at a time.');
  const selected=cleanSavedGoals(goals).map(g=>({...g,anchors:g.anchors.filter(a=>a.time<duration)})).filter(g=>g.anchors.length);
  if(!selected.length)throw Error('Mark at least one goal reference before scanning.');
  return {start,length:Math.min(duration,end)-start,goals:selected};
}

export function readBackupSetup(value,offset,duration,parseTime){
  if(value===undefined)return null;
  if(!value||!Array.isArray(value.goals)||value.goals.length>2)throw Error('The backup contains an invalid goal setup.');
  const ids=new Set();
  for(const g of value.goals){
    if(!g||!['a','b'].includes(g.id)||ids.has(g.id)||!Array.isArray(g.anchors)||g.anchors.length>40)throw Error('The backup contains invalid goal marks.');
    ids.add(g.id);
    for(const a of g.anchors)if(!a||!Number.isFinite(a.time)||a.time<0||a.time>=duration||!validBox(a.box))throw Error('A backup goal mark is outside this recording or has an invalid rectangle.');
  }
  if(typeof value.range?.start!=='string'||typeof value.range?.end!=='string')throw Error('The backup has an invalid scan range.');
  const range=toClipRange(value.range,offset,parseTime);
  const start=parseTime(range.start),end=parseTime(range.end);
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>duration+.1||end<=start||end-start>600)throw Error('The backup scan range does not fit this recording.');
  return {goals:cleanSavedGoals(value.goals),range};
}

function clipClock(seconds){const n=Math.max(0,Math.floor(seconds||0));return `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;}
export function toClipRange(range,offset,parseTime){
  const start=typeof range?.start==='string'?range.start:'',end=typeof range?.end==='string'?range.end:'';
  // Older saved setups used recording timestamps. Entries already below the
  // recording offset were intended as clip time and should retain that intent.
  const a=parseTime(start),b=parseTime(end);
  if(range?.basis!=='clip'&&offset>0&&Number.isFinite(a)&&Number.isFinite(b)&&a>=offset&&b>=offset)return {basis:'clip',start:clipClock(a-offset),end:clipClock(b-offset)};
  return {basis:'clip',start,end};
}

function referenceKey(goals){return JSON.stringify(cleanSavedGoals(goals).filter(g=>g.anchors.length).map(g=>({id:g.id,anchors:g.anchors.map(a=>({time:Math.round(a.time*1000)/1000,box:a.box.map(v=>Math.round(v*100000)/100000)}))})));}
export function describeGoalOverlay(goals,analysis,time,paused){
  const hasScan=analysis?.status==='complete'&&Array.isArray(analysis.frames)&&analysis.frames.length>0;
  const saved=analysis?.goalCalibrations||[];
  const hasLocal=cleanSavedGoals(goals).some(g=>g.anchors.length);
  const stale=!!(hasScan&&hasLocal&&referenceKey(goals)!==referenceKey(saved));
  const referenceMarks=paused?cleanSavedGoals(goals).flatMap(g=>g.anchors.filter(a=>Math.abs(a.time-time)<.04).map(a=>({...a,id:g.id}))):[];
  let frame=null,tracked=[];
  if(hasScan){
    frame=analysis.frames.reduce((best,f)=>Math.abs(f.time-time)<Math.abs(best.time-time)?f:best,analysis.frames[0]);
    if(Math.abs(frame.time-time)<=.3)tracked=(frame.goals||[{id:'a',state:frame.goalState,goalBox:frame.goalBox}]).filter(g=>g.state==='tracked'&&g.goalBox);
  }
  const showReferences=referenceMarks.length>0&&(stale||!tracked.length);
  const names=saved.map(g=>'Goal '+g.id.toUpperCase()).join(' + ')||'the marked goal';
  const inRange=hasScan&&time>=analysis.coverage.start&&time<analysis.coverage.end;
  let mode,message;
  if(showReferences){mode='reference';message='This box is a saved reference for this frame, not a tracking result. Click Find moments to compute tracking.';}
  else if(analysis?.status==='running'){mode='processing';message='The offline scan is running. Playing the video does not run live detection.';}
  else if(stale){mode='stale';message=`Goal marks changed. The saved scan includes ${names} only. Run Find moments to apply your current marks. Playback is not live tracking.`;}
  else if(!hasScan){mode='setup';message='Drawing saves a reference image only. Select a range and click Find moments, wait for the scan, then replay the results.';}
  else if(!inRange){mode='outside';message='This frame is outside the saved scan range. Choose a range containing it and run Find moments.';}
  else if(tracked.length){mode='result';message=`Showing saved detections for ${tracked.map(g=>'Goal '+g.id.toUpperCase()).join(' + ')}. These boxes come from the last offline scan, sampled at 2 fps.`;}
  else {mode='unmatched';message=`The saved scan has no verified goal position at this frame (${names}). It is not tracking live as the video plays.`;}
  return {mode,message,stale,inRange,frame,tracked,referenceMarks:showReferences?referenceMarks:[]};
}
