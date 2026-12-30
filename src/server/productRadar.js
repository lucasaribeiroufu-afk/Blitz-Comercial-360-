// Bounded, read-only PNCP product radar. Only official institutional records;
// first-party PF/PJ requests remain in the existing owner-scoped quote intake.
const ORIGIN='https://pncp.gov.br';
const fold=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const words=s=>fold(s).match(/[a-z]+|\d+(?:[.,]\d+)?/g)||[];
const stop=new Set(['de','da','do','das','dos','para','em','com','e']);
const terms=s=>words(s).filter(w=>!stop.has(w));
const percentages=s=>[...String(s).matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)].map(m=>Number(m[1].replace(',','.')));
const measures=s=>[...fold(s).matchAll(/(\d+(?:[.,]\d+)?)\s*(ml|l|kg|g|litros?|mililitros?)(?![a-z])/g)].map(m=>Number(m[1].replace(',','.'))+' '+({litro:'l',litros:'l',mililitro:'ml',mililitros:'ml'}[m[2]]||m[2]));
export function compatibleProduct(query,description){
 const wanted=terms(query), got=new Set(terms(description));
 if(!wanted.length||!wanted.every(w=>got.has(w)||(!/\d/.test(w)&&(got.has(w+'s')||w.endsWith('s')&&got.has(w.slice(0,-1))))))return false;
 for(const extract of [percentages,measures]){
  const expected=extract(query),seen=extract(description);
  if(expected.length&&(!expected.every(x=>seen.includes(x))||seen.some(x=>!expected.includes(x))))return false;
 }
 return true;
}
const date=s=>Date.parse(typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(s)?s+'-03:00':s);
const day=ms=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date(ms)).replaceAll('-','');
const closed=s=>/cancelad|anulad|revogad|suspens|encerrad|homologad|fracassad|desert/i.test(String(s??''));
const ufs=new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
function input(body){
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
export async function productRadar(body,{transport=fetch,now=Date.now(),budgetMs=24000,clock=Date.now}={}){
 const {product,location,city,uf}=input(body);
 if(!Number.isFinite(now)||!Number.isFinite(budgetMs)||budgetMs<1||budgetMs>24000)throw new RangeError('Invalid budget');
 const start=clock(),deadline=start+budgetMs;
 const reports={source:'PNCP',status:'limited',requests:0,notices:0,items:0,failures:0,reason:null};
 const candidates=[],seen=new Set();
 async function get(path){
  if(clock()>=deadline||reports.requests>=7)throw Error('budget');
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
  const notices=await get('/api/consulta/v1/contratacoes/proposta?'+params);
  reports.notices=notices.length;
  const filtered=notices.flatMap(n=>{
   const id=/^(\d{14})-1-(\d{1,9})\/(\d{4})$/.exec(n?.numeroControlePNCP||'');
   const p=date(n?.dataPublicacaoPncp),o=date(n?.dataAberturaProposta),e=date(n?.dataEncerramentoProposta);
   if(!id||!Number(id[2])||!n.orgaoEntidade?.razaoSocial||closed(n.situacaoCompraNome)||!(p<=now&&o<=now&&e>now&&p<=e)||city&&fold(n.unidadeOrgao?.municipioNome)!==city||uf&&n.unidadeOrgao?.ufSigla!==uf)return [];
   const title=new Set(terms(n.objetoCompra));return [{n,id,p,e,score:terms(product).filter(w=>title.has(w)).length}];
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
     if(!Number.isSafeInteger(item?.numeroItem)||item.numeroItem<1||keys.has(item.numeroItem)||closed(item.situacaoCompraItemNome)||typeof item.descricao!=='string')continue;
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
 return env.BLITZ_D101_RADAR_ENABLED==='1'&&env.VERCEL_ENV==='preview'&&env.BLITZ_QUOTE_ENVIRONMENT==='staging';
}
