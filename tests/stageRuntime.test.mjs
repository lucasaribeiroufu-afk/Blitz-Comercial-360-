import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {crawl} from '../blitz-ativa/crawler.js';
import {liveBusinessRadar} from '../render-stage/business-radar.mjs';
const require=createRequire(import.meta.url);
test('all direct external modules resolve to isolated runtime',async()=>{
 const root=fileURLToPath(new URL('../node_modules/',import.meta.url));
 for(const name of ['cheerio','libphonenumber-js/max','robots-parser']){
  const physical=await realpath(require.resolve(name));
  assert.ok(physical.startsWith(root),physical);
 }
});
test('real collector parses HTML with the locked dependencies; no production services',async()=>{
 const at=Date.now();
 const result=await liveBusinessRadar({query:'gel para massagem 5 kg',location:'Uberlândia - MG'},{
  crawlPages:(options,settings)=>crawl(options,{...settings,delayMs:0,read:async url=>{
   if(url.endsWith('/robots.txt'))return {status:200,body:'User-agent: *\nAllow: /',headers:{}};
   const name=url.includes('clinicacoluna360')?'Clínica Coluna 360°':url.includes('colunalab')?'Coluna Lab':'UDH';
   return {status:200,headers:{'content-type':'text/html'},body:'<!doctype html><html lang="pt"><head><title>'+name+'</title></head><body><main><h1>'+name+'</h1><p>Atendimento de fisioterapia em Uberlândia. Clínica com profissionais de fisioterapia e reabilitação.</p></main></body></html>'};
  }})
 });
 assert.equal(result.checks.length,3);
 assert.equal(result.candidates.length,3);
 assert.equal(result.purchaseConfirmed,false);
 assert.equal(result.contactAuthorized,false);
 assert.equal(result.commercialReady,false);
 assert.ok(Date.parse(result.observedAt)>=at);
});
