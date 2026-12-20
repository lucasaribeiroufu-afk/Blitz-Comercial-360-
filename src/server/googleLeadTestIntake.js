// Offline preflight for Google Ads lead-form test payloads only.
// Not an HTTP handler. No persistence, production lead handling, or personal values exported.
import { createHash, timingSafeEqual } from 'node:crypto';
const digest = value => createHash('sha256').update(value).digest();
function decimalId(value) {
  if(typeof value==='number' && Number.isSafeInteger(value) && value>0) return String(value);
  if(typeof value==='string' && /^[1-9]\d{0,18}$/.test(value)) return value;
  return null;
}
const recognized = new Set(['FULL_NAME','FIRST_NAME','LAST_NAME','EMAIL','PHONE_NUMBER']);
export function inspectGoogleLeadTest(payload, {expectedKey,formId,campaignId} = {}) {
  if(typeof expectedKey!=='string'||expectedKey.length<16||expectedKey.length>256||!decimalId(formId)||!decimalId(campaignId)) throw new Error('Test configuration unavailable');
  if(!payload||typeof payload!=='object'||Array.isArray(payload)) throw new Error('Invalid test payload');
  const key=payload.google_key;
  if(typeof key!=='string'||key.length>256||!timingSafeEqual(digest(key),digest(expectedKey))) throw new Error('Invalid test key');
  if(payload.is_test!==true) throw new Error('Production leads disabled');
  if(decimalId(payload.form_id)!==decimalId(formId)||decimalId(payload.campaign_id)!==decimalId(campaignId)) throw new Error('Unmapped test form or campaign');
  if(typeof payload.lead_id!=='string'||!payload.lead_id.trim()||payload.lead_id.length>512||!Array.isArray(payload.user_column_data)||payload.user_column_data.length>40) throw new Error('Invalid test payload');
  const fields=new Set();
  for(const row of payload.user_column_data){
    if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.column_id!=='string'||row.column_id.length>100) throw new Error('Invalid test column');
    if(!recognized.has(row.column_id)) continue;
    if(fields.has(row.column_id)||typeof row.string_value!=='string'||!row.string_value.trim()||row.string_value.length>512) throw new Error('Invalid test column');
    fields.add(row.column_id);
  }
  return {status:'test_only',recognizedFieldCount:fields.size,contactFieldPresent:fields.has('EMAIL')||fields.has('PHONE_NUMBER'),persisted:false,contactAuthorized:false,externalExecution:false};
}
