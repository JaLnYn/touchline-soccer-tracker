import test from 'node:test';
import assert from 'node:assert/strict';
import {sameOrigin,browserSession,openAIKey} from '../hosting.mjs';
test('same-origin checks work locally and behind an HTTPS proxy, while rejecting other sites',()=>{
 const req={headers:{host:'127.0.0.1:5173',origin:'http://127.0.0.1:5173'},socket:{}};assert.equal(sameOrigin(req),true);assert.equal(sameOrigin({...req,headers:{...req.headers,origin:'https://other.example'}}),false);
 const hosted={headers:{host:'internal:8080','x-forwarded-host':'soccer.example','x-forwarded-proto':'https',origin:'https://soccer.example'},socket:{}};
 assert.equal(sameOrigin(hosted,{trustProxy:true}),true);assert.equal(sameOrigin(hosted,{trustProxy:false}),false);assert.equal(sameOrigin(hosted,{publicOrigin:'https://soccer.example'}),true);
});
test('upload sessions are opaque, HttpOnly, SameSite, secure on HTTPS, and reused',()=>{
 let header;const res={setHeader(name,value){assert.equal(name,'Set-Cookie');header=value;}};
 const id=browserSession({headers:{host:'soccer.example'},socket:{encrypted:true}},res);assert.match(id,/^[a-f0-9]{48}$/);assert.match(header,/HttpOnly/);assert.match(header,/SameSite=Lax/);assert.match(header,/Secure/);
 assert.equal(browserSession({headers:{cookie:header.split(';')[0]}},{setHeader(){assert.fail('Existing session should be reused');}}),id);
});
test('visitor keys override server keys per request and malformed keys are rejected without reflection',()=>{
 const key='sk-testing-not-a-real-key';assert.equal(openAIKey({headers:{}},'server-key'),'server-key');assert.equal(openAIKey({headers:{authorization:'Bearer '+key}},'server-key'),key);assert.equal(openAIKey({headers:{}},''),'');
 assert.throws(()=>openAIKey({headers:{authorization:'Bearer private-invalid-value'}}),e=>e.status===401&&!e.message.includes('private-invalid-value'));
});
