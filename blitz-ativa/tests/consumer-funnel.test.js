import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../config.js';
import {discoveryPlan} from '../discovery.js';
import {extract} from '../extract.js';
import {socialEvidence} from '../social.js';
import {contextualSignal} from '../signals.js';
import {consumerFunnel} from '../consumerFunnel.js';
const now=Date.parse('2026-12-17T12:00:00Z');
const input=config({query:'tinta impermeabilizante',audience:'b2c',location:'Brasil'});
const url='https://fixture.example/post';
const comment=(author,text='Quero comprar tinta impermeabilizante')=>({'@type':'Comment',text,author,datePublished:'2026-12-17T11:00:00Z',url});
const html=x=>'<script type="application/ld+json">'+JSON.stringify(x)+'</script>';
test('B2C first wave is independently focused on commercial questions forums and social',()=>{
 assert.deepEqual(discoveryPlan(input).slice(0,4).map(x=>x.purpose),['consumer_demand','consumer_quote','consumer_forum','consumer_social']);
 assert.deepEqual(discoveryPlan({...input,audience:'both'}).slice(0,2).map(x=>x.purpose),['business_demand','consumer_demand']);
});
test('linked structured author is resolved rather than losing a declared individual',()=>{
 const person={'@type':'Person','@id':'#author',name:'Fixture'};
 const row=extract(html({'@graph':[comment({'@id':'#author'}),person]}),url,input,now).records[0];
 assert.equal(row.entityType,'pf');assert.equal(row.entityTypeBasis,'declared_source_type');
});
test('untyped public authors stay unknown; organizations do not enter B2C',()=>{
 const row=extract(html(comment({name:'Fixture'})),url,input,now).records[0];
 assert.equal(row.entityType,'unknown');assert.equal(row.reviewRequired,true);
 assert.equal(extract(html(comment({'@type':'Organization',name:'Fixture'})),url,input,now).records.length,0);
 assert.equal(extract(html(comment({name:'Fixture'})),url,{...input,audience:'b2b'},now).records.length,0);
});
test('public API usernames alone cannot verify a person or company',()=>{
 const row=socialEvidence([{name:'Fixture',text:'Quero comprar tinta impermeabilizante',sourceUrl:url,publishedAt:'2026-12-17T11:00:00Z'}],input,now)[0];
 assert.equal(row.entityType,'unknown');assert.equal(row.reviewRequired,true);
});
test('consumer contextual language is detected, not seller or expired purchase',()=>{
 for(const phrase of ['Me passa o valor?','Tem pronta entrega?','Vocês entregam em Recife?','Pode me mandar o orçamento?','Quanto fica?']){
  assert.equal(contextualSignal(phrase,'Tinta impermeabilizante',input.query)?.type,'price_question',phrase);
 }
 for(const phrase of ['Vendo, tem pronta entrega','Já comprei, quanto fica?','Que lindo!','Não quero comprar']){
  assert.equal(contextualSignal(phrase,'Tinta impermeabilizante',input.query),null,phrase);
 }
 assert.equal(contextualSignal('Me passa o valor?','Geladeira',input.query),null);
});
test('consumer metrics deduplicate, distinguish recency and exclude PII and non-buying events',()=>{
 const base={entityType:'pf',entityTypeBasis:'declared_source_type',verificationStatus:'source_observed',recordType:'purchase_mention',publishedAt:'2026-12-17T11:00:00Z',publishedPrecision:'instant',name:'Fixture',intent:'PRIVATE FIXTURE',profileUrl:url};
 const output=consumerFunnel([{...base,key:'a'},{...base,key:'a'},{...base,key:'b',entityType:'unknown',publishedAt:'2026-12-12T11:00:00Z'},{...base,key:'c',recordType:'past_purchase'},{...base,key:'d',entityType:'pj'}],now);
 assert.deepEqual(output,{pfDeclared:2,pjDeclared:1,unknown:1,consumerReview:2,consumerFresh24h:1,consumerFresh7d:2,consumerCurrent30d:2,consumerTimeUncertain:0,consumerHistoricalOrNonBuying:1,approved:0});
 const serialized=JSON.stringify(output);assert.ok(!serialized.includes('PRIVATE'));assert.ok(!serialized.includes(url));assert.ok(!serialized.includes('Fixture'));
});

test('day-only date cannot be counted as a last-24-hours publication',()=>{
 const post=comment({'@type':'Person',name:'Fixture'});post.datePublished='2026-12-17';
 const row=extract(html(post),url,input,now).records[0];
 assert.equal(row.publishedPrecision,'day');
 const output=consumerFunnel([row],now);
 assert.equal(output.consumerCurrent30d,1);
 assert.equal(output.consumerTimeUncertain,1);
 assert.equal(output.consumerFresh24h,0);
});
