import test from 'node:test';
import assert from 'node:assert/strict';
import {semanticCore,coreMatches} from '../semanticCore.js';
import {discoveryRelevant,productRelevant} from '../relevance.js';
import {procurement} from '../pncp.js';
test('multiple product families expand without documentation or chemical substitution',()=>{
 for(const [query,hit,miss] of [
 ['tinta impermeabilizante branca 18 litros','tinta impermeabilizante','tinta automotiva'],
 ['piso antiderrapante para bovinos','piso antiderrapante','piso ceramico'],
 ['hipoclorito de sodio 12%','hipoclorito de sodio','hipoclorito de calcio'],
 ['bomba hidraulica industrial','bomba hidraulica','bomba de aquario'],
 ['shampoo pet concentrado','shampoo pet','shampoo humano']]){
 assert.ok(semanticCore(query));assert.ok(discoveryRelevant(hit,{query}));assert.equal(coreMatches(miss,query),false);
 }
 assert.equal(semanticCore('produto desconhecido'),null);
 assert.equal(productRelevant('hipoclorito de sodio',{query:'hipoclorito de sodio 12%'}),false);
});
test('PNCP complementary specification is preserved; core match never confirms compatibility',async()=>{
 const n={numeroControlePNCP:'12345678000199-1-2/2026',orgaoEntidade:{razaoSocial:'Fixture'},unidadeOrgao:{municipioNome:'Exemplo',ufSigla:'MG'},dataPublicacaoPncp:'2026-12-01T09:00:00',dataAberturaProposta:'2026-12-01T09:00:00',dataEncerramentoProposta:'2026-12-10T09:00:00'};
 const read=async url=>({status:200,body:JSON.stringify(url.includes('/itens')?[{numeroItem:1,descricao:'Sulfato de alumínio',informacaoComplementar:'Forma líquida, teor não informado'}]:url.includes('/compras/')?n:{data:[],totalPaginas:0})});
 const r=await procurement({location:'Brasil',query:'sulfato de alumínio líquido isento de ferro',sources:['https://pncp.gov.br/app/editais/12345678000199/2026/2'],pncpPages:1},{read,now:Date.parse('2026-12-02T12:00:00Z'),delayMs:0});
 assert.equal(r.records.length,1);assert.equal(r.records[0].technicalCompatibility,'not_assessed');assert.equal(r.records[0].productMatch,'semantic_core');assert.match(r.records[0].intent,/teor não informado/);
});
