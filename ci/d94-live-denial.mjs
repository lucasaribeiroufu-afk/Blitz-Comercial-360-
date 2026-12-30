// This probe only makes one unauthenticated GET to a fixed synthetic document.
// It is not an IAM, authentication, metadata, or commercial readiness certificate.
import {pathToFileURL} from 'node:url';
export const PROJECT='blitz-quote-staging';
export const URL='https://firestore.googleapis.com/v1/projects/blitz-quote-staging/databases/(default)/documents/d93_probe/synthetic';
const blocked=['D92_CLOUD_OAUTH_TOKEN','GOOGLE_APPLICATION_CREDENTIALS','BLITZ_FIREBASE_SERVICE_ACCOUNT',
  'FIREBASE_TOKEN','FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST',
  'SHERLOCK_QUOTE_BRIDGE_KEY','SHERLOCK_QUOTE_BRIDGE_URL'];
export function assertScope(env){
  if(env.D94_PROBE!=='STAGING-UNAUTH-GET-ONLY'||env.D94_FIREBASE_PROJECT!==PROJECT||
    env.VERCEL_ENV==='production'||blocked.some(k=>!!env[k])||
    [env.GCLOUD_PROJECT,env.GOOGLE_CLOUD_PROJECT].some(p=>p&&p!==PROJECT))
    throw Error('D94 invalid scope');
}
export async function liveDenial(env,{fetcher=fetch}={}){
  assertScope(env);
  try{
    const res=await fetcher(URL,{method:'GET',redirect:'error',credentials:'omit',
      cache:'no-store',headers:{accept:'application/json'},signal:AbortSignal.timeout(10000)});
    // A success is a security failure. Do not consume the body of any unexpected response.
    if(res.status!==403||!res.headers.get('content-type')?.toLowerCase().startsWith('application/json')||!res.body){
      await res.body?.cancel(); throw Error();
    }
    const chunks=[];let bytes=0;
    for await(const chunk of res.body){
      bytes+=chunk.byteLength;if(bytes>16384)throw Error();
      chunks.push(Buffer.from(chunk));
    }
    const err=JSON.parse(Buffer.concat(chunks).toString('utf8'))?.error;
    // Fail closed: generic Forbidden, API-disabled, quota, or missing DB is inconclusive.
    if(err?.code!==403||err.status!=='PERMISSION_DENIED'||
      err.message!=='Missing or insufficient permissions.'||
      (err.details!==undefined&&(!Array.isArray(err.details)||err.details.length!==0)))throw Error();
    return {status:'unauthenticated_read_denied',project:PROJECT,requests:1,documentWrites:0,
      authorizedReadVerified:false,authVerified:false,metadataVerified:false,commercialReady:false};
  }catch{
    throw Error('D94 live denial not confirmed');
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await liveDenial(process.env)));}
  catch{console.error('D94 live denial not confirmed; stop and inspect staging');process.exitCode=1;}
}
