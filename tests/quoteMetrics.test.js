import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeQuoteRecords,buildReviewedQuoteBatch} from '../src/server/quoteMetrics.js';
import {quoteIntent} from '../src/server/quoteIntent.js';
const now=Date.parse('2026-12-19T20:00:00.000Z');
const record=(age,type='pf',digit='a')=>{
 const requestedAt=new Date(now-age*86400000).toISOString();
 return {name:'DO NOT EXPORT',email:'private@example.test',quoteEvidence:{version:1,source:'first_party_quote',sourceKey:digit.repeat(64),product:'Produto teste',quantity:1,requestedAt,entityType:type,entityTypeBasis:type==='unknown'?'unconfirmed':'self_declared'},quoteIntent:quoteIntent({horizon:'within_7_days',channel:'email',requestedAt})};
};
test('metrics separate freshness, self-declared entity, historical priority and invalid records',()=>{
 const a=record(1),b={...record(15,'pj','b'),quoteReturnRevokedAt:'2026-12-19T00:00:00.000Z'},c=record(31,'unknown','c'),d=record(-1,'pf','d'),e=record(0,'unknown','e');e.quoteIntent.priority='low';
 const r=summarizeQuoteRecords([a,b,c,d,e,null],{now,truncated:true});
 assert.deepEqual(r,{scanned:6,valid:4,invalid:2,recent30d:3,recent7d:2,expired:1,entityTypes:{pf:1,pj:1,unknown:1},historicalPriority:{high:2,medium:0,low:0,unclassified:0},invalidPriority:1,revocationRecorded:1,truncated:true,limit:500,contactAuthorized:false});
 assert.ok(!JSON.stringify(r).includes('private@example.test'));
 assert.ok(!JSON.stringify(r).includes('Produto teste'));
});
test('reviewed batches preserve exact v1 contract and reject stale, future, duplicate and malformed evidence',()=>{
 const a=record(1),b=record(2,'pj','b');const rows=buildReviewedQuoteBatch([a,b],now);
 assert.equal(rows.length,2);assert.equal(Object.keys(rows[0]).length,11);
 assert.equal(rows[1].entityType,'pj');assert.equal(rows[0].contactAuthorized,false);
 assert.ok(!JSON.stringify(rows).includes('private@example.test'));
 for(const invalid of [[a,a],[record(31)],[record(-1)],[null],[],[...Array(101)].map(()=>a)])assert.throws(()=>buildReviewedQuoteBatch(invalid,now));
 const bad=record(1);bad.quoteEvidence.requestedAt='2026-02-30T00:00:00.000Z';assert.throws(()=>buildReviewedQuoteBatch([bad],now));
});
