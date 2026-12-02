import test from 'node:test';
import assert from 'node:assert/strict';
import {plan,AGRO_EXAMPLE} from './planner.mjs';
test('covers diverse demand dimensions',()=>{const q=plan({product:'WayAgro Firme',region:'Brasil',expansion:AGRO_EXAMPLE});assert.equal(new Set(q.map(x=>x.dimension)).size,7);assert(q.some(x=>x.term==='vacas escorregando'));assert(q.every(x=>x.evidenceRequired));});
test('bounded unique queries',()=>{const q=plan({product:'piso',expansion:AGRO_EXAMPLE,maxQueries:5});assert.equal(q.length,5);assert.equal(new Set(q.map(x=>x.query)).size,5);});
test('arbitrary products and fallback',()=>assert.equal(plan({product:'produto novo'}).length,1));
test('invalid inputs rejected',()=>assert.throws(()=>plan({product:''})));
