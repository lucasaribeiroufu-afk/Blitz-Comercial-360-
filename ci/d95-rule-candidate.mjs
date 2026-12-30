// D95 candidate generator. Does not deploy or call cloud. A single fixed synthetic doc,
// one exact UID, strict payload and a fail-closed expiry of at most 15 minutes.
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const PROJECT='demo-blitz-d95';
export const UID='d95-fixture-owner';
export const PATH='d95_probe/synthetic';
export const blocked=['GOOGLE_APPLICATION_CREDENTIALS','BLITZ_FIREBASE_SERVICE_ACCOUNT',
 'FIREBASE_TOKEN','D92_CLOUD_OAUTH_TOKEN','SHERLOCK_QUOTE_BRIDGE_KEY','SHERLOCK_QUOTE_BRIDGE_URL'];
export const denyAll="rules_version = '2';\nservice cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read, write: if false; } } }\n";
export function candidate(uid, expires, now=Date.now()){
 if(typeof uid!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(uid)||
 !Number.isSafeInteger(now)||!Number.isSafeInteger(expires)||expires<=now||expires-now>900000)
   throw Error('D95 candidate rejected');
 return `rules_version = '2';
service cloud.firestore {
 match /databases/{database}/documents {
  match /d95_probe/synthetic {
   function owner() {
    return request.auth != null && request.auth.uid == '${uid}'
     && request.auth.token.firebase.sign_in_provider == 'password'
     && request.time < timestamp.value(${expires});
   }
   function valid() {
    return request.resource.data.keys().hasAll(['marker', 'revision'])
     && request.resource.data.keys().hasOnly(['marker', 'revision'])
     && request.resource.data.marker == 'D95-SYNTHETIC'
     && request.resource.data.revision is int;
   }
   allow get: if owner();
   allow delete: if owner() && resource.data.marker == 'D95-SYNTHETIC'
     && resource.data.revision in [0, 1];
   allow create: if owner() && valid() && request.resource.data.revision == 0;
   allow update: if owner() && valid() && resource.data.marker == 'D95-SYNTHETIC'
     && resource.data.revision == 0 && request.resource.data.revision == 1;
  }
  match /{document=**} { allow read, write: if false; }
 }
}
`;
}
export function assertEmulator(env,{running=false}={}){
 if(env.D95_EMULATOR_ONLY!=='1'||env.GCLOUD_PROJECT!==PROJECT||
  env.VERCEL_ENV==='production'||blocked.some(k=>!!env[k])||
  (env.GOOGLE_CLOUD_PROJECT&&env.GOOGLE_CLOUD_PROJECT!==PROJECT)||
  (running&&(env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||
    env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080')))
    throw Error('D95 refuses non-isolated runtime');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 assertEmulator(process.env);
 writeFileSync('.d95.rules',candidate(UID,Date.now()+900000-1000),{flag:'wx'});
 writeFileSync('.d95.firebase.json',JSON.stringify({firestore:{rules:'.d95.rules'},emulators:{
  auth:{host:'127.0.0.1',port:9099},firestore:{host:'127.0.0.1',port:8080},
  ui:{enabled:false},singleProjectMode:true}}),{flag:'wx'});
 console.log('D95 isolated rule candidate prepared; no deploy');
}
