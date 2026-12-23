// A visitor key lives only in this module's memory, never browser storage.
export function initializeAPIKey({onChange=()=>{}}={}){
  const $=id=>document.getElementById(id),dialog=$('api-key-dialog');let key='',pending=null;
  function open(message=''){
    if(pending)return pending.promise;
    let resolve;const promise=new Promise(r=>{resolve=r;});pending={promise,resolve};
    $('api-key-input').value='';$('api-key-input').type='password';$('api-key-toggle').textContent='Show';$('api-key-error').textContent=message;$('api-key-forget').hidden=!key;dialog.showModal();$('api-key-input').focus();return promise;
  }
  function settle(value){const current=pending;pending=null;if(current)current.resolve(value);}
  $('api-key-form').onsubmit=e=>{e.preventDefault();const value=$('api-key-input').value.trim();if(location.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(location.hostname)){$('api-key-error').textContent='Use the HTTPS version of this site before entering a key.';return;}if(!/^sk-[A-Za-z0-9_-]{8,512}$/.test(value)){$('api-key-error').textContent='Enter an OpenAI API key beginning with sk-.';return;}key=value;dialog.close();onChange(true);settle(true);};
  // close() fires its event later; resolve submit before the close event runs.
  dialog.addEventListener('close',()=>{$('api-key-input').value='';settle(false);});
  $('api-key-cancel').onclick=$('api-key-close').onclick=()=>dialog.close();
  $('api-key-toggle').onclick=()=>{const show=$('api-key-input').type==='password';$('api-key-input').type=show?'text':'password';$('api-key-toggle').textContent=show?'Hide':'Show';};
  $('api-key-forget').onclick=()=>{key='';dialog.close();onChange(false);settle(false);};
  return {hasKey:()=>!!key,headers:()=>key?{Authorization:'Bearer '+key}:{},open,clear(){key='';onChange(false);}};
}
