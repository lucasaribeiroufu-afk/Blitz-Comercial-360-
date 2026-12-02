import test from 'node:test';
import assert from 'node:assert/strict';
import {productRelevant,discoveryRelevant} from '../relevance.js';
import {discoveryPlan} from '../discovery.js';
const input={query:'sulfato de alumínio líquido isento de ferro',alternatives:[],location:'Brasil',audience:'both',wide:true};
test('broad discovery retains relevant incomplete descriptions without relaxing qualification',()=>{
 const snippet='Pregão para aquisição de sulfato de alumínio';
 assert.equal(discoveryRelevant(snippet,input),true);
 assert.equal(productRelevant(snippet,input),false);
 assert.equal(discoveryRelevant('Aquisição de sulfato de cobre',input),false);
});
test('free product search retains generic behavior and broad procurement query is prioritized',()=>{
 assert.equal(discoveryPlan(input)[0].purpose,'broad_procurement_discovery');
 assert.equal(discoveryRelevant('Tinta térmica',{query:'tinta térmica'}),true);
 assert.equal(discoveryRelevant('Sulfato de alumínio',{query:'tinta térmica'}),false);
});
