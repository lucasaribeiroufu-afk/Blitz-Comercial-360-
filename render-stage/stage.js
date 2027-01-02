'use strict';
const $=id=>document.getElementById(id),buttons=[$('public'),$('bulk'),$('catalog'),$('business'),$('directory'),$('public-intent'),$('intent-search'),$('intent-link'),$('procurement'),$('transfer')];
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
for(const id of ['query','location','token','buyer-type','source-url','bulk-quantity','bulk-value','bulk-unit','bulk-page','bulk-batch','catalog-code'])$(id).addEventListener('input',clear);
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
 if(['scan-bulk','scan-catalog'].includes(mode)){body.minimumQuantity=Number($('bulk-quantity').value);body.minimumValue=Number($('bulk-value').value);body.unit=$('bulk-unit').value;body.page=Number($('bulk-page').value);if(mode==='scan-bulk')body.batch=Number($('bulk-batch').value);else {body.catalogCode=Number($('catalog-code').value);if(!$('catalog-code').value.trim()||!$('catalog-code').checkValidity()){showStatus('Informe um código CATMAT válido.');return;}}if(['bulk-quantity','bulk-value','bulk-page'].some(id=>!$(id).value.trim()||!$(id).checkValidity())){showStatus('Confira os filtros de volume.');return;}}
 if(mode==='review-procurement')body.sourceUrl=$('source-url').value.trim();
 if(['search-intent','create-intent-link'].includes(mode))body.buyerType=$('buyer-type').value;
 if(mode==='transfer-selection'){
  if(!selection||selection.product!==input.query||selection.location!==input.location)return;
  body.selectedIds=[...$('list').querySelectorAll('input:checked')].map(x=>x.value);if(!body.selectedIds.length)return;
 }
 busy=true;disable();for(const id of ['query','location','token','buyer-type','source-url','bulk-quantity','bulk-value','bulk-unit','bulk-page','bulk-batch','catalog-code'])$(id).disabled=true;showStatus('Aguardando resposta do servidor…');
 try{
  const r=await fetch('/api/stage',{method:'POST',headers:{'Content-Type':'application/json',...(authMode==='temporary'?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(90000)});
  const d=await r.json();if(r.status===401&&authMode==='github'){clear();await syncAuth();}if(!r.ok)throw Error(d.error||'Resposta não confirmada.');
  if(mode==='search-public-intent'){
   $('results').hidden=false;$('heading').textContent='Manifestações públicas · descoberta';
   for(const p of d.plans){const a=document.createElement('a');a.href=p.manualUrl;a.textContent=p.channel+' · pesquisar fonte';a.target='_blank';a.rel='noopener noreferrer';const article=document.createElement('article');article.append(a);$('list').append(article);}
   for(const x of d.candidates)row('Referência para revisão',x.sourceUrl,x.channel+' · '+x.observedAt+' · intenção ainda não verificada');
   showStatus(d.status==='discovery_not_configured'?'Busca automática ainda não conectada. Links de descoberta disponíveis; nenhum comprador identificado.':d.status==='discovery_unavailable'?'Fonte automática indisponível. Nenhum comprador identificado; use os links de revisão.':d.candidates.length+' referências compatíveis para revisão · '+d.rejected+' rejeitadas por falta de correspondência · '+d.failures+' falhas de consulta. Nenhuma compra confirmada.');
  }else if(mode==='review-procurement'){
   $('results').hidden=false;$('heading').textContent='Aviso de compra · verificação da fonte';
   const labels={documented_open_request:'Solicitação de compra documentada, prazo em aberto',product_or_notice_not_verified:'Produto ou tipo de aviso não confirmado',region_not_verified:'Localidade de entrega não confirmada',closed_or_conflicting_status:'Situação encerrada ou contraditória',open_status_not_verified:'Situação aberta não comprovada',deadline_not_verified:'Prazo não comprovado',publication_not_verified:'Publicação não comprovada',inspection_limited:'Inspeção limitada: sem correspondência nas páginas consultadas',expired:'Prazo encerrado',opening_time_not_verified:'Abertura ainda não comprovada',source_blocked:'Fonte restringe leitura',source_unavailable:'Fonte indisponível'};
   const label=labels[d.status]||'Resultado não confirmado';
   row(d.sourceHost,d.sourceUrl,label+(d.proposalDeadline?' · prazo '+new Date(d.proposalDeadline).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+' (Brasília)':'')+' · verificação '+d.observedAt);
   for(const x of d.matches||[])row('Item '+x.itemNumber,d.sourceUrl,x.description+(x.quantity===null?'':' · quantidade '+x.quantity+(x.unit?' ('+x.unit+')':''))+(x.estimatedUnitPrice===null?'':' · estimativa unitária R$ '+x.estimatedUnitPrice.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:4}))+' · revisão técnica necessária');
   showStatus(label+(d.itemsExamined!==undefined?' · '+d.itemsExamined+' itens examinados':'')+'. Identidade da organização e requisitos técnicos exigem revisão; nenhuma compra confirmada e nenhum contato coletado.');
  }else if(['search-intent','create-intent-link'].includes(mode)){
   if(d.status==='source_unavailable'){showStatus(d.message||'Base de interesse ainda não conectada.');return;}
   if(d.status!=='test_only'||d.synthetic!==true)throw Error('Resposta de homologação não confirmada.');
   $('results').hidden=false;$('heading').textContent='Pedidos voluntários · homologação';
   if(mode==='search-intent'){
    for(const x of d.candidates)row(x.product,null,(x.buyerType==='pf'?'PF':'PJ')+' · '+x.region+' · '+x.quantity+' unidades · prazo '+x.horizon+' · '+x.requestedAt+' · dado fictício');
    showStatus(d.candidates.length+' pedidos de teste correspondentes. Nenhum comprador real identificado.');
   }else{
    const u=new URL(d.link);if(u.origin!==location.origin||u.pathname!=='/interesse')throw Error('Link inválido.');
    const a=document.createElement('a');a.href=u.href;a.textContent='Abrir formulário de teste';a.target='_blank';a.rel='noopener noreferrer';$('list').append(a);
    const p=document.createElement('p');p.textContent=u.href;$('list').append(p);showStatus('Convite único de teste, válido por 24 horas. Não informe dados reais.');
   }
  }else if(['scan-bulk','scan-catalog'].includes(mode)){
   $('results').hidden=false;$('heading').textContent=mode==='scan-catalog'?'Compras em volume · CATMAT':'Compras em volume · PNCP';
   if(d.catalog)row('CATMAT '+d.catalog.code,'https://dadosabertos.compras.gov.br/',d.catalog.description+' · código de descoberta, não prova de compatibilidade');
   if(mode==='scan-bulk')for(const hint of d.catalogSuggestions||[]){
    if(!Number.isSafeInteger(hint.code)||hint.code<1||hint.code>99999999)continue;
    row('CATMAT sugerido '+hint.code,hint.sourceUrl,hint.description+' · '+hint.organization+' · item '+hint.itemNumber+' · código observado no item PNCP; atividade no catálogo ainda não verificada');
    const choose=document.createElement('button');choose.type='button';choose.textContent='Consultar CATMAT '+hint.code;
    choose.addEventListener('click',()=>{if(busy)return;$('catalog-code').value=String(hint.code);action('scan-catalog');});
    $('list').append(choose);
   }
   const fmt=x=>x.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:4});
   for(const x of d.candidates)row(x.organization,x.sourceUrl,x.description+' · '+x.location+' · item '+x.itemNumber+' · quantidade '+x.quantity+' ('+(x.unit||'unidade não informada')+')'+(x.estimatedUnitPrice===null?'':' · unitário R$ '+fmt(x.estimatedUnitPrice))+(x.estimatedTotal===null?' · valor total não verificado':' · total estimado R$ '+fmt(x.estimatedTotal)+(x.valueBasis==='calculated'?' (calculado)':''))+' · propostas até '+new Date(x.proposalDeadline).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+' · revisão técnica necessária');
   showStatus(d.status==='catalog_not_verified'?'Código CATMAT ativo não confirmado.':d.status==='discovery_unavailable'?'Fonte de descoberta indisponível ('+(d.lastFailure||d.indexStatus||'não confirmado')+').':d.candidates.length+' compras acima dos filtros · '+d.noticesChecked+' verificações · '+d.itemsExamined+' itens examinados · '+d.indexReturned+' referências nesta página (total do índice: '+(d.indexTotal??'não informado')+') · '+d.failures+' falhas'+(mode==='scan-bulk'?' · '+(d.catalogSuggestions||[]).length+' códigos CATMAT sugeridos':'')+(d.stopped?' · interrupção: '+d.stopped:d.lastFailure?' · última falha: '+d.lastFailure:'')+'. Cobertura limitada; sem compra ou compatibilidade técnica confirmada.');
  }else if(mode==='scan-public'){
   $('results').hidden=false;$('heading').textContent='Editais institucionais · PNCP';
   for(const x of d.publicDemand.candidates)row(x.organization,x.sourceUrl,x.description+' · '+x.location+' · revisão necessária');
   showStatus(d.publicDemand.candidates.length+' correspondências · '+d.publicDemand.notices+' avisos listados · '+d.publicDemand.items+' itens examinados · '+d.publicDemand.failures+' falhas. Cobertura limitada; zero resultados não significa ausência de demanda.');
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
 finally{busy=false;for(const id of ['query','location','token','buyer-type','source-url','bulk-quantity','bulk-value','bulk-unit','bulk-page','bulk-batch','catalog-code'])$(id).disabled=false;disable();}
}
$('catalog').addEventListener('click',()=>action('scan-catalog'));$('bulk').addEventListener('click',()=>action('scan-bulk'));$('procurement').addEventListener('click',()=>action('review-procurement'));$('public-intent').addEventListener('click',()=>action('search-public-intent'));$('intent-search').addEventListener('click',()=>action('search-intent'));$('intent-link').addEventListener('click',()=>action('create-intent-link'));$('public').addEventListener('click',()=>action('scan-public'));$('business').addEventListener('click',()=>action('scan-business'));$('directory').addEventListener('click',()=>action('review-directory'));$('transfer').addEventListener('click',()=>action('transfer-selection'));disable();

syncAuth();
