import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,createHash} from 'node:crypto';
import {transferConfig,signedQuoteEnvelope,verifyQuoteAcknowledgement,transferReviewedQuotes} from '../src/server/quoteTransfer.js';
const key='1'.repeat(64),now=Date.parse('2026-12-19T20:00:00.000Z');
const config={secret:key,url:'https://example.test/quote-bridge'};
const receipts=[{version:1,source:'first_party_quote',sourceKey:'a'.repeat(64),product:'Produto sintético',quantity:2,requestedAt:new Date(now-1000).toISOString(),entityType:'pf',entityTypeBasis:'self_declared',category:'quote_request',contactAuthorized:false,reviewed:true}];
const ack=(envelope,overrides={})=>{
 const payload=Buffer.from(JSON.stringify({version:1,batchDigest:createHash('sha256').update(envelope.payload).digest('hex'),selected:1,added:1,already_present:0,approved:0,messages_sent:0,...overrides})).toString('base64url');
 return {payload,signature:createHmac('sha256',Buffer.from(key,'hex')).update('blitz-sherlock-quote-v1:ack:'+payload).digest('hex')};
};
test('bridge configuration is opt-in, owner scoped and HTTPS only',()=>{
 const env={SHERLOCK_QUOTE_BRIDGE_KEY:key,SHERLOCK_QUOTE_OWNER_UID:'owner',SHERLOCK_QUOTE_BRIDGE_URL:config.url};
 assert.deepEqual(transferConfig('owner',env),config);
 for(const x of [{...env,SHERLOCK_QUOTE_BRIDGE_URL:'http://example.test/quote-bridge'},{...env,SHERLOCK_QUOTE_BRIDGE_KEY:'bad'},{...env,SHERLOCK_QUOTE_BRIDGE_URL:'https://example.test/quote-bridge?x=1'}])assert.throws(()=>transferConfig('owner',x));
 assert.throws(()=>transferConfig('other',env));assert.throws(()=>transferConfig('owner',{}));
});
test('only bound signed receipt acknowledgement validates',()=>{
 const e=signedQuoteEnvelope(receipts,key,now);
 assert.equal(verifyQuoteAcknowledgement(ack(e),e,key,1).status,'verified');
 for(const bad of [{...ack(e),signature:'0'.repeat(64)},ack(e,{messages_sent:1}),ack(e,{batchDigest:'a'.repeat(64)}),ack(e,{added:0}),ack(e,{approved:1})])assert.throws(()=>verifyQuoteAcknowledgement(bad,e,key,1));
});
test('transport refuses redirects, validates acknowledgement and bounds response',async()=>{
 const result=await transferReviewedQuotes(receipts,config,{now,fetcher:async(url,options)=>{
  assert.equal(url,config.url);assert.equal(options.redirect,'error');assert.equal(options.method,'POST');
  return new Response(JSON.stringify(ack(JSON.parse(options.body))),{status:200});
 }});
 assert.deepEqual(result,{status:'verified',selected:1,added:1,alreadyPresent:0,contactAuthorized:false,messagesSent:0});
 await assert.rejects(transferReviewedQuotes(receipts,config,{now,fetcher:async()=>new Response('x'.repeat(9000),{status:200})}));
 await assert.rejects(transferReviewedQuotes(receipts,config,{now,fetcher:async()=>new Response('{}',{status:503})}));
});
