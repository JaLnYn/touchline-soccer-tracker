import {randomBytes} from 'node:crypto';
export function requestOrigin(req,{trustProxy=false,publicOrigin=''}={}){
  if(publicOrigin)return new URL(publicOrigin).origin;
  const proto=req.socket?.encrypted?'https':trustProxy&&req.headers['x-forwarded-proto']?.split(',')[0].trim()==='https'?'https':'http';
  const host=trustProxy?(req.headers['x-forwarded-host']?.split(',')[0].trim()||req.headers.host):req.headers.host;
  return `${proto}://${host}`;
}
export function sameOrigin(req,options){if(!req.headers.origin)return true;try{return new URL(req.headers.origin).origin===requestOrigin(req,options);}catch{return false;}}
export function browserSession(req,res,options){
  const existing=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('touchline_session='))?.split('=')[1];
  if(existing&&/^[a-f0-9]{48}$/.test(existing))return existing;
  const id=randomBytes(24).toString('hex'),secure=requestOrigin(req,options).startsWith('https:');
  res.setHeader('Set-Cookie',`touchline_session=${id}; Path=/; HttpOnly; SameSite=Lax${secure?'; Secure':''}`);return id;
}
export function openAIKey(req,serverKey=''){
  const value=req.headers.authorization;
  if(value===undefined)return serverKey;
  if(typeof value!=='string'||!/^Bearer sk-[A-Za-z0-9_-]{8,512}$/.test(value)){const error=Error('Enter a valid OpenAI API key beginning with sk-.');error.status=401;error.code='KEY_REQUIRED';throw error;}
  return value.slice(7);
}
