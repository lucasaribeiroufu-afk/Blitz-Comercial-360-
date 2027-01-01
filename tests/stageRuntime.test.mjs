import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {crawlReviewedPage,projectPageText} from '../render-stage/reviewed-page.mjs';
import {liveBusinessRadar} from '../render-stage/business-radar.mjs';
const require=createRequire(import.meta.url);
test('all direct external modules resolve to isolated runtime',async()=>{
 const root=fileURLToPath(new URL('../node_modules/',import.meta.url));
 // Postgres is deliberately installed only in the stage dependency closure.
 const names=root.endsWith('/.stage-runtime/node_modules/')?['robots-parser','postgres']:['robots-parser'];
 for(const name of names){
  const physical=await realpath(require.resolve(name));
  assert.ok(physical.startsWith(root),physical);
 }
});
test('real collector parses HTML with the locked dependencies; no production services',async()=>{
 const at=Date.now();
 const result=await liveBusinessRadar({query:'gel para massagem 5 kg',location:'Uberlândia - MG'},{
  crawlPages:(options,settings)=>crawlReviewedPage(options,{...settings,delayMs:0,read:async url=>{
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

test('projection never treats scripts, comments, attributes or raw content as evidence',()=>{
 const d=projectPageText('<html><title>Empresa</title><body><!-- falso --><div data-name="falso">Clínica</div><script>falso</script><style>falso</style><template>falso</template><p>Uberl&acirc;ndia</p></body></html>');
 assert.doesNotMatch(d.body,/falso/);
 assert.match(d.body,/Uberlândia/);
 assert.throws(()=>projectPageText('<script>conteúdo sem fechamento'));
 assert.throws(()=>projectPageText('x'.repeat(1500001)));
});
test('reader refuses robots disallow and cross-origin redirect without retrieving other hosts',async()=>{
 const opt={sources:['https://example.org/'],maxPages:1,maxDepth:0,discover:false};
 let seen=[];
 let r=await crawlReviewedPage(opt,{delayMs:0,read:async url=>{seen.push(url);return {status:200,body:'User-agent: *\nDisallow: /',headers:{}}}});
 assert.equal(r.pages[0].status,'blocked');assert.deepEqual(seen,['https://example.org/robots.txt']);
 seen=[];
 r=await crawlReviewedPage(opt,{delayMs:0,read:async url=>{seen.push(url);return url.endsWith('/robots.txt')?{status:404,headers:{},body:''}:{status:302,headers:{location:'https://example.net/'},body:''}}});
 assert.equal(r.pages[0].status,'blocked');assert.equal(seen.length,2);
});
