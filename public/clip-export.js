// Build short, source-local export windows without confirming any events.
export function shortWindow(time,length,duration){
  if(!Number.isFinite(time)||!Number.isFinite(duration)||duration<=0||time<0||time>duration||![5,10,15,20,30].includes(length))return null;
  const start=Math.max(0,Math.min(time-length/2,Math.max(0,duration-length)));
  return {start:Math.round(start*1000)/1000,end:Math.round(Math.min(duration,start+length)*1000)/1000};
}
export function planClipCandidates({mode,length,duration,time,events=[],analysis=null}){
  const moments=[];
  if(mode==='current')moments.push({id:'current',time,title:'Current playhead',detail:'Capture what you are watching, including missed detections.'});
  else if(mode==='suggestions')for(const s of analysis?.suggestions||[])moments.push({id:'suggestion-'+s.id,time:s.time,title:s.title||'Near-goal suggestion',detail:'Unconfirmed detector suggestion'});
  else if(mode==='events')for(const e of events)moments.push({id:'event-'+e.id,time:e.time,title:e.type.charAt(0).toUpperCase()+e.type.slice(1)+(e.player?' · '+e.player:''),detail:'Your reviewed event tag'});
  else if(mode==='balls'){
    let group=[];
    const flush=()=>{if(!group.length)return;const best=group.reduce((a,b)=>a.confidence>=b.confidence?a:b);moments.push({id:'ball-'+Math.round(group[0].time*1000),time:best.time,title:'Ball-detection sample',detail:`${group.length} sampled frames with a ball candidate`});group=[];};
    for(const frame of [...(analysis?.frames||[])].sort((a,b)=>a.time-b.time)){
      if(!Number.isFinite(frame.time)||!Array.isArray(frame.balls)||!frame.balls.length)continue;
      const scores=frame.balls.map(b=>b.confidence).filter(Number.isFinite);if(!scores.length)continue;
      if(group.length&&(frame.time-group[group.length-1].time>2||frame.time-group[0].time>=12))flush();
      group.push({time:frame.time,confidence:Math.max(...scores)});
    }
    flush();
  }
  const seen=new Set();
  return moments.sort((a,b)=>a.time-b.time).flatMap(m=>{const window=shortWindow(m.time,Number(length),duration);if(!window)return [];const key=`${window.start}-${window.end}`;if(seen.has(key))return [];seen.add(key);return [{...m,...window}];});
}
