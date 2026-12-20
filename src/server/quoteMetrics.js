// Aggregate-only owner-scoped quote telemetry and strict review export.
import { reviewedQuoteReceipt } from './quoteContactGuard.js';
import { quoteIntent } from './quoteIntent.js';

export const METRICS_LIMIT=500;
const DAY=86400000;
const validTypes=new Map([['pf','self_declared'],['pj','self_declared'],['unknown','unconfirmed']]);
const validTime=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))return NaN;
  const millis=Date.parse(value);
  return Number.isFinite(millis)&&new Date(millis).toISOString()===value?millis:NaN;
};
export function validatedQuoteReceipt(e, now=Date.now()){
  const r=reviewedQuoteReceipt(e);
  const ms=validTime(r.requestedAt);
  if(typeof r.sourceKey!=='string'||!/^[a-f0-9]{64}$/.test(r.sourceKey)||
     typeof r.product!=='string'||!r.product.trim()||r.product.length>120||
     !Number.isSafeInteger(r.quantity)||r.quantity<1||
     !validTypes.has(r.entityType)||validTypes.get(r.entityType)!==r.entityTypeBasis||
     !Number.isFinite(ms)||!Number.isFinite(now)||ms>now)throw new Error('Invalid quote evidence');
  return r;
}

export function summarizeQuoteRecords(records,{now=Date.now(),truncated=false}={}){
  const result={scanned:records.length,valid:0,invalid:0,recent30d:0,recent7d:0,expired:0,
    entityTypes:{pf:0,pj:0,unknown:0},historicalPriority:{high:0,medium:0,low:0,unclassified:0},
    invalidPriority:0,revocationRecorded:0,truncated,limit:METRICS_LIMIT,contactAuthorized:false};
  for(const record of records){
    let r;
    try{r=validatedQuoteReceipt(record?.quoteEvidence,now);}catch{result.invalid++;continue;}
    result.valid++;
    const age=now-Date.parse(r.requestedAt);
    if(age>30*DAY){result.expired++;continue;}
    result.recent30d++;
    if(age<=7*DAY)result.recent7d++;
    result.entityTypes[r.entityType]++;
    if(record.quoteReturnRevokedAt)result.revocationRecorded++;
    try{
      const prior=record.quoteIntent;
      if(!prior||prior.version!==1||prior.requestedAt!==r.requestedAt||prior.stage!=='quote_requested')throw Error('Invalid priority');
      const expected=quoteIntent({horizon:prior.horizon,channel:prior.contactPermission?.channel,requestedAt:r.requestedAt});
      if(expected.priority!==prior.priority||expected.basis!==prior.basis)throw Error('Invalid priority');
      result.historicalPriority[expected.priority]++;
    }catch{result.invalidPriority++;}
  }
  return result;
}

export function buildReviewedQuoteBatch(records,now=Date.now()){
  if(!Array.isArray(records)||!records.length||records.length>100)throw Error('Invalid batch');
  const receipts=records.map(record=>validatedQuoteReceipt(record?.quoteEvidence,now));
  if(receipts.some(r=>now-Date.parse(r.requestedAt)>30*DAY)||new Set(receipts.map(r=>r.sourceKey)).size!==receipts.length)throw Error('Expired or conflicting batch');
  return receipts;
}
