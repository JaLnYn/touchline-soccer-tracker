import {formatTime,parseTime} from './domain.js';
export function initializeAIReview({getMedia,getVideo,reviewEvent,notify}){
  const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let result=null,controller=null;
  const results=new Map();
  function show(){
    const media=getMedia();result=media?results.get(media.id)||null:null;
    $('ai-results').innerHTML=result?`<h3>AI suggestions · not confirmed stats</h3><p>${esc(result.summary)}</p><p>${result.events.length} suggested events · ${result.events.filter(e=>e.type==='pass').length} passes · ${esc(result.model)}</p>${result.limitations.map(l=>`<p>${esc(l)}</p>`).join('')}${!result.uploadDeleted?'<p>Temporary upload could not be deleted. Remove it from your OpenAI Files dashboard.</p>':''}${result.events.map((e,i)=>`<article class="event-row"><button type="button" class="event-time" data-ai-replay="${i}">${formatTime(e.time+(media.offset||0))}</button><div class="event-description"><h3>${esc(e.type)} · ${esc(e.confidence)} confidence</h3><p>${esc(e.team)}${e.player?' · '+esc(e.player):''}${e.recipient?' → '+esc(e.recipient):''}${e.assist?' · Assist: '+esc(e.assist):''}</p><p>${esc(e.evidence)}</p>${e.corner_event_index!==null?'<p>Possible corner-to-goal sequence. Verify and link the corner when tagging.</p>':''}</div>${e.type!=='pass'?`<button type="button" class="button button-outline" data-ai-review="${i}">Review & tag</button>`:''}</article>`).join('')}<p>Tokens: ${Number(result.usage?.input_tokens||0).toLocaleString()} input / ${Number(result.usage?.output_tokens||0).toLocaleString()} output. These are usage totals, not a dollar estimate.</p><button type="button" id="ai-save" class="button button-outline">Download AI report</button>`:'';
    if($('ai-save'))$('ai-save').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`touchline-${media.id}-ai-report.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  }
  function usePlayhead(){const video=getVideo();if(!getMedia()||!Number.isFinite(video.duration))return;const start=Math.max(0,Math.min(Math.floor(video.currentTime),Math.max(0,Math.floor(video.duration)-15)));$('ai-start').value=formatTime(start);$('ai-end').value=formatTime(Math.min(Math.floor(video.duration),start+15));}
  $('ai-use-playhead').onclick=usePlayhead;
  $('ai-cancel').onclick=()=>controller?.abort();
  $('ai-results').onclick=e=>{
    const replay=e.target.closest('[data-ai-replay]'),review=e.target.closest('[data-ai-review]');
    if(replay){const item=result?.events[Number(replay.dataset.aiReplay)];if(item){getVideo().currentTime=Math.max(0,item.time-3);getVideo().play().catch(()=>{});}return;}
    if(review){const item=result?.events[Number(review.dataset.aiReview)];if(item)reviewEvent(item);}
  };
  $('ai-form').onsubmit=async e=>{
    e.preventDefault();const media=getMedia(),video=getVideo();if(!media)return;
    const start=parseTime($('ai-start').value),end=parseTime($('ai-end').value);
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>video.duration||end-start>30){$('ai-status').textContent='Choose a range within the recording, up to 30 seconds.';return;}
    video.pause();const mediaId=media.id;controller=new AbortController();$('ai-run').disabled=true;$('ai-cancel').hidden=false;$('ai-status').textContent='Preparing clip, uploading to OpenAI, and analyzing…';
    try{const response=await fetch('/api/ai/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mediaId,start,end,context:$('ai-context').value}),signal:controller.signal});const data=await response.json();if(!response.ok)throw Error(data.error||'AI analysis failed.');results.set(mediaId,data);if(getMedia()?.id===mediaId)show();$('ai-status').textContent='Analysis complete. Review the evidence before adding tags. Download the report to keep it.';notify('AI analysis ready.');}
    catch(error){$('ai-status').textContent=error.name==='AbortError'?'Canceled. An API charge may still apply.':error.message;}
    finally{controller=null;$('ai-run').disabled=false;$('ai-cancel').hidden=true;}
  };
  fetch('/api/ai/config').then(r=>r.json()).then(c=>{$('ai-status').textContent=c.configured?'API key configured · Astra 6.3 ready.':'Add OPENAI_API_KEY to the local .env file and restart the server.';}).catch(()=>{$('ai-status').textContent='Could not check AI setup.';});
  return {mediaChanged(){
    show();usePlayhead();const id=getMedia()?.id;if(!id||results.has(id))return;
    fetch(`/api/ai/result/${id}`).then(r=>r.ok?r.json():null).then(data=>{if(data){results.set(id,data);if(getMedia()?.id===id)show();}}).catch(()=>{});
  }};
}
