import test from 'node:test';
import assert from 'node:assert/strict';
import {quoteEnvironment,commercialQuoteOrigin,isCommercialQuote,summarizeCommercialQuotes,buildCommercialQuoteBatch} from '../src/server/quoteOrigin.js';
const now=Date.parse('2026-12-29T12:00:00.000Z');
const valid=(origin=commercialQuoteOrigin(),digit='a')=>({quoteOrigin:origin,
 quoteEvidence:{version:1,source:'first_party_quote',sourceKey:digit.repeat(64),product:'Test only',quantity:1,requestedAt:new Date(now-1000).toISOString(),entityType:'pf',entityTypeBasis:'self_declared'}});
test('runtime and explicit operator scope must agree',()=>{
 assert.equal(quoteEnvironment({VERCEL_ENV:'production',BLITZ_QUOTE_ENVIRONMENT:'production'}),'commercial');
 assert.equal(quoteEnvironment({VERCEL_ENV:'preview',BLITZ_QUOTE_ENVIRONMENT:'staging'}),'staging');
 for(const env of [{},{VERCEL_ENV:'production'},{BLITZ_QUOTE_ENVIRONMENT:'production'},{VERCEL_ENV:'preview',BLITZ_QUOTE_ENVIRONMENT:'production'},{VERCEL_ENV:'production',BLITZ_QUOTE_ENVIRONMENT:'staging'}])assert.equal(quoteEnvironment(env),'unknown');
});
test('origin schema is strict: no missing or ambiguous labels',()=>{
 assert.equal(isCommercialQuote(valid()),true);
 for(const origin of [null,{}, {version:1,environment:'staging',method:'server_quote_intake'}, {...commercialQuoteOrigin(),extra:true}, {...commercialQuoteOrigin(),version:'1'}])assert.equal(isCommercialQuote(valid(origin)),false);
 assert.equal(isCommercialQuote({quoteEvidence:valid().quoteEvidence}),false);
});
test('metrics separate origin quarantine from invalid and preserve bounded aggregate',()=>{
 const rows=[valid(),valid(null,'b'),valid({version:1,environment:'staging',method:'server_quote_intake'},'c'),{...valid(commercialQuoteOrigin(),'d'),quoteEvidence:null}];
 const r=summarizeCommercialQuotes(rows,{now,truncated:true});
 assert.equal(r.scanned,4);assert.equal(r.originExcluded,2);assert.equal(r.valid,1);assert.equal(r.invalid,1);
 assert.equal(r.recent30d,1);assert.equal(r.entityTypes.pf,1);assert.equal(r.truncated,true);assert.equal(r.contactAuthorized,false);
 assert.equal(r.scope,'commercial_review');assert.equal(JSON.stringify(r).includes('Test only'),false);
});
test('mixed export fails closed and accepted receipt preserves exact v1 projection',()=>{
 const rows=buildCommercialQuoteBatch([valid()],now);
 assert.equal(Object.keys(rows[0]).length,11);assert.equal(rows[0].quoteOrigin,undefined);assert.equal(rows[0].contactAuthorized,false);
 assert.throws(()=>buildCommercialQuoteBatch([valid(),valid(null,'b')],now));
 assert.throws(()=>buildCommercialQuoteBatch([valid({version:1,environment:'staging',method:'server_quote_intake'})],now));
});
