import test from 'node:test';
import assert from 'node:assert/strict';
import {preflight,validatePreflight} from './d92-staging-preflight.mjs';
const project='blitz-quote-staging';
const env={D92_READ_ONLY:'BLITZ-STAGING-METADATA-ONLY',D92_FIREBASE_PROJECT:project,D92_CLOUD_OAUTH_TOKEN:'fixture-only-not-real'};
const goodBilling={name:'projects/'+project+'/billingInfo',projectId:project,billingEnabled:false};
const goodDb={name:'projects/'+project+'/databases/(default)',type:'FIRESTORE_NATIVE',databaseEdition:'STANDARD',locationId:'southamerica-east1',pointInTimeRecoveryEnablement:'POINT_IN_TIME_RECOVERY_DISABLED'};
const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
const mock=(billing=goodBilling,listing={databases:[goodDb]})=>{
  const calls=[];
  return {calls,fetcher:async(url,opts)=>{
    calls.push({url,method:opts.method,redirect:opts.redirect});
    assert.equal(opts.headers.authorization,'Bearer fixture-only-not-real');
    return json(calls.length===1?billing:listing);
  }};
};
test('requires exact staging project, explicit read-only flag and no mixed cloud credentials',()=>{
  assert.equal(validatePreflight(env).project,project);
  for(const bad of [{},{...env,D92_FIREBASE_PROJECT:'gen-lang-client-0953585878'},{...env,D92_FIREBASE_PROJECT:'blitz-quote-staging-other'},
    {...env,D92_FIREBASE_PROJECT:'../../production'},{...env,D92_READ_ONLY:'yes'},{...env,VERCEL_ENV:'production'},
    {...env,GCLOUD_PROJECT:'prod'},{...env,FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},{...env,BLITZ_FIREBASE_SERVICE_ACCOUNT:'synthetic'},
    {...env,D92_CLOUD_OAUTH_TOKEN:'token\r\nunsafe'}])assert.throws(()=>validatePreflight(bad));
});
test('valid contract only performs two exact metadata GETs; no claims of live auth/rules',async()=>{
  const m=mock(),result=await preflight(env,m);
  assert.deepEqual(m.calls,[{url:'https://cloudbilling.googleapis.com/v1/projects/'+project+'/billingInfo',method:'GET',redirect:'error'},
    {url:'https://firestore.googleapis.com/v1/projects/'+project+'/databases',method:'GET',redirect:'error'}]);
  assert.equal(result.status,'metadata_verified');assert.equal(result.documentWrites,0);
  assert.equal(result.authVerified,false);assert.equal(result.rulesVerified,false);assert.equal(result.commercialReady,false);
  assert.equal(JSON.stringify(result).includes(env.D92_CLOUD_OAUTH_TOKEN),false);
});
test('wrong or paid billing stops before accessing Firestore',async()=>{
  for(const data of [{...goodBilling,billingEnabled:true},{...goodBilling,billingAccountName:'billingAccounts/fixture'},
    {...goodBilling,projectId:'other'},{...goodBilling,name:'projects/other/billingInfo'},{...goodBilling,billingEnabled:'false'},{}]){
    const m=mock(data);await assert.rejects(()=>preflight(env,m),/billing isolation/);assert.equal(m.calls.length,1);
  }
});
test('missing, multiple, wrong or unreachable DB is rejected',async()=>{
  for(const listing of [{databases:[]},{databases:[goodDb,goodDb]},{databases:[goodDb],unreachable:['somewhere']},
    {databases:[{...goodDb,name:'projects/elsewhere/databases/(default)'}]},
    {databases:[{...goodDb,type:'DATASTORE_MODE'}]},{databases:[{...goodDb,databaseEdition:'ENTERPRISE'}]},
    {databases:[{...goodDb,databaseEdition:undefined}]},{databases:[{...goodDb,pointInTimeRecoveryEnablement:undefined}]},
    {databases:[{...goodDb,pointInTimeRecoveryEnablement:'POINT_IN_TIME_RECOVERY_ENABLED'}]}]){
    const m=mock(goodBilling,listing);await assert.rejects(()=>preflight(env,m));assert.equal(m.calls.length,2);
  }
});
test('source errors, non-JSON and oversized responses fail closed without sensitive bodies',async()=>{
  for(const fetcher of [async()=>{throw Error('fixture-secret')},
    async()=>new Response('fixture-secret',{status:403}),async()=>new Response('text',{status:200}),
    async()=>json({large:'x'.repeat(65537)})]){
    await assert.rejects(()=>preflight(env,{fetcher}),{message:'D92 cloud metadata unavailable'});
  }
});
test('invalid scope never invokes fetch',async()=>{
  let calls=0;await assert.rejects(()=>preflight({}, {fetcher:async()=>{calls++;return json({});}}));
  assert.equal(calls,0);
});

test('D94 requires the authorized immutable region and rejects incomplete pagination',async()=>{
  for(const listing of [{databases:[{...goodDb,locationId:'nam5'}]},{databases:[{...goodDb,locationId:undefined}]},{databases:[goodDb],nextPageToken:'more'}]){
    const m=mock(goodBilling,listing);await assert.rejects(()=>preflight(env,m));
  }
  const m=mock();assert.equal((await preflight(env,m)).region,'southamerica-east1');
});
