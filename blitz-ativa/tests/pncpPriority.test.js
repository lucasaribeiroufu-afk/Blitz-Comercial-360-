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

test('GPT PNCP seed verifies official identity and items before national scan',async()=>{
 const calls=[];
 const read=async url=>{
  const u=new URL(url);calls.push(u.pathname);
  if(u.pathname.endsWith('/compras/2026/2'))return {status:200,body:JSON.stringify(notice(2,'Produtos químicos'))};
  if(u.pathname.endsWith('/compras/2026/2/itens'))return {status:200,body:JSON.stringify([{numeroItem:6,descricao:'Sulfato de alumínio líquido isento de ferro',quantidade:25000,unidadeMedida:'kg',valorUnitarioEstimado:4.46}])};
  return {status:200,body:JSON.stringify({data:[],totalPaginas:0})};
 };
 const result=await procurement({location:'Brasil',query:'sulfato de alumínio líquido isento de ferro',sources:['https://pncp.gov.br/app/editais/12345678000199/2026/2','https://other.example/app/editais/12345678000199/2026/3'],pncpPages:1},{read,now,delayMs:0});
 assert.equal(calls[0],'/api/pncp/v1/orgaos/12345678000199/compras/2026/2');
 assert.equal(calls[1],calls[0]+'/itens');
 assert.equal(result.records.length,1);
 assert.equal(result.reports[0].strategy,'direct_notice');
 assert.equal(result.records[0].quantity,25000);
});
test('GPT PNCP seed rejects mismatching official identity',async()=>{
 const result=await procurement({location:'Brasil',query:'sulfato',sources:['https://pncp.gov.br/app/editais/12345678000199/2026/2'],pncpPages:1},{now,delayMs:0,read:async url=>({status:200,body:JSON.stringify(url.includes('/compras/')?notice(3,'Sulfato'):{data:[],totalPaginas:0})})});
 assert.equal(result.records.length,0);assert.equal(result.reports[0].status,'failed');
});

test('PNCP permits only bounded same-resource HTTPS redirects',async()=>{
 const calls=[];
 const result=await procurement({location:'Brasil',query:'sulfato',sources:['https://pncp.gov.br/app/editais/12345678000199/2026/2'],pncpPages:1},{now,delayMs:0,read:async url=>{
  calls.push(url);
  if(url.endsWith('/compras/2026/2'))return {status:301,headers:{location:url+'/'}};
  if(url.endsWith('/compras/2026/2/'))return {status:200,body:JSON.stringify(notice(2,'Sulfato'))};
  if(url.includes('/itens'))return {status:200,body:JSON.stringify([{numeroItem:1,descricao:'Sulfato'}])};
  return {status:200,body:JSON.stringify({data:[],totalPaginas:0})};
 }});
 assert.equal(result.records.length,1);assert.equal(calls[1],calls[0]+'/');
});
test('PNCP rejects redirects to other origins or resources',async()=>{
 const calls=[];
 const result=await procurement({location:'Brasil',query:'sulfato',sources:['https://pncp.gov.br/app/editais/12345678000199/2026/2'],pncpPages:1},{now,delayMs:0,read:async url=>{
 calls.push(url);return url.includes('/compras/')?{status:301,headers:{location:'https://other.example/private'}}:{status:200,body:JSON.stringify({data:[],totalPaginas:0})};
 }});
 assert.equal(result.records.length,0);assert.equal(result.reports[0].status,'failed');assert.ok(calls.every(u=>u.startsWith('https://pncp.gov.br/')));
});

test('PNCP accepts same-origin gateway alias only for identical resource',async()=>{
 const calls=[];
 const result=await procurement({location:'Brasil',query:'sulfato',sources:['https://pncp.gov.br/app/editais/12345678000199/2026/2'],pncpPages:1},{now,delayMs:0,read:async url=>{
 calls.push(url);
 if(url.includes('/api/pncp/')&&url.endsWith('/compras/2026/2'))return {status:301,headers:{location:url.replace('/api/pncp/','/pncp-api/')}};
 if(url.includes('/pncp-api/'))return {status:200,body:JSON.stringify(notice(2,'Sulfato'))};
 if(url.includes('/itens'))return {status:200,body:JSON.stringify([{numeroItem:1,descricao:'Sulfato'}])};
 return {status:200,body:JSON.stringify({data:[],totalPaginas:0})};
 }});
 assert.equal(result.records.length,1);assert.ok(calls[1].includes('/pncp-api/'));
});

test('PNCP missing redirect location allows only a single canonical slash probe',async()=>{
 const calls=[];
 const result=await procurement({location:'Brasil',query:'sulfato',sources:['https://pncp.gov.br/app/editais/12345678000199/2026/2'],pncpPages:1},{now,delayMs:0,read:async url=>{
 calls.push(url);
 if(url.endsWith('/compras/2026/2'))return {status:301,headers:{}};
 if(url.endsWith('/compras/2026/2/'))return {status:200,body:JSON.stringify(notice(2,'Sulfato'))};
 if(url.includes('/itens'))return {status:200,body:JSON.stringify([{numeroItem:1,descricao:'Sulfato'}])};
 return {status:200,body:JSON.stringify({data:[],totalPaginas:0})};
 }});
 assert.equal(result.records.length,1);
 assert.equal(calls[1],calls[0]+'/');
});

test('PNCP consultation metadata fallback is bounded and verifies exact notice identity',async()=>{
 const calls=[];
 const read=async url=>{calls.push(url);if(url.includes('/api/pncp/')&&!url.includes('/itens')&&url.includes('/compras/'))return {status:404,headers:{}};if(url.includes('/api/consulta/')&&url.includes('/compras/'))return {status:200,body:JSON.stringify(notice(2,'Sulfato'))};if(url.includes('/itens'))return {status:200,body:JSON.stringify([{numeroItem:1,descricao:'Sulfato'}])};return {status:200,body:JSON.stringify({data:[],totalPaginas:0})};};
 const r=await procurement({location:'Brasil',query:'sulfato',sources:['https://pncp.gov.br/app/editais/12345678000199/2026/2'],pncpPages:1},{now,read,delayMs:0});
 assert.equal(r.records.length,1);assert.equal(r.reports[0].metadataRoute,'consulta_fallback');assert.ok(calls.every(u=>new URL(u).origin==='https://pncp.gov.br'));
});
