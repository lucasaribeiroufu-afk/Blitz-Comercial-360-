// Stage-only keyword discovery through the public PNCP portal index.
// Index is experimental and never evidence; every candidate needs official notice/item verification.
import {productRadarInput,pncpNoticeSource,reviewPncpNotice} from '../src/server/productRadar.js';
const ORIGIN='https://pncp.gov.br';
const fold=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const liveIndexCache=new Map();
const allowedUnits=new Set(['all','unit','kg','l']);
export function bulkInput(body){
 const input=productRadarInput(body);
 const {minimumQuantity,minimumValue,unit,page,batch}=body;
 if(typeof minimumQuantity!=='number'||!Number.isFinite(minimumQuantity)||minimumQuantity<0||minimumQuantity>1e9||typeof minimumValue!=='number'||!Number.isFinite(minimumValue)||minimumValue<0||minimumValue>1e12||!allowedUnits.has(unit)||!Number.isInteger(page)||page<1||page>20||!Number.isInteger(batch)||batch<1||batch>3)throw new RangeError('Quantidade, valor, unidade ou página inválida.');
 return {...input,minimumQuantity,minimumValue,unit,page,batch};
}
export function unitKind(unit){
 const u=fold(unit).replace(/^1(?:[,.]0+)?\s+/,'');
 if(/^(?:unidade|unidades|un|und)$/.test(u))return 'unit';
 if(/^(?:kg|quilogramas?|quilos?)$/.test(u))return 'kg';
 if(/^(?:l|lt|litros?)$/.test(u))return 'l';
 return 'other';
}
function asReference(item){
 // Derive the canonical reference solely from the validated official control number, never follow arbitrary URLs.
 const m=/^(\d{14})-1-(\d{1,9})\/(\d{4})$/.exec(item?.numero_controle_pncp||'');
 if(!m||!Number(m[2]))return null;
 return pncpNoticeSource(ORIGIN+'/app/editais/'+m[1]+'/'+m[3]+'/'+Number(m[2]));
}
async function indexJson(response){
 if(!/application\/json/i.test(response.headers.get('content-type')||''))throw Error('format');
 const reader=response.body?.getReader();if(!reader)throw Error('format');
 const chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>750000){await reader.cancel();throw Error('size');}chunks.push(value);}}finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export async function bulkRadar(body,{transport=fetch,clock=Date.now,budgetMs=26000,cache=transport===fetch&&clock===Date.now?liveIndexCache:new Map()}={}){
 const input=bulkInput(body),start=clock(),deadline=start+budgetMs;
 if(!Number.isFinite(budgetMs)||budgetMs<1||budgetMs>26000)throw new RangeError('Invalid budget');
 const stats={indexTotal:null,indexObservedAt:null,indexReturned:0,uniqueReferences:0,noticesChecked:0,itemsExamined:0,compatibleItems:0,belowMinimum:0,unknownQuantity:0,unitMismatch:0,unknownValue:0,failures:0,requests:0,indexStatus:'unavailable',stopped:null,lastFailure:null};
 const candidates=[],suggestions=new Map(),seen=new Set(),blocked=new Set([401,403,429]);let halted=false;
 const base=()=>({product:input.product,location:input.location,filters:{minimumQuantity:input.minimumQuantity,minimumValue:input.minimumValue,unit:input.unit,page:input.page,batch:input.batch},source:'PNCP · índice público experimental + API oficial',...stats,catalogSuggestions:[...suggestions.values()].slice(0,12),candidates:candidates.sort((a,b)=>(b.estimatedTotal??-1)-(a.estimatedTotal??-1)||(a.sourceUrl.localeCompare(b.sourceUrl)||a.itemNumber-b.itemNumber)).slice(0,50),limited:true,purchaseConfirmed:false,contactAuthorized:false,commercialReady:false,observedAt:new Date(start).toISOString(),elapsedMs:Math.max(0,clock()-start)});
 async function get(url,opts={}){
  if(halted||clock()>=deadline||stats.requests>=25){stats.stopped||='budget';throw Error('budget');}
  if(new URL(url).origin!==ORIGIN)throw Error('origin');
  stats.requests++;
  const timeoutMs=Math.max(1,Math.min(6500,deadline-clock()));
  const timeout=AbortSignal.timeout(timeoutMs);
  let r;try{r=await transport(url,{...opts,timeoutMs,method:'GET',redirect:'error',signal:opts.signal?AbortSignal.any([opts.signal,timeout]):timeout,headers:{Accept:'application/json'}});}catch(e){stats.lastFailure='transport_or_timeout';throw e;}
  if(!r.ok)stats.lastFailure='HTTP '+r.status;
  if(blocked.has(r.status)){halted=true;stats.stopped='HTTP '+r.status;}
  return r;
 }
 try{
  const url=new URL('/api/search/',ORIGIN);url.search=new URLSearchParams({tipos_documento:'edital',q:input.product,status:'recebendo_proposta',pagina:String(input.page),tam_pagina:'20'});
  // No user-controlled origin, no credentials, no retries, no circumventing denied/rate-limited sources.
  const key=url.href,cached=cache.get(key);
  let refs;
  if(cached&&clock()-cached.at>=0&&clock()-cached.at<300000){
   refs=cached.refs;stats.indexStatus='cached_references';stats.indexReturned=cached.returned;stats.indexTotal=cached.total;stats.indexObservedAt=new Date(cached.at).toISOString();
  }else{
   const r=await get(url.href);
   if(!r.ok){stats.indexStatus='HTTP '+r.status;stats.failures++;return {...base(),status:'discovery_unavailable'};}
   const index=await indexJson(r);
   if(!Array.isArray(index.items)||index.items.length>20)throw Error('format');
   stats.indexStatus='available';stats.indexReturned=index.items.length;
   stats.indexTotal=Number.isSafeInteger(index.total)&&index.total>=0?index.total:null;
   refs=index.items.flatMap(item=>{const ref=asReference(item);if(!ref||seen.has(ref.url))return [];seen.add(ref.url);return [ref];});
   const at=clock();stats.indexObservedAt=new Date(at).toISOString();
   // Cache only canonical institutional references, never snippet data; reverify each item live.
   if(cache.size>=32)cache.delete(cache.keys().next().value);
   cache.set(key,{at,refs,returned:stats.indexReturned,total:stats.indexTotal});
  }
  stats.uniqueReferences=refs.length;
  for(const ref of refs.slice((input.batch-1)*8,input.batch*8)){
   if(halted||clock()>=deadline||stats.requests>=24){stats.stopped||='budget';break;}
   stats.noticesChecked++;
   const verified=await reviewPncpNotice({...body,sourceUrl:ref.url},{transport:get,clock,maxMatches:100});
   stats.itemsExamined+=verified.itemsExamined||0;
   if(verified.status==='source_unavailable'){stats.failures++;if(halted)break;continue;}
   if(verified.status!=='documented_open_request')continue;
   for(const x of verified.matches){
    stats.compatibleItems++;
    // Suggestions come from verified matching open items, before volume filters;
    // they are discovery hints only and must be checked against CATMAT at scan time.
    if(x.catalogCode!==null&&Number.isSafeInteger(x.catalogCode)&&!suggestions.has(x.catalogCode)&&suggestions.size<12)
     suggestions.set(x.catalogCode,{code:x.catalogCode,description:x.description,sourceUrl:verified.sourceUrl,itemNumber:x.itemNumber,organization:verified.organization,catalogVerified:false});
    if(x.quantity===null){stats.unknownQuantity++;continue;}
    if(input.unit!=='all'&&unitKind(x.unit)!==input.unit){stats.unitMismatch++;continue;}
    if(x.quantity<input.minimumQuantity){stats.belowMinimum++;continue;}
    if(input.minimumValue>0&&x.estimatedTotal===null){stats.unknownValue++;continue;}
    if(input.minimumValue>0&&x.estimatedTotal<input.minimumValue){stats.belowMinimum++;continue;}
    candidates.push({...x,sourceUrl:verified.sourceUrl,organization:verified.organization,location:verified.organizationLocation,proposalDeadline:verified.proposalDeadline,observedAt:verified.observedAt,status:'requires_technical_review',purchaseConfirmed:false,contactAuthorized:false});
   }
  }
  return {...base(),status:stats.failures||stats.stopped?'partial':'limited'};
 }catch{stats.failures++;return {...base(),status:'discovery_unavailable'};}
}
