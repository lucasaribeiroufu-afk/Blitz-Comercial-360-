import test from 'node:test';
import assert from 'node:assert/strict';
import {createDiscoveryCache} from '../discoveryCache.js';
import {discover} from '../discovery.js';
import {config} from '../config.js';
const fixture={results:[{url:'https://product-fixture.example-domain.com/product',title:'Sulfato de alumínio líquido isento de ferro'}]};
test('cache expires and preserves source timestamp',()=>{
 let t=0;const c=createDiscoveryCache({ttlMs:100,now:()=>t});
 c.set('q',fixture,'original');assert.equal(c.get('q').retrievedAt,'original');
 t=100;assert.equal(c.get('q'),null);
});
test('cache does not share state or cache empty or partial responses',()=>{
 const a=createDiscoveryCache(),b=createDiscoveryCache();
 a.set('q',fixture,'original');assert.equal(b.get('q'),null);
 a.set('empty',{results:[]},'original');assert.equal(a.get('empty'),null);
 a.set('partial',{...fixture,unresponsive_engines:['fixture']},'original');assert.equal(a.get('partial'),null);
});
test('cache enforces capacity and prevents mutation of stored observations',()=>{
 const c=createDiscoveryCache({maxEntries:1});
 c.set('a',fixture,'original');c.set('b',fixture,'original');
 assert.equal(c.get('a'),null);
 c.get('b').data.results[0].title='changed';
 assert.equal(c.get('b').data.results[0].title,fixture.results[0].title);
});
test('repeated discovery in same scoped cache avoids an external request',async()=>{
 let calls=0;const cache=createDiscoveryCache();
 const input=config({query:'sulfato de alumínio líquido isento de ferro',location:'Brasil',audience:'both'});
 const opts={cache,searxUrl:'https://search.example/',maxQueries:1,delayMs:0,read:async()=>{calls++;return {status:200,body:JSON.stringify(fixture)};}};
 const a=await discover(input,opts);const b=await discover(input,opts);
 assert.equal(calls,1);assert.equal(b.reports[0].cacheHit,true);
 assert.equal(b.reports[0].retrievedAt,a.reports[0].retrievedAt);
});
