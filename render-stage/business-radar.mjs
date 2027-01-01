// A deliberately narrow, reviewed seed registry; not a general web search index.
// Live evidence is read only from the original organization site, never from search snippets.
import {productRadarInput,compatibleProduct} from '../src/server/productRadar.js';
const fold=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const product='gel para massagem 5 kg',region='Uberlândia - MG';
const seeds=Object.freeze([
 {name:'UDH Distribuidora Hospitalar',url:'https://udhdistribuidora.com.br/',identity:/\b(?:udh|uberlandia distribuidora hospitalar)\b/,activity:/\bfisioterapia\b/,role:'potential_reseller'},
 {name:'Clínica Coluna 360°',url:'https://clinicacoluna360.com.br/',identity:/\bclinica coluna 360\b/,activity:/\bfisioterapia\b/,role:'potential_professional_user'},
 {name:'Coluna Lab',url:'https://colunalab.com.br/',identity:/\bcoluna lab\b/,activity:/\bfisioterapia\b/,role:'potential_professional_user'}
]);
const readDefault=async(options,settings)=>(await import('./reviewed-page.mjs')).crawlReviewedPage(options,settings);
export async function liveBusinessRadar(body,{crawlPages=readDefault,clock=Date.now}={}){
 const input=productRadarInput(body),start=clock();
 const base={product:input.product,location:input.location,mode:'live_reviewed_sources',source:'Original organization websites',coverage:'curated_pilot_only',candidates:[],checks:[],purchaseConfirmed:false,contactAuthorized:false,commercialReady:false,observedAt:new Date(start).toISOString()};
 if(fold(input.location)!==fold(region)||!compatibleProduct(product,input.product)||!compatibleProduct(input.product,product))return {...base,status:'unsupported_scope',elapsedMs:0};
 // Each host independently reviewed and bounded: at most one page per host, no link traversal.
 // Isolated reader enforces robots, public/pinned DNS, same-origin redirects and size limits.
 const deadline=Date.now()+22000;
 const batches=await Promise.all(seeds.map(async seed=>{
  try{return await crawlPages({query:input.product,location:input.location,audience:'b2b',alternatives:[],discover:false,focus:'commercial_prospects',sources:[seed.url],maxPages:1,maxDepth:0,maxAgeDays:30},{deadline,delayMs:1100})}
  catch{return null}
 }));
 for(let i=0;i<seeds.length;i++){
  const seed=seeds[i],result=batches[i],page=result?.pages?.find(p=>p.url===seed.url);
  const status=['collected','blocked','failed'].includes(page?.status)?page.status:'unavailable';
  // No cross-origin redirects, no unverified name or private contact content in output.
  const doc=status==='collected'&&result.documents?.find(d=>d.url===seed.url);
  const text=fold(doc?.title+' '+doc?.body);
  const stamp=Date.parse(doc?.fetchedAt);
  const evidence=!!doc&&Number.isFinite(stamp)&&stamp>=start-60000&&stamp<=clock()+1000&&seed.identity.test(text)&&seed.activity.test(text)&&/\buberlandia\b/.test(text);
  base.checks.push({name:seed.name,sourceUrl:seed.url,status,evidence: evidence?'activity_and_region':'not_confirmed'});
  if(evidence)base.candidates.push({name:seed.name,sourceUrl:seed.url,location:region,observedAt:doc.fetchedAt,role:seed.role,entityType:'organization',status:'activity_verified',productCompatibility:'potential_application_only',purchaseConfirmed:false,contactAuthorized:false});
 }
 return {...base,status:base.checks.every(x=>x.status==='collected')?'limited':base.checks.some(x=>x.status==='collected')?'partial':'unavailable',elapsedMs:Math.max(0,clock()-start)};
}
