export function initializeVideoUpload({onAdded,onBusy}){
  const $=id=>document.getElementById(id);let xhr=null,blocked=false,maxBytes=8*1024**3;
  function disable(){ $('video-upload').disabled=!!xhr||blocked; }
  function upload(file){
    if(!file||xhr||blocked)return;
    $('upload-error').textContent='';
    if(!/\.(mp4|mov|webm)$/i.test(file.name)){$('upload-error').textContent='Choose an MP4, MOV, or WebM video.';return;}
    if(!file.size||file.size>maxBytes){$('upload-error').textContent=`Choose a non-empty video smaller than ${Math.round(maxBytes/1024**2)} MB.`;return;}
    xhr=new XMLHttpRequest();xhr.open('POST','/api/media/upload');xhr.setRequestHeader('Content-Type','application/octet-stream');xhr.setRequestHeader('X-Video-Name',encodeURIComponent(file.name));xhr.responseType='json';xhr.timeout=20*60*1000;
    $('upload-progress-wrap').hidden=false;$('video-upload-progress').value=0;$('upload-status').textContent=`Uploading ${file.name}…`;onBusy(true);disable();
    xhr.upload.onprogress=e=>{if(e.lengthComputable){const percent=Math.round(e.loaded/e.total*100);$('video-upload-progress').value=percent;$('upload-status').textContent=percent===100?'Checking your video…':`Adding video · ${percent}%`;}};
    xhr.onload=()=>{if(xhr.status>=200&&xhr.status<300){onAdded(xhr.response);$('upload-error').textContent='';}else $('upload-error').textContent=xhr.response?.error||'Could not add this video. Try an MP4 file.';};
    xhr.onerror=()=>{$('upload-error').textContent='The upload failed. Check your connection and try again.';};
    xhr.ontimeout=()=>{$('upload-error').textContent='Adding this video took too long. Try a shorter recording.';};
    xhr.onabort=()=>{$('upload-error').textContent='Video upload canceled.';};
    xhr.onloadend=()=>{xhr=null;$('upload-progress-wrap').hidden=true;$('video-upload').value='';onBusy(false);disable();};xhr.send(file);
  }
  $('video-upload').onchange=e=>upload(e.target.files[0]);$('cancel-video-upload').onclick=()=>xhr?.abort();
  const zone=$('video-dropzone');zone.ondragover=e=>{e.preventDefault();if(!blocked)zone.classList.add('dragging');};zone.ondragleave=()=>zone.classList.remove('dragging');zone.ondrop=e=>{e.preventDefault();zone.classList.remove('dragging');upload(e.dataTransfer.files[0]);};
  return {setMaxBytes(value){if(Number.isFinite(value)&&value>0){maxBytes=value;$('upload-limit').textContent=value>=1024**3?`Up to ${(value/1024**3).toFixed(0)} GB`:`Up to ${Math.round(value/1024**2)} MB`;}},setDisabled(value){blocked=value;disable();}};
}
