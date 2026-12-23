import {createWriteStream} from 'node:fs';
import {mkdir,rm,rename} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
const execute=promisify(execFile);
export const MAX_UPLOAD_BYTES=8*1024**3;
export function uploadName(value){
  let name;try{name=decodeURIComponent(value||'');}catch{throw Error('Choose a video with a valid file name.');}
  name=name.split(/[\\/]/).at(-1).replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,200);
  if(!/\.(mp4|mov|webm)$/i.test(name))throw Error('Choose an MP4, MOV, or WebM video.');
  return name;
}
export async function saveUpload(req,root,{maxBytes=MAX_UPLOAD_BYTES}={}){
  const label=uploadName(req.headers['x-video-name']),declared=Number(req.headers['content-length']);
  if(Number.isFinite(declared)&&declared>maxBytes)throw Error(`Choose a video smaller than ${Math.round(maxBytes/1024**2)} MB.`);
  const id='upload-'+randomUUID(),dir=path.join(root,id),extension=path.extname(label).toLowerCase();await mkdir(dir,{recursive:true});
  const partial=path.join(dir,'upload.part');let bytes=0;
  try{
    const limit=new Transform({transform(chunk,encoding,callback){bytes+=chunk.length;callback(bytes>maxBytes?Error(`Choose a video smaller than ${Math.round(maxBytes/1024**2)} MB.`):null,chunk);}});
    await pipeline(req,limit,createWriteStream(partial,{flags:'wx'}));
    if(!bytes)throw Error('The selected video is empty.');
    let probe;try{const {stdout}=await execute('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_type,width,height','-of','json',partial],{timeout:20000,maxBuffer:1024*1024});probe=JSON.parse(stdout);}catch{throw Error('Could not read this video. Use an MP4 recording and check FFmpeg is installed.');}
    const duration=Number(probe.format?.duration),stream=probe.streams?.find(s=>s.codec_type==='video');
    if(!stream||!Number.isFinite(duration)||duration<1)throw Error('Choose a video with at least one second of playable footage.');
    const item={id,label,offset:0,duration,size:bytes,width:stream.width,height:stream.height,extension,uploaded:true,path:path.join(dir,'video'+extension)};
    await rename(partial,item.path);return item;
  }catch(error){await rm(dir,{recursive:true,force:true});throw error;}
}
