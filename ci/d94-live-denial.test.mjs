import test from 'node:test';
import assert from 'node:assert/strict';
import {URL,liveDenial} from './d94-live-denial.mjs';
const env={D94_PROBE:'STAGING-UNAUTH-GET-ONLY',D94_FIREBASE_PROJECT:'blitz-quote-staging'};
const denied={error:{code:403,status:'PERMISSION_DENIED',message:'Missing or insufficient permissions.'}};
const json=(body,status=403)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
test('requires explicit fixed project and rejects mixed credentials before network',async()=>{
  for(const invalid of [{},{...env,D94_FIREBASE_PROJECT:'gen-lang-client-0953585878'},
    {...env,D94_FIREBASE_PROJECT:'other'},{...env,D94_PROBE:'yes'},{...env,GCLOUD_PROJECT:'prod'},
    {...env,VERCEL_ENV:'production'},{...env,D92_CLOUD_OAUTH_TOKEN:'fixture'},{...env,FIRESTORE_EMULATOR_HOST:'localhost'}]){
    let requests=0;await assert.rejects(()=>liveDenial(invalid,{fetcher:async()=>{requests++;return json(denied)}}));
    assert.equal(requests,0);
  }
});
test('one exact unauthenticated read, no credentials or arbitrary URL',async()=>{
  let requests=0;const result=await liveDenial(env,{fetcher:async(url,opts)=>{
    requests++;assert.equal(url,URL);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');
    assert.equal(opts.credentials,'omit');assert.deepEqual(opts.headers,{accept:'application/json'});
    assert.equal(opts.body,undefined);return json(denied);
  }});
  assert.equal(requests,1);assert.equal(result.status,'unauthenticated_read_denied');
  assert.equal(result.documentWrites,0);assert.equal(result.commercialReady,false);assert.equal(result.authVerified,false);
});
test('only precise canonical Firestore denial qualifies, not generic or quota errors',async()=>{
  for(const resp of [json({},403),json(denied,401),json(denied,404),json(denied,429),json(denied,500),
    json({error:{...denied.error,message:'API disabled'}}),json({error:{...denied.error,details:[{reason:'SERVICE_DISABLED'}]}}),
    json({error:{...denied.error,status:'UNAUTHENTICATED'}}),new Response('Forbidden',{status:403})]){
    await assert.rejects(()=>liveDenial(env,{fetcher:async()=>resp}),/not confirmed/);
  }
});
test('unexpected success is rejected without consuming document response',async()=>{
  const resp=json({secret:'fixture-only'},200);
  await assert.rejects(()=>liveDenial(env,{fetcher:async()=>resp}),/not confirmed/);
  assert.equal(resp.bodyUsed,true); // cancelled, not parsed
});
test('oversized or network errors fail closed without revealing upstream data',async()=>{
  for(const fetcher of [async()=>json({large:'x'.repeat(16385)}),async()=>{throw Error('fixture-secret')}])
    await assert.rejects(()=>liveDenial(env,{fetcher}),{message:'D94 live denial not confirmed'});
});
