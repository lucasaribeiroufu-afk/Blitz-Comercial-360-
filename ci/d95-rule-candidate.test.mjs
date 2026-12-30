import test from 'node:test';
import assert from 'node:assert/strict';
import {candidate,denyAll,assertEmulator,UID,PROJECT} from './d95-rule-candidate.mjs';
const now=1800000000000;
test('exact UID, one literal document, strict schema, expiry and default deny',()=>{
 const rule=candidate(UID,now+60000,now);
 for(const s of ["match /d95_probe/synthetic", "request.auth.uid == '"+UID+"'",
 "sign_in_provider == 'password'","timestamp.value("+(now+60000)+")",
 "hasAll(['marker', 'revision'])","hasOnly(['marker', 'revision'])","revision is int",
 "request.resource.data.revision == 0","resource.data.revision == 0",
 "request.resource.data.revision == 1","allow read, write: if false"])
  assert.ok(rule.includes(s),s);
 assert.equal(rule.includes('allow list'),false);
 assert.ok(denyAll.includes('allow read, write: if false'));
});
test('rejects syntax injection and all invalid UID formats',()=>{
 for(const uid of ['',null,'x\' || true','x/y','x\n','a'.repeat(129)])
 assert.throws(()=>candidate(uid,now+1000,now),/rejected/);
});
test('rejects expired, non-integer and overlong windows',()=>{
 for(const expiry of [now-1,now,now+900001,now+0.2,Infinity,'1800000000001'])
 assert.throws(()=>candidate(UID,expiry,now),/rejected/);
});
test('emulator safety refuses real project, remote hosts, production and mixed credentials',()=>{
 const good={D95_EMULATOR_ONLY:'1',GCLOUD_PROJECT:PROJECT,FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'};
 assert.doesNotThrow(()=>assertEmulator(good,{running:true}));
 for(const bad of [{D95_EMULATOR_ONLY:'0'},{GCLOUD_PROJECT:'blitz-quote-staging'},
 {GOOGLE_CLOUD_PROJECT:'production'},{VERCEL_ENV:'production'},{FIRESTORE_EMULATOR_HOST:'example.invalid:8080'},
 {FIREBASE_AUTH_EMULATOR_HOST:''},{GOOGLE_APPLICATION_CREDENTIALS:'fixture'},{D92_CLOUD_OAUTH_TOKEN:'fixture'}])
 assert.throws(()=>assertEmulator({...good,...bad},{running:true}),/isolated/);
});
