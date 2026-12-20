import test from 'node:test';
import assert from 'node:assert/strict';
import {bindQuoteReturn,quoteAddressKey,reviewQuoteReturn,reviewedQuoteReceipt} from '../src/server/quoteContactGuard.js';
const owner='fixture-owner',capturedAt='2026-12-19T18:00:00Z',now=Date.parse(capturedAt)+1000;
const contact={email:'buyer@example.test',quoteEvidence:{version:1,source:'first_party_quote',sourceKey:'a'.repeat(64),product:'Tinta impermeabilizante',quantity:2,requestedAt:capturedAt,entityType:'pf',entityTypeBasis:'self_declared'},quoteIntent:{contactPermission:{channel:'email',scope:'this_quote_only',capturedAt}},quoteReturnBinding:bindQuoteReturn(owner,'email','buyer@example.test',capturedAt)};
const check=(c=contact,extra={})=>reviewQuoteReturn(c,{owner,channel:'email',now,...extra});
test('valid historical permission is only eligible for review, never a send grant',()=>{
 assert.deepEqual(check(),{state:'review_eligible',contactAuthorized:false,externalExecution:false});
});
test('suppression scopes owner and normalizes phone and WhatsApp together',()=>{
 assert.equal(quoteAddressKey(owner,'phone','+5534999990000'),quoteAddressKey(owner,'whatsapp','+5534999990000'));
 assert.notEqual(quoteAddressKey(owner,'email',contact.email),quoteAddressKey('another','email',contact.email));
 assert.equal(check(contact,{suppressed:true}).state,'suppressed');
});
test('revocation overrides historical permission',()=>{
 assert.equal(check({...contact,quoteReturnRevokedAt:capturedAt}).state,'revoked');
});
test('reject edited destination, mismatched channel, missing binding, expired and future requests',()=>{
 assert.equal(check({...contact,email:'other@example.test'}).state,'contact_changed');
 assert.equal(check(contact,{channel:'whatsapp'}).state,'channel_mismatch');
 assert.equal(check({...contact,quoteReturnBinding:undefined}).state,'unverified');
 assert.equal(check(contact,{now:now+31*86400000}).state,'expired');
 assert.equal(check(contact,{now:now-2000}).state,'expired');
 assert.equal(check(contact,{owner:'another'}).state,'contact_changed');
 assert.equal(check({email:contact.email}).state,'not_quote');
});
test('existing receipt projects only v1 evidence even after revocation',()=>{
 const receipt=reviewedQuoteReceipt({...contact.quoteEvidence,email:contact.email,quoteReturnRevokedAt:capturedAt,contactAuthorized:true});
 assert.deepEqual(receipt,{...contact.quoteEvidence,category:'quote_request',contactAuthorized:false,reviewed:true});
 assert.equal(JSON.stringify(receipt).includes(contact.email),false);
});
