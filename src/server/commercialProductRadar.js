// Orchestrates existing read-only discovery and robots-aware crawler. No paid adapter,
// credential generation, external outreach, personal profile enumeration or CRM writes.
import {discover} from '../../blitz-ativa/discovery.js';
import {crawl} from '../../blitz-ativa/crawler.js';
import {config,canonicalUrl} from '../../blitz-ativa/config.js';
import {referenceIssue} from '../../blitz-ativa/indexQuality.js';
import {semanticCore} from '../../blitz-ativa/semanticCore.js';
import {applicationEvidence} from '../../blitz-ativa/applicationDiscovery.js';
import infrastructure from '../../blitz-ativa/infrastructure.json' with {type:'json'};
import {compatibleProduct,productRadar,productRadarInput} from './productRadar.js';

const normalize=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
function sourceUrl(value){
  if(typeof value!=='string'||value.length>500)throw new RangeError('Informe URLs públicas HTTPS de até 500 caracteres.');
  let url;
  try{url=canonicalUrl(value);if(referenceIssue(url))throw Error('invalid');}catch{throw new RangeError('Fonte pública HTTPS inválida.');}
  const host=new URL(url).hostname.replace(/\.$/,'');
  if(/(?:^|\.)(facebook\.com|instagram\.com|tiktok\.com|youtube\.com|youtu\.be|linkedin\.com|reddit\.com|mercadolivre\.com\.br|shopee\.com\.br)$/i.test(host))throw new RangeError('Use sites comerciais próprios, não perfis sociais ou marketplaces.');
  return url;
}
function manualSources(value){
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>3)throw new RangeError('Informe até três páginas comerciais públicas.');
  return [...new Set(value.map(sourceUrl))];
}
const commerce=/\b(?:loja|atacadista|distribuidora|comprar|carrinho|vendas|revenda|estoque)\b/;
const EMPTY=()=>({status:'unavailable',discovery:{status:'not_configured',source:null,queries:0,discovered:0},pages:{observed:0,blocked:0,failed:0,pending:0},prospects:[],catalogReferences:[],purchaseSignals:[],contactAuthorized:false,purchaseConfirmed:false,truncated:true});
export async function commercialProductRadar(body,{discoverPages=discover,crawlPages=crawl,regionalIndex=null,env=process.env,deadline=Date.now()+23000,manual=manualSources(body?.sourceUrls)}={}){
  const {product,location}=productRadarInput(body);
  const core=semanticCore(product)||product;
  const options={...config({query:core,location,audience:'both',discover:true,maxPages:3,maxAgeDays:30}),focus:'commercial_prospects',maxDepth:0};
  const result=EMPTY(), links=[...manual];
  // Index authorization is explicitly server-owned and pinned to the configured service.
  // No fallback to anonymous index after refusal, nor use of the non-commercial Mwmbl index.
  const token=env.BLITZ_ATIVA_SEARXNG_AUTH_TOKEN;
  const approvedOrigin=new URL(infrastructure.searxUrl).origin;
  let configured=false;
  try{configured=!!token&&new URL(env.BLITZ_ATIVA_SEARXNG_URL||infrastructure.searxUrl).origin===approvedOrigin;}catch{}
  if(regionalIndex&&!manual.length){
    // Server dependency only, not selectable in a client request or by an environment flag.
    try{
      const d=await regionalIndex(options);
      result.discovery={source:d.source,status:d.status,queries:d.queries,discovered:d.discovered,release:d.release,region:d.region,attribution:d.attribution,observedAt:d.observedAt};
      result.directoryReferences=(d.directory||[]).filter(r=>{try{sourceUrl(r.website);return true;}catch{return false;}});
      result.discovery.indexMatches=d.discovered;
      result.discovery.discovered=result.directoryReferences.length;
      if(d.status==='limited')for(const r of result.directoryReferences.slice(0,3)){const l=sourceUrl(r.website);if(!links.includes(l))links.push(l);}
    }catch{result.discovery={source:'Overture Maps Places',status:'unavailable',queries:0,discovered:0};}
  }else if(configured&&!manual.length){
    try{
      const d=await discoverPages(options,{searxUrl:approvedOrigin,authToken:token,maxQueries:2,concurrency:1,delayMs:1100,deadline:Math.min(deadline-6000,Date.now()+12000)});
      result.discovery={source:'SearXNG',status:d.blocked?'blocked':d.reports.some(r=>r.status==='failed')?'partial':d.reports.some(r=>['collected','limited'].includes(r.status))?'limited':'unavailable',queries:d.reports.filter(r=>Number.isInteger(r.position)).length,discovered:d.sources.length};
      if(!d.blocked)for(const u of d.sources){try{const l=sourceUrl(u);if(!links.includes(l)&&links.length<3)links.push(l);}catch{}}
    }catch{result.discovery={source:'SearXNG',status:'unavailable',queries:0,discovered:0};}
  }else if(manual.length)result.discovery.status='manual_sources';
  if(!links.length||Date.now()+100>=deadline)return result;
  let c;
  try{c=await crawlPages({...options,sources:links},{deadline,delayMs:1100});}catch{return result;}
  const documents=new Map(c.documents.map(d=>[d.url,d]));
  result.pages={observed:c.pages.filter(p=>p.status==='collected').length,blocked:c.pages.filter(p=>p.status==='blocked').length,failed:c.pages.filter(p=>p.status==='failed').length,pending:c.pending.length};
  if(regionalIndex){
    result.pageChecks=c.pages.map(p=>({url:p.url,status:p.status,diagnostic:/^[a-z_]{1,60}$/.test(p.diagnostic||'')?p.diagnostic:'unknown'}));
  }
  result.status=result.pages.observed?'limited':'unavailable';
  const catalogs=new Map();
  for(const d of documents.values()){
    // A catalog title must identify the actual category; body-level product words from
    // unrelated listings cannot prove the package size, nor that the seller buys it.
    if(compatibleProduct(core,d.title)&&commerce.test(normalize(d.title+' '+d.body))){
      catalogs.set(d.url,{sourceUrl:d.url,title:d.title.slice(0,240),observedAt:d.fetchedAt,
        compatibility:compatibleProduct(product,d.title)?'title_match_review':'category_only',purchaseConfirmed:false,contactAuthorized:false});
    }
  }
  result.catalogReferences=[...catalogs.values()].slice(0,3);
  const prospects=new Map(), signals=new Map();
  for(const r of c.records){
    const source=r.evidence?.name?.sourceUrl||r.evidence?.intent?.sourceUrl;
    const d=documents.get(source);
    if(!d)continue;
    if(r.recordType==='potential_company'&&typeof r.name==='string'&&r.name.trim()){
      const application=applicationEvidence(d.title+' '+d.body,options),catalog=catalogs.get(source);
      if(!catalog&&!application)continue;
      // The existing extractor binds organization name/contact to a same-host structured object.
      const key=r.website;
      if(!key||prospects.has(key))continue;
      prospects.set(key,{name:r.name.slice(0,160),sourceUrl:source,website:r.website,location:r.location||'',observedAt:d.fetchedAt,
        basis:catalog?'related_catalog':'related_activity',application:application||null,compatibility:catalog?.compatibility||'activity_only',
        entityType:'organization',purchaseConfirmed:false,contactAuthorized:false});
    }
    // Only dated, explicit organization-authored product requests, not reactions,
    // private individuals or attributed identities inferred from anonymous browsing.
    if(r.recordType==='purchase_mention'&&r.entityType==='pj'&&r.entityTypeBasis==='declared_source_type'&&!r.historical&&
      !r.reviewRequired&&compatibleProduct(product,r.intent)&&Number.isFinite(Date.parse(r.publishedAt))&&Date.parse(r.publishedAt)<=Date.now()&&Date.now()-Date.parse(r.publishedAt)<=30*86400000){
      if(!signals.has(r.key))signals.set(r.key,{name:String(r.name).slice(0,160),sourceUrl:source,publishedAt:r.publishedAt,observedAt:d.fetchedAt,status:'requires_review',purchaseConfirmed:false,contactAuthorized:false});
    }
  }
  result.prospects=[...prospects.values()].slice(0,3);
  result.purchaseSignals=[...signals.values()].slice(0,10);
  return result;
}
export async function combinedProductRadar(body,{publicSearch=productRadar,commercialSearch=commercialProductRadar}={}){
  productRadarInput(body);
  const manual=manualSources(body?.sourceUrls),start=Date.now();
  const [base,commercial]=await Promise.all([publicSearch(body),commercialSearch(body,{manual,deadline:start+23000})]);
  return {...base,commercial,elapsedMs:Date.now()-start,commercialReady:false,contactAuthorized:false};
}
