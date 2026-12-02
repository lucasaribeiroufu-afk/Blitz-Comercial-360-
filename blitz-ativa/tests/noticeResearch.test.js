import test from 'node:test';
import assert from 'node:assert/strict';
import {noticeResearch} from '../noticeResearch.js';
const input={query:'sulfato de alumínio líquido isento de ferro',alternatives:[]};
const doc={url:'https://example.org/edital',body:'Pregão eletrônico. Órgão contratante: Prefeitura Municipal de Exemplo; Objeto: sulfato de alumínio líquido isento de ferro.',fetchedAt:'2026-12-02T00:00:00Z'};
test('explicit institutional buyer is identified but not promoted to confirmed purchase',()=>{
 const rows=noticeResearch([doc,doc],input);
 assert.equal(rows.length,1);assert.equal(rows[0].businessName,'Prefeitura Municipal de Exemplo');
 assert.equal(rows[0].purchaseIntent,'not_assessed');assert.equal(rows[0].noticeEvidence.deadlineVerified,false);
});
test('publisher, individual or incompatible product is not an institutional buyer',()=>{
 assert.equal(noticeResearch([{...doc,body:'Pregão eletrônico. Portal de compras. sulfato de alumínio líquido isento de ferro.'},{...doc,body:'Pregão eletrônico. Contratante: João Exemplo; Objeto: sulfato de alumínio líquido isento de ferro.'},{...doc,body:'Pregão eletrônico. Órgão contratante: Prefeitura Municipal de Exemplo; Objeto: cloreto de sódio.'}],input).length,0);
});
