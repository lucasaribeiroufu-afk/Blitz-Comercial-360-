import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteIntent, normalizePurchaseHorizon, intentKeywordPlan } from '../src/server/quoteIntent.js';
const requestedAt='2026-12-19T22:00:00Z';
test('declared urgency is priority only, never a completed purchase',()=>{
 const q=quoteIntent({horizon:'within_7_days',channel:'whatsapp',requestedAt});
 assert.equal(q.priority,'high');assert.equal(q.purchaseConfirmed,false);assert.equal(q.externalExecution,false);
 assert.deepEqual(q.contactPermission,{channel:'whatsapp',scope:'this_quote_only',capturedAt:requestedAt});
 assert.equal(q.basis,'buyer_declared');
});
test('missing horizon preserves legacy submissions without inferring urgency',()=>{
 assert.equal(normalizePurchaseHorizon(undefined),'unspecified');
 const q=quoteIntent({channel:'email',requestedAt});
 assert.equal(q.priority,'unclassified');assert.equal(q.basis,'not_declared');
});
test('reject forged horizon, channel and invalid timestamp',()=>{
 for(const horizon of ['high','__proto__',42,{},null]) assert.throws(()=>normalizePurchaseHorizon(horizon));
 assert.throws(()=>quoteIntent({horizon:'immediate',channel:'sms',requestedAt}));
 assert.throws(()=>quoteIntent({channel:'email',requestedAt:'invalid'}));
});
test('keyword planning uses registered product only, not real inquiries or identification',()=>{
 const p=intentKeywordPlan('Tinta impermeabilizante 18 L');
 assert.equal(p.terms.length,5);assert.ok(p.terms.every(x=>x.includes(p.product)));
 assert.equal(p.status,'plan_only');assert.equal(p.identityAvailable,false);assert.equal(p.externalExecution,false);
 assert.throws(()=>intentKeywordPlan(''));assert.throws(()=>intentKeywordPlan({}));
});
test('all declared time horizons receive deterministic priority',()=>{
 for(const [horizon,priority] of [['immediate','high'],['within_7_days','high'],['within_30_days','medium'],['researching','low'],['unspecified','unclassified']]){
  assert.equal(quoteIntent({horizon,channel:'phone',requestedAt}).priority,priority);
 }
});
