import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeProductivity} from '../sourceProductivity.js';

test('productive categories rank above unavailable categories',()=>{
 const rows=summarizeProductivity([
 {purpose:'industrial',status:'collected',examined:20,accepted:15},
 {purpose:'social',status:'failed'},
 {purpose:'social',status:'collected',examined:20,accepted:0}
 ]);
 assert.equal(rows[0].purpose,'industrial');
 assert.equal(rows[0].relevance,0.75);
 assert.equal(rows[1].availability,0.5);
 assert.equal(rows[0].qualificationMeasured,false);
});
test('cached responses do not inflate external productivity',()=>{
 const [row]=summarizeProductivity([
 {purpose:'industrial',status:'collected',examined:10,accepted:4},
 {purpose:'industrial',status:'collected',examined:10,accepted:4,cacheHit:true}
 ]);
 assert.equal(row.attempts,1);
 assert.equal(row.cacheHits,1);
 assert.equal(row.accepted,4);
});
test('accepted counts cannot exceed examined counts',()=>{
 const [row]=summarizeProductivity([{purpose:'test',status:'limited',examined:3,accepted:100}]);
 assert.equal(row.accepted,3);
 assert.equal(row.relevance,1);
 assert.equal(row.limited,1);
});
test('unavailable or empty categories do not claim commercial qualification',()=>{
 assert.deepEqual(summarizeProductivity([]),[]);
 const [row]=summarizeProductivity([{purpose:'test',status:'failed'}]);
 assert.equal(row.relevance,null);
 assert.equal(row.qualificationMeasured,false);
});
