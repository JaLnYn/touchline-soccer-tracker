import {initializeAIReview} from './ai-review.js';
import {planClipCandidates} from './clip-export.js';
import {emptyGoals,cleanSavedGoals,addGoalMark,makeScanRequest,readBackupSetup,toClipRange,describeGoalOverlay} from './goal-setup.js';
import {formatTime,parseTime,eligibleCorners,totals,playerTotals,validateEvent,validateImport} from './domain.js';

const paths={video:'<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>',list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',users:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M21 21v-3a6 6 0 0 0-4-5"/>',download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',upload:'<path d="M12 16V4m-4 4 4-4 4 4M4 16v5h16v-5"/>',spark:'<path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z"/>',goal:'<circle cx="12" cy="12" r="9"/><path d="m12 7 5 4-2 6H9l-2-6zM12 7V3m5 8 4-2m-6 8 2 3m-8-3-2 3m0-9L3 9"/>',assist:'<path d="M3 17h9a6 6 0 0 0 0-12H8m0 0 4-3M8 5l4 4M15 17h6m-3-3 3 3-3 3"/>',corner:'<path d="M5 21V3l11 4-11 4M5 21h16M9 21a4 4 0 0 0-4-4"/>',foul:'<path d="m8 7 8-3 4 10-8 3zM8 7 5 9a5 5 0 0 0 4 9l3-1M17 3l1-2M21 6h2M8 21l-1 2"/><circle cx="7" cy="13" r="1"/>',rewind:'<path d="m11 6-7 6 7 6zm9 0-7 6 7 6z"/>',forward:'<path d="m4 6 7 6-7 6zm9 0 7 6-7 6z"/>',play:'<path d="m8 4 12 8-12 8z"/>',pause:'<path d="M8 5v14M16 5v14"/>',lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v3"/>',check:'<path d="m5 12 4 4L19 6"/>',edit:'<path d="m14 5 5 5M4 20l5-1L21 7a2 2 0 0 0-5-5L4 14z"/>',trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>'};
const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name]||paths.list}</svg>`;
const $=id=>document.getElementById(id);
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const teams={home:'FVU U19',away:'AC Florida'};
const video=$('video'), dialog=$('event-dialog');
let media=[],currentMedia=null,events=[],statsTeam='home',filter='all',editingId=null,replayEnd=null,toastTimer=null,undoAction=null,positionTimer=0;
let analysis=null,analysisTimer=null,analysisGeneration=0,dismissed=new Set(),activeSuggestionId=null,goals=emptyGoals(),selectingGoal=false,goalStart=null,markingGoalId=null,videoReady=false;
const storageKey=()=>`touchline:v1:${currentMedia.id}`;
function notify(message,undo=null){clearTimeout(toastTimer);$('toast-text').textContent=message;undoAction=undo;$('undo-button').hidden=!undo;$('toast').hidden=false;toastTimer=setTimeout(()=>{$('toast').hidden=true;undoAction=null;},undo?12000:7000);}
$('toast-close').onclick=()=>{$('toast').hidden=true;undoAction=null;};
$('undo-button').onclick=()=>{const action=undoAction;undoAction=null;if(action)action();};
function persist(){
  undoAction=null;$('undo-button').hidden=true;
  try{localStorage.setItem(storageKey(),JSON.stringify({version:1,mediaId:currentMedia.id,events}));$('save-status').innerHTML='<i></i>Saved in this browser';}
  catch{$('save-status').textContent='Not saved — export your data';notify('Browser storage is unavailable. Export JSON to keep your tags.');}
}
function commit(){persist();render();}
function loadTags(){
  events=[];
  try{const raw=localStorage.getItem(storageKey());if(raw){const stored=JSON.parse(raw);const error=validateImport(stored);if(error)throw Error(error);events=stored.events;}}
  catch{notify('Saved tags could not be loaded. Import a JSON backup if you have one.');}
}
function render(){
  const t=totals(events,statsTeam);
  $('stat-goals').textContent=t.goals;$('stat-assists').textContent=t.assists;$('stat-fouls').textContent=t.fouls;
  $('stat-conversion').innerHTML=t.conversion===null?'—':`${t.conversion}<span>%</span>`;
  $('stat-corners').textContent=`${t.converted} ${t.converted===1?'goal':'goals'} from ${t.corners} ${t.corners===1?'corner':'corners'}`;
  $('home-score').textContent=totals(events,'home').goals;$('away-score').textContent=totals(events,'away').goals;
  $('players-team').textContent=teams[statsTeam];$('event-count').textContent=events.length;
  renderEvents();renderPlayers();renderSuggestions();
  const names=[...new Set(events.flatMap(e=>[e.player,e.assist]).filter(Boolean))];
  $('player-names').innerHTML=names.map(name=>`<option value="${esc(name)}"></option>`).join('');
}
function renderEvents(){
  const shown=events.filter(e=>filter==='all'||e.type===filter).sort((a,b)=>a.time-b.time||a.id.localeCompare(b.id));
  if(!shown.length){$('event-list').innerHTML=`<div class="empty-state"><span class="empty-icon">${icon('list')}</span><h3>${events.length?'No moments in this filter':'Every match has a story. Start yours.'}</h3><p>${events.length?'Choose another event type to see your tags.':'Play the recording and mark your first goal, corner, or foul.<br>Your timeline and stats will build as you go.'}</p>${!events.length?'<button class="button button-outline" id="first-tag">'+icon('goal')+' Tag your first moment</button>':''}</div>`;
    if($('first-tag'))$('first-tag').onclick=()=>openEvent('goal');return;}
  $('event-list').innerHTML=shown.map(e=>{
    const title=e.type==='goal'?`Goal${e.player?' · '+e.player:''}`:e.type==='corner'?`Corner${e.player?' · '+e.player:''}`:`Foul${e.player?' · '+e.player:''}`;
    const details=[teams[e.team],e.type==='goal'&&e.assist?'Assist: '+e.assist:''].filter(Boolean).join(' · ');
    return `<article class="event-row" data-id="${esc(e.id)}"><button class="event-time" data-action="replay" title="Replay this moment">${formatTime(e.time+currentMedia.offset)}</button><span class="event-symbol ${e.type}">${icon(e.type)}</span><div class="event-description"><h3>${esc(title)}${e.cornerId?'<span class="linked">From a corner</span>':''}</h3><p>${esc(details)}</p>${e.note?`<p class="event-note">${esc(e.note)}</p>`:''}</div><div class="event-row-actions"><button class="icon-button" data-action="clip" title="Download 20-second clip" aria-label="Download clip at ${formatTime(e.time+currentMedia.offset)}">${icon('download')}</button><button class="icon-button" data-action="edit" title="Edit event" aria-label="Edit ${e.type}">${icon('edit')}</button><button class="icon-button" data-action="delete" title="Delete event" aria-label="Delete ${e.type}">${icon('trash')}</button></div></article>`;
  }).join('');
}
function renderPlayers(){
  const players=playerTotals(events,statsTeam);
  $('player-list').innerHTML=players.length?`<table class="player-table"><thead><tr><th>PLAYER</th><th>GOALS</th><th>ASSISTS</th><th>FOULS</th></tr></thead><tbody>${players.map(p=>`<tr><td><span class="player-name"><span class="player-avatar">${esc(p.name.split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase())}</span>${esc(p.name)}</span></td><td>${p.goals}</td><td>${p.assists}</td><td>${p.fouls}</td></tr>`).join('')}</tbody></table>`:'<div class="empty-state"><h3>Give the players their credit.</h3><p>Add a name or jersey number when tagging a goal or foul.<br>Assists are credited to the player you link to each goal.</p></div>';
}
function rememberPosition(){
  if(!currentMedia||!Number.isFinite(video.currentTime))return;
  try{localStorage.setItem(storageKey()+':position',String(video.currentTime));}catch{}
}
function setMedia(id){
  rememberPosition();video.pause();replayEnd=null;currentMedia=media.find(m=>m.id===id);if(!currentMedia)return;
  analysis=null;analysisGeneration++;clearTimeout(analysisTimer);videoReady=false;undoAction=null;$('undo-button').hidden=true;cancelGoalMark();loadSetup();
  try{dismissed=new Set(JSON.parse(localStorage.getItem(storageKey()+':dismissed')||'[]'));}catch{dismissed=new Set();}
  loadTags();render();video.src=`/video/${currentMedia.id}`;video.load();$('video-placeholder').hidden=false;
  $('video-placeholder').innerHTML=`<span>${icon('video')}</span><strong>Loading your recording</strong><p>Getting the pitch ready…</p>`;
  $('recording-offset').textContent=currentMedia.offset?`Recording +${formatTime(currentMedia.offset)}`:'';
  $('save-status').innerHTML='<i></i>Saved in this browser';
  try{localStorage.setItem('touchline:last-media',id);}catch{}
  aiReview.mediaChanged();refreshAnalysis();
}
video.addEventListener('loadedmetadata',()=>{
  $('duration').textContent=formatTime(video.duration);$('video-placeholder').hidden=true;
  let position=0;try{position=Number(localStorage.getItem(storageKey()+':position'))||0;}catch{}
  if(position>0&&position<video.duration)video.currentTime=position;
  videoReady=true;
  if(!$('scan-start').value)$('scan-start').value='00:00';
  if(!$('scan-end').value)$('scan-end').value=formatTime(Math.min(300,Math.floor(video.duration)));
  aiReview.mediaChanged();video.playbackRate=Number($('speed').value);updateTime();renderSetup();
});
video.addEventListener('error',()=>{$('video-placeholder').hidden=false;$('video-placeholder').innerHTML=`<span>${icon('video')}</span><strong>Couldn’t open this recording</strong><p>Try another recording, or check the file is still available.</p>`;});
function updateTime(){
  $('current-time').textContent=formatTime(video.currentTime);
  $('recording-time').textContent=formatTime(video.currentTime+(currentMedia?.offset||0));
  if(replayEnd!==null&&video.currentTime>=replayEnd){video.pause();replayEnd=null;}
  if(Date.now()-positionTimer>3000){rememberPosition();positionTimer=Date.now();}
}
video.addEventListener('timeupdate',updateTime);
video.addEventListener('pause',()=>{$('play').innerHTML=icon('play');$('play').setAttribute('aria-label','Play');rememberPosition();});
video.addEventListener('play',()=>{$('play').innerHTML=icon('pause');$('play').setAttribute('aria-label','Pause');});
function togglePlay(){if(video.readyState<1)return;replayEnd=null;if(video.paused)video.play().catch(()=>notify('Press play in the video player to begin.'));else video.pause();}
function seek(delta){if(!Number.isFinite(video.duration))return;replayEnd=null;video.currentTime=Math.max(0,Math.min(video.duration,video.currentTime+delta));}
$('play').onclick=togglePlay;$('back').onclick=()=>seek(-10);$('forward').onclick=()=>seek(10);
$('speed').onchange=()=>{video.playbackRate=Number($('speed').value);};
$('media-select').onchange=e=>setMedia(e.target.value);
$('stats-team').onchange=e=>{statsTeam=e.target.value;render();};
document.querySelectorAll('[data-filter]').forEach(button=>button.onclick=()=>{filter=button.dataset.filter;document.querySelectorAll('[data-filter]').forEach(b=>b.classList.toggle('active',b===button));renderEvents();});
function updateCornerOptions(){
  const selected=$('event-corner').value;
  const goal={id:editingId,type:'goal',team:$('event-team').value,time:parseTime($('event-time').value)-currentMedia.offset};
  const options=eligibleCorners(events,goal);
  $('event-corner').innerHTML='<option value="">No corner linked</option>'+options.map(c=>`<option value="${esc(c.id)}">${formatTime(c.time+currentMedia.offset)} · ${esc(c.player||teams[c.team])}</option>`).join('');
  if(options.some(c=>c.id===selected))$('event-corner').value=selected;
}
function updateForm(){
  const type=$('event-type').value;
  $('dialog-title').textContent=type?`${editingId?'Edit':'Tag'} ${type==='foul'?'a foul':type==='corner'?'a corner':'a goal'}`:'Classify this moment';
  $('player-label').textContent=type==='goal'?'Scorer':type==='corner'?'Corner taker (optional)':'Player committing foul (optional)';
  $('goal-fields').hidden=type!=='goal';
  $('dialog-eyebrow').textContent=editingId?'EDIT MOMENT':'NEW MOMENT';
  updateCornerOptions();
}
function openEvent(type,event=null){
  if(!currentMedia||!Number.isFinite(video.duration)){notify('Wait for the recording to load before tagging.');return;}
  video.pause();replayEnd=null;editingId=event?.id||null;activeSuggestionId=null;
  $('event-form').reset();$('form-error').textContent='';
  $('event-type').value=event?.type||type;$('event-team').value=event?.team||statsTeam;
  $('event-time').value=formatTime((event?.time??video.currentTime)+currentMedia.offset);
  $('event-time-help').textContent=`Recording timestamp · ${formatTime(currentMedia.offset)}–${formatTime(video.duration+currentMedia.offset)}`;
  $('event-player').value=event?.player||'';$('event-assist').value=event?.assist||'';$('event-note').value=event?.note||'';
  updateForm();if(event?.cornerId)$('event-corner').value=event.cornerId;
  dialog.showModal();setTimeout(()=>$('event-player').focus(),30);
}
document.querySelectorAll('[data-tag]').forEach(b=>b.onclick=()=>openEvent(b.dataset.tag));
$('close-dialog').onclick=$('cancel-dialog').onclick=()=>dialog.close();
$('event-type').onchange=updateForm;$('event-team').onchange=updateCornerOptions;$('event-time').oninput=updateCornerOptions;
$('event-form').onsubmit=e=>{
  e.preventDefault();
  const type=$('event-type').value;
  const event={id:editingId||crypto.randomUUID(),type,team:$('event-team').value,time:parseTime($('event-time').value)-currentMedia.offset,player:$('event-player').value.trim(),assist:type==='goal'?$('event-assist').value.trim():'',cornerId:type==='goal'?$('event-corner').value||null:null,note:$('event-note').value.trim()};
  const previousEvent=events.find(x=>x.id===editingId);
  if(activeSuggestionId||previousEvent?.suggestionId)event.suggestionId=activeSuggestionId||previousEvent.suggestionId;
  const error=validateEvent(event,events,video.duration);
  if(error){$('form-error').textContent=error;return;}
  // Editing a linked corner must preserve chronology and team for its goals.
  const affected=events.filter(g=>g.cornerId===event.id);
  if(affected.some(g=>event.type!=='corner'||g.team!==event.team||g.time<event.time)){$('form-error').textContent='This corner is linked to a goal. Unlink it in the goal before changing its type, team, or moving it after the goal.';return;}
  const edited=!!editingId;events=events.filter(x=>x.id!==event.id).concat(event);commit();dialog.close();notify(edited?'Moment updated.':'Moment saved. Your stats are up to date.');
};
async function confirmAction(title,message){
  $('confirm-title').textContent=title;$('confirm-message').textContent=message;const modal=$('confirm-dialog');modal.showModal();
  return new Promise(resolve=>{const close=()=>{modal.removeEventListener('close',closed);};const closed=()=>{close();resolve(false);};modal.addEventListener('close',closed,{once:true});$('confirm-cancel').onclick=()=>modal.close();$('confirm-ok').onclick=()=>{close();modal.close();resolve(true);};});
}
function download(blob,name){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function exportPayload(){return {version:1,mediaId:currentMedia.id,recordingOffset:currentMedia.offset,teams,exportedAt:new Date().toISOString(),events,detectorSetup:{goals,range:{basis:'clip',start:$('scan-start').value,end:$('scan-end').value}}};}
$('export-json').onclick=()=>{if(!currentMedia)return;download(new Blob([JSON.stringify(exportPayload(),null,2)],{type:'application/json'}),`touchline-${currentMedia.id}.json`);notify('JSON backup exported.');};
function csvCell(value){let s=String(value??'');if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
$('export-csv').onclick=()=>{if(!currentMedia)return;const rows=[['Recording time','Type','Team','Player','Assister','Linked corner','Notes'],...events.slice().sort((a,b)=>a.time-b.time).map(e=>[formatTime(e.time+currentMedia.offset),e.type,teams[e.team],e.player,e.assist,e.cornerId?formatTime((events.find(c=>c.id===e.cornerId)?.time??0)+currentMedia.offset):'',e.note])];download(new Blob(['\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),`touchline-${currentMedia.id}.csv`);notify('CSV exported.');};
$('import-json').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file||!currentMedia)return;
  const mediaId=currentMedia.id;
  try{
    if(file.size>5*1024*1024)throw Error('Choose a JSON export smaller than 5 MB.');
    const data=JSON.parse(await file.text());
    if(data.mediaId!==mediaId)throw Error('This backup belongs to a different recording. Select that recording first.');
    const error=validateImport(data,Number.isFinite(video.duration)?video.duration:Infinity);if(error)throw Error(error);
    if(!videoReady)throw Error('Wait for the recording to load before importing.');
    const importedSetup=readBackupSetup(data.detectorSetup,currentMedia.offset,video.duration,parseTime);
    if(!await confirmAction('Import these moments?',`This will replace ${events.length} existing tags for this recording with ${data.events.length} imported tags. Export your current tags first if you need a backup.`))return;
    if(currentMedia.id!==mediaId)throw Error('The recording changed. Please try importing again.');
    const before=events,oldGoals=goals,oldRange={start:$('scan-start').value,end:$('scan-end').value};
    events=data.events;if(importedSetup){goals=importedSetup.goals;$('scan-start').value=importedSetup.range.start;$('scan-end').value=importedSetup.range.end;saveSetup();}
    commit();notify(`${events.length} moments imported${importedSetup?' with goal marks and scan range':''}.`,()=>{events=before;goals=oldGoals;$('scan-start').value=oldRange.start;$('scan-end').value=oldRange.end;saveSetup();commit();notify('Import undone.');});
  }catch(error){notify(error instanceof SyntaxError?'This file is not valid JSON.':error.message);}
};
$('event-list').onclick=async e=>{
  const button=e.target.closest('button[data-action]');if(!button)return;
  const id=button.closest('[data-id]').dataset.id,event=events.find(x=>x.id===id);if(!event)return;
  if(button.dataset.action==='edit')return openEvent(event.type,event);
  if(button.dataset.action==='replay'){video.currentTime=Math.max(0,event.time-8);replayEnd=Math.min(video.duration,event.time+5);video.play().catch(()=>{});$('studio').scrollIntoView({behavior:'smooth'});notify(`Replaying ${formatTime(event.time+currentMedia.offset)} · 8 seconds before, 5 after.`);return;}
  if(button.dataset.action==='delete'){
    const previous=events;const deletedMedia=currentMedia.id;
    events=events.filter(x=>x.id!==id).map(g=>g.cornerId===id?{...g,cornerId:null}:g);commit();
    notify(event.type==='corner'&&previous.some(g=>g.cornerId===id)?'Corner deleted. Its goal is kept and unlinked.':'Moment deleted.',()=>{if(currentMedia.id!==deletedMedia)return notify('Return to the original recording to restore this moment.');events=previous;commit();notify('Moment restored.');});return;
  }
  if(button.dataset.action==='clip'){
    button.disabled=true;
    const selectedMedia=currentMedia.id,start=Math.max(0,event.time-10),end=Math.min(video.duration,event.time+10);
    notify('Exporting your clip… this may take a few seconds.');
    try{const response=await fetch('/api/clip',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mediaId:selectedMedia,start,end})});if(!response.ok){const data=await response.json();throw Error(data.error||'Clip export failed.');}download(await response.blob(),`touchline-${selectedMedia}-${event.type}-${formatTime(event.time+currentMedia.offset).replace(':','m')}s.mp4`);notify('Your video clip is ready.');}catch(error){notify(error.message);}finally{button.disabled=false;}
  }
};
document.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||dialog.open||$('confirm-dialog').open||$('clip-export-dialog').open||e.target.closest('input,textarea,select,button,[contenteditable="true"]'))return;
  if(selectingGoal){if(e.key==='Escape')cancelGoalMark();e.preventDefault();return;}
  const key=e.key.toLowerCase();
  if(key===' '){e.preventDefault();togglePlay();}
  else if(key==='arrowleft'){e.preventDefault();seek(-5);}
  else if(key==='arrowright'){e.preventDefault();seek(5);}
  else if(['g','c','f'].includes(key)){e.preventDefault();openEvent({g:'goal',c:'corner',f:'foul'}[key]);}
});
window.addEventListener('pagehide',rememberPosition);

// Goal areas are separate from scoring events. Every rectangle is tied to the
// exact recording frame on which the user drew it, including later re-marks.
const goalCanvas=$('goal-overlay'),goalContext=goalCanvas.getContext('2d');
const goalColors={a:'#d6ff8f',b:'#8bd9ff'};
function loadSetup(){
  goals=emptyGoals();$('scan-start').value='';$('scan-end').value='';
  try{const data=JSON.parse(localStorage.getItem(storageKey()+':setup')||'null');if(data){goals=cleanSavedGoals(data.goals);const range=toClipRange(data.range,currentMedia.offset,parseTime);$('scan-start').value=range.start;$('scan-end').value=range.end;}}catch{}
}
function saveSetup(){
  try{localStorage.setItem(storageKey()+':setup',JSON.stringify({version:1,goals,range:{basis:'clip',start:$('scan-start').value,end:$('scan-end').value}}));}catch{notify('Your goal marks could not be saved in this browser. Export JSON to keep them.');}
}
function currentScan(){return makeScanRequest(goals,$('scan-start').value,$('scan-end').value,currentMedia?.offset||0,videoReady?video.duration:NaN,parseTime);}
function renderSetup(){
  if(!currentMedia)return;
  const count=goals.reduce((n,g)=>n+g.anchors.length,0),marked=goals.filter(g=>g.anchors.length).length,running=analysis?.status==='running';
  $('setup-recording-name').textContent=currentMedia.label;
  $('open-trial').hidden=currentMedia.id==='practice'||!media.some(m=>m.id==='practice');
  $('load-example').hidden=!['practice','tryout'].includes(currentMedia.id);
  for(const goal of goals){
    $('goal-marks-'+goal.id).innerHTML=goal.anchors.length?goal.anchors.map(a=>`<span class="mark-chip"><button data-mark-action="jump" data-goal-id="${goal.id}" data-mark-time="${a.time}" title="Show this marked frame">${formatTime(a.time+currentMedia.offset)}</button><button data-mark-action="remove" data-goal-id="${goal.id}" data-mark-time="${a.time}" aria-label="Remove Goal ${goal.id.toUpperCase()} mark at ${formatTime(a.time+currentMedia.offset)}">×</button></span>`).join(''):'<span class="unmarked-label">Not marked yet</span>';
  }
  let error='',request=null;
  if(videoReady){try{request=currentScan();}catch(e){error=e.message;}}
  $('scan-range-error').textContent=count&&videoReady?error:'';
  const clipStart=parseTime($('scan-start').value),clipEnd=parseTime($('scan-end').value);
  $('scan-time-help').textContent=videoReady?`Use the player clock: 00:00–${formatTime(video.duration)}. `+(Number.isFinite(clipStart)&&Number.isFinite(clipEnd)?`Recording: ${formatTime(clipStart+currentMedia.offset)}–${formatTime(clipEnd+currentMedia.offset)}.`:''):'Use the video player clock · up to 10 minutes per scan.';
  $('goal-selection-status').textContent=!videoReady?'Loading the recording…':!count?'Pause at a visible goal, then click its Mark in video button.':`${marked} goal ${marked===1?'area':'areas'} · ${count} saved ${count===1?'mark':'marks'}${request?' · '+formatTime(request.length)+' selected · '+request.goals.length+' goal '+(request.goals.length===1?'reference':'references')+' available':''}.`;
  $('scan-video').disabled=running||!request;
  $('scan-video').textContent=running?'Scanning locally…':request?`Find moments in ${formatTime(request.length)}`:'Find near-goal moments';
  if(videoReady&&!selectingGoal)drawScanOverlay();
  document.querySelectorAll('[data-mark-goal]').forEach(b=>{b.disabled=!videoReady;b.textContent=goals.find(g=>g.id===b.dataset.markGoal)?.anchors.length?'Add reference view':'Mark in video';});
  $('step-clip').classList.toggle('done',videoReady);$('step-goals').classList.toggle('done',marked>0);
  $('step-scan').classList.toggle('done',analysis?.status==='complete');$('step-scan').classList.toggle('working',running);
  $('step-review').classList.toggle('done',analysis?.status==='complete'&&!(analysis.suggestions||[]).some(s=>!dismissed.has(s.id)&&!events.some(e=>e.suggestionId===s.id)));
}
function clearGoalCanvas(){goalCanvas.width=1280;goalCanvas.height=720;goalContext.clearRect(0,0,1280,720);}
function paintGoal(box,id,reference=false){
  const [x1,y1,x2,y2]=box.map((v,i)=>v*(i%2?720:1280)),color=goalColors[id]||goalColors.a;
  goalContext.setLineDash(reference?[12,9]:[]);goalContext.strokeStyle=reference?'#ffe2a0':color;goalContext.fillStyle=(reference?'#ffe2a0':color)+'22';goalContext.lineWidth=4;
  goalContext.fillRect(x1,y1,x2-x1,y2-y1);goalContext.strokeRect(x1,y1,x2-x1,y2-y1);
  goalContext.font='bold 18px sans-serif';goalContext.fillStyle=color;goalContext.fillText((reference?'REFERENCE ':'DETECTED GOAL ')+id.toUpperCase()+(reference?' · not tracking':''),Math.max(5,x1),Math.max(23,y1-10));goalContext.setLineDash([]);
}
function drawScanOverlay(){
  if(selectingGoal)return;
  const state=describeGoalOverlay(goals,analysis,video.currentTime,video.paused);
  $('tracking-state').dataset.mode=state.mode;
  $('tracking-mode').textContent={reference:'REFERENCE ONLY',processing:'OFFLINE SCAN RUNNING',stale:'NEW MARKS NOT SCANNED',setup:'SETUP · NOT LIVE',outside:'OUTSIDE SAVED SCAN',result:'SAVED TRACKING RESULT',unmatched:'NO MATCH IN SAVED SCAN'}[state.mode];
  $('tracking-state-text').textContent=state.message;
  $('scan-from-player').hidden=state.mode==='result'||state.mode==='processing';
  if(state.referenceMarks.length){goalCanvas.hidden=false;clearGoalCanvas();state.referenceMarks.forEach(a=>paintGoal(a.box,a.id,true));return;}
  if(!state.tracked.length||!state.inRange){goalCanvas.hidden=true;return;}
  goalCanvas.hidden=false;clearGoalCanvas();state.tracked.forEach(g=>paintGoal(g.goalBox,g.id));
  for(const ball of state.frame.balls||[]){
    const [x1,y1,x2,y2]=ball.box.map((v,i)=>v*(i%2?720/video.videoHeight:1280/video.videoWidth));
    goalContext.strokeStyle='#ffe27b';goalContext.lineWidth=3;goalContext.strokeRect(x1-6,y1-6,x2-x1+12,y2-y1+12);
  }
}
function cancelGoalMark(){
  selectingGoal=false;markingGoalId=null;goalStart=null;goalCanvas.hidden=true;goalCanvas.classList.remove('selecting');$('marking-banner').hidden=true;
}
function beginGoalMark(id){
  if(!videoReady||video.readyState<2){notify('Play or seek the video until the goal is visible, then mark it.');return;}
  video.pause();replayEnd=null;markingGoalId=id;selectingGoal=true;goalStart=null;
  goalCanvas.hidden=false;goalCanvas.classList.add('selecting');clearGoalCanvas();
  $('marking-banner').hidden=false;$('marking-instructions').textContent=`Goal ${id.toUpperCase()}: drag a box around the goal mouth at ${formatTime(video.currentTime+currentMedia.offset)}. Include both posts and the crossbar.`;
  video.closest('.video-panel').scrollIntoView({behavior:'smooth',block:'start'});
}
function goalPointer(event){const rect=goalCanvas.getBoundingClientRect();return [Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width)),Math.max(0,Math.min(1,(event.clientY-rect.top)/rect.height))];}
$('cancel-marking').onclick=()=>{cancelGoalMark();drawScanOverlay();};
for(const button of document.querySelectorAll('[data-mark-goal]'))button.onclick=()=>beginGoalMark(button.dataset.markGoal);
goalCanvas.addEventListener('pointerdown',event=>{if(!selectingGoal)return;event.preventDefault();goalStart=goalPointer(event);goalCanvas.setPointerCapture(event.pointerId);});
goalCanvas.addEventListener('pointermove',event=>{if(!selectingGoal||!goalStart)return;const point=goalPointer(event);clearGoalCanvas();paintGoal([Math.min(point[0],goalStart[0]),Math.min(point[1],goalStart[1]),Math.max(point[0],goalStart[0]),Math.max(point[1],goalStart[1])],markingGoalId,true);});
goalCanvas.addEventListener('pointercancel',()=>{goalStart=null;});
goalCanvas.addEventListener('pointerup',event=>{
  if(!selectingGoal||!goalStart)return;
  const point=goalPointer(event),box=[Math.min(point[0],goalStart[0]),Math.min(point[1],goalStart[1]),Math.max(point[0],goalStart[0]),Math.max(point[1],goalStart[1])],id=markingGoalId;
  goalStart=null;
  try{goals=addGoalMark(goals,id,video.currentTime,box);}catch(e){notify(e.message);return;}
  cancelGoalMark();saveSetup();renderSetup();drawScanOverlay();
  notify(`Goal ${id.toUpperCase()} saved at ${formatTime(video.currentTime+currentMedia.offset)}. Mark the other end when visible, or run your scan.`);
});
$('goal-setup').onclick=event=>{
  const button=event.target.closest('[data-mark-action]');if(!button)return;
  const id=button.dataset.goalId,time=Number(button.dataset.markTime);
  if(button.dataset.markAction==='jump'){cancelGoalMark();video.pause();video.currentTime=time;video.closest('.video-panel').scrollIntoView({behavior:'smooth',block:'start'});return;}
  goals=goals.map(g=>g.id===id?{...g,anchors:g.anchors.filter(a=>a.time!==time)}:g);saveSetup();renderSetup();drawScanOverlay();
};
for(const input of [$('scan-start'),$('scan-end')])input.oninput=()=>{saveSetup();renderSetup();};
$('load-example').onclick=()=>{
  if(!videoReady||!['practice','tryout'].includes(currentMedia.id))return;
  const examples=[{id:'a',time:0,box:[0.43,0.425,0.577,0.535]},{id:'b',time:94,box:[0.855,0.388,0.99,0.461]}];
  for(const mark of examples)if(!goals.find(g=>g.id===mark.id).anchors.some(a=>Math.abs(a.time-mark.time)<0.25))goals=addGoalMark(goals,mark.id,mark.time,mark.box);
  $('scan-start').value='00:00';$('scan-end').value=formatTime(Math.min(300,Math.floor(video.duration)));
  saveSetup();renderSetup();video.pause();video.currentTime=0;drawScanOverlay();
  notify('Example marks added: Goal A at 15:00 and Goal B at 16:34. Inspect the marks or start the scan.');
};
for(const step of document.querySelectorAll('[data-guide]'))step.onclick=()=>{
  const action=step.dataset.guide;
  if(action==='clip'){video.closest('.video-panel').scrollIntoView({behavior:'smooth',block:'start'});$('media-select').focus({preventScroll:true});}
  else if(action==='goals'){$('scan-setup').scrollIntoView({behavior:'smooth',block:'start'});document.querySelector('[data-mark-goal="a"]').focus({preventScroll:true});}
  else if(action==='scan'){$('scan-start').scrollIntoView({behavior:'smooth',block:'center'});$('scan-start').focus({preventScroll:true});}
  else $('detector').scrollIntoView({behavior:'smooth',block:'start'});
};
video.addEventListener('timeupdate',drawScanOverlay);
video.addEventListener('pause',drawScanOverlay);video.addEventListener('play',drawScanOverlay);
$('scan-from-player').onclick=()=>{$('scan-setup').scrollIntoView({behavior:'smooth',block:'start'});$('scan-video').focus({preventScroll:true});};
function saveDismissed(){try{localStorage.setItem(storageKey()+':dismissed',JSON.stringify([...dismissed]));}catch{notify('Could not save review decisions in this browser.');}}
async function refreshAnalysis(){
  if(!currentMedia)return;
  const id=currentMedia.id,generation=analysisGeneration;
  try{
    const response=await fetch(`/api/analysis/${id}`);if(!response.ok)throw Error('Could not read the scan results.');
    const report=await response.json();if(generation!==analysisGeneration)return;
    analysis=report;renderSuggestions();drawScanOverlay();
    if(report.status==='running'){clearTimeout(analysisTimer);analysisTimer=setTimeout(refreshAnalysis,1500);}
  }catch(error){if(generation===analysisGeneration){analysis={status:'error',error:error.message};renderSuggestions();}}
}
function renderSuggestions(){
  const status=$('scan-status'),list=$('suggestion-list');if(!status)return;renderSetup();
  const running=analysis?.status==='running',complete=analysis?.status==='complete';
  const suggestions=analysis?.suggestions||[];
  const confirmed=new Set(events.map(e=>e.suggestionId).filter(Boolean)),pending=suggestions.filter(s=>!dismissed.has(s.id)&&!confirmed.has(s.id));
  $('restore-dismissed').hidden=!suggestions.some(s=>dismissed.has(s.id));
  $('review-progress').textContent=suggestions.length?`${pending.length} pending · ${suggestions.filter(s=>confirmed.has(s.id)).length} confirmed · ${suggestions.filter(s=>dismissed.has(s.id)).length} dismissed`:'';
  $('scan-progress').hidden=!running;$('goal-coverage').innerHTML='';
  $('scan-result-badge').textContent=running?'SCANNING':complete?(analysis.version>=3?'SCAN FINISHED':'OLDER SCAN · RUN AGAIN'):'READY WHEN YOU ARE';
  if(!analysis){status.textContent='Checking your last scan…';list.innerHTML='';return;}
  if(running){
    const progress=analysis.progress,percent=progress?Math.round(progress.processed/progress.total*100):0;
    $('scan-progress').value=percent;status.textContent=`${percent?percent+'% · ':''}Scanning ${formatTime(analysis.start+currentMedia.offset)}–${formatTime(analysis.start+analysis.length+currentMedia.offset)} locally. You can continue watching while this runs.`;list.innerHTML='';return;
  }
  if(analysis.status==='error'){status.textContent=analysis.error||'Scan failed. Please try again.';list.innerHTML='';return;}
  if(!complete){status.textContent='No scan yet. Follow steps 1–3 above, then your suggested clips will appear here.';list.innerHTML='';return;}
  const coverage=analysis.coverage,summary=analysis.summary;
  const assessed=summary.assessedSeconds??summary.goalTrackedFrames/coverage.fps;
  const missing=summary.unassessedSeconds??Math.max(0,coverage.end-coverage.start-assessed);
  const limited=assessed/Math.max(1,coverage.end-coverage.start)<.1;
  if(limited&&analysis.version>=3)$('scan-result-badge').textContent='LIMITED GOAL COVERAGE';
  status.textContent=`${analysis.version<3?'This result used the older tracker; run a new scan for automatic goal recovery. ':''}Scanned ${formatTime(coverage.start+currentMedia.offset)}–${formatTime(coverage.end+currentMedia.offset)} · ${summary.wallSeconds}s processing · $0 API charges. A goal was located for ${formatTime(assessed)}; ${formatTime(missing)} had no verified goal position. ${summary.autoReacquisitions??0} automatic recoveries. New reference views apply on your next scan.`;
  const goalCoverage=analysis.goalCoverage||[];
  const weakGoals=[...new Set((analysis.referenceQuality||[]).filter(r=>!r.usable).map(r=>r.goalId.toUpperCase()))];
  $('goal-coverage').innerHTML=(weakGoals.length?`<p class="coverage-warning">Some reference views for Goal ${esc(weakGoals.join(', '))} lacked enough detail. Add a clearer view of the goal and its surroundings.</p>`:'')+(missing>0?`<p class="coverage-warning">${limited?'Goal coverage is too limited for a useful negative result. ':''}The detector keeps searching when a goal disappears. Off-screen or uncertain intervals stay unknown; an extra clear reference can help with difficult views.</p>`:'')+goalCoverage.map(g=>`<div class="coverage-row"><strong class="goal-label-${g.id}">Goal ${g.id.toUpperCase()}</strong><span>${g.marks} reference ${g.marks===1?'view':'views'} · ${formatTime(g.assessedSeconds)} located · ${(g.reacquisitions||[]).length} recoveries</span>${(g.reacquisitions||[]).length?`<div class="recovery-times"><span>Review recoveries:</span>${g.reacquisitions.slice(0,20).map(r=>`<button data-recovery-time="${r.time}" title="Replay automatic recovery at ${formatTime(r.time+currentMedia.offset)}">${formatTime(r.time+currentMedia.offset)}</button>`).join('')}</div>`:''}${g.losses.length?`<button class="text-button" data-find-view="${g.id}" data-lost-time="${g.losses[g.losses.length-1].time}">Inspect an unmatched view after ${formatTime(g.losses[g.losses.length-1].time+currentMedia.offset)} →</button>`:''}</div>`).join('');
  if(!pending.length){list.innerHTML=`<div class="scan-empty"><strong>${suggestions.length?'Review complete for these suggestions.':limited?'Insufficient goal coverage to assess this range.':'No near-goal moments flagged where a goal was located.'}</strong><p>${suggestions.length?'Confirmed events appear in your timeline below.':limited?'This is not a finding of no chances. Try a clearer reference view and scan again.':'The detector searched for the marked goals throughout the range. Unmatched intervals remain unassessed.'}</p></div>`;return;}
  list.innerHTML=pending.map(s=>`<article class="suggestion-row" data-suggestion="${esc(s.id)}"><div class="suggestion-info"><span class="suggestion-label">NEAR-GOAL PLAY · NEEDS REVIEW</span><h3>${esc(s.title)}</h3><p>${formatTime(s.start+currentMedia.offset)}–${formatTime(s.end+currentMedia.offset)} · ${esc(s.evidence)}</p></div><div class="suggestion-actions"><button class="button button-outline" data-suggestion-action="replay">${icon('play')}Replay</button><button class="button button-outline" data-suggestion-action="export">Export clip</button><button class="button button-primary" data-suggestion-action="classify">Classify event</button><button class="text-button" data-suggestion-action="dismiss">Dismiss</button></div></article>`).join('');
}
$('goal-coverage').onclick=event=>{
  const recovery=event.target.closest('[data-recovery-time]');
  if(recovery){const time=Number(recovery.dataset.recoveryTime);cancelGoalMark();video.currentTime=Math.max(0,time-1);replayEnd=Math.min(video.duration,time+3);video.play().catch(()=>{});video.closest('.video-panel').scrollIntoView({behavior:'smooth',block:'start'});return;}
  const button=event.target.closest('[data-find-view]');if(!button)return;cancelGoalMark();video.pause();video.currentTime=Number(button.dataset.lostTime);video.closest('.video-panel').scrollIntoView({behavior:'smooth',block:'start'});notify(`Inspect Goal ${button.dataset.findView.toUpperCase()}. Automatic matching keeps searching; add a clearer reference if it is visibly missing the goal.`);
};
$('open-trial').onclick=()=>{$('media-select').value='practice';setMedia('practice');};
$('scan-video').onclick=async()=>{
  let request;try{request=currentScan();}catch(error){notify(error.message);return;}
  const id=currentMedia.id,generation=analysisGeneration;
  try{
    $('scan-video').disabled=true;
    const response=await fetch(`/api/analysis/${id}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});
    const data=await response.json();if(!response.ok)throw Error(data.error||'Could not start local scanning.');
    if(generation!==analysisGeneration)return;
    analysis=data;renderSuggestions();clearTimeout(analysisTimer);analysisTimer=setTimeout(refreshAnalysis,1500);$('detector').scrollIntoView({behavior:'smooth',block:'start'});
  }catch(error){notify(error.message);renderSetup();}
};
$('restore-dismissed').onclick=()=>{dismissed.clear();saveDismissed();renderSuggestions();};
$('suggestion-list').onclick=event=>{
  const button=event.target.closest('[data-suggestion-action]');if(!button)return;
  const id=button.closest('[data-suggestion]').dataset.suggestion;
  const suggestion=analysis?.suggestions.find(s=>s.id===id);if(!suggestion)return;
  if(button.dataset.suggestionAction==='export'){openShortClipExport('suggestions','suggestion-'+id);return;}
  if(button.dataset.suggestionAction==='dismiss'){dismissed.add(id);saveDismissed();renderSuggestions();return;}
  if(button.dataset.suggestionAction==='replay'){video.currentTime=suggestion.start;replayEnd=suggestion.end;video.play().catch(()=>{});$('studio').scrollIntoView({behavior:'smooth'});return;}
  openEvent('');if(!dialog.open)return;
  activeSuggestionId=id;$('event-type').value='';$('event-team').value='';$('event-time').value=formatTime(suggestion.time+currentMedia.offset);$('event-note').value='Reviewed local YOLO near-goal candidate. '+suggestion.evidence;updateForm();$('dialog-eyebrow').textContent='REVIEW SUGGESTION';$('event-type').focus();
};

const clipDialog=$('clip-export-dialog');
let clipContext=null,clipCandidates=[],clipSelection=new Set(),clipBusy=false,clipController=null;
function plannedClips(mode){return planClipCandidates({...clipContext,mode,length:Number($('clip-export-length').value)});}
function updateClipControls(){
  const selected=clipCandidates.filter(c=>clipSelection.has(c.id));
  $('clip-selection-summary').textContent=`${selected.length} of ${clipCandidates.length} selected · up to 12 per export`;
  $('clip-select-first').textContent=clipCandidates.length>12?'Select first 12':'Select all';
  $('download-clips').disabled=clipBusy||!selected.length||selected.length>12;
  $('download-clips').textContent=clipBusy?'Preparing clips…':selected.length>1?`Download ${selected.length} clips (ZIP)`:'Download MP4';
  for(const id of ['clip-export-mode','clip-export-length','clip-export-quality','clip-select-first','clip-clear'])$(id).disabled=clipBusy;
  document.querySelectorAll('#clip-export-list input').forEach(input=>input.disabled=clipBusy);
}
function renderClipCandidates(reset=true,onlyId=null){
  clipCandidates=plannedClips($('clip-export-mode').value);
  clipSelection=reset?new Set(onlyId?clipCandidates.filter(c=>c.id===onlyId).map(c=>c.id):clipCandidates.slice(0,12).map(c=>c.id)):new Set([...clipSelection].filter(id=>clipCandidates.some(c=>c.id===id)));
  $('clip-export-list').innerHTML=clipCandidates.length?clipCandidates.map(c=>`<label class="clip-choice"><input type="checkbox" value="${esc(c.id)}" ${clipSelection.has(c.id)?'checked':''}><span><strong>${esc(c.title)}</strong><small>Clip ${formatTime(c.start)}–${formatTime(c.end)} · recording ${formatTime(c.start+clipContext.offset)}–${formatTime(c.end+clipContext.offset)}</small><small>${esc(c.detail)}</small></span></label>`).join(''):'<div class="clip-export-empty">No moments available in this category. Choose Current playhead to export a missed detection.</div>';
  $('clip-export-error').textContent='';updateClipControls();
}
function openShortClipExport(mode=null,onlyId=null){
  if(clipBusy)return notify('An export is still finishing. Please wait.');
  if(!currentMedia||!Number.isFinite(video.duration))return notify('Wait for the recording to load before exporting.');
  video.pause();replayEnd=null;
  clipContext={mediaId:currentMedia.id,label:currentMedia.label,offset:currentMedia.offset,duration:video.duration,time:video.currentTime,events:[...events],analysis:analysis?.status==='complete'?analysis:null};
  $('clip-export-length').value='15';$('clip-export-quality').value='compact';$('clip-export-status').textContent='';
  for(const option of $('clip-export-mode').options){const labels={suggestions:'Near-goal suggestions',balls:'Ball-detection samples',events:'Tagged events',current:'Current playhead'};option.textContent=`${labels[option.value]} (${plannedClips(option.value).length})`;}
  $('clip-export-mode').value=mode||(plannedClips('suggestions').length?'suggestions':'current');
  renderClipCandidates(true,onlyId);clipDialog.showModal();
}
$('export-short-clips').onclick=()=>openShortClipExport();
$('close-clip-export').onclick=$('cancel-clip-export').onclick=()=>clipDialog.close();
clipDialog.addEventListener('close',()=>{if(clipController)clipController.abort();});
$('clip-export-mode').onchange=()=>renderClipCandidates();
$('clip-export-length').onchange=()=>renderClipCandidates(false);
$('clip-select-first').onclick=()=>{clipSelection=new Set(clipCandidates.slice(0,12).map(c=>c.id));document.querySelectorAll('#clip-export-list input').forEach(input=>input.checked=clipSelection.has(input.value));updateClipControls();};
$('clip-clear').onclick=()=>{clipSelection.clear();document.querySelectorAll('#clip-export-list input').forEach(input=>input.checked=false);updateClipControls();};
$('clip-export-list').onchange=event=>{
  const input=event.target.closest('input[type="checkbox"]');if(!input)return;
  if(input.checked&&clipSelection.size>=12){input.checked=false;$('clip-export-error').textContent='Export up to 12 clips at a time.';return;}
  if(input.checked)clipSelection.add(input.value);else clipSelection.delete(input.value);
  $('clip-export-error').textContent='';updateClipControls();
};
$('clip-export-form').onsubmit=async event=>{
  event.preventDefault();if(clipBusy||!clipContext)return;
  const selected=clipCandidates.filter(c=>clipSelection.has(c.id));if(!selected.length)return;
  const request={mediaId:clipContext.mediaId,mode:$('clip-export-mode').value,quality:$('clip-export-quality').value,clips:selected.map(c=>({start:c.start,end:c.end}))};
  clipBusy=true;clipController=new AbortController();const controller=clipController;
  $('clip-export-status').textContent=`Preparing ${selected.length} ${selected.length===1?'clip':'clips'} locally. The download starts when ready; Cancel stops the export.`;$('clip-export-error').textContent='';updateClipControls();
  try{
    const response=await fetch('/api/clips',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),signal:controller.signal});
    if(!response.ok){const data=await response.json();throw Error(data.error||'Clip export failed.');}
    const filename=response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1]||(selected.length===1?'touchline-clip.mp4':'touchline-clips.zip');
    download(await response.blob(),filename);clipBusy=false;clipController=null;clipDialog.close();notify(`${selected.length===1?'Your clip is':'Your clips are'} ready to download.`);
  }catch(error){if(controller.signal.aborted)notify('Clip export canceled.');else{$('clip-export-error').textContent=error.message;$('clip-export-status').textContent='';}}
  finally{clipBusy=false;if(clipController===controller)clipController=null;updateClipControls();}
};

async function initialize(){
  try{const response=await fetch('/api/media');if(!response.ok)throw Error();media=await response.json();if(!media.length)throw Error('No local recordings found. Set MATCH_VIDEO when starting the server.');$('media-select').innerHTML=media.map(m=>`<option value="${m.id}">${esc(m.label)}</option>`).join('');let chosen='practice';try{chosen=localStorage.getItem('touchline:last-media')||chosen;}catch{};chosen=new URLSearchParams(location.search).get('media')||chosen;if(!media.some(m=>m.id===chosen))chosen=media[0].id;$('media-select').value=chosen;setMedia(chosen);}
  catch(error){$('video-placeholder').innerHTML=`<span>${icon('video')}</span><strong>No recording available</strong><p>${esc(error.message||'Check the local server is running, then refresh.')}</p>`;notify('Could not load local recordings. See the setup guide.');}
}
const aiReview=initializeAIReview({getMedia:()=>currentMedia,getVideo:()=>video,notify,reviewEvent:item=>{
  openEvent(item.type,{type:item.type,time:item.time,player:item.player,assist:item.assist,note:`AI ${item.confidence}: ${item.evidence}`.slice(0,1000)});
  $('event-team').value=item.team==='unknown'?'':item.team;updateCornerOptions();
}});
initialize();
