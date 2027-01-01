import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,createHash} from 'node:crypto';
import {projectRegionalReport,prospectTransferConfig,signedProspectEnvelope,verifyProspectAcknowledgement,transferReviewedProspects,ProspectTransferError} from '../src/server/regionalProspectTransfer.js';
const secret='1'.repeat(64),now=Date.parse('2026-12-31T12:00:00Z'),id='abcdef12-3456-1234-1234-123456789abc';
const runId='1234',commit='a'.repeat(40);
const report=()=>({probe:'autonomous_regional_index_real_snapshot_and_original_sites',commercialReady:false,contactAuthorized:false,product:'gel para massagem 5 kg',location:'Uberlândia - MG',discovery:{source:'Overture Maps Places',attribution:'https://docs.overturemaps.org/attribution/',region:'Uberlândia - MG',release:'2026-12-16.0',observedAt:'2026-12-31T11:59:00Z',discovered:1,status:'limited'},directory:[{id,name:'Clínica Teste',website:'https://www.clinica-teste.com.br/',category:'physical_therapy',operatingStatus:'unconfirmed',confidence:.8,status:'directory_only',purchaseConfirmed:false,contactAuthorized:false}],pageChecks:[]});
const project=()=>projectRegionalReport(report(),[id],{runId,commit,now});
const ack=(req,change={})=>{
 const payload=Buffer.from(JSON.stringify({version:1,batchDigest:createHash('sha256').update(req.payload).digest('hex'),selected:1,added:1,already_present:0,approved:0,messages_sent:0,...change})).toString('base64url');
 return {payload,signature:createHmac('sha256',Buffer.from(secret,'hex')).update('blitz-sherlock-regional-prospect-v1:ack:'+payload).digest('hex')};
};
test('review projection matches Python identity and rejects unreviewed or contact candidate',()=>{
 const rows=project();assert.equal(rows.length,1);assert.equal(rows[0].website,'https://clinica-teste.com.br/');assert.equal(rows[0].synthetic,false);
 assert.throws(()=>projectRegionalReport(report(),[],{runId,commit,now}));
 const r=report();r.directory[0].contactAuthorized=true;assert.throws(()=>projectRegionalReport(r,[id],{runId,commit,now}));
 assert.throws(()=>projectRegionalReport(report(),[id],{runId,commit,now:now+31*86400000}));
});
test('staging configuration and signed acknowledgement fail closed',()=>{
 const env={BLITZ_PROSPECT_TRANSFER_ENABLED:'staging',SHERLOCK_PROSPECT_BRIDGE_KEY:secret,SHERLOCK_PROSPECT_BRIDGE_URL:'https://sherlock-quote-bridge-staging.onrender.com/prospect-bridge'};
 const cfg=prospectTransferConfig(env);
 assert.throws(()=>prospectTransferConfig({...env,SHERLOCK_QUOTE_BRIDGE_KEY:secret}));
 assert.throws(()=>prospectTransferConfig({...env,SHERLOCK_PROSPECT_BRIDGE_URL:'https://elsewhere.test/prospect-bridge'}));
 const req=signedProspectEnvelope(project(),secret,now);
 assert.equal(verifyProspectAcknowledgement(ack(req),req,secret,1).added,1);
 assert.throws(()=>verifyProspectAcknowledgement(ack(req,{approved:1}),req,secret,1));
 assert.throws(()=>verifyProspectAcknowledgement(ack(req,{batchDigest:'0'.repeat(64)}),req,secret,1));
 assert.equal(cfg.secret,secret);
});
test('transport accepts only signed ACK for its own request',async()=>{
 const cfg=prospectTransferConfig({BLITZ_PROSPECT_TRANSFER_ENABLED:'staging',SHERLOCK_PROSPECT_BRIDGE_KEY:secret,SHERLOCK_PROSPECT_BRIDGE_URL:'https://sherlock-quote-bridge-staging.onrender.com/prospect-bridge'});
 const r=await transferReviewedProspects(project(),cfg,{now,fetcher:async(url,opt)=>{assert.equal(url,cfg.url);assert.equal(opt.redirect,'error');return new Response(JSON.stringify(ack(JSON.parse(opt.body))))}});
 assert.equal(r.status,'verified');assert.equal(r.contactAuthorized,false);
 await assert.rejects(()=>transferReviewedProspects(project(),cfg,{now,fetcher:async()=>new Response('{}')}));
});
test('Python protocol acknowledgement and Blitz request vector agree',async()=>{
 const {readFile}=await import('node:fs/promises');
 const vector=JSON.parse(await readFile(new URL('../ci/regional-prospect-ack-vector.json',import.meta.url),'utf8'));
 assert.deepEqual(signedProspectEnvelope(project(),secret,now),vector.request);
 assert.equal(verifyProspectAcknowledgement(vector.ack,vector.request,secret,1).status,'verified');
});
test('owner submission reads only trusted server artifact, rejects injected records and mismatched product',async()=>{
 const {submitRegionalReview}=await import('../src/server/regionalProspectTransfer.js');
 const env={BLITZ_PROSPECT_OWNER_UID:'owner',BLITZ_PROSPECT_TRANSFER_ENABLED:'staging',SHERLOCK_PROSPECT_BRIDGE_KEY:secret,SHERLOCK_PROSPECT_BRIDGE_URL:'https://sherlock-quote-bridge-staging.onrender.com/prospect-bridge'};
 const body={action:'regional-prospect-review-v1',location:'Uberlândia - MG',query:'gel para massagem 5 kg',selectedIds:[id]};
 let calls=0;const opts={artifact:async()=>{calls++;const r=report();r.discovery.observedAt=new Date().toISOString();r.discovery.release=new Date().toISOString().slice(0,10)+'.0';return {report:r,runId,commit}},transfer:async rows=>({selected:rows.length})};
 await assert.rejects(()=>submitRegionalReview(body,'other',env,opts));
 await assert.rejects(()=>submitRegionalReview({...body,rows:[]},'owner',env,opts));
 assert.equal(calls,0);
 await assert.rejects(()=>submitRegionalReview({...body,query:'produto diferente'},'owner',env,opts));
 assert.deepEqual(await submitRegionalReview(body,'owner',env,opts),{selected:1});
});

test('ambiguous network and invalid acknowledgement never report failure as no-write',async()=>{
 const cfg=prospectTransferConfig({BLITZ_PROSPECT_TRANSFER_ENABLED:'staging',SHERLOCK_PROSPECT_BRIDGE_KEY:secret,SHERLOCK_PROSPECT_BRIDGE_URL:'https://sherlock-quote-bridge-staging.onrender.com/prospect-bridge'});
 let calls=0;
 for(const fetcher of [async()=>{calls++;throw Error('timeout')},async()=>{calls++;return new Response('{}',{status:503})},async()=>{calls++;return new Response('{}')}]) {
  await assert.rejects(()=>transferReviewedProspects(project(),cfg,{now,fetcher}),e=>e instanceof ProspectTransferError&&e.kind==='unconfirmed');
 }
 assert.equal(calls,3); // exactly one external attempt per explicit action
 await assert.rejects(()=>transferReviewedProspects(project(),cfg,{now,fetcher:async()=>new Response('{}',{status:409})}),e=>e.kind==='conflict');
 await assert.rejects(()=>transferReviewedProspects(project(),cfg,{now,fetcher:async()=>new Response('{}',{status:400})}),e=>e.kind==='rejected');
 const long=await transferReviewedProspects(project(),cfg,{now,timeoutMs:90000,fetcher:async(_,o)=>new Response(JSON.stringify(ack(JSON.parse(o.body))))});
 assert.equal(long.status,'verified');
 await assert.rejects(()=>transferReviewedProspects(project(),cfg,{now,timeoutMs:90001,fetcher:async()=>{throw Error('Must not send')}}),/Invalid transfer timeout/);
});
