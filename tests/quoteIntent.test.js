import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteIntent, normalizePurchaseHorizon, intentKeywordPlan, normalizeIntentVocabulary, matchIntentVocabulary, expandedIntentKeywordPlan } from '../src/server/quoteIntent.js';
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

test('operator-approved aliases expand only product plans, with exclusions separate',()=>{
 const p='Tinta impermeabilizante 18 L';
 const v=normalizeIntentVocabulary(p,['Revestimento impermeável 18 L','tinta impermeabilizante 18 l','REVESTIMENTO IMPERMEÁVEL 18 L'],['Manta asfáltica']);
 assert.equal(v.approvedAliases.length,1);
 const plan=expandedIntentKeywordPlan(p,v);
 assert.equal(plan.terms.length,10);assert.deepEqual(plan.excludedTerms,['Manta asfáltica']);
 assert.equal(plan.externalExecution,false);assert.equal(plan.identityAvailable,false);
});
test('matches reviewed phrases only, preserving quantitative and technical differences',()=>{
 const p='Tinta impermeabilizante 18 L';
 const v=normalizeIntentVocabulary(p,['Revestimento impermeável 18 L'],['Manta asfáltica','1,8 L']);
 assert.equal(matchIntentVocabulary(p,v,'COMPRAR revestimento impermeavel 18 L').basis,'operator_approved_alias');
 assert.equal(matchIntentVocabulary(p,v,'preço tinta impermeabilizante 18 l').basis,'canonical_product');
 assert.equal(matchIntentVocabulary(p,v,'Tinta impermeabilizante 1,8 L').status,'excluded');
 assert.equal(matchIntentVocabulary(p,v,'Manta asfáltica').status,'excluded');
 assert.equal(matchIntentVocabulary(p,v,'Tinta impermeabilizante 180 L').status,'no_match');
 assert.equal(matchIntentVocabulary(p,v,'Tinta térmica 18 L').status,'no_match');
 assert.equal(matchIntentVocabulary(p,v,'não comprar tinta impermeabilizante 18 L').status,'no_match');
});
test('reject conflicting aliases, oversized lists and invalid expressions',()=>{
 for(const args of [[['tinta térmica'],['térmica']],[[],['impermeabilizante']],['not an array',[]],[Array(9).fill('x'),[]],[['https://example.test'],[]],[[{}],[]]]){
  assert.throws(()=>normalizeIntentVocabulary('Tinta impermeabilizante',...args));
 }
});
test('legacy product plans retain five canonical terms and no automatic equivalences',()=>{
 const p='Sulfato de alumínio líquido';
 assert.equal(expandedIntentKeywordPlan(p).terms.length,5);
 assert.equal(matchIntentVocabulary(p,undefined,'PAC').status,'no_match');
 assert.equal(matchIntentVocabulary(p,undefined,'comprar sulfato de alumínio líquido').status,'match');
});
test('exclusions match literal punctuation without treating terms as regex',()=>{
 const v=normalizeIntentVocabulary('Resina A',['Resina alfa'],['Resina B (tipo 2)','1.8 L']);
 assert.equal(matchIntentVocabulary('Resina A',v,'comprar Resina B (tipo 2)').status,'excluded');
 assert.equal(matchIntentVocabulary('Resina A',v,'Resina B tipo 2').status,'no_match');
 assert.equal(matchIntentVocabulary('Resina A',v,'18 L').status,'no_match');
});
