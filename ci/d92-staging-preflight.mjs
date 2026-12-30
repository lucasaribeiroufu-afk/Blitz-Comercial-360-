// D92: metadata-only, explicit dedicated Firebase project. Never a production route.
import {pathToFileURL} from 'node:url';
const PROJECT='blitz-quote-staging';
const REGION='southamerica-east1';
const PROD='gen-lang-client-0953585878';
const blocked=['BLITZ_FIREBASE_SERVICE_ACCOUNT','GOOGLE_APPLICATION_CREDENTIALS','FIRESTORE_EMULATOR_HOST',
  'FIREBASE_AUTH_EMULATOR_HOST','SHERLOCK_QUOTE_BRIDGE_KEY','SHERLOCK_QUOTE_BRIDGE_URL','FIREBASE_TOKEN'];

export function validatePreflight(env){
  if(env.D92_READ_ONLY!=='BLITZ-STAGING-METADATA-ONLY'||env.D92_FIREBASE_PROJECT!==PROJECT||
     PROJECT===PROD||env.VERCEL_ENV==='production'||blocked.some(k=>!!env[k])||
     [env.GCLOUD_PROJECT,env.GOOGLE_CLOUD_PROJECT].some(p=>p&&p!==PROJECT)||
     typeof env.D92_CLOUD_OAUTH_TOKEN!=='string'||!env.D92_CLOUD_OAUTH_TOKEN||
     /\s|[\x00-\x1f\x7f]/.test(env.D92_CLOUD_OAUTH_TOKEN))
    throw Error('D92 staging preflight configuration rejected');
  return {project:PROJECT,token:env.D92_CLOUD_OAUTH_TOKEN};
}

async function getJson(fetcher,url,token){
  let r;
  try{
    r=await fetcher(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{authorization:'Bearer '+token,accept:'application/json'}});
    if(!r.ok||!r.headers.get('content-type')?.toLowerCase().startsWith('application/json')||!r.body)
      throw Error('Invalid metadata response');
    let size=0;const chunks=[];
    for await(const chunk of r.body){
      size+=chunk.byteLength;
      if(size>65536)throw Error('Metadata response too large');
      chunks.push(Buffer.from(chunk));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }catch{
    // Do not print upstream bodies, tokens, or errors (may contain account details).
    throw Error('D92 cloud metadata unavailable');
  }
}

export async function preflight(env,{fetcher=fetch}={}){
  const {project,token}=validatePreflight(env);
  const billing=await getJson(fetcher,'https://cloudbilling.googleapis.com/v1/projects/'+project+'/billingInfo',token);
  if(billing?.name!=='projects/'+project+'/billingInfo'||billing.projectId!==project||
    billing.billingEnabled!==false||
    (billing.billingAccountName!==undefined&&billing.billingAccountName!==''))
    throw Error('D92 billing isolation not confirmed');
  const listing=await getJson(fetcher,'https://firestore.googleapis.com/v1/projects/'+project+'/databases',token);
  if(!Array.isArray(listing?.databases)||listing.databases.length!==1||
    (listing.nextPageToken!==undefined&&listing.nextPageToken!=='')||
    (listing.unreachable!==undefined&&(!Array.isArray(listing.unreachable)||listing.unreachable.length!==0)))
    throw Error('D92 one-database isolation not confirmed');
  const db=listing.databases[0];
  if(db?.name!=='projects/'+project+'/databases/(default)'||db.type!=='FIRESTORE_NATIVE'||
    db.databaseEdition!=='STANDARD'||db.locationId!==REGION||
    db.pointInTimeRecoveryEnablement!=='POINT_IN_TIME_RECOVERY_DISABLED')
    throw Error('D92 database scope not confirmed');
  return {status:'metadata_verified',project,defaultNativeDatabase:true,billingEnabled:false,
    databaseCount:1,region:REGION,readOnly:true,documentReads:0,documentWrites:0,
    authVerified:false,rulesVerified:false,commercialReady:false};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await preflight(process.env)));}
  catch{console.error('D92 not confirmed; no live write or deployment permitted');process.exitCode=1;}
}
