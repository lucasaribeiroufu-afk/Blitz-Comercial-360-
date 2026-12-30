// One real read-only product query through shared protected HTTP route.
// Public commercial pages are explicit test sources from prior manual research,
// not claimed as autonomous discovery. No stored credentials or contact sending.
import express from 'express';
import {once} from 'node:events';
import {createDemandRadarHandler} from '../api/demand-radar.js';
if(process.env.D101_PUBLIC_PROBE!=='PNCP_READ_ONLY'||process.env.GITHUB_REF!=='refs/heads/d101-product-radar-staging')throw Error('Isolated runner only');
const app=express();app.use(express.json());app.post('/api/demand-radar',createDemandRadarHandler({env:{BLITZ_D101_RADAR_ENABLED:'1',VERCEL_ENV:'preview',BLITZ_QUOTE_ENVIRONMENT:'staging',VERCEL_GIT_COMMIT_REF:'d101-product-radar-staging'},verifyToken:async token=>{if(token!=='synthetic-probe-only')throw Error('invalid');return {uid:'synthetic-probe'};}}));
const server=app.listen(0,'127.0.0.1');await once(server,'listening');
try{
 const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/demand-radar',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer synthetic-probe-only'},signal:AbortSignal.timeout(30000),body:JSON.stringify({action:'product-radar-v1',query:'gel para massagem 5 kg',location:'Brasil',sourceUrls:['https://www.bandeiranteatacadista.com.br/material-de-limpeza/higiene-pessoal/gel-para-massagem-corporal-neutro-only-5l-start','https://www.hbfisiostore.com.br/fisioterapia/gel-para-contato-e-cremes']})});
 if(!r.ok)throw Error('Product route HTTP '+r.status);
 const data=await r.json(),{candidates,...publicDemand}=data.publicDemand;
 if(data.commercial.catalogReferences.some(r=>r.title.includes('\uFFFD')))throw Error('Invalid decoded catalog title');
 console.log(JSON.stringify({probe:'protected_http_synthetic_auth_real_public_sources',product:data.product,elapsedMs:data.elapsedMs,http:r.status,publicDemand:{...publicDemand,candidateCount:candidates.length},commercial:data.commercial,quoteCounts:data.voluntaryQuotes.counts,commercialReady:false}));
}finally{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
