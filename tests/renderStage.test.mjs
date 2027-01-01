import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createStageServer,renderStageEnabled} from '../render-stage/server.mjs';
import {ProspectTransferError} from '../src/server/regionalProspectTransfer.js';
const now=Date.parse('2027-01-01T12:00:00Z'),token='1'.repeat(64),id='abcdef12-3456-1234-1234-123456789abc';
const env={BLITZ_RENDER_STAGE:'1',RENDER:'true',RENDER_SERVICE_ID:'srv-dbo7ovbm8hqs73fpr3b0',RENDER_GIT_BRANCH:'d101-product-radar-staging',RENDER_GIT_REPO_SLUG:'lucasaribeiroufu-afk/Blitz-Comercial-360-',RENDER_EXTERNAL_URL:'https://blitz360-staging.onrender.com',IS_PULL_REQUEST:'false',BLITZ_RENDER_OPERATOR_SHA256:createHash('sha256').update(token).digest('hex'),BLITZ_RENDER_OPERATOR_EXPIRES:'2027-01-01T12:45:00Z',BLITZ_PROSPECT_TRANSFER_ENABLED:'staging',SHERLOCK_PROSPECT_BRIDGE_KEY:'2'.repeat(64),SHERLOCK_PROSPECT_BRIDGE_URL:'https://sherlock-quote-bridge-staging.onrender.com/prospect-bridge'};
const query='gel para massagem 5 kg',location='Uberlândia - MG';
const report={probe:'autonomous_regional_index_real_snapshot_and_original_sites',commercialReady:false,contactAuthorized:false,product:query,location,discovery:{source:'Overture Maps Places',attribution:'https://docs.overturemaps.org/attribution/',region:location,release:'2026-12-16.0',observedAt:'2026-12-31T11:59:00Z',discovered:1,status:'limited'},directory:[{id,name:'Clínica Teste',website:'https://www.clinica-teste.com.br/',category:'physical_therapy',operatingStatus:'unconfirmed',confidence:.8,status:'directory_only',purchaseConfirmed:false,contactAuthorized:false}],pageChecks:[]};
const artifact=async()=>({report,runId:'1234',commit:'a'.repeat(40)});
async function using(opts,fn){
 const server=createStageServer(opts);server.listen(0,'127.0.0.1');await once(server,'listening');
 const root='http://127.0.0.1:'+server.address().port;
 const post=(body,auth=token,headers={})=>fetch(root+'/api/stage',{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{}),...headers},body:JSON.stringify(body)});
 try{await fn(root,post);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
}
test('exact Render identity, never enables Vercel or other branch/service',()=>{
 assert.equal(renderStageEnabled(env),true);
 for(const overrides of [{RENDER_SERVICE_ID:'other'},{RENDER_GIT_BRANCH:'main'},{RENDER:'false'},{IS_PULL_REQUEST:'true'},{VERCEL_ENV:'preview'},{RENDER_EXTERNAL_URL:'https://wrong.onrender.com'},{BLITZ_RENDER_STAGE:'0'}])assert.equal(renderStageEnabled({...env,...overrides}),false);
});
test('real HTTP denies unknown service, missing/expired owner and production paths',async()=>{
 await using({env:{...env,RENDER_SERVICE_ID:'wrong'}},async(root)=>assert.equal((await fetch(root+'/healthz')).status,503));
 let calls=0;
 await using({env,clock:()=>now,artifact:async()=>{calls++;return artifact()}},async(root,post)=>{
  assert.equal((await fetch(root+'/healthz')).status,200);
  const html=await fetch(root+'/');assert.equal(html.status,200);assert.match(html.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.equal((await fetch(root+'/api/crm')).status,404);
  const b={action:'review-directory',query,location};
  assert.equal((await post(b,'')).status,401);assert.equal((await post(b,'9'.repeat(64))).status,401);
  assert.equal((await post(b,token,{Origin:'https://wrong.example'})).status,403);assert.equal(calls,0);
 });
 await using({env:{...env,BLITZ_RENDER_OPERATOR_EXPIRES:'2027-01-01T11:00:00Z'},clock:()=>now},async(_,post)=>assert.equal((await post({action:'review-directory',query,location})).status,503));
});
test('protected directory and transfer selection share exact report; no arbitrary injection',async()=>{
 let calls=0;
 await using({env,clock:()=>now,artifact,transfer:async(rows,cfg)=>{calls++;assert.equal(rows.length,1);assert.equal(rows[0].place_id,id);assert.equal(rows[0].synthetic,false);assert.equal(cfg.url,env.SHERLOCK_PROSPECT_BRIDGE_URL);return {status:'verified',added:1,alreadyPresent:0,selected:1,purchaseConfirmed:false,contactAuthorized:false,messagesSent:0};}},async(_,post)=>{
  let r=await post({action:'review-directory',query,location});assert.equal(r.status,200);
  const d=await r.json();assert.equal(d.mode,'archived_directory');assert.equal(d.candidates[0].purchaseConfirmed,false);assert.equal(d.candidates[0].id,id);assert.equal(d.transferConfigured,true);
  const b={action:'transfer-selection',query,location,selectedIds:[id]};
  assert.equal((await post({...b,query:'outro'})).status,400);
  assert.equal((await post({...b,selectedIds:[id,id]})).status,400);
  assert.equal((await post({...b,rows:[{}]})).status,400);
  assert.equal(calls,0);
  r=await post(b);assert.equal(r.status,200);assert.equal((await r.json()).added,1);assert.equal(calls,1);
 });
});
test('isolated API distinguishes conflict and unconfirmed, no auto retries',async()=>{
 let calls=0,kind='conflict';
 await using({env,clock:()=>now,artifact,transfer:async()=>{calls++;throw new ProspectTransferError(kind);}},async(_,post)=>{
  const b={action:'transfer-selection',query,location,selectedIds:[id]};
  assert.equal((await post(b)).status,409);kind='unconfirmed';assert.equal((await post(b)).status,503);assert.equal(calls,2);
 });
});
test('bounded public scan is owner-only and budget limits require manual action',async()=>{
 let calls=0;await using({env,clock:()=>now,search:async body=>{calls++;return {product:body.query,location:body.location,publicDemand:{candidates:[]}}}},async(_,post)=>{
 const b={action:'scan-public',query,location};
 for(let i=0;i<20;i++)assert.equal((await post(b)).status,200);
 assert.equal((await post(b)).status,429);assert.equal(calls,20);
 });
});

test('live business route uses owner protection and exact input; no injected URL or false transfer',async()=>{
 let calls=0;
 await using({env,clock:()=>now,businessSearch:async b=>{calls++;return {mode:'live_reviewed_sources',product:b.query,candidates:[],checks:[],contactAuthorized:false,purchaseConfirmed:false}}},async(_,post)=>{
  const b={action:'scan-business',query,location};
  assert.equal((await post(b,'')).status,401);
  assert.equal((await post({...b,sourceUrls:['https://127.0.0.1/']})).status,400);
  assert.equal((await post(b,token,{Origin:'https://invalid.example'})).status,403);
  const r=await post(b);assert.equal(r.status,200);assert.equal((await r.json()).purchaseConfirmed,false);assert.equal(calls,1);
 });
});
test('live business pilot requires fresh exact original evidence and rejects wrong product/region',async()=>{
 const {liveBusinessRadar}=await import('../render-stage/business-radar.mjs');
 let calls=0;const stamp=new Date(now).toISOString();
 const crawlPages=async(opts,settings)=>{
  calls++;assert.equal(opts.maxPages,1);assert.equal(opts.maxDepth,0);assert.ok(settings.deadline>Date.now());
  const url=opts.sources[0];
  if(url.includes('udhdistribuidora'))return {pages:[{url,status:'collected'}],documents:[{url,title:'UDH Distribuidora Hospitalar',body:'Equipamentos de fisioterapia em Uberlândia',fetchedAt:stamp}]};
  if(url.includes('clinicacoluna360'))return {pages:[{url,status:'blocked'}],documents:[{url,title:'Clínica Coluna 360',body:'Fisioterapia Uberlândia',fetchedAt:stamp}]};
  return {pages:[{url,status:'collected'}],documents:[{url:'https://other.example/',title:'Coluna Lab',body:'Fisioterapia Uberlândia',fetchedAt:stamp}]};
 };
 const options={clock:()=>now,crawlPages};
 for(const b of [{query:'gel para massagem 5 L',location},{query:'cimento',location},{query,location:'Brasil'},{query,location:'Paracatu - MG'}])assert.equal((await liveBusinessRadar(b,options)).status,'unsupported_scope');
 assert.equal(calls,0);
 const result=await liveBusinessRadar({query,location},options);
 assert.equal(calls,3);assert.equal(result.status,'partial');assert.equal(result.candidates.length,1);
 assert.equal(result.candidates[0].role,'potential_reseller');assert.equal(result.candidates[0].purchaseConfirmed,false);assert.equal(result.candidates[0].contactAuthorized,false);
 assert.equal(result.checks[1].status,'blocked');assert.equal(result.checks[2].evidence,'not_confirmed');
});
