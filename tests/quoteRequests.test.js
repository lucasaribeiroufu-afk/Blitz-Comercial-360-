import assert from 'node:assert/strict';
import test from 'node:test';
import { createQuoteHandler } from '../src/server/quoteRequests.js';
import { SearchError } from '../src/server/verifiedSearch.js';

test('public quotes qualify against private offers and write once to the owner’s CRM', async () => {
  const records = new Map();
  const collection = path => ({
    doc: id => ({
      id,
      path: path + '/' + id,
      collection: child => collection(path + '/' + id + '/' + child),
      get: async () => snapshot(path + '/' + id),
    }),
    where: (field, op, value) => ({ limit: (limit) => {
      const docs=[...records.entries()].filter(([key,data])=>key.startsWith(path+'/')&&key.split('/').length===path.split('/').length+1&&field.split('.').reduce((v,k)=>v?.[k],data)===value).slice(0,limit).map(([key,data])=>({id:key.split('/').at(-1),data:()=>data}));
      return {size:docs.length,get:async()=>({docs})};
    } }),
  });
  const snapshot = path => ({ exists: records.has(path), data: () => records.get(path) });
  const db = {
    collection,
    runTransaction: operation => operation({
      get: async ref => ref.path ? snapshot(ref.path) : ref,
      set: (ref, value) => records.set(ref.path, value),
      update: (ref, value) => records.set(ref.path, { ...records.get(ref.path), ...value }),
    }),
  };
  const recipients = [];
  const transferred=[];
  let scope='commercial', productionRuntime=false;
  const handler = createQuoteHandler({
    getQuoteEnvironment:()=>scope,
    getProductionRuntime:()=>productionRuntime,
    getTransferConfig:owner=>{if(owner!=='seller')throw Error('unconfigured');return {test:true};},
    sendTransfer:async (rows,config)=>{transferred.push(rows);return {status:'verified',selected:rows.length,added:rows.length,alreadyPresent:0,contactAuthorized:false,messagesSent:0};},
    notify: async (_db, owner) => { recipients.push(owner); },
    getDb: () => db,
    authenticate: async req => {
      if (!req.owner) throw new SearchError('Login obrigatório.', 401);
      return req.owner;
    },
  });
  const call = async (body, owner) => {
    let status, data;
    await handler({ method: 'POST', body, owner }, {
      setHeader() {},
      status(value) { status = value; return this; },
      json(value) { data = value; },
    });
    return { status, data };
  };
  assert.equal((await call({ action: 'save' })).status, 401);
  const offer = await call({ action: 'save', product: 'Tinta térmica', seller: 'Fornecedor', stock: 10, prefixes: '38' }, 'seller');
  assert.equal(offer.status, 200);
  const { id } = offer.data;
  assert.deepEqual((await call({ action: 'read', id })).data, { product: 'Tinta térmica', seller: 'Fornecedor' });
  assert.equal((await call({ action: 'disable', id }, 'other')).status, 404);
  const config={action:'intent-config',id,aliases:['Revestimento térmico'],exclusions:['Tinta impermeabilizante'],reviewed:true};
  assert.equal((await call(config)).status,401);
  assert.equal((await call(config,'other')).status,404);
  assert.equal((await call({...config,reviewed:false},'seller')).status,422);
  assert.equal((await call({...config,exclusions:['térmica']},'seller')).status,422);
  assert.equal((await call(config,'seller')).status,200);
  assert.equal((await call({action:'list'},'seller')).data.offers[0].intentPlan.terms.length,10);
  assert.equal((await call({action:'list'},'other')).data.offers.length,0);
  assert.deepEqual((await call({action:'read',id})).data,{product:'Tinta térmica',seller:'Fornecedor'});
  const match={action:'intent-match',id,query:'comprar revestimento termico'};
  assert.equal((await call(match)).status,401);
  assert.equal((await call(match,'other')).status,404);
  assert.equal((await call(match,'seller')).data.basis,'operator_approved_alias');
  assert.equal((await call({...match,query:'tinta impermeabilizante'},'seller')).data.status,'excluded');
  assert.equal((await call({...match,query:'tinta automotiva'},'seller')).data.status,'no_match');

  const quote = { action: 'request', id, buyerType:'Pessoa física', purchaseHorizon:'within_7_days', name: 'Comprador teste', city: 'Uberlândia/MG', cep: '38400-100', quantity: 5, channel: 'email', contact: 'buyer@example.test', consent: true };
  assert.equal((await call({ ...quote, consent: false })).status, 422);
  assert.equal((await call({ ...quote, purchaseHorizon: 'high' })).status, 422);
  assert.equal((await call({ ...quote, cep: '01000-100' })).status, 409);
  assert.equal((await call({ ...quote, quantity: 11 })).status, 409);
  scope='staging';
  const beforeIsolation=records.size;
  assert.equal((await call({...quote,quoteOrigin:{version:1,environment:'commercial',method:'server_quote_intake'}})).status,503);
  assert.equal((await call({action:'metrics'},'seller')).status,503);
  assert.equal((await call({action:'buyer-revoke',revocationCode:'0'.repeat(64)})).status,503);
  assert.equal(records.size,beforeIsolation);
  assert.equal(recipients.length,0);
  scope='commercial';
  const first=await call({...quote,quoteOrigin:{version:1,environment:'staging',method:'client'}});
  assert.equal(first.status,200);
  assert.match(first.data.revocationCode,/^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify([...records]).includes(first.data.revocationCode));
  assert.deepEqual((await call({ ...quote, purchaseHorizon: 'researching', quoteIntent: {priority:'low'} })).data,{ok:true});
  const leads = [...records.entries()].filter(([path]) => path.startsWith('users/'));
  assert.equal(leads.length, 1);
  assert.deepEqual(recipients, ['seller']);
  assert.match(leads[0][0], /^users\/seller\/contacts\/quote-/);
  assert.equal(leads[0][1].email, quote.contact);
  assert.deepEqual(leads[0][1].quoteOrigin,{version:1,environment:'commercial',method:'server_quote_intake'});
  assert.equal(leads[0][1].quoteIntent.priority, 'high');
  assert.equal(leads[0][1].quoteIntent.contactPermission.scope, 'this_quote_only');
  assert.equal(leads[0][1].quoteIntent.purchaseConfirmed, false);
  const contactId=leads[0][0].split('/').at(-1);
  assert.equal((await call({action:'metrics'})).status,401);
  assert.equal((await call({action:'metrics'},'other')).data.metrics.scanned,0);
  const metrics=(await call({action:'metrics'},'seller')).data.metrics;
  assert.equal(metrics.recent30d,1);assert.equal(metrics.entityTypes.pf,1);assert.equal(metrics.historicalPriority.high,1);
  assert.ok(!JSON.stringify(metrics).includes(quote.contact));assert.ok(!JSON.stringify(metrics).includes(contactId));
  const batch={action:'evidence-batch',contactIds:[contactId],reviewed:true};
  const fakeId='quote-'+'f'.repeat(64);
  const fakePath='users/seller/contacts/'+fakeId;
  const fake={...leads[0][1],quoteOrigin:{version:1,environment:'staging',method:'server_quote_intake'}};
  records.set(fakePath,fake);
  const isolated=(await call({action:'metrics'},'seller')).data.metrics;
  assert.equal(isolated.scanned,2);
  assert.equal(isolated.originExcluded,1);
  assert.equal(isolated.recent30d,1);
  assert.equal((await call({action:'evidence',contactId:fakeId,reviewed:true},'seller')).status,404);
  assert.equal((await call({...batch,contactIds:[contactId,fakeId]},'seller')).status,404);
  assert.equal((await call({...batch,action:'evidence-transfer',contactIds:[fakeId]},'seller')).status,404);
  assert.equal(transferred.length,0);
  records.set(fakePath,{...fake,quoteOrigin:undefined});
  assert.equal((await call({action:'metrics'},'seller')).data.metrics.originExcluded,1);
  assert.equal((await call({action:'contact-status',contactId:fakeId,channel:'email'},'seller')).data.state,'unverified');
  records.delete(fakePath);
  assert.equal((await call(batch)).status,401);
  assert.equal((await call(batch,'other')).status,404);
  assert.equal((await call({...batch,reviewed:false},'seller')).status,422);
  assert.equal((await call({...batch,contactIds:[contactId,contactId]},'seller')).status,422);
  assert.equal((await call({...batch,contactIds:[contactId,'quote-'+'0'.repeat(64)]},'seller')).status,404);
  const exported=(await call(batch,'seller')).data.receipts;
  assert.equal((await call({...batch,action:'evidence-transfer'})).status,401);
  assert.equal((await call({...batch,action:'evidence-transfer'},'other')).status,404);
  assert.equal((await call({...batch,action:'evidence-transfer',reviewed:false},'seller')).status,422);
  assert.equal(transferred.length,0);
  assert.equal((await call({...batch,action:'evidence-transfer'},'seller')).data.status,'verified');
  assert.deepEqual(transferred,[exported]);
  assert.equal(exported.length,1);assert.equal(exported[0].contactAuthorized,false);
  assert.ok(!JSON.stringify(exported).includes(quote.contact));
  assert.equal((await call({action:'evidence',contactId,reviewed:true})).status,401);
  assert.equal((await call({action:'evidence',contactId,reviewed:true},'other')).status,404);
  assert.equal((await call({action:'evidence',contactId,reviewed:false},'seller')).status,422);
  const {receipt}= (await call({action:'evidence',contactId,reviewed:true},'seller')).data;
  assert.equal(receipt.entityType,'pf');
  assert.equal(receipt.quantity,5);
  assert.equal(receipt.contactAuthorized,false);
  assert.equal(receipt.quoteIntent,undefined);
  assert.equal(receipt.reviewed,true);
  assert.match(receipt.sourceKey,/^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(receipt).includes(quote.contact));
  assert.ok(!JSON.stringify(receipt).includes(quote.name));
  assert.deepEqual((await call({action:'evidence',contactId,reviewed:true},'seller')).data.receipt,receipt);
  assert.equal((await call({...quote,quantity:6,buyerType:'Pessoa jurídica'})).status,200);
  const pj=[...records.entries()].find(([path,record])=>path.startsWith('users/')&&record.quoteEvidence?.quantity===6);
  assert.equal(pj[1].quoteEvidence.entityType,'pj');
  const statusRequest={action:'contact-status',contactId,channel:'email'};
  assert.equal((await call(statusRequest)).status,401);
  assert.equal((await call(statusRequest,'other')).status,404);
  assert.equal((await call(statusRequest,'seller')).data.state,'review_eligible');
  assert.equal((await call({...statusRequest,channel:'whatsapp'},'seller')).data.state,'channel_mismatch');
  const revoke={action:'contact-revoke',contactId,confirmed:true};
  assert.equal((await call({...revoke,confirmed:false},'seller')).status,422);
  assert.equal((await call(revoke,'other')).status,404);
  assert.equal((await call(revoke,'seller')).data.suppressionRecorded,true);
  assert.equal((await call(revoke,'seller')).data.state,'revoked');
  assert.equal((await call(statusRequest,'seller')).data.state,'revoked');
  assert.equal((await call({...statusRequest,contactId:pj[0].split('/').at(-1)},'seller')).data.state,'suppressed');
  assert.equal((await call({...quote,quantity:7})).status,200);
  const blocked=[...records.entries()].find(([path,record])=>path.startsWith('users/')&&record.quoteEvidence?.quantity===7);
  assert.ok(blocked[1].quoteReturnRevokedAt);
  assert.equal((await call({action:'evidence',contactId,reviewed:true},'seller')).data.receipt.contactAuthorized,false);
  assert.deepEqual((await call({action:'evidence',contactId,reviewed:true},'seller')).data.receipt,receipt);

  const newBuyer={...quote,contact:'other@example.test',quantity:8};
  const request=await call(newBuyer);
  const buyerRecord=[...records.entries()].find(([path,record])=>path.startsWith('users/')&&record.email===newBuyer.contact);
  const buyerId=buyerRecord[0].split('/').at(-1);
  assert.equal((await call({action:'buyer-revoke',revocationCode:'bad'})).status,422);
  const unknown=await call({action:'buyer-revoke',revocationCode:'0'.repeat(64)});
  scope='unknown';productionRuntime=true;
  assert.equal((await call({action:'metrics'},'seller')).status,503);
  const revoked=await call({action:'buyer-revoke',revocationCode:request.data.revocationCode});
  scope='commercial';productionRuntime=false;
  assert.deepEqual(revoked,unknown);
  assert.deepEqual(await call({action:'buyer-revoke',revocationCode:request.data.revocationCode}),revoked);
  assert.equal((await call({action:'contact-status',contactId:buyerId,channel:'email'},'seller')).data.state,'revoked');
  assert.equal((await call({...newBuyer,quantity:9})).status,200);
  const blockedBuyer=[...records.entries()].find(([path,record])=>path.startsWith('users/')&&record.quoteEvidence?.quantity===9);
  assert.ok(blockedBuyer[1].quoteReturnRevokedAt);
  assert.equal((await call({action:'evidence',contactId:buyerId,reviewed:true},'seller')).data.receipt.contactAuthorized,false);
  assert.equal((await call({ action: 'disable', id }, 'seller')).status, 200);
  assert.equal((await call(quote)).status, 404);
  assert.equal((await call({action:'intent-match',id,query:'tinta térmica'},'seller')).data.status,'unavailable');
});


test('Google Ads isolated webhook rejects production and never touches storage',async()=>{
  let config={};
  const handler=createQuoteHandler({getDb:()=>{throw new Error('must not access DB')},getGoogleTestConfig:()=>config});
  async function call(body){let status,data;await handler({method:'POST',query:{mode:'google-lead-test'},body},{setHeader(){},status(c){status=c;return this},json(d){data=d;}});return {status,data};}
  const payload={google_key:'synthetic-secret-12345',form_id:123,campaign_id:456,is_test:true,lead_id:'test-only',user_column_data:[{column_id:'EMAIL',string_value:'synthetic@example.test'}]};
  assert.equal((await call(payload)).status,503);
  config={expectedKey:payload.google_key,formId:'123',campaignId:'456'};
  const result=await call(payload);
  assert.equal(result.status,200);
  assert.deepEqual(result.data,{status:'test_only',recognizedFieldCount:1,contactFieldPresent:true,persisted:false,contactAuthorized:false,externalExecution:false});
  assert.equal((await call({...payload,is_test:false})).status,422);
  assert.equal((await call({...payload,google_key:'bad'})).status,422);
  assert.equal((await call({...payload,form_id:999})).status,422);
});



test('D90 authenticated metrics route uses bearer verification and isolates owner in memory',async()=>{
  const {requireUser}=await import('../src/server/serverAuth.js');
  const verified=[];
  const owners=[];
  const verifier=async token=>{
    if(token!=='test-owner-token')throw Error('invalid token');
    verified.push(token);
    return {uid:'synthetic-owner'};
  };
  const query={where(field,op,value){
    assert.deepEqual([field,op,value],['quoteEvidence.source','==','first_party_quote']);
    return {limit(n){assert.equal(n,501);return {get:async()=>({docs:[]})};}};
  }};
  const db={collection(name){
    assert.equal(name,'users');
    return {doc(owner){
      owners.push(owner);
      return {collection(child){assert.equal(child,'contacts');return query;}};
    }};
  }};
  let scope='commercial';
  const handler=createQuoteHandler({getQuoteEnvironment:()=>scope,getDb:()=>db,
    authenticate:req=>requireUser(req,verifier),notify:()=>{throw Error('must not notify');}});
  async function call(token){
    let status,data;
    await handler({method:'POST',body:{action:'metrics',owner:'foreign',environment:'production'},headers:token?{authorization:'Bearer '+token}:{}},
      {setHeader(){},status(code){status=code;return this},json(body){data=body}});
    return {status,data};
  }
  assert.equal((await call()).status,401);
  assert.equal((await call('invalid-token')).status,401);
  assert.deepEqual(owners,[]);
  assert.equal((await call('test-owner-token')).data.metrics.scanned,0);
  assert.deepEqual(owners,['synthetic-owner']);
  scope='unknown';
  assert.equal((await call('test-owner-token')).status,503);
  assert.deepEqual(owners,['synthetic-owner']);
  assert.equal(verified.length,2);
});
