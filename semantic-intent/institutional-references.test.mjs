import test from 'node:test';
import assert from 'node:assert/strict';
import {institutionalReferences} from './institutional-references.mjs';
const row=(url,extra={})=>({url,source:'SearXNG configurado',status:'discovered',retrievedAt:'2026-12-08T11:00:00Z',...extra});
test('only public institutional references, no inferred demand',()=>{
 const x=institutionalReferences({candidates:[row('https://www.gov.br/example'),row('https://www.gov.br/example'),row('https://gov.br.evil.example/'),row('https://www.gov.br/?token=secret'),row('https://www.gov.br/other',{source:'Mwmbl público'})]});
 assert.equal(x.length,1);assert.equal(x[0].reviewed,false);assert.equal(x[0].purchaseIntent,'not_assessed');
});
test('bounded results and valid retrieval date',()=>{
 assert.deepEqual(institutionalReferences({candidates:[...Array(20).fill(row('https://www.gov.br/',{retrievedAt:'invalid'})),row('https://www.gov.br/ok')]}),[]);
});
