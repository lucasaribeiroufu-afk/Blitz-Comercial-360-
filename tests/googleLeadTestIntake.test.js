import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectGoogleLeadTest } from '../src/server/googleLeadTestIntake.js';
const expectedKey='synthetic-local-test-key';
const config={expectedKey,formId:'12345',campaignId:'98765'};
const payload={google_key:expectedKey,is_test:true,form_id:12345,campaign_id:98765,lead_id:'test-fixture-only',user_column_data:[{column_id:'FULL_NAME',string_value:'Synthetic Buyer'},{column_id:'EMAIL',string_value:'example@example.test'}]};
test('test receipt exports no identifier, secret, contact value or authorization',()=>{
 const receipt=inspectGoogleLeadTest(payload,config);
 assert.deepEqual(receipt,{status:'test_only',recognizedFieldCount:2,contactFieldPresent:true,persisted:false,contactAuthorized:false,externalExecution:false});
 for(const value of [expectedKey,payload.lead_id,'example@example.test','Synthetic Buyer'])assert.ok(!JSON.stringify(receipt).includes(value));
});
test('form and campaign allowlist and authentication are mandatory',()=>{
 for(const input of [{...payload,google_key:'bad'},{...payload,form_id:999},{...payload,campaign_id:999}]) assert.throws(()=>inspectGoogleLeadTest(input,config));
 assert.throws(()=>inspectGoogleLeadTest(payload,{}));
});
test('production payloads cannot be processed even with valid key',()=>{
 for(const is_test of [undefined,false,'true',1])assert.throws(()=>inspectGoogleLeadTest({...payload,is_test},config),/Production leads disabled/);
});
test('unsafe numeric identifiers and duplicate recognized columns fail closed',()=>{
 assert.throws(()=>inspectGoogleLeadTest({...payload,form_id:Number.MAX_SAFE_INTEGER+1},config));
 assert.throws(()=>inspectGoogleLeadTest({...payload,user_column_data:[...payload.user_column_data,payload.user_column_data[0]]},config));
});
test('unknown columns ignored without echoing values, numeric IDs safely compared',()=>{
 const r=inspectGoogleLeadTest({...payload,form_id:'12345',user_column_data:[{column_id:'OTHER',string_value:'do not export'}]},config);
 assert.equal(r.recognizedFieldCount,0);assert.equal(r.contactFieldPresent,false);
 assert.ok(!JSON.stringify(r).includes('do not export'));
});
