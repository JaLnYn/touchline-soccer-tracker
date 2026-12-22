export const eventTypes=['goal','corner','foul'];
export function formatTime(seconds){const n=Math.max(0,Math.floor(Number(seconds)||0));return `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;}
export function parseTime(value){if(typeof value!=='string'||!/^\d{1,3}:[0-5]\d$/.test(value.trim()))return NaN;const [m,s]=value.trim().split(':').map(Number);return m*60+s;}
export function eligibleCorners(events,goal,excludeId=goal.id){
  return events.filter(e=>e.type==='corner'&&e.team===goal.team&&e.time<=goal.time&&!events.some(g=>g.type==='goal'&&g.id!==excludeId&&g.cornerId===e.id)).sort((a,b)=>b.time-a.time);
}
export function validateEvent(event,events,duration=Infinity){
  if(!event||!eventTypes.includes(event.type)||!['home','away'].includes(event.team))return 'Choose an event type and team.';
  if(!Number.isFinite(event.time)||event.time<0||event.time>duration)return 'Enter a timestamp within this recording.';
  if(typeof event.id!=='string'||!event.id||event.id.length>100)return 'Invalid event ID.';
  for(const field of ['player','assist','note'])if(typeof event[field]!=='string'||event[field].length>(field==='note'?1000:100))return 'A name or note is too long or invalid.';
  if(event.type==='goal'&&event.player&&event.assist&&event.player.trim().toLowerCase()===event.assist.trim().toLowerCase())return 'The scorer and assister must be different players.';
  if(event.cornerId && (event.type!=='goal'||!eligibleCorners(events,event).some(c=>c.id===event.cornerId)))return 'Choose an earlier, unlinked corner for the same team.';
  return '';
}
export function totals(events,team='home'){
  const own=events.filter(e=>e.team===team);
  const corners=own.filter(e=>e.type==='corner');
  const goals=own.filter(e=>e.type==='goal');
  const converted=new Set(goals.filter(g=>corners.some(c=>c.id===g.cornerId&&c.time<=g.time)).map(g=>g.cornerId)).size;
  return {goals:goals.length,assists:goals.filter(e=>e.assist.trim()).length,corners:corners.length,fouls:own.filter(e=>e.type==='foul').length,converted,conversion:corners.length?Math.round(converted/corners.length*100):null};
}
export function playerTotals(events,team='home'){
  const players=new Map();
  function get(name){const key=name.trim().toLowerCase();if(!players.has(key))players.set(key,{name:name.trim(),goals:0,assists:0,fouls:0});return players.get(key);}
  for(const e of events.filter(e=>e.team===team)){
    if(e.player.trim()&&e.type==='goal')get(e.player).goals++;
    if(e.assist.trim()&&e.type==='goal')get(e.assist).assists++;
    if(e.player.trim()&&e.type==='foul')get(e.player).fouls++;
  }
  return [...players.values()].sort((a,b)=>(b.goals+b.assists)-(a.goals+a.assists)||a.name.localeCompare(b.name));
}
export function validateImport(data,duration=Infinity){
  if(!data||data.version!==1||!Array.isArray(data.events)||data.events.length>10000)return 'This is not a supported Touchline JSON export.';
  const ids=new Set();
  for(const e of data.events){if(ids.has(e?.id))return 'The import contains duplicate event IDs.';ids.add(e?.id);const err=validateEvent(e,data.events,duration);if(err)return err;}
  return '';
}
