'use strict';
const $=id=>document.getElementById(id),token=location.hash.slice(1),status=s=>$('status').textContent=s;
async function api(action,data){
 const r=await fetch('/api/intake/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(15000)});
 const d=await r.json();if(!r.ok)throw Error(d.error||'Pedido indisponível.');return d;
}
(async()=>{try{if(!/^[a-f0-9]{64}$/.test(token))throw Error('Convite inválido.');const d=await api('read',{token});if(d.status!=='test_only')throw Error('Convite indisponível ou base não conectada.');$('offer').textContent=d.product+' · '+d.region+' · '+d.buyerType.toUpperCase();$('fields').hidden=false;}catch(e){$('offer').textContent=e.message;}})();
$('consent').addEventListener('change',()=>$('submit').disabled=!$('consent').checked);
$('submit').addEventListener('click',async()=>{if(!$('consent').checked)return;$('submit').disabled=true;try{const d=await api('submit',{token,contact:$('contact').value,quantity:Number($('quantity').value),horizon:$('horizon').value,consent:true});if(d.status!=='submitted')throw Error('Convite utilizado, expirado ou base indisponível.');$('fields').hidden=true;$('code').value=d.revocationCode;status('Pedido fictício registrado. Guarde o código de revogação abaixo. Nenhum contato comercial.');}catch(e){status(e.message);$('submit').disabled=false;}});
$('revoke').addEventListener('click',async()=>{try{const d=await api('revoke',{revocationCode:$('code').value.trim()});status(d.status==='processed'?'Revogação processada se o código for válido.':'Base indisponível.');}catch(e){status(e.message);}});
