// Isolated staging transport. Rows are prepared from a server-owned, reviewed report,
// not an arbitrary client request. Never send purchase or contact data.
import {createHmac,createHash,timingSafeEqual} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
const DOMAIN='blitz-sherlock-regional-prospect-v1:';
const URL='https://sherlock-quote-bridge-staging.onrender.com/prospect-bridge';
const HEX=/^[a-f0-9]{64}$/;
const mac=(key,kind,payload)=>createHmac('sha256',Buffer.from(key,'hex')).update(DOMAIN+kind+':'+payload).digest('hex');
const digest=s=>createHash('sha256').update(s).digest('hex');
export function prospectTransferConfig(env=process.env){
  const secret=env.SHERLOCK_PROSPECT_BRIDGE_KEY;
  if(env.BLITZ_PROSPECT_TRANSFER_ENABLED!=='staging'||!HEX.test(secret??'')||secret===env.SHERLOCK_QUOTE_BRIDGE_KEY||env.SHERLOCK_PROSPECT_BRIDGE_URL!==URL)throw Error('Prospect bridge unavailable');
  return {secret,url:URL};
}
export function signedProspectEnvelope(rows,secret,now=Date.now()){
  if(!HEX.test(secret??'')||!Array.isArray(rows)||!rows.length||rows.length>12||!Number.isSafeInteger(now)||rows.some(r=>!r||r.synthetic!==false||!HEX.test(r.profile_id??''))||new Set(rows.map(r=>r.profile_id)).size!==rows.length)throw Error('Invalid prospect batch');
  const payload=Buffer.from(JSON.stringify({version:1,audience:'sherlock-regional-prospect-staging',issuedAt:now,expiresAt:now+300000,rows})).toString('base64url');
  if(payload.length>47000)throw Error('Oversized prospect batch');
  return {payload,signature:mac(secret,'request',payload)};
}
export function verifyProspectAcknowledgement(ack,req,secret,count){
  if(!ack||Object.keys(ack).sort().join(',')!=='payload,signature'||typeof ack.payload!=='string'||ack.payload.length>4096||!HEX.test(ack.signature??'')||!timingSafeEqual(Buffer.from(ack.signature,'hex'),Buffer.from(mac(secret,'ack',ack.payload),'hex')))throw Error('Unverified prospect acknowledgement');
  const body=JSON.parse(Buffer.from(ack.payload,'base64url').toString('utf8'));
  if(Object.keys(body).sort().join(',')!=='added,already_present,approved,batchDigest,messages_sent,selected,version'||body.version!==1||body.batchDigest!==digest(req.payload)||body.selected!==count||!Number.isSafeInteger(body.added)||!Number.isSafeInteger(body.already_present)||body.added<0||body.already_present<0||body.added+body.already_present!==count||body.approved!==0||body.messages_sent!==0)throw Error('Unverified prospect acknowledgement');
  return {status:'verified',selected:count,added:body.added,alreadyPresent:body.already_present,purchaseConfirmed:false,contactAuthorized:false,messagesSent:0};
}
export class ProspectTransferError extends Error {
  constructor(kind){super('Prospect transfer '+kind);this.name='ProspectTransferError';this.kind=kind;}
}
// Browser/API calls stay short; only the supervised CLI may allow a longer
// cold start. A missing/invalid ACK is an unknown outcome, never proof of failure.
export async function transferReviewedProspects(rows,config,{fetcher=fetch,now=Date.now(),timeoutMs=15000}={}){
  if(config.url!==URL)throw Error('Unexpected prospect target');
  const req=signedProspectEnvelope(rows,config.secret,now);
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>90000)throw Error('Invalid transfer timeout');
  let response;
  try{response=await fetcher(config.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(req),redirect:'error',signal:AbortSignal.timeout(timeoutMs)});}
  catch{throw new ProspectTransferError('unconfirmed');}
  if(!response.ok){
    await response.body?.cancel().catch(()=>{});
    throw new ProspectTransferError(response.status===409?'conflict':response.status===400?'rejected':'unconfirmed');
  }
  const reader=response.body?.getReader();
  if(!reader)throw new ProspectTransferError('unconfirmed');
  let bytes=0;const chunks=[];
  try{
    while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>8192)throw Error('Oversized ACK');chunks.push(Buffer.from(value));}
    return verifyProspectAcknowledgement(JSON.parse(Buffer.concat(chunks).toString('utf8')),req,config.secret,rows.length);
  }catch{throw new ProspectTransferError('unconfirmed');}
  finally{await reader.cancel().catch(()=>{});}
}

const normalized=s=>String(s).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/\s+/g,' ');
const cats=new Set(['medical_supply','physical_therapy','massage_therapy','beauty_product_supplier','pharmaceutical_products_wholesaler','cosmetic_and_beauty_supplies']);
const region='Uberlândia - MG', attribution='https://docs.overturemaps.org/attribution/';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function cleanSite(value){
  if(typeof value!=='string'||value.length>500||/[\s\\@]/u.test(value))throw Error('Invalid directory website');
  const u=new globalThis.URL(value);
  const host=u.hostname.replace(/^www\./,'');
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||! /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)||/\.(local|internal|localhost|test|example|invalid)$/.test(host)||
     /(?:^|\.)(example\.org|example\.net|example\.com|facebook\.com|instagram\.com|linkedin\.com|google\.com|google\.com\.br|wa\.me|whatsapp\.com|linktr\.ee|tiktok\.com|youtube\.com|youtu\.be|mercadolivre\.com\.br|shopee\.com\.br)$/.test(host))throw Error('Invalid original website');
  return 'https://'+host+u.pathname;
}
// Trusted report is produced by the existing isolated discovery probe; the selected
// IDs are explicit operator review only. Run/commit identify evidence, not attestation.
export function projectRegionalReport(report,ids,{runId,commit,now=Date.now()}={}){
  const d=report?.discovery,rows=report?.directory;
  const product=normalized(report?.product);
  if(report?.probe!=='autonomous_regional_index_real_snapshot_and_original_sites'||report.commercialReady!==false||report.contactAuthorized!==false||report.location!==region||
    !/^gel (?:para |de )?massagem(?: [0-9]+ kg)?$/.test(product)||d?.source!=='Overture Maps Places'||d.status!=='limited'||d.region!==region||d.attribution!==attribution||
    !Array.isArray(rows)||rows.length>12||d.discovered!==rows.length||!Array.isArray(ids)||!ids.length||ids.length>12||new Set(ids).size!==ids.length||ids.some(i=>!uuid.test(i))||
    !/^\d{1,20}$/.test(runId??'')||! /^[a-f0-9]{40}$/.test(commit??'')||! /^\d{4}-\d{2}-\d{2}\.\d+$/.test(d.release??''))throw Error('Invalid review report');
  const observed=Date.parse(d.observedAt),released=Date.parse(d.release.split('.')[0]+'T00:00:00Z');
  if(!Number.isFinite(observed)||!Number.isFinite(released)||released>observed||observed<now-30*86400000||observed>now+300000)throw Error('Invalid observation time');
  const checks=report.pageChecks??[];
  if(!Array.isArray(checks)||checks.length>3)throw Error('Invalid page checks');
  const hosts=new Set();
  return ids.map(id=>{
    const matches=rows.filter(r=>r?.id===id);if(matches.length!==1)throw Error('Unknown directory ID');
    const r=matches[0],name=r.name;
    if(r.status!=='directory_only'||r.purchaseConfirmed!==false||r.contactAuthorized!==false||typeof name!=='string'||!name.trim()||name!==name.trim()||name.length>160||/[\u0000-\u001f@]/u.test(name)||! /\b(?:clinica|centro|instituto|studio|estudio|espaco|spa|lab|care|distribuidora|loja|empresa)\b/.test(normalized(name))||!cats.has(r.category)||!['open','unconfirmed'].includes(r.operatingStatus)||!(r.confidence===null||(typeof r.confidence==='number'&&Number.isFinite(r.confidence)&&r.confidence>=.6&&r.confidence<=1)))throw Error('Unqualified directory reference');
    const website=cleanSite(r.website),host=new globalThis.URL(website).hostname;
    if(hosts.has(host))throw Error('Duplicate domain');hosts.add(host);
    const page=checks.find(c=>c?.url===r.website)?.status??'not_checked';
    if(!['collected','blocked','failed','not_checked'].includes(page))throw Error('Invalid page state');
    // Python canonical identity uses JSON default separators (a space after commas).
    const key=digest('['+[name.toLowerCase(),region.toLowerCase(),product.toLowerCase(),website].map(v=>JSON.stringify(v)).join(', ')+']');
    return {profile_id:key,business_name:name,product,region,place_id:id,website,category:r.category,operating_status:r.operatingStatus,confidence:r.confidence,page_status:page,source:d.source,attribution,release:d.release,observed_at:d.observedAt,run_id:runId,commit_sha:commit,synthetic:false};
  });
}

// Only server-owned, checksum-pinned report artifact. Never a client-specified
// file or arbitrary data. Does not imply the regional snapshot is a live search.
export async function loadRegionalReviewArtifact(env=process.env){
  const path=env.BLITZ_PROSPECT_REVIEW_FILE,sha=env.BLITZ_PROSPECT_REVIEW_SHA256;
  if(!path||!HEX.test(sha??'')||!env.BLITZ_PROSPECT_REVIEW_RUN_ID||!env.BLITZ_PROSPECT_REVIEW_COMMIT)throw Error('Review artifact unavailable');
  const st=await stat(path);if(!st.isFile()||st.size>100000)throw Error('Review artifact unavailable');
  const raw=await readFile(path);if(raw.length>100000||digest(raw)!==sha)throw Error('Review artifact unavailable');
  return {report:JSON.parse(raw.toString('utf8')),runId:env.BLITZ_PROSPECT_REVIEW_RUN_ID,commit:env.BLITZ_PROSPECT_REVIEW_COMMIT};
}
export async function submitRegionalReview(body,userId,env=process.env,{artifact=()=>loadRegionalReviewArtifact(env),transfer=transferReviewedProspects}={}){
  if(!env.BLITZ_PROSPECT_OWNER_UID||userId!==env.BLITZ_PROSPECT_OWNER_UID)throw new RangeError('Owner required');
  if(Object.keys(body).sort().join(',')!=='action,location,query,selectedIds'||typeof body.query!=='string'||typeof body.location!=='string'||!Array.isArray(body.selectedIds))throw new RangeError('Explicit review selection required');
  const cfg=prospectTransferConfig(env);
  const {report,runId,commit}=await artifact();
  if(normalized(body.query)!==normalized(report.product)||body.location!==report.location)throw new RangeError('Review artifact does not match search');
  const rows=projectRegionalReport(report,body.selectedIds,{runId,commit});
  return transfer(rows,cfg);
}
