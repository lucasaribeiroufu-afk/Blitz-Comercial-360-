'use strict';
const $=id=>document.getElementById(id),buttons=[$('public'),$('business'),$('directory'),$('transfer')];
let selection=null,busy=false,authMode='checking',authenticated=false;
async function syncAuth(){
 try{
  const r=await fetch('/api/session',{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error();
  const d=await r.json();authMode=d.mode;authenticated=d.authenticated===true;
  $('temporary').hidden=authMode!=='temporary';
  $('login').hidden=authMode!=='github'||!d.configured||authenticated;
  $('logout').hidden=!authenticated;
  $('auth-status').textContent=authMode==='temporary'?'Acesso temporário de testes.':authenticated?'Proprietário autenticado.':!d.configured?'Login do proprietário ainda não configurado.':new URLSearchParams(location.search).get('login')==='failed'?'Não foi possível autenticar. Tente com a conta autorizada.':'Entre com a conta GitHub autorizada.';
 }catch{$('auth-status').textContent='Acesso indisponível. Atualize a página.';}
 disable();
}
$('logout').addEventListener('click',async()=>{try{const r=await fetch('/auth/logout',{method:'POST'});if(!r.ok)throw Error();clear();showStatus('');await syncAuth();}catch{showStatus('Não foi possível encerrar a sessão. Tente novamente.');}});
function disable(){$('logout').disabled=busy;for(const b of buttons)b.disabled=busy||!(authenticated||(authMode==='temporary'&&/^[a-f0-9]{64}$/.test($('token').value)))||(b===$('transfer')&&(!selection||!selection.transferConfigured||!$('list').querySelector('input:checked')));for(const x of $('list').querySelectorAll('input'))x.disabled=busy;}
function showStatus(s){$('status').textContent=s;}
function clear(){selection=null;$('list').replaceChildren();$('results').hidden=true;$('transfer').hidden=true;disable();}
for(const id of ['query','location','token'])$(id).addEventListener('input',clear);
function row(name,url,detail,id){
 const a=document.createElement('article'),label=document.createElement('label');
 if(id){const box=document.createElement('input');box.type='checkbox';box.value=id;box.addEventListener('change',disable);label.append(box);}
 label.append(document.createTextNode(name));a.append(label);
 if(url){try{const u=new URL(url);if(u.protocol==='https:'){const l=document.createElement('a');l.href=u.href;l.target='_blank';l.rel='noopener noreferrer';l.textContent='Fonte original';a.append(l);}}catch{}}
 const p=document.createElement('p');p.textContent=detail;a.append(p);$('list').append(a);
}
async function action(mode){
 if(busy)return;
 const input={query:$('query').value.trim(),location:$('location').value.trim()},token=$('token').value;
 if(!authenticated&&(authMode!=='temporary'||!/^[a-f0-9]{64}$/.test(token))){showStatus('Insira uma credencial de teste válida.');return;}
 if(mode!=='transfer-selection')clear();
 const body={action:mode,...input};
 if(mode==='transfer-selection'){
  if(!selection||selection.product!==input.query||selection.location!==input.location)return;
  body.selectedIds=[...$('list').querySelectorAll('input:checked')].map(x=>x.value);if(!body.selectedIds.length)return;
 }
 busy=true;disable();for(const id of ['query','location','token'])$(id).disabled=true;showStatus('Aguardando resposta do servidor…');
 try{
  const r=await fetch('/api/stage',{method:'POST',headers:{'Content-Type':'application/json',...(authMode==='temporary'?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(90000)});
  const d=await r.json();if(r.status===401&&authMode==='github'){clear();await syncAuth();}if(!r.ok)throw Error(d.error||'Resposta não confirmada.');
  if(mode==='scan-public'){
   $('results').hidden=false;$('heading').textContent='Editais institucionais · PNCP';
   for(const x of d.publicDemand.candidates)row(x.organization,x.sourceUrl,x.description+' · '+x.location+' · revisão necessária');
   showStatus(d.publicDemand.candidates.length+' encontrados · '+d.publicDemand.status+' · '+d.publicDemand.failures+' falhas de consulta.');
  }else if(mode==='scan-business'){
   $('results').hidden=false;$('heading').textContent='Sites comerciais originais · piloto regional';
   for(const x of d.candidates)row(x.name,x.sourceUrl,(x.role==='potential_reseller'?'Possível revendedor':'Possível usuário profissional')+' · atividade local verificada · compra não confirmada');
   for(const x of d.checks.filter(x=>x.evidence!=='activity_and_region'))row(x.name,x.sourceUrl,'Fonte '+x.status+' · evidência insuficiente');
   showStatus(d.status==='unsupported_scope'?'Piloto disponível somente para gel para massagem 5 kg em Uberlândia - MG.':d.candidates.length+' referências com atividade verificada · '+d.status+' · lista limitada, sem intenção de compra confirmada.');
  }else if(mode==='review-directory'){
   selection=d;$('results').hidden=false;$('heading').textContent='Referências de diretório · '+d.observedAt;
   for(const x of d.candidates)row(x.name,x.website,x.category+' · '+x.pageStatus+' · sem compra confirmada',x.id);
   $('transfer').hidden=!d.transferConfigured;showStatus(d.candidates.length+' referências arquivadas; não é busca em tempo real.');
  }else{
   if(d.status!=='verified'||d.contactAuthorized!==false||d.purchaseConfirmed!==false||d.messagesSent!==0||d.selected!==body.selectedIds.length||!Number.isSafeInteger(d.added)||!Number.isSafeInteger(d.alreadyPresent)||d.added<0||d.alreadyPresent<0||d.added+d.alreadyPresent!==d.selected)throw Error('Gravação não confirmada.');
   showStatus('Sherlock confirmou '+d.added+' novos e '+d.alreadyPresent+' já existentes. Nenhuma mensagem enviada.');
  }
 }catch(e){showStatus(mode==='transfer-selection'?'Transferência não confirmada ou rejeitada. '+e.message+' Não repita automaticamente.':e.message);}
 finally{busy=false;for(const id of ['query','location','token'])$(id).disabled=false;disable();}
}
$('public').addEventListener('click',()=>action('scan-public'));$('business').addEventListener('click',()=>action('scan-business'));$('directory').addEventListener('click',()=>action('review-directory'));$('transfer').addEventListener('click',()=>action('transfer-selection'));disable();

syncAuth();
