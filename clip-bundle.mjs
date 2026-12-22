import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

export function validateClipRequest(input,duration){
  if(!input||!Number.isFinite(duration)||duration<=0||!Array.isArray(input.clips)||input.clips.length<1||input.clips.length>12)throw Error('Select between 1 and 12 short clips.');
  if(!['compact','source'].includes(input.quality))throw Error('Choose compact or source-detail export quality.');
  if(!['suggestions','balls','events','current'].includes(input.mode))throw Error('Choose a valid clip source.');
  const seen=new Set(),clips=[];
  for(const clip of input.clips){
    if(!clip||!Number.isFinite(clip.start)||!Number.isFinite(clip.end)||clip.start<0||clip.end<=clip.start||clip.end>duration+.05||clip.end-clip.start>30.05)throw Error('Each clip must be within the recording and at most 30 seconds long.');
    const start=clip.start,end=Math.min(duration,clip.end),key=`${Math.round(start*1000)}-${Math.round(end*1000)}`;
    if(!seen.has(key)){clips.push({start,end});seen.add(key);}
  }
  if(clips.reduce((n,c)=>n+c.end-c.start,0)>360.1)throw Error('Export up to six minutes of short clips at a time.');
  return {clips,quality:input.quality,mode:input.mode};
}
function command(program,args,{signal,timeout=120000}={}){
  return new Promise((resolve,reject)=>{
    const child=spawn(program,args,{stdio:['ignore','pipe','pipe'],signal});let output='';
    child.stdout.on('data',chunk=>{if(output.length<32768)output+=chunk;});child.stderr.resume();
    const timer=setTimeout(()=>{child.kill('SIGKILL');reject(Error('Export took too long. Try fewer clips.'));},timeout);
    child.once('error',error=>{clearTimeout(timer);reject(Error(error.name==='AbortError'?'Export canceled.':`${program} is required for this export. Install it and try again.`));});
    child.once('close',code=>{clearTimeout(timer);code===0?resolve(output):reject(Error(`Could not finish ${program==='zip'?'the ZIP archive':'the video export'}. Try another segment.`));});
  });
}
export async function createClipBundle(item,input,signal){
  const probe=await command('ffprobe',['-v','error','-show_entries','format=duration','-of','json',item.path],{signal,timeout:15000});
  const duration=Number(JSON.parse(probe).format?.duration),request=validateClipRequest(input,duration);
  const dir=await mkdtemp(path.join(tmpdir(),'touchline-clips-'));
  try{
    const outputs=[],metadata=[];
    for(let index=0;index<request.clips.length;index++){
      const clip=request.clips[index],filename=`clip-${String(index+1).padStart(2,'0')}-${Math.floor(clip.start)}s.mp4`,file=path.join(dir,filename);
      const encoding=request.quality==='compact'?['-vf',"scale=w='min(1280,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",'-r','15','-crf','28','-b:a','64k']:['-crf','23','-b:a','128k'];
      await command('ffmpeg',['-hide_banner','-loglevel','error','-ss',String(clip.start),'-i',item.path,'-t',String(clip.end-clip.start),'-map','0:v:0','-map','0:a?','-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-c:a','aac',...encoding,'-movflags','+faststart',file],{signal});
      outputs.push(file);metadata.push({file:filename,clipStart:clip.start,clipEnd:clip.end,recordingStart:clip.start+(item.offset||0),recordingEnd:clip.end+(item.offset||0)});
    }
    let file=outputs[0],mime='video/mp4',filename=`touchline-${item.id}-${Math.floor(request.clips[0].start)}s.mp4`;
    if(outputs.length>1){
      const manifest=path.join(dir,'clips.json');await writeFile(manifest,JSON.stringify({version:1,mediaId:item.id,source:item.label,mode:request.mode,quality:request.quality,overlayIncluded:false,clips:metadata},null,2)+'\n');
      file=path.join(dir,'clips.zip');filename=`touchline-${item.id}-${outputs.length}-clips.zip`;mime='application/zip';
      await command('zip',['-q','-j','-0',file,...outputs,manifest],{signal,timeout:30000});
    }
    const size=(await stat(file)).size;
    return {file,mime,filename,size,cleanup:()=>rm(dir,{recursive:true,force:true})};
  }catch(error){await rm(dir,{recursive:true,force:true});throw error;}
}
