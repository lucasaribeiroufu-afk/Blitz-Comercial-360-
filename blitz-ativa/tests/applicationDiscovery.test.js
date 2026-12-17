import test from 'node:test';
import assert from 'node:assert/strict';
import {applicationQueries,applicationEvidence} from '../applicationDiscovery.js';
import {config} from '../config.js';
import {extract} from '../extract.js';
import {discover,discoveryPlan} from '../discovery.js';
const input=config({query:'sulfato de alumínio líquido 25%',audience:'both'});
test('application search has independent terms and preserves first two audience slots',()=>{
 assert.ok(applicationQueries(input).some(q=>q.query.includes('tratamento de agua')&&!q.query.includes('sulfato')));
 assert.equal(discoveryPlan(input)[0].purpose,'business_demand');
 assert.equal(discoveryPlan(input)[1].purpose,'consumer_demand');
 assert.equal(applicationEvidence('estação de tratamento de água',input),'estacao de tratamento de agua');
 assert.equal(applicationEvidence('futebol',input),null);
});
test('original company page supplies application evidence without product mention',()=>{
 const html='<script type="application/ld+json">'+JSON.stringify({'@type':'Organization',name:'Fixture ETA',url:'https://example.org/'})+'</script><p>Operamos uma estação de tratamento de água.</p>';
 const r=extract(html,'https://example.org/',input);
 assert.equal(r.records.length,1);
 assert.equal(r.records[0].buyerRole,'potential_consumer');
 assert.equal(r.records[0].applicationEvidence.term,'estacao de tratamento de agua');
 assert.equal(r.records[0].recordType,'potential_company');
 assert.equal(extract(html.replace('estação de tratamento de água','loja de calçados'),'https://example.org/',input).records.length,0);
});
test('application search snippets only discover sources, not buyers',async()=>{
 const cursor=discoveryPlan(input).findIndex(x=>x.purpose==='potential_consumer');
 const r=await discover(input,{cursor,maxQueries:1,searxUrl:'https://search.example/',read:async()=>({status:200,body:JSON.stringify({results:[{url:'https://eta-fixture.example-domain.com/',title:'Estação de tratamento de água'},{url:'https://unrelated.example/',title:'Futebol'}]})})});
 assert.deepEqual(r.sources,['https://eta-fixture.example-domain.com/']);assert.equal(r.records,undefined);
});
