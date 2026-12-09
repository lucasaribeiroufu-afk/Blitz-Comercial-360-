import test from 'node:test';
import assert from 'node:assert/strict';
import {marketDemandQueries,MARKETS} from './market-demand.mjs';
test('arbitrary product reaches distinct economic segments without claiming buyer intent',()=>{
 const rows=marketDemandQueries({query:'sulfato de alumínio líquido isento de ferro',location:'Brasil',audience:'both'});
 assert.equal(rows.length,11);
 assert.equal(new Set(rows.map(r=>r.sector)).size,11);
 assert.ok(rows.every(r=>r.evidenceRequired&&r.query.includes('sulfato de alumínio') && r.query.includes('aluminium sulfate')));
 assert.ok(rows.some(r=>r.query.includes('etanol de milho')));
 assert.ok(rows.some(r=>r.query.includes('haras')));
 assert.ok(rows.some(r=>r.query.includes('fundo social')));
});
test('B2C preserves consumer scope and B2B regional scope',()=>{
 assert.deepEqual(marketDemandQueries({query:'produto',audience:'b2c'}),[]);
 assert.ok(marketDemandQueries({query:'produto',audience:'b2b',location:'Uberlândia, MG'}).every(r=>r.query.includes('Uberlândia, MG')));
 assert.deepEqual(marketDemandQueries({query:'',audience:'both'}),[]);
});

test('water-treatment chemicals prioritize relevant markets without dropping other sectors',()=>{
 const rows=marketDemandQueries({query:'sulfato de alumínio líquido isento de ferro',location:'Brasil',audience:'both'});
 assert.deepEqual(rows.slice(0,3).map(r=>r.sector),['water','public','chemical']);
 assert.equal(rows.length,11);
 assert.equal(marketDemandQueries({query:'produto genérico',audience:'both'})[0].sector,'bioenergy');
});

test('sulfate discovery broadens chemical aliases without altering generic products',()=>{
 const rows=marketDemandQueries({query:'sulfato de alumínio líquido isento de ferro',audience:'b2b',location:'MG'});
 assert.ok(rows.every(r=>r.evidenceRequired&&r.query.includes('"sulfato de alumínio"')&&r.query.includes('"sulfato aluminico"')&&r.query.includes('MG')));
 assert.ok(rows.every(r=>!r.query.includes('"sulfato de alumínio líquido isento de ferro"')));
 assert.ok(marketDemandQueries({query:'produto específico',audience:'both'}).every(r=>r.query.includes('"produto específico"')));
});
