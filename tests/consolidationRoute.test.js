import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {createDemandRadarHandler} from '../api/demand-radar.js';
import {productRadar} from '../src/server/productRadar.js';
import {ProspectTransferError} from '../src/server/regionalProspectTransfer.js';
const env={BLITZ_D101_RADAR_ENABLED:'1',VERCEL_ENV:'preview',BLITZ_QUOTE_ENVIRONMENT:'staging',VERCEL_GIT_COMMIT_REF:'d101-product-radar-staging'};
const now=Date.parse('2026-12-30T23:00:00Z');
const notice={numeroControlePNCP:'12345678901234-1-000001/2026',orgaoEntidade:{razaoSocial:'Entidade sintética'},unidadeOrgao:{municipioNome:'Uberlândia',ufSigla:'MG'},dataAberturaProposta:'2026-12-29T10:00:00Z',dataPublicacaoPncp:'2026-12-28T10:00:00Z',dataEncerramentoProposta:'2027-01-05T10:00:00Z',situacaoCompraId:1,objetoCompra:'Gel para massagens'};
const json=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
test('shared HTTP entrypoint: auth, exact branch, product candidate, invalid input, legacy free-only',async()=>{
 let calls=0,legacy=0;
 const handler=createDemandRadarHandler({env,verifyToken:async token=>{if(token!=='synthetic-test-only')throw Error('invalid');return {uid:'synthetic-fixture'};},productSearch:body=>productRadar(body,{now,transport:async url=>{calls++;return url.includes('/contratacoes/proposta?')?json({data:[notice]}):json([{numeroItem:1,descricao:'gel para massoterapia 5000 g',situacaoCompraItemId:1}]);}}),legacySearch:async(body,deps)=>{legacy++;assert.equal(body.includeMarketplaces,false);assert.equal(deps.freeOnly,true);assert.equal(deps.userId,'synthetic-fixture');return {legacy:true};}});
 const app=express();app.use(express.json());app.all('/api/demand-radar',handler);
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port+'/api/demand-radar';
 const body={action:'product-radar-v1',query:'gel para massagem 5 kg',location:'Brasil'};
 const send=(data,token)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
 try {
  assert.equal((await send(body)).status,401);
  assert.equal((await send(body,'invalid')).status,401);
  assert.equal(calls,0);
  env.VERCEL_GIT_COMMIT_REF='unrelated';assert.equal((await send(body,'synthetic-test-only')).status,403);assert.equal(calls,0);
  env.VERCEL_GIT_COMMIT_REF='d101-product-radar-staging';
  let r=await send(body,'synthetic-test-only');assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
  const data=await r.json();assert.equal(data.publicDemand.candidates.length,1);assert.equal(data.publicDemand.candidates[0].purchaseConfirmed,false);assert.equal(data.voluntaryQuotes.counts,null);assert.equal(calls,2);
  r=await send({...body,query:''},'synthetic-test-only');assert.equal(r.status,400);assert.equal(calls,2);
  r=await send({query:'gel para massagem 5 kg',location:'Brasil',includeMarketplaces:true},'synthetic-test-only');assert.equal(r.status,200);assert.equal((await r.json()).legacy,true);assert.equal(legacy,1);
 }finally{await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));}
});

test('prospect review HTTP route denies non-owner and never falls through to legacy search',async()=>{
 const env={BLITZ_D101_RADAR_ENABLED:'1',VERCEL_ENV:'preview',BLITZ_QUOTE_ENVIRONMENT:'staging',VERCEL_GIT_COMMIT_REF:'d101-product-radar-staging',BLITZ_PROSPECT_OWNER_UID:'owner'};
 let calls=0;
 const handler=createDemandRadarHandler({env,verifyToken:async token=>({uid:token==='owner'?'owner':'other'}),legacySearch:async()=>{throw Error('legacy called')},prospectReview:async(body,uid)=>{calls++;assert.equal(uid,'owner');assert.equal(body.action,'regional-prospect-review-v1');return {status:'verified'}}});
 const app=express();app.use(express.json());app.all('/api/demand-radar',handler);
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const send=token=>fetch('http://127.0.0.1:'+server.address().port+'/api/demand-radar',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action:'regional-prospect-review-v1',query:'gel para massagem 5 kg',location:'Uberlândia - MG',selectedIds:['test']})});
 try{assert.equal((await send('other')).status,403);assert.equal(calls,0);assert.equal((await send('owner')).status,200);assert.equal(calls,1);env.VERCEL_ENV='production';assert.equal((await send('owner')).status,403);assert.equal(calls,1);}
 finally{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
});

test('prospect transfer state distinguishes conflict, rejection and unconfirmed outcome',async()=>{
 const e={...env,BLITZ_PROSPECT_OWNER_UID:'owner'};
 let kind='conflict',calls=0;
 const handler=createDemandRadarHandler({env:e,verifyToken:async()=>({uid:'owner'}),prospectReview:async()=>{calls++;throw new ProspectTransferError(kind)}});
 const app=express();app.use(express.json());app.all('/api/demand-radar',handler);
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const send=()=>fetch('http://127.0.0.1:'+server.address().port+'/api/demand-radar',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer owner'},body:JSON.stringify({action:'regional-prospect-review-v1',query:'gel para massagem 5 kg',location:'Uberlândia - MG',selectedIds:['test']})});
 try {
  let r=await send();assert.equal(r.status,409);assert.match((await r.json()).error,/conflitante/);
  kind='rejected';r=await send();assert.equal(r.status,400);
  kind='unconfirmed';r=await send();assert.equal(r.status,503);assert.match((await r.json()).error,/não confirmada/);
  assert.equal(calls,3);
 }finally{await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));}
});
