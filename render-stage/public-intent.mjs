// Public discovery only. Index links are review references, not people or confirmed buyers.
import {productRadarInput,compatibleProduct} from '../src/server/productRadar.js';
import {intentKeywordPlan} from '../src/server/quoteIntent.js';
import {rawRead} from '../blitz-ativa/http.js';
import {canonicalUrl} from '../blitz-ativa/config.js';
const fold=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ');
const buyingSignal=/\b(?:solicitacao de cotacao|pedido de cotacao|aviso de compra|procuro fornecedor|solicito orcamento|chamada de fornecedores|solicitacao de orcamento|pedido de orcamento|cotacao de precos|convocacao de fornecedores)\b/;
export function relevantIndexReference(item,input){
 // Snippets are a rejection screen only: never retained or treated as evidence.
 const content=String(item?.title??'').slice(0,300)+' '+String(item?.content??'').slice(0,1800);
 const normalized=fold(content);
 return compatibleProduct(input.product,content)&&buyingSignal.test(normalized)&&(!input.city||normalized.includes(input.city));
}
const INDEX='https://blitz-searxng.onrender.com';
export function publicIntentPlan(body){
 const {product,location}=productRadarInput(body);
 const region=location.toLowerCase()==='brasil'?'':location;
 if(region&&!/^[\p{L}\p{N} .,/()%-]{2,110}$/u.test(region))throw new RangeError('Região inválida para pesquisa pública.');
 const terms=intentKeywordPlan(product).terms;
 const base='"'+product+'"'+(region?' "'+region+'"':'');
 const plans=[
  {channel:'Pedidos públicos de cotação',query:base+' ("solicitação de cotação" OR "pedido de cotação" OR "aviso de compra")'},
  {channel:'Chamadas de fornecedores',query:base+' ("procuro fornecedor" OR "solicito orçamento" OR "chamada de fornecedores")'}
 ];
 return {product,location,terms,plans:plans.map(p=>({...p,manualUrl:'https://www.google.com/search?'+new URLSearchParams({q:p.query})}))};
}
export async function searchPublicIntent(body,{env=process.env,read=rawRead,clock=Date.now}={}){
 const input=productRadarInput(body),plan=publicIntentPlan(body),base={...plan,candidates:[],purchaseConfirmed:false,contactAuthorized:false,identityAvailable:false};
 const auth=env.BLITZ_STAGE_SEARCH_TOKEN;
 if(!/^[a-f0-9]{64}$/.test(auth||''))return {...base,status:'discovery_not_configured',source:'Nenhuma fonte de descoberta automática autorizada no runtime.'};
 if(env.BLITZ_ATIVA_SEARXNG_URL&&env.BLITZ_ATIVA_SEARXNG_URL!==INDEX)return {...base,status:'discovery_not_configured',source:'Origem não autorizada.'};
 const seen=new Set(),candidates=[];let requests=0,failures=0,indexed=0,rejected=0;
 for(const p of plan.plans){
  try{
   const u=new URL('/search',INDEX);u.searchParams.set('format','json');u.searchParams.set('language','pt-BR');u.searchParams.set('q',p.query);
   requests++;
   const r=await read(u.href,{authorization:'Bearer '+auth,timeout:14000,maxBytes:300000});
   if(r.status!==200){failures++;if([401,403,429].includes(r.status))break;continue;}
   const payload=JSON.parse(r.body);if(!Array.isArray(payload.results))throw Error();
   if(!payload.results.length&&Array.isArray(payload.unresponsive_engines)&&payload.unresponsive_engines.length){failures++;continue;}
   for(const item of payload.results.slice(0,12)){
    indexed++;
    if(!relevantIndexReference(item,input)){rejected++;continue;}
    try{
     const url=canonicalUrl(item.url),host=new URL(url).hostname;
     if(/(^|\.)(facebook\.com|instagram\.com|tiktok\.com|reddit\.com|youtube\.com|youtu\.be|x\.com|twitter\.com|linkedin\.com|whatsapp\.com|wa\.me|telegram\.me|t\.me)$/.test(host)||!host.includes('.')||host==='localhost'||/^[\d.]+$/.test(host)||host.includes(':')||seen.has(url))continue;
     seen.add(url);
     candidates.push({sourceUrl:url,observedAt:new Date(clock()).toISOString(),channel:p.channel,status:'reference_requires_original_review',purchaseConfirmed:false,contactAuthorized:false});
    }catch{}
   }
  }catch{failures++;}
 }
 return {...base,status:requests===failures?'discovery_unavailable':'discovery_references_only',source:'SearXNG · chamadas públicas de compra; fontes não verificadas',candidates:candidates.slice(0,20),requests,failures,indexed,rejected};
}
