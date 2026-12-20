// Commercial return review gate for first-party quotes only. No sending functionality.
import {createHash} from 'node:crypto';
const TTL_MS=30*86400000;
const channels=new Set(['email','phone','whatsapp']);
export function quoteAddressKey(owner,channel,address){
  if(typeof owner!=='string'||!owner||!channels.has(channel)||typeof address!=='string'||!address.trim()) throw new Error('Invalid contact binding');
  const normalized=channel==='email'?address.trim().toLowerCase():address.trim();
  if(channel==='email'?!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized):!/^\+\d{8,15}$/.test(normalized))throw new Error('Invalid contact binding');
  // Phone and WhatsApp share the same suppression namespace for the same number.
  return createHash('sha256').update(JSON.stringify(['quote-return-v1',owner,channel==='email'?'email':'telephone',normalized])).digest('hex');
}
export function bindQuoteReturn(owner,channel,address,capturedAt){
  if(typeof capturedAt!=='string'||!Number.isFinite(Date.parse(capturedAt)))throw new Error('Invalid capture time');
  return {version:1,channel,addressKey:quoteAddressKey(owner,channel,address),capturedAt};
}
export function reviewQuoteReturn(record,{owner,channel,suppressed=false,now=Date.now()}={}){
  const result=state=>({state,externalExecution:false,contactAuthorized:false});
  if(record?.quoteEvidence?.source!=='first_party_quote'||record.quoteEvidence.version!==1) return result('not_quote');
  if(record.quoteReturnRevokedAt) return result('revoked');
  if(suppressed) return result('suppressed');
  const binding=record.quoteReturnBinding,permission=record.quoteIntent?.contactPermission;
  if(!binding||binding.version!==1||!permission||permission.scope!=='this_quote_only'||permission.channel!==binding.channel||permission.capturedAt!==binding.capturedAt||!channels.has(binding.channel))return result('unverified');
  if(channel!==binding.channel)return result('channel_mismatch');
  const ms=Date.parse(binding.capturedAt);
  if(!Number.isFinite(ms)||!Number.isFinite(now)||ms>now||now-ms>TTL_MS)return result('expired');
  const current=channel==='email'?record.email:channel==='whatsapp'?record.whatsapp:record.phone;
  try {if(quoteAddressKey(owner,channel,current)!==binding.addressKey)return result('contact_changed');}catch{return result('contact_changed');}
  return result('review_eligible'); // historical opt-in qualifies only for human review, not a send grant
}
export function validQuoteBinding(binding){
  return binding?.version===1&&channels.has(binding.channel)&&typeof binding.addressKey==='string'&&/^[a-f0-9]{64}$/.test(binding.addressKey)&&typeof binding.capturedAt==='string'&&Number.isFinite(Date.parse(binding.capturedAt));
}

// Existing Sherlock v1 evidence contract. Revocation affects contact, not historical evidence.
export function reviewedQuoteReceipt(e){
  if(!e||e.version!==1||e.source!=='first_party_quote')throw new Error('Evidence unavailable');
  return {version:1,source:'first_party_quote',sourceKey:e.sourceKey,product:e.product,quantity:e.quantity,requestedAt:e.requestedAt,entityType:e.entityType,entityTypeBasis:e.entityTypeBasis,category:'quote_request',contactAuthorized:false,reviewed:true};
}
