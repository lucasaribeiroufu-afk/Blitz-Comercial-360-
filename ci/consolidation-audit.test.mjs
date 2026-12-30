import test from 'node:test';
import assert from 'node:assert/strict';
import {compatibleProduct,productRadar,productRadarEnabled} from '../src/server/productRadar.js';

const query='gel para massagem 5 kg';
const positives=[
 'gel para massagem 5 kg','gel para massagens 5kg','gel para massoterapia 5 kg',
 'gel para massagem 5000 g','gel para massagem 5.000 g','gel para massagem 5 quilos',
 'gel para massagem 5,0 kg','gel para massagem 5 quilogramas',
 'gel para massagens 5000 gramas','gel para massagem 5 kg sem álcool',
 'gel para massagem 5 kg, não indicado para ultrassom',
 'gel para massagem 5 kg (uso profissional)',
];
const negatives=[
 'gel não indicado para massagem 5 kg','gel para massagem 5 kg, item exclusivo para demonstração sem venda',
 'gel para massagem 5 L','gel para massagem 5 g','gel para massagem 500 g',
 'gel para massagem 1 kg','gel para massagem 50 kg','gel para massagem 5 kg ou 1 kg',
 'gel para ultrassom 5 kg','creme para massagem 5 kg','gel para massagem sem especificação',
 'gel para massagem 5 kg, não recomendado para massoterapia',
 'gel para massagem 5 kg, não utilizar para massagem','gelo para massagem 5 kg',
 'gel para massagem 5 kg, amostra grátis','gel para massagem 5 kg, não comercializável',
 'gel para massagem 5,5 kg','gel para massagem 5 mg',
 'gel para massagem 5 kg e 100 g','gel para massagem 5 kg, proibido para massagem'
];
for(const description of positives) test('positive: '+description,()=>assert.equal(compatibleProduct(query,description),true));
for(const description of negatives) test('negative: '+description,()=>assert.equal(compatibleProduct(query,description),false));
const now=Date.parse('2026-12-30T23:00:00Z');
const notice={numeroControlePNCP:'12345678901234-1-000001/2026',orgaoEntidade:{razaoSocial:'Entidade sintética'},unidadeOrgao:{municipioNome:'Uberlândia',ufSigla:'MG'},dataAberturaProposta:'2026-12-29T10:00:00Z',dataPublicacaoPncp:'2026-12-28T10:00:00Z',dataEncerramentoProposta:'2027-01-05T10:00:00Z',situacaoCompraNome:'Divulgada no PNCP',situacaoCompraId:1,objetoCompra:'Gel para massagens'};
const item={numeroItem:1,descricao:'gel para massoterapia 5000 g',situacaoCompraItemNome:'Em andamento',situacaoCompraItemId:1};
const json=x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
async function run(n=notice,i=item){let calls=0;return productRadar({query,location:'Brasil'},{now,transport:async()=>++calls===1?json({data:[n]}):json([i])});}
test('known open status and equivalence return review-only candidate',async()=>{const r=await run();assert.equal(r.publicDemand.candidates.length,1);assert.equal(r.publicDemand.candidates[0].purchaseConfirmed,false);assert.equal(r.publicDemand.candidates[0].contactAuthorized,false);assert.equal(r.voluntaryQuotes.counts,null)});
test('unknown or missing notice status is not an opportunity',async()=>{for(const n of [{...notice,situacaoCompraNome:undefined,situacaoCompraId:undefined},{...notice,situacaoCompraNome:'Desconhecida',situacaoCompraId:undefined},{...notice,situacaoCompraId:4}]){const r=await run(n,{...item,descricao:query});assert.equal(r.publicDemand.candidates.length,0)}});
test('unknown or conflicting item status is not an opportunity',async()=>{for(const i of [{...item,descricao:query,situacaoCompraItemNome:undefined,situacaoCompraItemId:undefined},{...item,descricao:query,situacaoCompraItemNome:'Desconhecido',situacaoCompraItemId:undefined},{...item,descricao:query,situacaoCompraItemId:2}]){const r=await run(notice,i);assert.equal(r.publicDemand.candidates.length,0)}});
test('staging branch must be explicit',()=>{const env={BLITZ_D101_RADAR_ENABLED:'1',VERCEL_ENV:'preview',BLITZ_QUOTE_ENVIRONMENT:'staging'};assert(!productRadarEnabled(env));assert(!productRadarEnabled({...env,VERCEL_GIT_COMMIT_REF:'unrelated'}));assert(productRadarEnabled({...env,VERCEL_GIT_COMMIT_REF:'d101-product-radar-staging'}));assert(!productRadarEnabled({...env,VERCEL_GIT_COMMIT_REF:'d101-product-radar-staging',VERCEL_ENV:'production'}))});
