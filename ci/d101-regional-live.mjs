// One isolated, actual data-backed discovery through the existing authenticated API.
// No sourceUrls supplied by the caller; no SearXNG credentials; no write or outreach.
import express from 'express';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createDemandRadarHandler} from '../api/demand-radar.js';
import {commercialProductRadar,combinedProductRadar} from '../src/server/commercialProductRadar.js';
import {createRegionalPlaceIndex} from '../src/server/regionalPlaceIndex.js';
if(process.env.D101_REGIONAL_PROBE!=='ONE_SHOT_PUBLIC'||process.env.GITHUB_REF!=='refs/heads/d101-product-radar-staging')throw Error('Isolated CI only');
const snapshot=JSON.parse(await readFile(process.argv[2],'utf8'));
const regionalIndex=createRegionalPlaceIndex(snapshot);
const app=express();app.use(express.json());app.post('/api/demand-radar',createDemandRadarHandler({
 env:{BLITZ_D101_RADAR_ENABLED:'1',VERCEL_ENV:'preview',BLITZ_QUOTE_ENVIRONMENT:'staging',VERCEL_GIT_COMMIT_REF:'d101-product-radar-staging'},
 verifyToken:async token=>{if(token!=='synthetic-regional-probe')throw Error('invalid');return {uid:'synthetic-regional'};},
 productSearch:body=>combinedProductRadar(body,{commercialSearch:(b,opts)=>commercialProductRadar(b,{...opts,env:{},regionalIndex})})
}));
const server=app.listen(0,'127.0.0.1');await once(server,'listening');
try{
 const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/demand-radar',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer synthetic-regional-probe'},signal:AbortSignal.timeout(30000),body:JSON.stringify({action:'product-radar-v1',query:'gel para massagem 5 kg',location:'Uberlândia - MG'})});
 if(!r.ok)throw Error('Product route HTTP '+r.status);
 const data=await r.json(),c=data.commercial;
 if(c.discovery.source!=='Overture Maps Places'||c.contactAuthorized!==false||c.purchaseConfirmed!==false)throw Error('Unexpected search contract');
 console.log(JSON.stringify({probe:'autonomous_regional_index_real_snapshot_and_original_sites',http:r.status,product:data.product,location:data.location,
   elapsedMs:data.elapsedMs,indexBuildMs:snapshot.elapsedMs,indexRows:snapshot.rows.length,indexFiles:snapshot.files,discovery:c.discovery,
   directory:c.directoryReferences??[],pages:c.pages,pageChecks:c.pageChecks??[],prospects:c.prospects,catalogReferences:c.catalogReferences,purchaseSignals:c.purchaseSignals,
   publicCandidateCount:data.publicDemand.candidates.length,commercialReady:false,contactAuthorized:false}));
}finally{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
