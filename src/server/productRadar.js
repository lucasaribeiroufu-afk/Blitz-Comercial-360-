// Bounded, read-only PNCP product radar. Only official institutional records;
// first-party PF/PJ requests remain in the existing owner-scoped quote intake.
const ORIGIN='https://pncp.gov.br';
const fold=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
// Normalize only unambiguous product synonyms and physical units; no inferred indications.
const stop=new Set(['de','da','do','das','dos','para','em','com','e']);
const aliases=new Map([['massagens','massagem'],['massoterapia','massagem'],['massoterapias','massagem']]);
const unitFactors={kg:['mass',1000],quilo:['mass',1000],quilos:['mass',1000],quilograma:['mass',1000],quilogramas:['mass',1000],g:['mass',1],grama:['mass',1],gramas:['mass',1],mg:['mass',0.001],l:['volume',1000],lt:['volume',1000],litro:['volume',1000],litros:['volume',1000],ml:['volume',1],mililitro:['volume',1],mililitros:['volume',1]};
const numberPattern=String.raw`(?:\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)`;
const measurePattern=String.raw`(?<![a-z0-9.,])(${numberPattern})\s*(quilogramas?|quilos?|kg|gramas?|mg|g|mililitros?|ml|litros?|lt|l)(?![a-z0-9])`;
const percentPattern=String.raw`(?<![a-z0-9.,])(${numberPattern})\s*%`;
const ptNumber=s=>Number(s.includes(',')?s.replaceAll('.','').replace(',','.'): /^\d{1,3}(?:\.\d{3})+$/.test(s)?s.replaceAll('.',''):s);
function signature(value){
 const raw=fold(value), measures=[], percentages=[];
 // Exact descriptive synonym seen in a public catalog; no inferred use from brand.
 let lexical=raw.replace(/\btransmissao (?:das|de) ondas ultrassonicas\b/g,'condutor ultrassom').replace(/\bultrasson(?:ic[oa]s?|ografia)\b/g,'ultrassom').replace(new RegExp(measurePattern,'g'),(_,n,u)=>{
  const [dimension,factor]=unitFactors[u];measures.push(dimension+':'+(ptNumber(n)*factor).toPrecision(12));return ' ';
 }).replace(new RegExp(percentPattern,'g'),(_,n)=>{percentages.push(ptNumber(n));return ' ';});
 const terms=(lexical.match(/[a-z]+|\d+(?:[.,]\d+)?/g)||[]).filter(w=>!stop.has(w)).map(w=>aliases.get(w)||w);
 return {raw,terms,measures,percentages};
}
const terms=s=>signature(s).terms;
const sameTerm=(a,b)=>a===b||(!/\d/.test(a)&&!/\d/.test(b)&&(a+'s'===b||b+'s'===a));
const equivalent=(expected,seen)=>!expected.length||(expected.every(x=>seen.includes(x))&&seen.every(x=>expected.includes(x)));
function incompatibleContext(wanted,raw){
 if(/\b(?:sem\s+venda|nao\s+comercializavel|amostra\s+gratis|exclusiv[oa]\s+para\s+demonstracao)\b/.test(raw))return true;
 const denial=/\b(?:nao\s+(?:(?:e|esta|foi)\s+)?(?:indicad[oa]s?|recomendad[oa]s?|adequad[oa]s?|destinad[oa]s?|permitid[oa]s?|utilizad[oa]s?|utilizar|usar)|proibid[oa]s?|inadequad[oa]s?)\s+(?:para|em|a)\s+([^.;,\n]{1,90})/g;
 return [...raw.matchAll(denial)].some(m=>terms(m[1]).some(t=>wanted.some(w=>sameTerm(w,t))));
}
export function compatibleProduct(query,description){
 const wanted=signature(query),got=signature(description);
 // An accessory leading the item description is not the underlying consumable.
 const accessory=/^(aquecedor|suporte|dispenser|aplicador)\b/.exec(got.raw);
 if(accessory&&!wanted.terms.some(w=>sameTerm(w,accessory[1])))return false;
 if(!wanted.terms.length||!wanted.terms.every(w=>got.terms.some(t=>sameTerm(w,t)))||incompatibleContext(wanted.terms,got.raw))return false;
 return equivalent(wanted.measures,got.measures)&&equivalent(wanted.percentages,got.percentages);
}
// PNCP official domain tables: published contracting and in-progress item = code 1.
// A recognized name may stand in for a missing ID; unequal/unknown ID or name is inconclusive.
function openStatus(id,name,allowed){
 if(name!==undefined&&name!==null&&typeof name!=='string')return false;
 const hasId=id!==undefined&&id!==null,hasName=typeof name==='string'&&name.trim()!=='';
 return (hasId||hasName)&&(!hasId||id===1||id==='1')&&(!hasName||allowed.includes(fold(name).trim()));
}
const date=s=>Date.parse(typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(s)?s+'-03:00':s);
const day=ms=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date(ms)).replaceAll('-','');
const ufs=new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
export function productRadarInput(body){
 const product=typeof body?.query==='string'?body.query.trim():'';
 const location=typeof body?.location==='string'?body.location.trim():'';
 if(!product||product.length>120||!/[\p{L}]/u.test(product)||!/^[\p{L}\p{N} .,/()%-]+$/u.test(product))throw new RangeError('Informe apenas o produto.');
 const region=/^(.{2,100})\s*-\s*([A-Z]{2})$/i.exec(location);
 if(fold(location)!=='brasil'&&(!region||!ufs.has(region[2].toUpperCase())))throw new RangeError('Use Brasil ou Cidade - UF.');
 return {product,location,city:region?fold(region[1].trim()):null,uf:region?region[2].toUpperCase():null};
}
async function boundedJson(response){
 if(!/(?:application\/json|application\/[^;]+\+json)/i.test(response.headers.get('content-type')||''))throw Error('format');
 const reader=response.body?.getReader();if(!reader)throw Error('format');
 const chunks=[];let bytes=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>2_000_000){await reader.cancel();throw Error('size');}chunks.push(value);}}
 finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// Compare estimates only when the published fields are internally consistent.
export function itemCommercialFields(x){
 const quantity=Number.isFinite(x.quantidade)&&x.quantidade>0?x.quantidade:null;
 const unit=typeof x.unidadeMedida==='string'&&x.unidadeMedida.trim()?x.unidadeMedida.trim().slice(0,80):null;
 const estimatedUnitPrice=x.orcamentoSigiloso!==true&&Number.isFinite(x.valorUnitarioEstimado)&&x.valorUnitarioEstimado>=0?x.valorUnitarioEstimado:null;
 const published=x.orcamentoSigiloso!==true&&Number.isFinite(x.valorTotal)&&x.valorTotal>=0?x.valorTotal:null;
 const computed=quantity!==null&&estimatedUnitPrice!==null?quantity*estimatedUnitPrice:null;
 const conflict=published!==null&&computed!==null&&Math.abs(published-computed)>0.02;
 const estimatedTotal=conflict?null:published!==null?published:computed!==null&&Number.isFinite(computed)?Math.round(computed*100)/100:null;
 return {quantity,unit,estimatedUnitPrice,estimatedTotal,valueBasis:conflict?'conflicting':published!==null?'published':estimatedTotal!==null?'calculated':'unavailable'};
}
// Canonical PNCP item verification. The portal page itself is a JS shell.
export function pncpNoticeSource(raw){
 let u;try{u=new URL(raw);}catch{return null;}
 if(u.origin!==ORIGIN||u.username||u.password||u.search||u.hash)return null;
 const m=/^\/app\/editais\/(\d{14})\/(\d{4})\/(\d{1,9})\/?$/.exec(u.pathname);
 if(!m||!Number(m[3]))return null;
 const [cnpj,year,seq]=[m[1],m[2],Number(m[3])];
 return {url:ORIGIN+'/app/editais/'+cnpj+'/'+year+'/'+seq,cnpj,year,seq,path:'/orgaos/'+cnpj+'/compras/'+year+'/'+seq};
}
export async function reviewPncpNotice(body,{transport=fetch,clock=Date.now,maxMatches=30,targetItem=null,expectedCatalogCode=null}={}){
 const input=productRadarInput(body),ref=pncpNoticeSource(body.sourceUrl),now=clock();
 if(!ref)throw new RangeError('URL PNCP inválida.');
 if(!Number.isSafeInteger(maxMatches)||maxMatches<1||maxMatches>100||targetItem!==null&&(!Number.isSafeInteger(targetItem)||targetItem<1||targetItem>1000000)||expectedCatalogCode!==null&&(!Number.isSafeInteger(expectedCatalogCode)||expectedCatalogCode<1))throw new RangeError('Invalid result bound');
 const base={product:input.product,location:input.location,sourceUrl:ref.url,sourceHost:'pncp.gov.br',observedAt:new Date(now).toISOString(),purchaseConfirmed:false,contactAuthorized:false,commercialReady:false,organizationIdentityVerified:false};
 async function get(path){
  const r=await transport(ORIGIN+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});
  if(!r.ok)throw Error('source unavailable');
  return boundedJson(r);
 }
 try{
  const n=await get('/api/consulta/v1'+ref.path);
  const id=/^(\d{14})-1-(\d{1,9})\/(\d{4})$/.exec(n?.numeroControlePNCP||'');
  if(!id||id[1]!==ref.cnpj||Number(id[2])!==ref.seq||id[3]!==ref.year||n.orgaoEntidade?.cnpj!==ref.cnpj||!n.orgaoEntidade?.razaoSocial)return {...base,status:'source_unavailable'};
  if(input.city&&(fold(n.unidadeOrgao?.municipioNome)!==input.city||n.unidadeOrgao?.ufSigla!==input.uf))return {...base,status:'region_not_verified'};
  if(!openStatus(n.situacaoCompraId,n.situacaoCompraNome,['divulgada','divulgada no pncp']))return {...base,status:'closed_or_conflicting_status'};
  const p=date(n.dataPublicacaoPncp),o=date(n.dataAberturaProposta),e=date(n.dataEncerramentoProposta);
  if(![p,o,e].every(Number.isFinite)||p>now||p>e||o>=e)return {...base,status:'deadline_not_verified'};
  if(now>=e)return {...base,status:'expired'};
  if(o>now)return {...base,status:'opening_time_not_verified'};
  const matches=[],seen=new Set();let examined=0,limited=false;
  for(let page=1;page<=(targetItem===null?2:1);page++){
   const result=await get('/api/pncp/v1'+ref.path+'/itens'+(targetItem===null?'?pagina='+page+'&tamanhoPagina=50':'/'+targetItem));
   const items=targetItem===null?result:[result];
   if(!Array.isArray(items)||items.length>50)throw Error('format');
   examined+=items.length;
   for(const x of items){
    if(!Number.isSafeInteger(x?.numeroItem)||x.numeroItem<1||seen.has(x.numeroItem)||typeof x.descricao!=='string'||targetItem!==null&&x.numeroItem!==targetItem)continue;
    if(expectedCatalogCode!==null&&x.catalogoCodigoItem!=null&&String(x.catalogoCodigoItem).trim()!==''&&String(x.catalogoCodigoItem)!==String(expectedCatalogCode))continue;
    seen.add(x.numeroItem);
    if(x.situacaoCompraItemId!=null&&x.situacaoCompraItem!=null&&String(x.situacaoCompraItemId)!==String(x.situacaoCompraItem))continue;
    if(!openStatus(x.situacaoCompraItemId??x.situacaoCompraItem,x.situacaoCompraItemNome,['em andamento'])||x.temResultado===true)continue;
    const description=x.descricao+(typeof x.informacaoComplementar==='string'?' '+x.informacaoComplementar:'');
    if(!compatibleProduct(input.product,description+(typeof x.unidadeMedida==='string'?' '+x.unidadeMedida:'')))continue;
    // Only an explicit federal material-catalog identifier, never free-text numbers or service codes.
    const rawCode=String(x.catalogoCodigoItem??'');
    const catalogCode=x.materialOuServico==='M'&&x.catalogo?.id===1&&x.catalogo?.statusAtivo===true&&/^[1-9][0-9]{0,7}$/.test(rawCode)?Number(rawCode):null;
    matches.push({itemNumber:x.numeroItem,description:description.slice(0,500),...itemCommercialFields(x),catalogCode});
   }
   if(items.length<50)break;
   if(page===2)limited=true;
  }
  return {...base,status:matches.length?'documented_open_request':limited?'inspection_limited':'product_or_notice_not_verified',organization:String(n.orgaoEntidade.razaoSocial).slice(0,180),publishedDate:new Date(p).toISOString(),proposalDeadline:new Date(e).toISOString(),itemsExamined:examined,limited,matches:matches.slice(0,maxMatches),organizationLocation:[n.unidadeOrgao?.municipioNome,n.unidadeOrgao?.ufSigla].filter(Boolean).join(' - ').slice(0,120),organizationIdentityVerified:true,regionMeaning:'buying_organization',signals:matches.length?['official_notice','open_status','matching_open_item','future_proposal_deadline']:[]};
 }catch{return {...base,status:'source_unavailable'};}
}

export async function productRadar(body,{transport=fetch,now=Date.now(),budgetMs=24000,clock=Date.now,modalities=[6]}={}){
 const {product,location,city,uf}=productRadarInput(body);
 if(!Number.isFinite(now)||!Number.isFinite(budgetMs)||budgetMs<1||budgetMs>24000)throw new RangeError('Invalid budget');
 const start=clock(),deadline=start+budgetMs;
 const reports={source:'PNCP',status:'limited',requests:0,notices:0,items:0,failures:0,excludedStatuses:0,reason:null};
 const candidates=[],seen=new Set();
 if(!Array.isArray(modalities)||modalities.length<1||modalities.length>2||modalities.some(x=>![6,8].includes(x)))throw new RangeError('Invalid modalities');
 async function get(path){
  if(clock()>=deadline||reports.requests>=7+modalities.length-1)throw Error('budget');
  reports.requests++;
  const res=await transport(ORIGIN+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(Math.max(1,Math.min(6000,deadline-clock()))),headers:{Accept:'application/json'}});
  if(res.status===204)return [];
  if(!res.ok)throw Error('HTTP '+res.status);
  const payload=await boundedJson(res);
  const list=Array.isArray(payload)?payload:payload?.data;
  if(!Array.isArray(list)||list.length>50)throw Error('format');
  return list;
 }
 const failure=e=>{reports.failures++;const reason=String(e?.message||'');reports.reason=/^HTTP \d{3}$/.test(reason)?reason:reason==='budget'?'budget':'transport_or_format';return /^HTTP (401|403|429)$/.test(reason)};
 const params=new URLSearchParams({dataFinal:day(now+30*86400000),codigoModalidadeContratacao:'6',pagina:'1',tamanhoPagina:'50'});
 if(uf)params.set('uf',uf);
 try{
  let notices=[],refused=false;
  for(const m of modalities){
   const p=new URLSearchParams(params);p.set('codigoModalidadeContratacao',String(m));
   try{notices.push(...await get('/api/consulta/v1/contratacoes/proposta?'+p));}
   catch(e){if(failure(e)){refused=true;break;}}
  }
  if(refused)notices=[];
  reports.notices=notices.length;
  const filtered=notices.flatMap(n=>{
   const id=/^(\d{14})-1-(\d{1,9})\/(\d{4})$/.exec(n?.numeroControlePNCP||'');
   const p=date(n?.dataPublicacaoPncp),o=date(n?.dataAberturaProposta),e=date(n?.dataEncerramentoProposta);
   if(!id||!Number(id[2])||!n.orgaoEntidade?.razaoSocial||!(p<=now&&o<=now&&e>now&&p<=e)||city&&fold(n.unidadeOrgao?.municipioNome)!==city||uf&&n.unidadeOrgao?.ufSigla!==uf)return [];
   if(!openStatus(n.situacaoCompraId,n.situacaoCompraNome,['divulgada','divulgada no pncp'])){reports.excludedStatuses++;return [];}
   const title=terms(n.objetoCompra);return [{n,id,p,e,score:terms(product).filter(w=>title.some(t=>sameTerm(w,t))).length}];
  });
  const shortlist=[...filtered.filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,4),...filtered.filter(x=>x.score===0).slice(0,2)];
  for(const {n,id,p,e} of shortlist){
   if(clock()>=deadline)break;
   const canon=id[1]+'/'+id[3]+'/'+Number(id[2]);
   if(seen.has(canon))continue;
   seen.add(canon);
   try{
    const items=await get('/api/pncp/v1/orgaos/'+canon.replace(/^(\d{14})\//,'$1/compras/')+'/itens?pagina=1&tamanhoPagina=50');
    reports.items+=items.length;
    const keys=new Set();
    for(const item of items){
     if(!Number.isSafeInteger(item?.numeroItem)||item.numeroItem<1||keys.has(item.numeroItem)||typeof item.descricao!=='string')continue;
     if((item.situacaoCompraItemId!=null&&item.situacaoCompraItem!=null&&String(item.situacaoCompraItemId)!==String(item.situacaoCompraItem))||!openStatus(item.situacaoCompraItemId??item.situacaoCompraItem,item.situacaoCompraItemNome,['em andamento'])||item.temResultado===true){reports.excludedStatuses++;continue;}
     const desc=item.descricao+(typeof item.informacaoComplementar==='string'?' '+item.informacaoComplementar:'');
     if(!compatibleProduct(product,desc))continue;
     keys.add(item.numeroItem);
     candidates.push({sourceUrl:ORIGIN+'/app/editais/'+canon,itemNumber:item.numeroItem,organization:String(n.orgaoEntidade.razaoSocial).slice(0,180),description:desc.slice(0,500),location:[n.unidadeOrgao?.municipioNome,n.unidadeOrgao?.ufSigla].filter(Boolean).join(' - ').slice(0,120),publishedAt:new Date(p).toISOString(),proposalDeadline:new Date(e).toISOString(),observedAt:new Date(now).toISOString(),status:'requires_technical_review',entityType:'institutional',contactAuthorized:false,purchaseConfirmed:false});
    }
   }catch(e){if(failure(e))break;}
  }
 }catch(e){failure(e);}
 if(reports.failures)reports.status=reports.notices?'partial':'unavailable';
 return {product,location,publicDemand:{...reports,candidates:candidates.slice(0,30),truncated:true},voluntaryQuotes:{status:'existing_owner_quote_intake',counts:null,reason:'No first-party quote database read in this request'},elapsedMs:Math.max(0,clock()-start),observedAt:new Date(now).toISOString(),commercialReady:false,contactAuthorized:false};
}
export function productRadarEnabled(env=process.env){
 return env.BLITZ_D101_RADAR_ENABLED==='1'&&env.VERCEL_ENV==='preview'&&env.BLITZ_QUOTE_ENVIRONMENT==='staging'&&env.VERCEL_GIT_COMMIT_REF==='d101-product-radar-staging';
}
