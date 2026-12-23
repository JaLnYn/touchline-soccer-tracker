import {sameOrigin,browserSession,openAIKey} from './hosting.mjs';
import {saveUpload} from './media-upload.mjs';
import {analyzeClip,validateAIRequest} from './ai-analysis.mjs';
import http from 'node:http';
import {createReadStream} from 'node:fs';
import {stat, readFile, mkdtemp, rm, mkdir, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {pipeline} from 'node:stream/promises';
import {createClipBundle} from './clip-bundle.mjs';
import {parseRange, normalizeScan} from './server-utils.mjs';

try{process.loadEnvFile();}catch(error){if(error.code!=='ENOENT')throw error;}

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 5173);
const host=process.env.HOST||'127.0.0.1';
const originOptions={trustProxy:process.env.TRUST_PROXY==='1',publicOrigin:process.env.PUBLIC_ORIGIN||''};
const maxUploadBytes=Math.min(8192,Math.max(1,Number(process.env.MAX_UPLOAD_MB)||8192))*1024**2;
const uploadRoot=await mkdtemp(path.join(tmpdir(),'touchline-upload-session-'));
const aiReports=new Map();
const maxStoredBytes=(Number(process.env.MAX_STORAGE_MB)||(process.env.NODE_ENV==='production'?512:16384))*1024**2;
const expiry=setInterval(async()=>{if(aiBusy||uploadBusy||scanBusy||rendering)return;for(let index=media.length-1;index>=0;index--){const item=media[index];if(item.uploaded&&Date.now()-item.lastUsed>3600000){media.splice(index,1);aiReports.delete(item.id);jobs.delete(item.id);await rm(path.dirname(item.path),{recursive:true,force:true}).catch(()=>{});}}},60000);expiry.unref();
let localConfig={};
try{localConfig=JSON.parse(await readFile(path.join(root,'touchline.local.json'),'utf8'));}catch(error){if(error.code!=='ENOENT')console.warn('Could not read touchline.local.json; using environment/default settings.');}
const media = [
  {id:'practice', label:'5-minute practice · 15:00–20:00', path:path.join(root,'analysis/fvu-vs-ac-florida-15m-to-20m.mp4'),offset:900},
  {id:'match', label:'FVU U19 vs AC Florida · Full recording', path:process.env.MATCH_VIDEO || (typeof localConfig.matchVideo==='string'?localConfig.matchVideo:path.join(root,'videos/match.mp4')), offset:0},
  {id:'sample', label:'Match sample · 15:00–16:00', path:path.join(root,'analysis/match-15min-sample.mp4'),offset:900},
  {id:'tryout', label:'YOLO trial · 15:00–17:00', path:path.join(root,'analysis/fvu-vs-ac-florida-15m-to-17m-upload.mp4'),offset:900},
  {id:'tracking',label:'Player tracking test · 15:36–16:00',path:path.join(root,'analysis/local-tracking.mp4'),offset:936},
];
const staticFiles = {'/':'index.html','/app.js':'app.js','/styles.css':'styles.css','/domain.js':'domain.js','/goal-setup.js':'goal-setup.js','/clip-export.js':'clip-export.js','/ai-review.js':'ai-review.js','/ai-players.js':'ai-players.js','/api-key.js':'api-key.js','/video-upload.js':'video-upload.js'};
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
function json(res,status,data) {res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
let rendering = false;
const jobs=new Map();
let scanBusy=false;
let aiBusy=false;
let uploadBusy=false;
const server = http.createServer(async(req,res)=>{
  try {
    const url = new URL(req.url,'http://localhost');
    // Keep the local service accessible only from its own page (including clip exports).
    if(!sameOrigin(req,originOptions))return json(res,403,{error:'This service only accepts requests from its own page.'});
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    if(url.pathname==='/health'&&req.method==='GET')return json(res,200,{status:'ok'});
    const session=browserSession(req,res,originOptions);
    const accessible=item=>!!item&&(item.uploaded?item.owner===session:process.env.NODE_ENV!=='production');
    const findMedia=id=>{const item=media.find(m=>m.id===id&&accessible(m));if(item?.uploaded)item.lastUsed=Date.now();return item;};
    if (url.pathname === '/api/media' && req.method==='GET') {
      const available=[];
      for(const item of media.filter(accessible)) {try {const s=await stat(item.path);if(s.isFile()) available.push({id:item.id,label:item.label,offset:item.offset,size:s.size,duration:item.duration,uploaded:!!item.uploaded});}catch{}}
      return json(res,200,available);
    }
    if(url.pathname==='/api/media/upload'&&req.method==='POST'){
      if(uploadBusy)return json(res,409,{error:'Another video is being added. Wait for it to finish.'});
      if(Number(req.headers['content-length'])>maxUploadBytes)return json(res,413,{error:`Choose a video smaller than ${Math.round(maxUploadBytes/1024**2)} MB.`});
      const remaining=maxStoredBytes-media.filter(m=>m.uploaded).reduce((total,m)=>total+m.size,0);
      if(remaining<1||Number(req.headers['content-length'])>remaining)return json(res,409,{error:'Temporary video storage is full. Try again later with a smaller clip.'});
      uploadBusy=true;
      try{const item=await saveUpload(req,uploadRoot,{maxBytes:Math.min(maxUploadBytes,remaining)});item.owner=session;item.lastUsed=Date.now();media.push(item);const {path:privatePath,owner:privateOwner,lastUsed:privateLastUsed,...publicItem}=item;return json(res,201,publicItem);}
      catch(error){if(!res.destroyed)return json(res,400,{error:error.message});}
      finally{uploadBusy=false;}return;
    }
    if(url.pathname==='/api/ai/config'&&req.method==='GET')return json(res,200,{configured:!!process.env.OPENAI_API_KEY,model:'gpt-6.3-astra',maxUploadBytes,localDetector:process.env.DISABLE_LOCAL_DETECTOR!=='1'});
    const aiResultMatch=url.pathname.match(/^\/api\/ai\/result\/([a-zA-Z0-9-]{1,80})$/);
    if(aiResultMatch&&findMedia(aiResultMatch[1])&&req.method==='GET'){
      if(aiReports.has(aiResultMatch[1]))return json(res,200,aiReports.get(aiResultMatch[1]));
      if(findMedia(aiResultMatch[1]).uploaded)return json(res,200,null);
      try{return json(res,200,JSON.parse(await readFile(path.join(root,'.cache/analysis',`${aiResultMatch[1]}-ai.json`),'utf8')));}catch{return json(res,200,null);}
    }
    if(url.pathname==='/api/ai/analyze'&&req.method==='POST'){
      if(req.headers['content-type']!=='application/json')return json(res,415,{error:'Expected JSON.'});
      if(aiBusy)return json(res,409,{error:'An AI analysis is already running.'});
      let key;try{key=openAIKey(req,process.env.OPENAI_API_KEY||'');}catch(error){return json(res,error.status,{error:error.message,code:error.code});}
      if(!key)return json(res,401,{error:'Enter your OpenAI API key to analyze this clip.',code:'KEY_REQUIRED'});
      let body='';for await(const chunk of req){body+=chunk;if(body.length>8192)return json(res,413,{error:'Request too large.'});}
      let input;try{input=JSON.parse(body);validateAIRequest(input);}catch(error){return json(res,400,{error:error instanceof SyntaxError?'Invalid JSON.':error.message});}
      const item=findMedia(input.mediaId);if(!item)return json(res,400,{error:'Choose a configured recording.'});
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),300000);aiBusy=true;
      res.once('close',()=>{if(!res.writableEnded)controller.abort();});
      try{const result=await analyzeClip(item,input,{key,signal:controller.signal});aiReports.set(item.id,result);if(!item.uploaded){await mkdir(path.join(root,'.cache/analysis'),{recursive:true});await writeFile(path.join(root,'.cache/analysis',`${item.id}-ai.json`),JSON.stringify(result));}if(!res.destroyed)json(res,200,result);}
      catch(error){if(!res.destroyed)json(res,error.status||400,{error:controller.signal.aborted?'Analysis canceled or timed out. An API charge may still apply.':error.message,code:error.status===401?'KEY_INVALID':undefined});}
      finally{clearTimeout(timer);aiBusy=false;}return;
    }
    const analysisMatch=url.pathname.match(/^\/api\/analysis\/([a-zA-Z0-9-]{1,80})$/);
    if(analysisMatch && findMedia(analysisMatch[1]) && req.method==='GET'){
      const id=analysisMatch[1];
      if(jobs.get(id)?.status==='running'||jobs.get(id)?.status==='error')return json(res,200,jobs.get(id));
      try{const report=JSON.parse(await readFile(path.join(root,'.cache/analysis',`${id}.json`),'utf8'));return json(res,200,report);}catch{return json(res,200,{mediaId:id,status:'not_started',suggestions:[]});}
    }
    if(analysisMatch && findMedia(analysisMatch[1]) && req.method==='POST'){
      if(process.env.DISABLE_LOCAL_DETECTOR==='1')return json(res,503,{error:'The local YOLO scanner is not included in this hosted demo. Use AI analysis above.'});
      if(req.headers['content-type']!=='application/json')return json(res,415,{error:'Expected JSON.'});
      if(scanBusy)return json(res,409,{error:'A local scan is already running. Wait for it to finish.'});
      let body='';for await(const chunk of req){body+=chunk;if(body.length>32768)return json(res,413,{error:'Request too large.'});}
      let input;try{input=JSON.parse(body);}catch{return json(res,400,{error:'Invalid JSON.'});}
      let scan;try{scan=normalizeScan(input);}catch(error){return json(res,400,{error:error.message});}
      const id=analysisMatch[1],item=findMedia(id),python=path.join(root,'.venv/bin/python');
      try{await stat(item.path);await stat(python);await stat(path.join(root,'.cache/models/yolo11n.pt'));}catch{return json(res,503,{error:'Local YOLO setup or source recording is missing. See the setup guide.'});}
      await mkdir(path.join(root,'.cache/analysis'),{recursive:true});
      const output=path.join(root,'.cache/analysis',`${id}.json`);
      const goalsFile=path.join(root,'.cache/analysis',`${id}-goals.json`);
      await writeFile(goalsFile,JSON.stringify(scan.goals));
      const job={mediaId:id,status:'running',start:scan.start,length:scan.length,progress:null,suggestions:[]};jobs.set(id,job);scanBusy=true;
      const child=spawn(python,[path.join(root,'analysis/suggest_local.py'),'--source',item.path,'--output',output,'--media-id',id,'--start',String(scan.start),'--length',String(scan.length),'--goals-file',goalsFile],{cwd:root,stdio:['ignore','pipe','pipe'],env:{...process.env,YOLO_AUTOINSTALL:'false'}});
      let progressBuffer='';
      child.stdout.on('data',chunk=>{progressBuffer+=chunk;let newline;while((newline=progressBuffer.indexOf('\n'))!==-1){const line=progressBuffer.slice(0,newline);progressBuffer=progressBuffer.slice(newline+1);try{const update=JSON.parse(line);if(update.progress)job.progress=update.progress;}catch{}}if(progressBuffer.length>8192)progressBuffer='';});
      child.stderr.resume();
      const fail=message=>{jobs.set(id,{mediaId:id,status:'error',error:message,suggestions:[]});scanBusy=false;};
      const timer=setTimeout(()=>{child.kill('SIGKILL');fail('The local scan timed out. Try a shorter source clip.');},600000);
      child.once('error',()=>{clearTimeout(timer);fail('Could not start local YOLO. Check the Python setup.');});
      child.once('close',code=>{clearTimeout(timer);scanBusy=false;if(code===0)jobs.delete(id);else fail('The local detector could not finish. Check the Python setup and choose a valid video timestamp.');});
      return json(res,202,job);
    }
    const videoMatch=url.pathname.match(/^\/video\/([a-zA-Z0-9-]{1,80})$/);
    if(videoMatch && findMedia(videoMatch[1]) && ['GET','HEAD'].includes(req.method)) {
      const item=findMedia(videoMatch[1]);
      let info;try{info=await stat(item.path);}catch{return json(res,404,{error:'Recording not found.'});}
      const range=parseRange(req.headers.range,info.size);
      if(range===null){res.writeHead(416,{'Content-Range':`bytes */${info.size}`});return res.end();}
      const {start,end,partial}=range;
      const headers={'Content-Type':item.extension==='.webm'?'video/webm':item.extension==='.mov'?'video/quicktime':'video/mp4','Accept-Ranges':'bytes','Content-Length':end-start+1,'Cache-Control':'private, max-age=0'};
      if(partial)headers['Content-Range']=`bytes ${start}-${end}/${info.size}`;
      res.writeHead(partial?206:200,headers);
      if(req.method==='HEAD')return res.end();
      const stream=createReadStream(item.path,{start,end});
      stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);return;
    }
    if(url.pathname==='/api/clips' && req.method==='POST'){
      if(req.headers['content-type']!=='application/json')return json(res,415,{error:'Expected JSON.'});
      if(rendering)return json(res,409,{error:'A clip export is already running. Wait for it to finish.'});
      let body='';for await(const chunk of req){body+=chunk;if(body.length>32768)return json(res,413,{error:'Request too large.'});}
      let input;try{input=JSON.parse(body);}catch{return json(res,400,{error:'Invalid JSON.'});}
      const item=findMedia(input?.mediaId);if(!item)return json(res,400,{error:'Choose an available recording.'});
      if(!Array.isArray(input.clips)||input.clips.length<1||input.clips.length>12)return json(res,400,{error:'Select between 1 and 12 short clips.'});
      try{await stat(item.path);}catch{return json(res,404,{error:'Source recording not found.'});}
      const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),300000);let artifact;
      res.once('close',()=>{if(!res.writableEnded)controller.abort();});rendering=true;
      try{
        artifact=await createClipBundle(item,input,controller.signal);
        res.writeHead(200,{'Content-Type':artifact.mime,'Content-Disposition':`attachment; filename="${artifact.filename}"`,'Content-Length':artifact.size,'Cache-Control':'no-store'});
        await pipeline(createReadStream(artifact.file),res);
      }catch(error){if(!res.destroyed&&!res.headersSent)json(res,400,{error:error.message});else if(!res.destroyed)res.destroy();}
      finally{clearTimeout(timer);rendering=false;if(artifact)await artifact.cleanup();}
      return;
    }
    if(url.pathname==='/api/clip' && req.method==='POST') {
      if(req.headers['content-type']!=='application/json')return json(res,415,{error:'Expected JSON.'});
      if(rendering)return json(res,409,{error:'A clip is already exporting. Try again when it finishes.'});
      let body='';for await(const chunk of req){body+=chunk;if(body.length>4096)return json(res,413,{error:'Request too large.'});}
      let input;try{input=JSON.parse(body);}catch{return json(res,400,{error:'Invalid JSON.'});}
      const item=findMedia(input.mediaId);
      const {start,end}=input;
      if(!item || !Number.isFinite(start) || !Number.isFinite(end) || start<0 || end<=start || end-start>60 || end>14400)return json(res,400,{error:'Choose a valid clip of up to 60 seconds.'});
      try{await stat(item.path);}catch{return json(res,404,{error:'Source video not found.'});}
      rendering=true;
      let dir;
      try {
        dir=await mkdtemp(path.join(tmpdir(),'touchline-'));
        const out=path.join(dir,'clip.mp4');
        await new Promise((resolve,reject)=>{
          const child=spawn('ffmpeg',['-hide_banner','-loglevel','error','-ss',String(start),'-i',item.path,'-t',String(end-start),'-map','0:v:0','-map','0:a?','-vf','scale=1280:-2','-c:v','libx264','-preset','veryfast','-crf','23','-c:a','aac','-movflags','+faststart',out],{stdio:['ignore','ignore','pipe']});
          let err='';child.stderr.on('data',chunk=>{err=(err+chunk).slice(-2000);});
          const timer=setTimeout(()=>{child.kill('SIGKILL');reject(new Error('Export took too long. Try a shorter clip.'));},120000);
          child.once('error',()=>{clearTimeout(timer);reject(new Error('Clip export needs ffmpeg installed.'));});
          child.once('close',code=>{clearTimeout(timer);code===0?resolve():reject(new Error('Could not export this segment. Try another timestamp.'));});
        });
        const bytes=await readFile(out);
        res.writeHead(200,{'Content-Type':'video/mp4','Content-Disposition':`attachment; filename="touchline-${item.id}-${Math.floor(start)}s.mp4"`,'Content-Length':bytes.length,'Cache-Control':'no-store'});res.end(bytes);
      }catch(error){json(res,500,{error:error.message});}
      finally{rendering=false;if(dir)await rm(dir,{recursive:true,force:true});}
      return;
    }
    if(staticFiles[url.pathname] && ['GET','HEAD'].includes(req.method)) {
      const file=path.join(root,'public',staticFiles[url.pathname]);
      const data=await readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)],'Cache-Control':'no-cache'});return res.end(req.method==='HEAD'?undefined:data);
    }
    json(res,404,{error:'Not found.'});
  }catch(error){console.error(error.message);if(!res.headersSent)json(res,500,{error:'The local server could not complete this request.'});else res.destroy();}
});
server.listen(port,host,()=>console.log(`Touchline is ready at http://127.0.0.1:${port}`));
server.on('error',error=>{console.error(error.code==='EADDRINUSE'?`Port ${port} is busy. Run with PORT=5174 npm start.`:error.message);process.exitCode=1;});

async function shutdown(){clearInterval(expiry);server.close();await rm(uploadRoot,{recursive:true,force:true});process.exit(0);}
process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
