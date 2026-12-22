// Group attributable clip events without treating vague descriptions as identities.
const identityKinds=['jersey','name','description','unknown'];
export function playerIdentity(label,kind,team='unknown'){
  const text=typeof label==='string'?label.trim().replace(/\s+/g,' '):'';
  if(!text||/^(unknown|unidentified|unclear|n\/?a|none)(\s+player)?$/i.test(text))return null;
  const match=text.match(/^(.*?)\s*(?:#|\bjersey\s*#?|\bnumber\s*#?|\bno\.?\s*)?(\d{1,3})$/i);
  const explicitJersey=/#|\b(?:jersey|number|no\.)\s*#?\s*\d/i.test(text)||/^\d{1,3}$/.test(text);
  if((kind==='jersey'||(!kind&&explicitJersey))&&match){
    const jersey=String(Number(match[2])),kit=match[1].toLowerCase().replace(/\b(home|away|team|jersey|number|no|shirt|shirts|player|in|wearing)\b/g,'').replace(/[.#:_-]+/g,' ').replace(/\s+/g,' ').trim();
    return {name:'#'+jersey,description:text,kind:'jersey',key:`jersey:${jersey}`,kit,team,canGroup:team!=='unknown'||!!kit};
  }
  if(kind==='name')return {name:text,description:text,kind:'name',key:'name:'+text.toLowerCase(),kit:'',team,canGroup:team!=='unknown'};
  return null;
}
export function playerContributions(events){
  const players=new Map(),unattributed=[];
  function credit(event,index,role,metric){
    const identity=playerIdentity(event[role],event[role+'_identity'],event.team),moment={index,time:event.time,type:event.type,metric,confidence:event.confidence};
    if(!identity){unattributed.push({...moment,role,description:event[role]||'',team:event.team});return;}
    const key=identity.canGroup?`${identity.team}:${identity.key}:${identity.team==='unknown'?identity.kit:''}`:`unresolved-team:${index}:${role}`;
    if(!players.has(key))players.set(key,{...identity,id:key,goals:0,assists:0,passes:0,received:0,corners:0,fouls:0,moments:[]});
    const player=players.get(key);player[metric]++;player.moments.push(moment);
  }
  for(const [index,event] of events.entries()){
    const metric={goal:'goals',pass:'passes',corner:'corners',foul:'fouls'}[event.type];if(!metric)continue;
    credit(event,index,'player',metric);
    if(event.type==='goal'&&event.assist?.trim())credit(event,index,'assist','assists');
    if(event.type==='pass'&&event.recipient?.trim())credit(event,index,'recipient','received');
  }
  return {players:[...players.values()].sort((a,b)=>(b.goals+b.assists)-(a.goals+a.assists)||b.passes-a.passes||a.name.localeCompare(b.name,undefined,{numeric:true})),unattributed};
}
export function validIdentityKind(value){return value===undefined||identityKinds.includes(value);}
