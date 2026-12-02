import test from 'node:test';
import assert from 'node:assert/strict';
import {procurement} from '../pncp.js';
const now=Date.parse('2026-12-02T12:00:00Z');
const notice=(id,title)=>({numeroControlePNCP:`12345678000199-1-${id}/2026`,orgaoEntidade:{razaoSocial:'Órgão de teste'},unidadeOrgao:{municipioNome:'Exemplo',ufSigla:'MG'},dataPublicacaoPncp:'2026-12-01T09:00:00',dataAberturaProposta:'2026-12-01T09:00:00',dataEncerramentoProposta:'2026-12-10T09:00:00',objetoCompra:title});
test('PNCP prioritizes relevant notice, keeps scanning after transient item error and preserves prices',async()=>{
 const order=[];
 const read=async url=>{
  const u=new URL(url);
  if(!u.pathname.includes('/itens'))return {status:200,body:JSON.stringify({data:[notice(1,'Material de escritório'),notice(2,'Sulfato de alumínio líquido'),notice(3,'Material diverso')],totalPaginas:1})};
  const id=Number(u.pathname.split('/').at(-2));order.push(id);
  if(id===1)throw Error('Tempo limite da fonte.');
  return {status:200,body:JSON.stringify(id===2?[{numeroItem:1,descricao:'Sulfato de alumínio líquido sem ferro',quantidade:25000,unidadeMedida:'kg',valorUnitarioEstimado:4.46,valorTotal:111500}]:[])};
 };
 const r=await procurement({location:'Brasil',query:'sulfato de alumínio líquido isento de ferro',alternatives:['sulfato de alumínio líquido sem ferro'],pncpPages:1},{now,read,delayMs:0});
 assert.equal(order[0],2);assert.ok(order.includes(3));
 assert.equal(r.records.length,1);assert.equal(r.records[0].estimatedTotalPrice,111500);
 assert.ok(r.reports.some(x=>x.itemFailures===1&&x.itemsLimited));
});
