import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFile,rm,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {validateAIRequest,readAIResult,analyzeClip} from '../ai-analysis.mjs';
const event={type:'pass',time:2,team:'unknown',player:'black #4',recipient:'black teammate',assist:'',confidence:'medium',evidence:'Ball visibly moves between two black shirts.',corner_event_index:null};
const response=events=>({id:'resp-test',status:'completed',model:'gpt-6.3-astra',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({summary:'One visible pass',limitations:['Ball is small'],events})}]}],usage:{input_tokens:100,output_tokens:50}});
test('AI requests are bounded and returned timestamps map from clip to source',()=>{
  assert.throws(()=>validateAIRequest({start:0,end:31}));assert.throws(()=>validateAIRequest({start:NaN,end:5}));assert.throws(()=>validateAIRequest({start:0,end:5,context:'x'.repeat(2001)}));
  const data=readAIResult(response([event]),{start:90,end:100});assert.equal(data.events[0].time,92);assert.equal(data.events[0].clipTime,2);assert.equal(data.events[0].team,'unknown');
  assert.throws(()=>readAIResult(response([{...event,time:11}]),{start:0,end:10}));assert.throws(()=>readAIResult({...response([]),status:'incomplete'},{start:0,end:10}));
});
test('corner-to-goal links require a visible earlier same-team corner',()=>{
  const corner={...event,type:'corner',team:'home',time:1},goal={...event,type:'goal',team:'home',time:4,corner_event_index:0};
  assert.equal(readAIResult(response([corner,goal]),{start:0,end:10}).events[1].corner_event_index,0);
  assert.throws(()=>readAIResult(response([{...corner,team:'away'},goal]),{start:0,end:10}));
});
test('native video workflow uploads one bounded clip, requests structured events, and deletes upload on success or failure',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'touchline-ai-test-')),file=path.join(dir,'clip.mp4');await writeFile(file,'test fixture');
  try{
    for(const fail of [false,true]){
      const calls=[];let cleaned=false;
      const fetchImpl=async(url,options)=>{calls.push({url,options});if(url.endsWith('/files')&&options.method==='POST'){assert.equal(options.body.get('purpose'),'user_data');return new Response(JSON.stringify({id:'file-test'}));}if(url.endsWith('/responses')){const body=JSON.parse(options.body);assert.equal(body.tools[0].type,'video_read');assert.equal(body.input[0].content[0].file_id,'file-test');assert.equal(body.store,false);assert.equal(body.text.format.strict,true);return fail?new Response('private provider detail',{status:429}):new Response(JSON.stringify(response([event])));}return new Response('{}');};
      const promise=analyzeClip({id:'match',offset:900},{start:90,end:100},{key:'test-key',fetchImpl,createClip:async()=>({file,size:12,cleanup:async()=>{cleaned=true;}})});
      if(fail)await assert.rejects(promise,/billing limit/);else{const result=await promise;assert.equal(result.uploadDeleted,true);assert.equal(result.reviewed,false);assert.equal(result.recordingOffset,900);}
      assert.equal(cleaned,true);assert.equal(calls.at(-1).options.method,'DELETE');assert.equal(calls.length,3);
    }
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('AI identity categories are checked and a scorer cannot assist their own goal',()=>{
 assert.throws(()=>readAIResult(response([{...event,player_identity:'guessed'}]),{start:0,end:10}));
 assert.throws(()=>readAIResult(response([{...event,type:'goal',team:'home',player:'black #31',player_identity:'jersey',assist:'Home #31',assist_identity:'jersey'}]),{start:0,end:10}),/own assist/);
});
