// D91: deliberately separate from npm test; Firebase CLI emulators:exec only.
// No real project, secrets, outbound messages, or bridge calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';

const PROJECT='demo-blitz-d91';
const AUTH='127.0.0.1:9099';
const STORE='127.0.0.1:8080';
const forbidden=['BLITZ_FIREBASE_SERVICE_ACCOUNT','GOOGLE_APPLICATION_CREDENTIALS',
  'FIREBASE_TOKEN','SHERLOCK_QUOTE_BRIDGE_KEY','SHERLOCK_QUOTE_BRIDGE_URL','BLITZ_ALLOWED_UIDS'];
if(process.env.D91_EMULATOR_ONLY!=='1'||process.env.GCLOUD_PROJECT!==PROJECT||
   process.env.FIREBASE_AUTH_EMULATOR_HOST!==AUTH||process.env.FIRESTORE_EMULATOR_HOST!==STORE||
   (process.env.GOOGLE_CLOUD_PROJECT&&process.env.GOOGLE_CLOUD_PROJECT!==PROJECT)||
   forbidden.some(key=>!!process.env[key]))throw new Error('D91 refuses non-isolated runtime');

const [{initializeApp,deleteApp},{getFirestore},{getAuth},{default:express},
  {createQuoteHandler},{protectedHandler},{mutateCrm},{quoteEnvironment,isProductionRuntime}]=await Promise.all([
  import('firebase-admin/app'),import('firebase-admin/firestore'),import('firebase-admin/auth'),import('express'),
  import('../src/server/quoteRequests.js'),import('../src/server/serverAuth.js'),import('../src/server/crm.js'),
  import('../src/server/quoteOrigin.js')
]);

const bounded=async(url,init={})=>{
  const response=await fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(45000)});
  return {status:response.status,data:await response.json()};
};
const jsonHeaders=token=>({'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})});
async function signup(email){
  const r=await bounded('http://'+AUTH+'/identitytoolkit.googleapis.com/v1/accounts:signUp?key=d91-demo-key',
    {method:'POST',headers:jsonHeaders(),body:JSON.stringify({email,password:'D91-emulator-only-2026!',returnSecureToken:true})});
  assert.equal(r.status,200,'Auth emulator could not create isolated fixture account');
  assert.ok(typeof r.data.idToken==='string'&&typeof r.data.localId==='string','emulator did not issue a token');
  return {uid:r.data.localId,token:r.data.idToken};
}
async function rules(method,path,token,body){
  assert.match(path,/^[A-Za-z0-9_/-]+$/);
  return bounded('http://'+STORE+'/v1/projects/'+PROJECT+'/databases/(default)/documents/'+path,
    {method,headers:jsonHeaders(token),...(body?{body:JSON.stringify(body)}:{})});
}

test('D91 actual loopback Auth + Firestore + HTTP server acceptance', {timeout:180000}, async t=>{
  // Actual requireUser looks up this named app; no production Firebase app initialized.
  const admin=initializeApp({projectId:PROJECT},'blitz-server');
  const db=getFirestore(admin);
  t.after(async()=>{await db.terminate();await deleteApp(admin);});
  const owner=await signup('d91-owner@example.invalid');
  const other=await signup('d91-other@example.invalid');
  assert.notEqual(owner.uid,other.uid);
  // Verify actual emulator-issued tokens through the same SDK used by requireUser.
  assert.equal((await getAuth(admin).verifyIdToken(owner.token)).uid,owner.uid);
  let runtime={VERCEL_ENV:'production',BLITZ_QUOTE_ENVIRONMENT:'production'};
  let dbOpens=0,notifyCalls=0,transferCalls=0;
  const app=express();
  app.use(express.json({limit:'64kb'}));
  app.all('/api/quote-requests',createQuoteHandler({
    getDb:()=>{dbOpens++;return db;},
    getQuoteEnvironment:()=>quoteEnvironment(runtime),
    getProductionRuntime:()=>isProductionRuntime(runtime),
    // Owner-alert stub: no notification transport or external connectivity.
    notify:async()=>{notifyCalls++;},
    getTransferConfig:()=>{throw Error('D91 prohibits outbound bridge');},
    sendTransfer:async()=>{transferCalls++;throw Error('D91 prohibits outbound bridge');}
  }));
  // Same auth and mutation implementation as /api/crm, but explicitly isolated DB.
  app.all('/api/crm',protectedHandler((body,ctx)=>mutateCrm(body,{...ctx,db})));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));});
  const base='http://127.0.0.1:'+server.address().port;
  const call=(body,token,route='quote-requests')=>bounded(base+'/api/'+route,
    {method:'POST',headers:jsonHeaders(token),body:JSON.stringify(body)});
  const contacts=db.collection('users').doc(owner.uid).collection('contacts');
  const otherContacts=db.collection('users').doc(other.uid).collection('contacts');
  let offerId,quoteId,pjId,revocationCode,stagingId,legacyId,crmId;
  const initial={action:'request',buyerType:'Pessoa física',purchaseHorizon:'within_7_days',
    name:'D91 SYNTHETIC BUYER',city:'D91 TEST CITY',cep:'38400-100',quantity:1,channel:'email',
    contact:'d91-buyer@example.invalid',consent:true};
  const listQuotes=async()=> (await contacts.where('quoteEvidence.source','==','first_party_quote').get()).docs;
  const metrics=token=>call({action:'metrics',owner:other.uid},token);

  await t.test('emulator Bearer authentication, owner scope and private offer',async()=>{
    assert.equal((await metrics()).status,401);
    assert.equal((await metrics('not-a-valid-token')).status,401);
    assert.equal(dbOpens,0);
    process.env.BLITZ_ALLOWED_UIDS=owner.uid;
    try{
      assert.equal((await metrics(other.token)).status,403);
      assert.equal(dbOpens,0);
    }finally{delete process.env.BLITZ_ALLOWED_UIDS;}
    const offer=await call({action:'save',product:'D91 SYNTHETIC PRODUCT',seller:'D91 TEST',stock:20,prefixes:'38'},owner.token);
    assert.equal(offer.status,200);
    offerId=offer.data.id;
    assert.match(offerId,/^[a-f0-9-]{36}$/);
    assert.equal((await call({action:'list'},owner.token)).data.offers.length,1);
    assert.equal((await call({action:'list',owner:owner.uid},other.token)).data.offers.length,0);
    assert.equal((await call({action:'disable',id:offerId},other.token)).status,404);
    assert.equal((await call({action:'read',id:offerId})).status,200);
    assert.equal((await metrics(owner.token)).data.metrics.scanned,0);
    assert.equal((await metrics(other.token)).data.metrics.scanned,0);
  });

  await t.test('actual Firestore transaction: consent, concurrent replay, origin and PF/PJ',async()=>{
    const request={...initial,id:offerId,quoteOrigin:{version:1,environment:'staging',method:'client'}};
    assert.equal((await call({...request,consent:false})).status,422);
    const duplicate=await Promise.all([call(request),call(request)]);
    assert.deepEqual(duplicate.map(r=>r.status),[200,200]);
    const codes=duplicate.filter(r=>typeof r.data.revocationCode==='string');
    assert.equal(codes.length,1,'only first commit may issue a revocation code');
    revocationCode=codes[0].data.revocationCode;
    assert.equal(revocationCode.length,64);
    const pf=await listQuotes();
    assert.equal(pf.length,1);
    quoteId=pf[0].id;
    const record=pf[0].data();
    assert.deepEqual(record.quoteOrigin,{version:1,environment:'commercial',method:'server_quote_intake'});
    assert.equal(record.quoteEvidence.entityType,'pf');
    assert.equal(record.quoteEvidence.entityTypeBasis,'self_declared');
    assert.equal(record.quoteIntent.purchaseConfirmed,false);
    assert.equal(JSON.stringify(record).includes(revocationCode),false);
    const pj=await call({...request,buyerType:'Pessoa jurídica',quantity:2});
    assert.equal(pj.status,200);
    const rows=await listQuotes();
    assert.equal(rows.length,2);
    pjId=rows.find(d=>d.data().quoteEvidence.entityType==='pj')?.id;
    assert.ok(pjId);
    assert.equal((await otherContacts.get()).size,0);
    assert.equal((await db.collection('_blitzQuoteLimits').doc(offerId).get()).data().count,2);
    assert.equal(notifyCalls,2);
  });

  await t.test('real Firestore Security Rules: owner read, other/anonymous denied; writes denied',async()=>{
    const path='users/'+owner.uid+'/contacts/'+quoteId;
    const own=await rules('GET',path,owner.token);
    assert.equal(own.status,200);
    assert.equal((await rules('GET',path,other.token)).status,403);
    assert.equal((await rules('GET',path)).status,403);
    assert.equal((await rules('GET','users/'+owner.uid+'/contacts',other.token)).status,403);
    assert.equal((await rules('GET','users/'+owner.uid+'/contacts',owner.token)).status,200);
    const forged={fields:{name:{stringValue:'D91 ATTEMPT'},quoteOrigin:{mapValue:{fields:{environment:{stringValue:'commercial'}}}}}};
    assert.equal((await rules('PATCH',path,owner.token,forged)).status,403);
    assert.equal((await rules('PATCH','users/'+owner.uid+'/contacts/quote-'+'9'.repeat(64),owner.token,forged)).status,403);
    assert.equal((await rules('DELETE',path,owner.token)).status,403);
    assert.equal((await rules('GET','_blitzQuoteOffers/'+offerId,owner.token)).status,403);
    assert.equal((await rules('GET','_blitzQuoteRevocationTokens',owner.token)).status,403);
    assert.equal((await contacts.doc(quoteId).get()).data().name,initial.name);
  });

  await t.test('authenticated CRM cannot forge quote fields or overwrite quote record',async()=>{
    const body={action:'saveContacts',contacts:[{name:'D91 CRM SYNTHETIC',quoteOrigin:{version:1,environment:'commercial',method:'server_quote_intake'},
      quoteEvidence:{source:'first_party_quote'},quoteIntent:{priority:'high'}}]};
    assert.equal((await call(body,undefined,'crm')).status,401);
    const saved=await call(body,owner.token,'crm');
    assert.equal(saved.status,200);
    crmId=saved.data.ids[0];
    const record=(await contacts.doc(crmId).get()).data();
    for(const field of ['quoteOrigin','quoteEvidence','quoteIntent'])assert.equal(field in record,false);
    assert.equal((await call({action:'updateContact',id:quoteId,data:{name:'D91 ALTERED'}},owner.token,'crm')).status,409);
    assert.equal((await contacts.doc(quoteId).get()).data().name,initial.name);
  });

  await t.test('commercial metrics exclude staging and legacy and never expose contact fields',async()=>{
    const prototype=(await contacts.doc(quoteId).get()).data();
    const {quoteOrigin,...legacy}=prototype;
    stagingId='quote-'+'a'.repeat(64);legacyId='quote-'+'b'.repeat(64);
    await contacts.doc(stagingId).set({...legacy,quoteOrigin:{version:1,environment:'staging',method:'server_quote_intake'},
      quoteEvidence:{...legacy.quoteEvidence,sourceKey:'a'.repeat(64)}});
    await contacts.doc(legacyId).set({...legacy,quoteEvidence:{...legacy.quoteEvidence,sourceKey:'b'.repeat(64)}});
    const r=await metrics(owner.token);
    assert.equal(r.status,200);
    assert.equal(r.data.metrics.scanned,4);
    assert.equal(r.data.metrics.originExcluded,2);
    assert.equal(r.data.metrics.recent30d,2);
    assert.equal(r.data.metrics.entityTypes.pf,1);
    assert.equal(r.data.metrics.entityTypes.pj,1);
    assert.equal(r.data.metrics.contactAuthorized,false);
    assert.equal((await metrics(other.token)).data.metrics.scanned,0);
    const safe=JSON.stringify(r.data);
    for(const privateField of [initial.contact,initial.name,quoteId,owner.uid,'D91 SYNTHETIC PRODUCT'])
      assert.equal(safe.includes(privateField),false);
    assert.equal((await call({action:'contact-status',contactId:legacyId,channel:'email'},owner.token)).data.state,'unverified');
  });

  await t.test('review/export gate, exact v1 projection and no outbound bridge',async()=>{
    const rejected=await call({action:'evidence-batch',reviewed:true,contactIds:[quoteId,stagingId]},owner.token);
    assert.equal(rejected.status,404);
    assert.equal((await call({action:'evidence',reviewed:true,contactId:legacyId},owner.token)).status,404);
    assert.equal((await call({action:'evidence',reviewed:true,contactId:quoteId},other.token)).status,404);
    assert.equal((await call({action:'evidence-batch',reviewed:false,contactIds:[quoteId]},owner.token)).status,422);
    const ok=await call({action:'evidence-batch',reviewed:true,contactIds:[quoteId,pjId]},owner.token);
    assert.equal(ok.status,200);
    assert.equal(ok.data.receipts.length,2);
    const receiptKeys=['category','contactAuthorized','entityType','entityTypeBasis','product','quantity','requestedAt','reviewed','source','sourceKey','version'];
    for(const receipt of ok.data.receipts){
      assert.deepEqual(Object.keys(receipt).sort(),receiptKeys);
      assert.equal(receipt.contactAuthorized,false);
      assert.equal(receipt.reviewed,true);
    }
    assert.equal(JSON.stringify(ok.data).includes(initial.contact),false);
    assert.equal((await call({action:'evidence-transfer',reviewed:true,contactIds:[stagingId]},owner.token)).status,404);
    assert.equal((await call({action:'evidence-transfer',reviewed:true,contactIds:[quoteId]},owner.token)).status,503);
    assert.equal(transferCalls,0);
  });

  await t.test('preview and unknown scope cannot access shared DB or issue orders',async()=>{
    for(const env of [{VERCEL_ENV:'preview',BLITZ_QUOTE_ENVIRONMENT:'production'},{}]){
      runtime=env;
      const before=dbOpens;
      assert.equal((await metrics(owner.token)).status,503);
      assert.equal((await call({...initial,id:offerId,quantity:3,environment:'production'})).status,503);
      assert.equal((await call({action:'buyer-revoke',revocationCode})).status,503);
      assert.equal((await call({action:'contact-revoke',contactId:quoteId,confirmed:true},owner.token)).status,503);
      assert.equal(dbOpens,before);
    }
    assert.equal((await listQuotes()).length,4);
    assert.equal(notifyCalls,2);
  });

  await t.test('production-simulated misconfiguration preserves protective revocation and replay',async()=>{
    runtime={VERCEL_ENV:'production'};
    assert.equal((await metrics(owner.token)).status,503);
    const generic=await call({action:'buyer-revoke',revocationCode:'0'.repeat(64)});
    const first=await call({action:'buyer-revoke',revocationCode});
    assert.equal(first.status,200);
    assert.deepEqual(first.data,generic.data);
    assert.deepEqual((await call({action:'buyer-revoke',revocationCode})).data,first.data);
    assert.ok((await contacts.doc(quoteId).get()).data().quoteReturnRevokedAt);
    assert.equal((await call({action:'contact-revoke',contactId:pjId,confirmed:true},other.token)).status,404);
    assert.equal((await call({action:'contact-revoke',contactId:pjId,confirmed:true},owner.token)).data.state,'revoked');
    runtime={VERCEL_ENV:'production',BLITZ_QUOTE_ENVIRONMENT:'production'};
    assert.equal((await call({action:'contact-status',contactId:quoteId,channel:'email'},owner.token)).data.state,'revoked');
    assert.equal((await call({...initial,id:offerId,quantity:3})).status,200);
    const blocked=(await listQuotes()).find(d=>d.data().quoteEvidence.quantity===3);
    assert.ok(blocked?.data().quoteReturnRevokedAt);
    assert.equal((await call({action:'contact-status',contactId:blocked.id,channel:'email'},owner.token)).data.contactAuthorized,false);
    const after=await listQuotes();
    assert.equal(after.length,5);
    const aggregate=(await metrics(owner.token)).data.metrics;
    assert.equal(aggregate.scanned,5);
    assert.equal(aggregate.originExcluded,2);
    assert.equal(aggregate.recent30d,3);
    assert.equal(aggregate.revocationRecorded,3);
    assert.equal((await otherContacts.get()).size,0);
    assert.equal(transferCalls,0);
    assert.equal(notifyCalls,3);
    console.log(JSON.stringify({d91:'verified',auth:'emulator_real_sdk',firestore:'emulator_real_transactions_and_rules',
      quoteRows:5,commercialSimulation:3,quarantined:2,ownerRevocations:3,externalMessages:0,externalTransfers:0}));
  });
});
