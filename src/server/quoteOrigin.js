// Server-owned origin envelope; not a proof of buyer identity or purchase.
import {summarizeQuoteRecords,buildReviewedQuoteBatch} from './quoteMetrics.js';

export const isProductionRuntime=(env=process.env)=>env.VERCEL_ENV==='production';

export function quoteEnvironment(env=process.env){
  // Shared Firestore: preview or missing/mismatched config must never write,
  // export or count quotes as commercial. Runtime and operator config must agree.
  if(isProductionRuntime(env)&&env.BLITZ_QUOTE_ENVIRONMENT==='production')return 'commercial';
  if(env.VERCEL_ENV==='preview'&&env.BLITZ_QUOTE_ENVIRONMENT==='staging')return 'staging';
  return 'unknown';
}

export function commercialQuoteOrigin(){
  return {version:1,environment:'commercial',method:'server_quote_intake'};
}

export function isCommercialQuote(record){
  const o=record?.quoteOrigin;
  return !!o&&typeof o==='object'&&Object.keys(o).sort().join(',')==='environment,method,version'
    &&o.version===1&&o.environment==='commercial'&&o.method==='server_quote_intake';
}

export function summarizeCommercialQuotes(records,options={}){
  const eligible=records.filter(isCommercialQuote);
  return {...summarizeQuoteRecords(eligible,options),
    scanned:records.length,originExcluded:records.length-eligible.length,scope:'commercial_review'};
}

export function buildCommercialQuoteBatch(records,now=Date.now()){
  if(!Array.isArray(records)||records.some(r=>!isCommercialQuote(r)))throw Error('Unverified quote origin');
  return buildReviewedQuoteBatch(records,now);
}
