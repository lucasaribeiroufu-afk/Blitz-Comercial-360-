// Configured private transport; never enabled by an arbitrary client URL.
import {createHmac,createHash,timingSafeEqual} from 'node:crypto';
const hex=/^[a-f0-9]{64}$/;
const DOMAIN='blitz-sherlock-quote-v1:';
const mac=(secret,kind,payload)=>createHmac('sha256',Buffer.from(secret,'hex')).update(DOMAIN+kind+':'+payload).digest('hex');
const digest=payload=>createHash('sha256').update(payload).digest('hex');
const same=(a,b)=>typeof a==='string'&&hex.test(a)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
export function transferConfig(owner,env=process.env){
  const secret=env.SHERLOCK_QUOTE_BRIDGE_KEY,allowedOwner=env.SHERLOCK_QUOTE_OWNER_UID;
  if(!hex.test(secret??'')||!allowedOwner||owner!==allowedOwner||!env.SHERLOCK_QUOTE_BRIDGE_URL)throw Error('Bridge unavailable');
  const url=new URL(env.SHERLOCK_QUOTE_BRIDGE_URL);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/quote-bridge')throw Error('Bridge unavailable');
  return {secret,url:url.href};
}
export function signedQuoteEnvelope(receipts,secret,now=Date.now()){
  if(!hex.test(secret??'')||!Array.isArray(receipts)||!receipts.length||receipts.length>100||!Number.isSafeInteger(now))throw Error('Invalid bridge configuration');
  const payload=Buffer.from(JSON.stringify({version:1,audience:'sherlock-quote-review',issuedAt:now,expiresAt:now+600000,receipts})).toString('base64url');
  return {payload,signature:mac(secret,'request',payload)};
}
export function verifyQuoteAcknowledgement(ack,envelope,secret,count){
  if(!ack||Object.keys(ack).sort().join(',')!=='payload,signature'||typeof ack.payload!=='string'||ack.payload.length>4096||!same(ack.signature,mac(secret,'ack',ack.payload)))throw Error('Unverified acknowledgement');
  const body=JSON.parse(Buffer.from(ack.payload,'base64url').toString('utf8'));
  if(Object.keys(body).sort().join(',')!=='added,already_present,approved,batchDigest,messages_sent,selected,version'||body.version!==1||body.batchDigest!==digest(envelope.payload)||body.selected!==count||!Number.isSafeInteger(body.added)||!Number.isSafeInteger(body.already_present)||body.added<0||body.already_present<0||body.added+body.already_present!==count||body.approved!==0||body.messages_sent!==0)throw Error('Unverified acknowledgement');
  return {status:'verified',selected:body.selected,added:body.added,alreadyPresent:body.already_present,contactAuthorized:false,messagesSent:0};
}
export async function transferReviewedQuotes(receipts,config,{fetcher=fetch,now=Date.now()}={}){
  const envelope=signedQuoteEnvelope(receipts,config.secret,now);
  const response=await fetcher(config.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(envelope),redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error('Bridge request failed');
  const reader=response.body?.getReader();
  if(!reader)throw Error('Unverified acknowledgement');
  let bytes=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>8192)throw Error('Unverified acknowledgement');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
  return verifyQuoteAcknowledgement(JSON.parse(Buffer.concat(chunks).toString('utf8')),envelope,config.secret,receipts.length);
}
