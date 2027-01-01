// Public discovery only. Index links are review references, not people or confirmed buyers.
import {productRadarInput} from '../src/server/productRadar.js';
import {intentKeywordPlan} from '../src/server/quoteIntent.js';
import {rawRead} from '../blitz-ativa/http.js';
import {canonicalUrl} from '../blitz-ativa/config.js';
const INDEX='https://blitz-searxng.onrender.com';
export function publicIntentPlan(body){
 const {product,location}=productRadarInput(body);
 const region=location.toLowerCase()==='brasil'?'':location;
 const terms=intentKeywordPlan(product).terms;
 const base='"'+product+'" '+region;
 const plans=[
  {channel:'Pedidos públicos',query:base+' ("quero comprar" OR "preciso comprar" OR "procuro fornecedor" OR "solicito cotação")'},
  {channel:'Comentários e fóruns públicos',query:base+' ("onde comprar" OR "alguém indica" OR "pedido de orçamento") (site:reddit.com OR site:youtube.com OR site:facebook.com OR site:instagram.com OR fórum)'}
 ];
 return {product,location,terms,plans:plans.map(p=>({...p,manualUrl:'https://www.google.com/search?'+new URLSearchParams({q:p.query})}))};
}
export async function searchPublicIntent(body,{env=process.env,read=rawRead,clock=Date.now}={}){
 const plan=publicIntentPlan(body),base={...plan,candidates:[],purchaseConfirmed:false,contactAuthorized:false,identityAvailable:false};
 const auth=env.BLITZ_ATIVA_SEARXNG_AUTH_TOKEN;
 if(!auth)return {...base,status:'discovery_not_configured',source:'Nenhuma fonte de descoberta automática autorizada no runtime.'};
 if(env.BLITZ_ATIVA_SEARXNG_URL&&env.BLITZ_ATIVA_SEARXNG_URL!==INDEX)return {...base,status:'discovery_not_configured',source:'Origem não autorizada.'};
 const seen=new Set(),candidates=[];let requests=0,failures=0;
 for(const p of plan.plans){
  try{
   const u=new URL('/search',INDEX);u.searchParams.set('format','json');u.searchParams.set('language','pt-BR');u.searchParams.set('q',p.query);
   requests++;
   const r=await read(u.href,{authorization:'Bearer '+auth,timeout:6500,maxBytes:300000});
   if(r.status!==200){failures++;if([401,403,429].includes(r.status))break;continue;}
   const payload=JSON.parse(r.body);if(!Array.isArray(payload.results))throw Error();
   for(const item of payload.results.slice(0,12)){
    try{
     const url=canonicalUrl(item.url),host=new URL(url).hostname;
     if(!host.includes('.')||host==='localhost'||/^[\d.]+$/.test(host)||host.includes(':')||seen.has(url))continue;
     seen.add(url);
     candidates.push({sourceUrl:url,observedAt:new Date(clock()).toISOString(),channel:p.channel,status:'reference_requires_original_review',purchaseConfirmed:false,contactAuthorized:false});
    }catch{}
   }
  }catch{failures++;}
 }
 return {...base,status:requests===failures?'discovery_unavailable':'discovery_references_only',source:'SearXNG · links de descoberta, não comprovação de intenção',candidates:candidates.slice(0,20),requests,failures};
}
