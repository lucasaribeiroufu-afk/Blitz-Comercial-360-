// Independent official discovery by material catalog code, then live original PNCP item.
// No contacts, personal data persistence, or result suppliers projected.
import {productRadarInput,pncpNoticeSource,reviewPncpNotice} from '../src/server/productRadar.js';
import {bulkInput,unitKind} from './bulk-radar.mjs';
import {rawRead} from '../blitz-ativa/http.js';
const DATA='https://dadosabertos.compras.gov.br',PNCP='https://pncp.gov.br';
// The federal data API can be slow; use the existing bounded institutional reader.
async function defaultTransport(url,opts){
 if(new URL(url).origin!==DATA)return fetch(url,opts);
 const r=await rawRead(url,{timeout:opts.timeoutMs,maxBytes:1000000});
 return new Response([204,205,304].includes(r.status)?null:r.body,{status:r.status,headers:{'Content-Type':r.headers?.['content-type']||'text/plain'}});
}
const day=ms=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date(ms));
export function catalogInput(body){
 const input=bulkInput({...body,batch:1});
 const code=body.catalogCode;
 if(!Number.isSafeInteger(code)||code<1||code>99999999)throw new RangeError('Informe o código CATMAT (número inteiro).');
 return {...input,catalogCode:code};
}
async function boundedJson(r){
 if(!/application\/json/i.test(r.headers.get('content-type')||''))throw Error('format');
 const reader=r.body?.getReader();if(!reader)throw Error('format');
 let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1000000){await reader.cancel();throw Error('size');}chunks.push(value);}}finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function reference(row,code){
 if(String(row.codItemCatalogo)!==String(code)||String(row.situacaoCompraItem)!=='1'||row.temResultado===true||typeof row.numeroControlePNCPCompra!=='string'||!Number.isSafeInteger(row.numeroItemPncp)||row.numeroItemPncp<1||row.numeroItemPncp>1000000)return null;
 const m=/^(\d{14})-1-(\d{1,9})\/(\d{4})$/.exec(row.numeroControlePNCPCompra);
 if(!m||m[1]!==row.orgaoEntidadeCnpj||!Number(m[2]))return null;
 const ref=pncpNoticeSource(PNCP+'/app/editais/'+m[1]+'/'+m[3]+'/'+Number(m[2]));
 if(!ref)return null;
 return {url:ref.url,item:row.numeroItemPncp,quantity:Number.isFinite(row.quantidade)?row.quantidade:0};
}
export async function catalogRadar(body,{transport=defaultTransport,clock=Date.now,budgetMs=32000}={}){
 const input=catalogInput(body),start=clock(),deadline=start+budgetMs;
 if(!Number.isFinite(budgetMs)||budgetMs<1||budgetMs>32000)throw new RangeError('Invalid budget');
 const stats={catalog:null,indexTotal:null,indexReturned:0,openHints:0,noticesChecked:0,itemsExamined:0,compatibleItems:0,belowMinimum:0,unitMismatch:0,unknownValue:0,unknownQuantity:0,failures:0,requests:0,stopped:null,lastFailure:null};
 const candidates=[],seen=new Set();let halted=false;
 const base=()=>({product:input.product,location:input.location,source:'Dados Abertos Compras.gov.br · CATMAT + PNCP original',filters:{catalogCode:input.catalogCode,minimumQuantity:input.minimumQuantity,minimumValue:input.minimumValue,unit:input.unit,page:input.page},window:{from:day(start-31*86400000),to:day(start)},...stats,candidates:candidates.sort((a,b)=>(b.estimatedTotal??-1)-(a.estimatedTotal??-1)||a.sourceUrl.localeCompare(b.sourceUrl)).slice(0,30),limited:true,purchaseConfirmed:false,contactAuthorized:false,commercialReady:false,observedAt:new Date(start).toISOString(),elapsedMs:Math.max(0,clock()-start)});
 async function get(url,opts={}){
  if(halted||clock()>=deadline||stats.requests>=18){stats.stopped||='budget';throw Error('budget');}
  if(![DATA,PNCP].includes(new URL(url).origin))throw Error('origin');
  stats.requests++;
  const timeoutMs=Math.max(1,Math.min(new URL(url).origin===DATA?14000:6500,deadline-clock()));
  const timeout=AbortSignal.timeout(timeoutMs);
  let r;try{r=await transport(url,{...opts,method:'GET',redirect:'error',timeoutMs,signal:opts.signal?AbortSignal.any([opts.signal,timeout]):timeout,headers:{Accept:'application/json'}});}catch(e){stats.lastFailure='transport_or_timeout';throw e;}
  if(!r.ok)stats.lastFailure='HTTP '+r.status;
  if([401,403,429].includes(r.status)){halted=true;stats.stopped='HTTP '+r.status;}
  return r;
 }
 const call=async(path,params)=>{const u=new URL(path,DATA);u.search=new URLSearchParams(params);const r=await get(u.href);if(!r.ok)throw Error('HTTP '+r.status);return boundedJson(r);};
 try{
  const cat=await call('/modulo-material/4_consultarItemMaterial',{pagina:'1',tamanhoPagina:'10',codigoItem:String(input.catalogCode)});
  if(!Array.isArray(cat.resultado)||cat.resultado.length>10)throw Error('format');
  const item=cat.resultado.find(x=>x.codigoItem===input.catalogCode&&x.statusItem===true);
  if(!item)return {...base(),status:'catalog_not_verified'};
  stats.catalog={code:item.codigoItem,description:String(item.descricaoItem??'').slice(0,500),group:String(item.nomePdm??'').slice(0,160)};
  const data=await call('/modulo-contratacoes/2_consultarItensContratacoes_PNCP_14133',{pagina:String(input.page),tamanhoPagina:'50',codItemCatalogo:String(input.catalogCode),dataInclusaoPncpInicial:day(start-31*86400000),dataInclusaoPncpFinal:day(start)});
  if(!Array.isArray(data.resultado)||data.resultado.length>50)throw Error('format');
  stats.indexReturned=data.resultado.length;stats.indexTotal=Number.isSafeInteger(data.totalRegistros)&&data.totalRegistros>=0?data.totalRegistros:null;
  const hints=data.resultado.flatMap(x=>{const r=reference(x,input.catalogCode);if(!r)return [];const key=r.url+'#'+r.item;if(seen.has(key))return [];seen.add(key);return [r];}).sort((a,b)=>b.quantity-a.quantity);
  stats.openHints=hints.length;
  // Largest quantities first. Original item is addressed directly, not sampled in the notice list.
  for(const hint of hints.slice(0,8)){
   if(halted||clock()>=deadline||stats.requests>=17){stats.stopped||='budget';break;}
   stats.noticesChecked++;
   const verified=await reviewPncpNotice({...body,sourceUrl:hint.url},{transport:get,clock,targetItem:hint.item,expectedCatalogCode:input.catalogCode});
   stats.itemsExamined+=verified.itemsExamined||0;
   if(verified.status==='source_unavailable'){stats.failures++;if(halted)break;continue;}
   if(verified.status!=='documented_open_request')continue;
   for(const x of verified.matches){
    stats.compatibleItems++;
    if(x.quantity===null){stats.unknownQuantity++;continue;}
    if(input.unit!=='all'&&unitKind(x.unit)!==input.unit){stats.unitMismatch++;continue;}
    if(x.quantity<input.minimumQuantity){stats.belowMinimum++;continue;}
    if(input.minimumValue>0&&x.estimatedTotal===null){stats.unknownValue++;continue;}
    if(input.minimumValue>0&&x.estimatedTotal<input.minimumValue){stats.belowMinimum++;continue;}
    candidates.push({...x,sourceUrl:verified.sourceUrl,organization:verified.organization,location:verified.organizationLocation,proposalDeadline:verified.proposalDeadline,observedAt:verified.observedAt,catalogCode:input.catalogCode,status:'requires_technical_review',purchaseConfirmed:false,contactAuthorized:false});
   }
  }
  return {...base(),status:stats.failures||stats.stopped?'partial':'limited'};
 }catch(e){stats.failures++;stats.lastFailure||=/^HTTP \d{3}$/.test(e?.message)?e.message:'transport_or_format';return {...base(),status:'discovery_unavailable'};}
}
