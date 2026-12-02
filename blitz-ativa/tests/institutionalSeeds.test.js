import test from 'node:test';
import assert from 'node:assert/strict';
import {institutionalSeeds} from '../institutionalSeeds.js';
import {run} from '../runner.js';
import {config} from '../config.js';
test('institutional hints are scoped to application, region and audience',()=>{
 const input={query:'sulfato de alumínio 25%',location:'Brasil',audience:'both'};
 assert.equal(institutionalSeeds(input).length,4);
 assert.equal(institutionalSeeds({...input,location:'Uberlândia - MG'}).length,2);
 assert.deepEqual(institutionalSeeds({...input,location:'Recife - PE'}),[]);
 assert.deepEqual(institutionalSeeds({...input,audience:'b2c'}),[]);
 assert.deepEqual(institutionalSeeds({...input,query:'tinta térmica'}),[]);
});
test('institutional source hints do not automatically become leads',async()=>{
 const input=config({query:'sulfato de alumínio',audience:'both',pncp:false,maxPages:1});
 const r=await run(input,{discover:async()=>({sources:[],reports:[]}),delayMs:0,read:async url=>({status:200,headers:{},body:url.endsWith('robots.txt')?'':'<p>Sem evidência comercial</p>'})});
 assert.equal(r.records.length,0);
 assert.equal(r.report.institutionalSeeds.length,4);
});
