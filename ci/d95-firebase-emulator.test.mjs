// Dedicated Firebase emulators: no cloud project, no real account, no outbound bridge.
// Firebase Auth-issued ID tokens and client Firestore SDK actually evaluate candidate rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import {assertEmulator,PROJECT,UID,PATH} from './d95-rule-candidate.mjs';
assertEmulator(process.env,{running:true});
const [{initializeApp:adminInit,deleteApp:adminDelete},{getAuth:adminAuth},clientApp,authSdk,storeSdk]=await Promise.all([
 import('firebase-admin/app'),import('firebase-admin/auth'),import('firebase/app'),import('firebase/auth'),import('firebase/firestore')]);
const {getAuth,connectAuthEmulator,signInWithEmailAndPassword}=authSdk;
const {getFirestore,connectFirestoreEmulator,doc,collection,getDocFromServer,getDocsFromServer,
 setDoc,updateDoc,deleteDoc,runTransaction,terminate}=storeSdk;
const password='D95-local-emulator-only-2026!';
const payload={marker:'D95-SYNTHETIC',revision:0};
const denied=fn=>assert.rejects(fn,e=>e?.code==='permission-denied');
test('D95 isolated authentication, single-document policy and transaction acceptance',{timeout:120000},async t=>{
 const admin=adminInit({projectId:PROJECT},'d95-admin');
 const apps=[];
 t.after(async()=>{for(const {app,db} of apps){await terminate(db);await clientApp.deleteApp(app);}await adminDelete(admin);});
 const create=async(uid,email)=>adminAuth(admin).createUser({uid,email,password});
 await create(UID,'d95-owner@example.invalid');
 await create('d95-fixture-other','d95-other@example.invalid');
 const client=async(name,email)=>{
  const app=clientApp.initializeApp({projectId:PROJECT,apiKey:'demo-d95-key',appId:'1:1:web:d95'},name);
  const auth=getAuth(app);connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
  const db=getFirestore(app);connectFirestoreEmulator(db,'127.0.0.1',8080);
  apps.push({app,db});
  const user=email?(await signInWithEmailAndPassword(auth,email,password)).user:null;
  return {db,user,ref:doc(db,PATH)};
 };
 const owner=await client('owner','d95-owner@example.invalid');
 const other=await client('other','d95-other@example.invalid');
 const anonymous=await client('anonymous');
 await t.test('distinct actual Auth emulator ID tokens, owner UID and password provider',async()=>{
  for(const [c,uid] of [[owner,UID],[other,'d95-fixture-other']]){
   const decoded=await adminAuth(admin).verifyIdToken(await c.user.getIdToken());
   assert.equal(decoded.uid,uid);assert.equal(decoded.firebase.sign_in_provider,'password');
   assert.equal(decoded.aud,PROJECT);
  }
  assert.equal(anonymous.user,null);
 });
 await t.test('anonymous and authenticated non-owner cannot get or create',async()=>{
  for(const c of [anonymous,other]){
   await denied(()=>getDocFromServer(c.ref));
   await denied(()=>setDoc(c.ref,payload));
  }
 });
 await t.test('owner cannot list or access sibling, nested or CRM document',async()=>{
  await denied(()=>getDocsFromServer(collection(owner.db,'d95_probe')));
  for(const p of ['d95_probe/other','d95_probe/synthetic/nested/doc','users/'+UID+'/contacts/synthetic']){
   const ref=doc(owner.db,p);await denied(()=>getDocFromServer(ref));await denied(()=>setDoc(ref,payload));
  }
 });
 await t.test('owner cannot introduce extra fields, wrong type, value or marker',async()=>{
  for(const v of [{...payload,extra:'synthetic'}, {marker:'D95-SYNTHETIC'}, {...payload,revision:'0'},
    {...payload,revision:1},{...payload,marker:'wrong'}])await denied(()=>setDoc(owner.ref,v));
 });
 await t.test('owner creates and reads exactly one synthetic record',async()=>{
  assert.equal((await getDocFromServer(owner.ref)).exists(),false);
  await setDoc(owner.ref,payload);
  assert.deepEqual((await getDocFromServer(owner.ref)).data(),payload);
 });
 await t.test('non-owner/anonymous cannot read, mutate or delete existing document',async()=>{
  for(const c of [other,anonymous]){
   await denied(()=>getDocFromServer(c.ref));await denied(()=>updateDoc(c.ref,{revision:1}));await denied(()=>deleteDoc(c.ref));
  }
  assert.deepEqual((await getDocFromServer(owner.ref)).data(),payload);
 });
 await t.test('owner executes actual Firestore transaction and verifies committed revision',async()=>{
  await runTransaction(owner.db,async tx=>{
   const before=await tx.get(owner.ref);assert.deepEqual(before.data(),payload);
   tx.update(owner.ref,{revision:1});
  },{maxAttempts:1});
  assert.deepEqual((await getDocFromServer(owner.ref)).data(),{...payload,revision:1});
 });
 await t.test('replay, rollback revision and extra fields are denied',async()=>{
  for(const v of [{revision:0},{revision:1},{revision:2},{extra:'synthetic'}])
   await denied(()=>updateDoc(owner.ref,v));
  assert.deepEqual((await getDocFromServer(owner.ref)).data(),{...payload,revision:1});
 });
 await t.test('owner deletes fixture and verifies absence; outsider remains denied',async()=>{
  await deleteDoc(owner.ref);assert.equal((await getDocFromServer(owner.ref)).exists(),false);
  await denied(()=>getDocFromServer(other.ref));
 });
 console.log(JSON.stringify({d95:'emulator_only',syntheticDocumentDeleted:true,cloudWrites:0,commercialReady:false}));
});
