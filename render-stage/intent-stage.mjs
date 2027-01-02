// First-party, self-declared test requests only. No tracking, external identity lookup or messages.
import {createHash,randomBytes,randomUUID,X509Certificate} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {normalizePurchaseHorizon,quoteIntent} from '../src/server/quoteIntent.js';
const token=()=>randomBytes(32).toString('hex');
const hash=x=>createHash('sha256').update(x).digest('hex');
const validToken=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const invalid=message=>{throw new RangeError(message);};
const exact=(body,names)=>Object.keys(body).sort().join(',')===names.split(',').sort().join(',');
const clean=(x)=>typeof x==='string'?x.trim().replace(/\s+/g,' '):'';
const key=x=>x.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
// Do not log provider messages, details, SQL, identifiers or credentials.
export function intentFailureCategory(error){
 const code=error?.code;
 if(['CERT_HAS_EXPIRED','DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','ERR_TLS_CERT_ALTNAME_INVALID'].includes(code))return 'tls_verification';
 if(['28P01','28000'].includes(code))return 'authentication';
 if(['42501'].includes(code))return 'authorization';
 if(['23502','23503','23505','23514','22P02','22007','42804'].includes(code))return 'data_constraint';
 if(['42P01','42703','3F000','3D000'].includes(code))return 'schema';
 if(['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT','CONNECT_TIMEOUT','CONNECTION_CLOSED','CONNECTION_ENDED','EHOSTUNREACH','ENETUNREACH'].includes(code))return 'network';
 return 'unclassified';
}
export function intentInput(body){
 const product=clean(body.query),region=clean(body.location);
 if(!product||product.length>120||!region||region.length>120||!['pf','pj'].includes(body.buyerType)||/[\x00-\x1f\x7f]/.test(product+region))invalid('Informe produto, região e tipo PF/PJ válidos.');
 return {product,region,productKey:key(product),regionKey:key(region),buyerType:body.buyerType};
}
const unavailable=()=>({status:'source_unavailable',synthetic:true,candidates:[],message:'Base de pedidos voluntários ainda não conectada. Nenhuma identidade ou comprador foi identificado.'});
export function createIntentService({store,origin,clock=Date.now}={}){
 async function owner(body){
  if(!exact(body,'action,query,location,buyerType'))invalid('Entrada de interesse inválida.');
  const q=intentInput(body);
  if(!store)return unavailable();
  const now=new Date(clock()).toISOString();
  if(body.action==='search-intent'){
   const candidates=await store.search(q,now);
   return {status:'test_only',synthetic:true,product:q.product,region:q.region,buyerType:q.buyerType,candidates,realBuyers:0,contactAuthorized:false,purchaseConfirmed:false};
  }
  if(body.action!=='create-intent-link')invalid('Operação inválida.');
  const raw=token(),id=randomUUID(),until=new Date(Date.parse(now)+86400000).toISOString();
  await store.issue({...q,id,inviteHash:hash(raw),createdAt:now,inviteUntil:until});
  return {status:'test_only',synthetic:true,link:origin+'/interesse#'+raw,expiresAt:until,contactAuthorized:false,purchaseConfirmed:false};
 }
 async function publicAction(action,body){
  if(!store)return unavailable();
  const now=new Date(clock()).toISOString();
  if(action==='read'){
   if(!exact(body,'token')||!validToken(body.token))invalid('Convite inválido.');
   const invite=await store.read(hash(body.token),now);
   return invite?{status:'test_only',synthetic:true,...invite}: {status:'unavailable',synthetic:true};
  }
  if(action==='revoke'){
   if(!exact(body,'revocationCode')||!validToken(body.revocationCode))invalid('Código inválido.');
   await store.revoke(hash(body.revocationCode),now);
   return {status:'processed',synthetic:true,contactAuthorized:false};
  }
  if(action!=='submit'||!exact(body,'token,contact,quantity,horizon,consent')||!validToken(body.token)||body.consent!==true)invalid('Convite ou consentimento inválido.');
  const contact=clean(body.contact).toLowerCase(),quantity=body.quantity,horizon=normalizePurchaseHorizon(body.horizon);
  if(!/^[a-z0-9._+-]{1,64}@example\.test$/.test(contact)||!Number.isSafeInteger(quantity)||quantity<1||quantity>1000000)invalid('Homologação: informe quantidade válida e e-mail fictício @example.test.');
  const intent=quoteIntent({horizon,channel:'email',requestedAt:now}),revocationCode=token();
  const ok=await store.submit({inviteHash:hash(body.token),revokeHash:hash(revocationCode),contact,quantity,horizon:intent.horizon,now});
  return ok?{status:'submitted',synthetic:true,revocationCode,contactAuthorized:false,purchaseConfirmed:false}:{status:'unavailable',synthetic:true};
 }
 return {owner,publicAction};
}
export async function createPostgresIntentStore(env=process.env){
 const dsn=env.BLITZ_INTENT_STAGE_DSN;
 if(!dsn)return null;
 const url=new URL(dsn);
 if(url.protocol!=='postgresql:'||url.pathname!=='/postgres'||url.search||url.hash||!url.password||
    !/^blitz_intent_stage_runtime(?:\.srjknomyfoojjepyburx)?$/.test(decodeURIComponent(url.username))||
    !/^(?:db\.srjknomyfoojjepyburx\.supabase\.co|aws-[0-9]+-us-east-2\.pooler\.supabase\.com)$/.test(url.hostname)||url.port!=='5432')throw Error('Invalid isolated intent storage configuration');
 const ca=await readFile(new URL('./supabase-root-2021.pem',import.meta.url),'utf8');
 if(new X509Certificate(ca).fingerprint256!=='80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA')throw Error('Unexpected staging CA certificate');
 const {default:postgres}=await import('postgres');
 const sql=postgres({host:url.hostname,port:5432,database:'postgres',username:decodeURIComponent(url.username),password:decodeURIComponent(url.password),ssl:{ca,rejectUnauthorized:true},max:1,connect_timeout:8,idle_timeout:10,prepare:false});
 return {
  async issue(q){await sql`insert into blitz_intent_stage.requests(id,invite_hash,product,region,product_key,region_key,buyer_type,created_at,invite_until) values(${q.id},${q.inviteHash},${q.product},${q.region},${q.productKey},${q.regionKey},${q.buyerType},${q.createdAt},${q.inviteUntil})`;},
  async read(h,now){const r=await sql`select product,region,buyer_type as "buyerType",invite_until as "expiresAt" from blitz_intent_stage.requests where invite_hash=${h} and state='issued' and invite_until>${now}::timestamptz and synthetic`;return r[0]||null;},
  async submit(v){const r=await sql`update blitz_intent_stage.requests set state='submitted',requested_at=${v.now},consented_at=${v.now},quantity=${v.quantity},horizon=${v.horizon},contact=${v.contact},revoke_hash=${v.revokeHash} where invite_hash=${v.inviteHash} and state='issued' and invite_until>${v.now}::timestamptz and synthetic returning id`;return r.length===1;},
  async revoke(h,now){await sql`update blitz_intent_stage.requests set state='revoked',revoked_at=${now},contact=null where revoke_hash=${h} and state='submitted' and synthetic`;},
  async search(q,now){return await sql`select id,product,region,buyer_type as "buyerType",quantity,horizon,requested_at as "requestedAt" from blitz_intent_stage.requests where state='submitted' and synthetic and buyer_type=${q.buyerType} and product_key=${q.productKey} and region_key=${q.regionKey} and requested_at > ${now}::timestamptz - interval '30 days' order by requested_at desc limit 100`;},
  close:()=>sql.end({timeout:1})
 };
}
