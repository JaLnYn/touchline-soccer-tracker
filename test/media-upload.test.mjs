import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {uploadName,saveUpload,MAX_UPLOAD_BYTES} from '../media-upload.mjs';
test('video names are decoded, restricted to supported extensions, and separated from paths',()=>{
 assert.equal(uploadName(encodeURIComponent('../my match.mp4')),'my match.mp4');assert.equal(uploadName('C%3A%5Cclips%5Cmatch.MOV'),'match.MOV');
 for(const value of ['', 'notes.txt','bad%XX.mp4','video.mp4.exe'])assert.throws(()=>uploadName(value));
});
test('oversized uploads are rejected before writing video files',async()=>{
 const req=Readable.from([]);req.headers={'x-video-name':'match.mp4','content-length':String(MAX_UPLOAD_BYTES+1)};
 await assert.rejects(saveUpload(req,'/this-path-must-never-be-created'),/8192 MB/);
});
test('failed upload streams remove partial local video files',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'touchline-upload-test-'));
 try{const req=Readable.from((async function*(){yield Buffer.from('partial');throw Error('Upload interrupted');})());req.headers={'x-video-name':'match.mp4'};await assert.rejects(saveUpload(req,root),/interrupted/);assert.deepEqual(await readdir(root),[]);}finally{await rm(root,{recursive:true,force:true});}
});

test('hosting can use a smaller per-file upload limit',async()=>{
 const req=Readable.from([]);req.headers={'x-video-name':'match.mp4','content-length':String(251*1024**2)};await assert.rejects(saveUpload(req,'/this-path-must-never-be-created',{maxBytes:250*1024**2}),/250 MB/);
});
