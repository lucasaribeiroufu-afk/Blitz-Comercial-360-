import {readFile,writeFile} from 'node:fs/promises';
import {config} from '../blitz-ativa/config.js';
import {discover} from '../blitz-ativa/discovery.js';
import {summarizeProductivity} from '../blitz-ativa/sourceProductivity.js';
import {createDiscoveryCache} from '../blitz-ativa/discoveryCache.js';
import {collectYoutube} from '../blitz-ativa/youtube.js';
import {run} from '../blitz-ativa/runner.js';
import {collectionRetryPositions,summarizeHostMix} from '../blitz-ativa/collection-policy.js';
import {consumerFunnel} from '../blitz-ativa/consumerFunnel.js';
import {noticeResearch} from '../blitz-ativa/noticeResearch.js';
import {institutionalReferences} from './institutional-references.mjs';
import {fallbackReason,mergeFallback} from './fallback-policy.mjs';
const request=JSON.parse(await readFile(process.argv[2],'utf8'));
if(request.version!==1||typeof request.product!=='string') throw Error('Invalid request');
const input=config({query:request.product,location:request.region||'Brasil',audience:request.audience||'both',wide:true,discover:true,pncp:request.pncp!==false,alternatives:request.alternatives||[],sources:request.sources||[],maxPages:12,maxDepth:1});
const authToken=process.env.BLITZ_ATIVA_SEARXNG_AUTH_TOKEN;
const cache=createDiscoveryCache();
// Wake the existing free instance only when a real search is requested.
let readiness={status:'not_required',attempts:0};
if(authToken){
 const origin=process.env.BLITZ_ATIVA_SEARXNG_URL || 'https://blitz-searxng.onrender.com';
 const until=Date.now()+55000;
 readiness={status:'unavailable',attempts:0};
 while(Date.now()<until){
  readiness.attempts++;
  try{const response=await fetch(new URL('/health',origin),{signal:AbortSignal.timeout(Math.min(8000,Math.max(1,until-Date.now()))),redirect:'error'});if(response.ok){readiness.status='ready';break;}}catch{}
  if(Date.now()<until)await new Promise(resolve=>setTimeout(resolve,Math.min(3000,Math.max(0,until-Date.now()))));
 }
}
const searchDeadline=Date.now()+90000;
const discoveryStartedAt=Date.now();
const primary=await discover(input,{cache,concurrency:authToken?2:1,deadline:Date.now()+35000,maxQueries:4,cursor:Number.isInteger(request.cursor)?request.cursor:0,planId:request.planId,retryCursors:request.retryCursors,...(!authToken?{searxUrl:''}:{authToken})});
let discovery=primary;
const reason=fallbackReason(primary,{authenticated:Boolean(authToken),remainingMs:searchDeadline-Date.now()});
if(reason){
 const fallback=await discover(input,{cache,searxUrl:'',authToken:'',maxQueries:2,deadline:Math.min(searchDeadline-3000,Date.now()+12000),cursor:Number.isInteger(request.cursor)?request.cursor:0,planId:request.planId,retryCursors:request.retryCursors});
 discovery=mergeFallback(primary,fallback,reason);
}
const discoveryElapsedMs=Date.now()-discoveryStartedAt;
const [result,youtube]=await Promise.all([run(input,{deadline:searchDeadline,pncpDeadline:Date.now()+120000,discover:async()=>discovery}),collectYoutube({...input,sources:[...new Set([...input.sources,...discovery.sources])]},{deadline:Date.now()+65000})]);
const retryAfterCollection=collectionRetryPositions(primary,result.report.reports.filter(r=>typeof r.url==='string'));
const report={version:1,requestId:request.id||null,product:input.query,region:input.location,state:result.report.state,counts:{records:result.records.length+youtube.records.length,discovered:discovery.sources.length},coverage:{planId:discovery.planId,planReset:discovery.planReset,retryCursors:retryAfterCollection.retryCursors,collectionRequeued:retryAfterCollection.requeued,nextCursor:discovery.nextCursor,totalQueries:discovery.totalQueries,hasMore:!discovery.blocked&&(discovery.hasMore||retryAfterCollection.retryCursors.length>0),blocked:discovery.blocked},discovery:discovery.reports.map(({source,status,purpose,received,reason,examined,accepted,discardedInvalid,discardedIrrelevant,discardedFormat,discardedChannel,discardedOrigin,originIssues,indexQuality,invalidReasons,httpsUpgraded,hostMix})=>({source,status,purpose,received:received??0,examined:examined??0,accepted:accepted??0,discardedInvalid:discardedInvalid??0,discardedIrrelevant:discardedIrrelevant??0,discardedFormat:discardedFormat??0,discardedChannel:discardedChannel??0,discardedOrigin:discardedOrigin??0,originIssues:originIssues??{},indexQuality:indexQuality??{},hostMix:hostMix??summarizeHostMix([]),invalidReasons:invalidReasons??{},httpsUpgraded:httpsUpgraded??0,diagnostic: reason==='Parte dos mecanismos de pesquisa está indisponível.' ? 'partial_engine_availability' : /^HTTP [0-9]{3}$/.test(reason||'') ? reason : reason==='Tempo limite da fonte.' ? 'upstream_timeout' : reason ? 'discovery_error' : null})),officialOpportunities:result.records.filter(x=>x.proposalDeadline&&x.cnpj).map(x=>({name:x.name,cnpj:x.cnpj,location:x.location,intent:x.intent,productMatch:x.productMatch,technicalCompatibility:x.technicalCompatibility,itemNumber:x.itemNumber,sourceUrl:x.profileUrl,proposalDeadline:x.proposalDeadline,quantity:x.quantity,unit:x.unit,estimatedUnitPrice:x.estimatedUnitPrice??null,estimatedTotalPrice:x.estimatedTotalPrice??null,evidence:x.evidence})),officialReports:result.report.reports.filter(x=>x.source==='PNCP').map(x=>({status:x.status,received:x.received??0,strategy:x.strategy,metadataRoute:x.metadataRoute,noticeId:x.noticeId,modality:x.modality,page:x.page,itemFailures:x.itemFailures??0,itemsLimited:!!x.itemsLimited,itemDiagnostic:/^PNCP (?:HTTP \d{3}|redirect rejected|redirect unavailable|redirect missing location|redirect limit|budget exhausted|invalid JSON)$/.test(x.itemDiagnostic||'')?x.itemDiagnostic:x.itemDiagnostic==='Tempo limite da fonte.'?'upstream_timeout':x.itemDiagnostic?'collection_error':null,diagnostic:/^PNCP (?:HTTP \d{3}|redirect rejected|redirect unavailable|redirect missing location|redirect limit|budget exhausted|invalid JSON|identity mismatch)$/.test(x.reason||'')?x.reason:x.reason==='Tempo limite da fonte.'?'upstream_timeout':x.reason==='Tipo de conteúdo fora do escopo.'?'unsupported_content':x.reason?'collection_error':null})),youtube:{qualified:youtube.records.length,requests:youtube.requests??0,pending:youtube.pending?.length??0,reports:youtube.reports.map(x=>({source:x.source,status:x.status,received:x.received??0,evaluated:x.evaluated??0,qualified:x.qualified??0,diagnostic:x.status==='not_configured'?'missing_server_key':null}))},paidProviderCalls:0,reviewRequired:true};
// Export only institutional purchase candidates. Human review is required before Sherlock ingestion.
const sherlockCandidates=report.officialOpportunities.filter(x=>x.name&&x.location&&x.sourceUrl&&x.intent&&Date.parse(x.proposalDeadline)>Date.now()).map(x=>({
 version:1,contactBasis:'public_business',intent:'explicit_purchase',reviewed:false,technicalCompatibility:'not_assessed',productMatch:x.productMatch,itemNumber:x.itemNumber,
 businessName:x.name,region:x.location,product:input.query,evidenceUrl:x.sourceUrl,
 observedAt:x.evidence?.intent?.retrievedAt||new Date().toISOString(),evidence:x.intent,
 proposalDeadline:x.proposalDeadline,cnpj:x.cnpj,quantity:x.quantity,unit:x.unit,estimatedUnitPrice:x.estimatedUnitPrice,estimatedTotalPrice:x.estimatedTotalPrice
}));
report.institutionalReferences=institutionalReferences(discovery,request.institutionalHosts);
report.institutionalDiscovery={seedSources:result.report.institutionalSeeds||[],observations:result.documents?.length||0,verifiedBuyers:false,
 collectionEfficiency:result.report.collectionEfficiency,
 pageOutcomes:result.report.reports.filter(r=>typeof r.url==='string').map(r=>({status:r.status,diagnostic:r.status==='collected'?null:/HTTP (401|403|429)/.test(String(r.reason||''))?'access_refused':r.status==='blocked'?'blocked':r.status==='failed'?'collection_failed':null})).reduce((a,r)=>{const key=r.status+':'+(r.diagnostic||'none');a[key]=(a[key]||0)+1;return a;},{})};
report.searchEfficiency={readiness,fallback:discovery.fallback||{attempted:false},discoveryElapsedMs,configuredConcurrency:authToken?2:1,cacheHits:discovery.reports.filter(x=>x.cacheHit===true).length,networkAttempts:discovery.reports.filter(x=>Number.isInteger(x.position)&&x.cacheHit!==true).length};
report.sourceProductivity=summarizeProductivity(discovery.reports);
report.recordBreakdown={purchaseMentions:result.report.purchaseMentions,corporateContacts:result.report.corporateContacts,regionalUnconfirmed:result.report.regionalUnconfirmed,types:[...new Set(result.records.map(x=>x.recordType))].map(type=>({type,count:result.records.filter(x=>x.recordType===type).length}))};
// Separate institutional leads from demand-confirmed opportunities. No individual contact data in CI reports.
function classifySource(record) {
 const name=String(record.name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const url=new URL(record.evidence.name.sourceUrl);
 const path=url.pathname.toLowerCase();
 if(/\b(portal|licitacao nacional|revista|diretorio)\b/.test(name)||/\/fornecedores\/produtos\//.test(path)) return 'information_intermediary';
 if(/(^|\.)gov\.br$/.test(url.hostname)&&/licitac|pregao|aquisic/.test(path)) return 'institutional_notice_source';
 if(/\/produtos?\//.test(path)) return 'possible_supplier';
 return 'unverified';
}
const corporateResearchQueue=result.records.filter(x=>x.recordType==='potential_company'&&x.name&&x.evidence?.name?.sourceUrl).map(x=>({
 businessName:x.name,region:x.location||null,product:input.query,evidenceUrl:x.evidence.name.sourceUrl,website:x.website||null,
 status:'business_relevance_only',purchaseIntent:'not_assessed',buyerRole:x.buyerRole==='potential_consumer'?'potential_consumer':classifySource(x),applicationEvidence:x.applicationEvidence,
 requiredChannels:['whatsapp','instagram','email'],reviewRequired:true
}));
const institutionalNoticeCandidates=noticeResearch(result.documents,input);
report.consumerFunnel=consumerFunnel([...result.records,...youtube.records]);
report.sherlock={consumerReview:{...report.consumerFunnel,transmitted:false,privateReviewRequired:true},candidates:sherlockCandidates,researchQueue:[...institutionalNoticeCandidates,...corporateResearchQueue.filter(x=>x.buyerRole!=='information_intermediary')],noticeCandidates:institutionalNoticeCandidates.length,informationSources:corporateResearchQueue.filter(x=>x.buyerRole==='information_intermediary').map(x=>({businessName:x.businessName,evidenceUrl:x.evidenceUrl,role:x.buyerRole,action:'identify_original_buyer',reviewRequired:true})),reviewRequired:true,transmitted:false};
await writeFile(process.argv[3]||'bridge-report.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
if(report.state==='unavailable' && report.counts.records===0) process.exitCode=2;
