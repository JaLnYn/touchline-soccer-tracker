export function parseRange(header,size){
  if(!Number.isSafeInteger(size)||size<=0)return null;
  if(!header)return {start:0,end:size-1,partial:false};
  const match=/^bytes=(\d*)-(\d*)$/.exec(header);
  if(!match || (!match[1]&&!match[2]))return null;
  let start,end;
  if(!match[1]){const suffix=Number(match[2]);if(!Number.isSafeInteger(suffix)||suffix<=0)return null;start=Math.max(0,size-suffix);end=size-1;}
  else {start=Number(match[1]);end=match[2]?Math.min(Number(match[2]),size-1):size-1;}
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)return null;
  return {start,end,partial:true};
}


export function normalizeScan(input){
  if(!input||!Number.isFinite(input.start)||input.start<0||input.start>14400)throw Error('Choose a valid scan start time.');
  const length=input.length??120;
  if(!Number.isFinite(length)||length<=0||length>600||input.start+length>14400)throw Error('Choose a scan range of up to ten minutes.');
  const goals=input.goals||(input.goalBox?[{id:'a',anchors:[{time:input.start,box:input.goalBox}]}]:null);
  if(!Array.isArray(goals)||goals.length<1||goals.length>2)throw Error('Mark Goal A or Goal B before scanning.');
  const ids=new Set();
  const clean=goals.map(goal=>{
    if(!goal||!['a','b'].includes(goal.id)||ids.has(goal.id))throw Error('Choose distinct Goal A and Goal B areas.');
    ids.add(goal.id);
    if(!Array.isArray(goal.anchors)||goal.anchors.length<1||goal.anchors.length>40)throw Error('Each goal needs 1–40 timestamped marks.');
    const anchors=goal.anchors.map(anchor=>{
      if(!anchor||!Number.isFinite(anchor.time)||anchor.time<0||anchor.time>14400)throw Error('A goal mark has an invalid timestamp.');
      const box=anchor.box;
      if(!Array.isArray(box)||box.length!==4||box.some(v=>!Number.isFinite(v)||v<0||v>1)||box[2]-box[0]<0.01||box[3]-box[1]<0.01)throw Error('Draw a valid rectangle around the goal mouth.');
      return {time:anchor.time,box:[...box]};
    }).sort((a,b)=>a.time-b.time);
    return {id:goal.id,anchors:[...new Map(anchors.map(a=>[a.time,a])).values()]};
  }).filter(goal=>goal.anchors.length);
  if(!clean.length)throw Error('Mark at least one goal reference before scanning.');
  return {start:input.start,length,goals:clean};
}
