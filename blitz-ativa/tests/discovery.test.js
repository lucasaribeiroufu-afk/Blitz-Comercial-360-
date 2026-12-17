import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../config.js';
import {discover, discoveryPlan} from '../discovery.js';
import {extract} from '../extract.js';
import {run} from '../runner.js';

const input = config({query:'tinta impermeabilizante',location:'Brasil',audience:'both'});
const now = Date.parse('2026-11-22T10:00:00Z');
const author = {'@type':'Person',name:'Autor público'};
const comment = text=>({'@type':'Comment',text,author,datePublished:'2026-11-21',url:'https://public-fixture.example-domain.com/comment/1'});
const html = object=>`<script type="application/ld+json">${JSON.stringify(object)}</script>`;

test('discovery reserves the first two queries for both audiences in a combined local search',()=>{
  const local = {...input,location:'Uberlândia - MG'};
  const [business,consumer] = discoveryPlan(local);
  assert.equal(business.purpose,'business_demand');
  assert.equal(consumer.purpose,'consumer_demand');
  for (const search of [business,consumer]) assert.ok(search.query.includes(`${local.query} ${local.location}`));
  assert.equal(discoveryPlan({...local,audience:'b2b'})[0].purpose,'business_demand');
  assert.equal(discoveryPlan({...local,audience:'b2c'})[0].purpose,'consumer_demand');
});

test('a product alone starts discovery and never qualifies search snippets',async()=>{
  assert.equal(input.discover,true);
  const result = await discover(input,{maxQueries:1,read:async()=>({status:200,body:JSON.stringify({results:[
    {url:'https://public-fixture.example-domain.com/post?utm_source=test',title:'Quero comprar tinta impermeabilizante'},
    {url:'https://public-fixture.example-domain.com/post',title:'Repeated'},
    {url:'http://private.example',title:'Invalid'},
  ]})})});
  assert.deepEqual(result.sources,['https://public-fixture.example-domain.com/post']);
  assert.equal(result.records,undefined);
  assert.equal(result.candidates[0].status,'discovered');
});

test('quota refusal stops discovery without rotating identities or endpoints',async()=>{
  let calls=0;
  const result=await discover(input,{read:async()=>{calls++;return {status:429,body:''};}});
  assert.equal(calls,1);assert.equal(result.reports[0].status,'blocked');
});

test('nested reply uses its parent product while preserving original evidence and date',()=>{
  const parent={'@type':'SocialMediaPosting',text:'Vendemos tinta impermeabilizante.',url:'https://public-fixture.example-domain.com/post',comment:[comment('Quero comprar esse produto!')]};
  const result=extract(html(parent),'https://public-fixture.example-domain.com/post',input,now);
  const record=result.records[0];
  assert.equal(record.recordType,'purchase_mention');
  assert.equal(record.intent,'Quero comprar esse produto!');
  assert.equal(record.reviewRequired,true);
  assert.equal(record.evidence.context.excerpt,parent.text);
  assert.equal(record.evidence.context.sourceUrl,parent.url);
  assert.equal(record.location,'');
});

test('ambiguous, unrelated, undated, cross-origin and negated replies cannot inherit purchase intent',()=>{
  for (const changes of [
    {text:'Quero comprar um carro'}, {text:'Não quero comprar esse produto'},
    {datePublished:undefined},
  ]) {
    const parent={'@type':'SocialMediaPosting',text:input.query,comment:[{...comment('Quero comprar'),...changes}]};
    assert.equal(extract(html(parent),'https://public-fixture.example-domain.com/post',input,now).records.length,0);
  }
  const parent={'@type':'SocialMediaPosting',text:'tinta impermeabilizante e tapete de borracha',comment:[comment('Quero comprar')]};
  assert.equal(extract(html(parent),'https://public-fixture.example-domain.com/post',{...input,alternatives:['tapete de borracha']},now).records.length,0);
  parent.url='https://other.example/post';parent.text=input.query;
  assert.equal(extract(html(parent),'https://public-fixture.example-domain.com/post',input,now).records.length,0);
});

test('price question in a seller thread remains a price question',()=>{
  const parent={'@type':'SocialMediaPosting',text:input.query,comment:[comment('Quanto custa?')]};
  assert.equal(extract(html(parent),'https://public-fixture.example-domain.com/post',input,now).records[0].recordType,'price_question');
});

test('microdata comment has its own author and date with scoped parent context',()=>{
  const page=`<article itemscope itemtype="https://schema.org/SocialMediaPosting"><h1 itemprop="headline">Tinta impermeabilizante</h1>
    <div itemscope itemtype="https://schema.org/Comment"><span itemprop="author">Autor público</span><time itemprop="datePublished" datetime="2026-11-21"></time><p itemprop="text">Quero comprar!</p></div></article>`;
  const record=extract(page,'https://public-fixture.example-domain.com/post',input,now).records[0];
  assert.equal(record.name,'Autor público');assert.equal(record.reviewRequired,true);
});

test('discovery success without readable pages is unavailable collection',async()=>{
  const result=await run({...input,pncp:false},{discover:async()=>({sources:[],candidates:[],reports:[{status:'collected'}]})});
  assert.equal(result.report.state,'unavailable');assert.equal(result.report.paidProviderCalls,0);
});


test('social links expand only product-related pages and remain behind destination robots',async()=>{
  const {crawl}=await import('../crawler.js');
  const calls=[];
  const result=await crawl({...input,sources:['https://public.example/'],maxPages:3,maxDepth:1},{delayMs:0,read:async url=>{
    calls.push(url);
    if(url === 'https://www.instagram.com/robots.txt') return {status:200,body:`User-agent: *\nDisallow: /`,headers:{}};
    if(url.endsWith('/robots.txt')) return {status:200,body:'',headers:{}};
    return {status:200,body:'<p>Tinta impermeabilizante</p><a href="https://www.instagram.com/publicbrand/">Marca</a>',headers:{}};
  }});
  assert.equal(calls.includes('https://www.instagram.com/publicbrand/'),false);
  assert.ok(result.pages.some(page=>page.status === 'blocked'));
});


test('unrelated indexed organizations do not become prospects for the requested product',()=>{
  const organization={'@type':'Organization',name:'Outro segmento',url:'https://public.example/'};
  assert.equal(extract(html(organization)+'<p>Posto de gasolina</p>','https://public.example/',input,now).records.length,0);
  assert.equal(extract(html(organization)+'<p>Tinta impermeabilizante</p>','https://public.example/',input,now).records.length,1);
});

test('authenticated SearXNG receives the session while the anonymous index never receives it',async()=>{
  const calls=[];
  const read=async(url,options)=>{calls.push({url,options});return {status:200,body:'{"results":[]}'};};
  await discover(input,{maxQueries:1,searxUrl:'https://search.example/',authToken:'fixture',read});
  assert.equal(calls[0].options.authorization,'Bearer fixture');
  assert.equal(new URL(calls[0].url).pathname,'/search');
  await discover(input,{maxQueries:1,searxUrl:'',authToken:'fixture',read});
  assert.equal(calls[1].options.authorization,undefined);
});

test('search-engine drift cannot queue unrelated sources even when the engine returns them',async()=>{
  const result=await discover(input,{maxQueries:1,searxUrl:'https://search.example/',read:async()=>({status:200,body:JSON.stringify({results:[
    {url:'https://sports-fixture.example-domain.com/schedule',title:'Dallas football schedule',content:'Games and tickets'},
    {url:'https://paint-fixture.example-domain.com/impermeabilizantes',title:'Tintas impermeabilizantes',content:'Revestimentos'},
  ]})})});
  assert.deepEqual(result.sources,['https://paint-fixture.example-domain.com/impermeabilizantes']);
  assert.equal(result.reports[0].discardedIrrelevant,1);
});

 test('semantic discovery covers pet synonyms and adjacent floor safety problems',()=>{
 const pet=discoveryPlan(config({query:'shampoo para cachorro',audience:'both'}));
 assert.ok(pet.some(x=>x.semanticTerm==='shampoo pet'));
 assert.ok(!pet.some(x=>x.semanticTerm?.includes('embarque')));
 const floor=discoveryPlan(config({query:'antiderrapante',audience:'both',wide:true}));
 assert.ok(floor.some(x=>x.semanticTerm?.includes('bicicleta')));
 assert.ok(floor.some(x=>x.semanticTerm?.includes('embarque')));
 });

test('transient discovery errors are queued and later queries continue',async()=>{
 let calls=0;
 const result=await discover(input,{searxUrl:'https://search.example/',maxQueries:3,delayMs:0,read:async()=>({status:++calls===1?503:200,body:'{"results":[]}'})});
 assert.equal(calls,3);
 assert.equal(result.nextCursor,3);
 assert.deepEqual(result.retryCursors,[0]);
 assert.equal(result.blocked,false);
});
test('retry consumes the original failed position after new queries finish',async()=>{
 const total=discoveryPlan(input).length;
 const result=await discover(input,{searxUrl:'https://search.example/',cursor:total,retryCursors:[0,2],maxQueries:2,delayMs:0,read:async()=>({status:200,body:'{"results":[]}'})});
 assert.deepEqual(result.reports.map(r=>r.position),[0,2]);
 assert.equal(result.nextCursor,total);
 assert.deepEqual(result.retryCursors,[]);
 assert.equal(result.hasMore,false);
});
test('changed discovery plan resets obsolete cursor and retry state',async()=>{
 const result=await discover(input,{searxUrl:'https://search.example/',cursor:8,planId:'obsolete',retryCursors:[3],maxQueries:1,delayMs:0,read:async()=>({status:200,body:'{"results":[]}'})});
 assert.equal(result.planReset,true);
 assert.equal(result.reports[0].position,0);
 assert.equal(result.nextCursor,1);
 assert.deepEqual(result.retryCursors,[]);
});

test('configured SearXNG limits simultaneous requests to two',async()=>{
 let active=0,peak=0,calls=0;
 const read=async()=>{calls++;active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,10));active--;return {status:200,body:'{"results":[]}'};};
 const result=await discover(input,{searxUrl:'https://search.example/',maxQueries:4,concurrency:99,delayMs:0,read});
 assert.equal(calls,4);assert.equal(peak,2);assert.equal(result.nextCursor,4);
});
test('access refusal stops subsequent concurrent waves and preserves failed positions',async()=>{
 let calls=0;
 const result=await discover(input,{searxUrl:'https://search.example/',maxQueries:4,concurrency:2,delayMs:0,read:async()=>({status:++calls===1?429:200,body:'{"results":[]}'})});
 assert.equal(calls,2);assert.equal(result.blocked,true);assert.equal(result.hasMore,false);
 assert.equal(result.nextCursor,2);assert.deepEqual(result.retryCursors,[0]);
});
test('anonymous index remains sequential when concurrency is requested',async()=>{
 let active=0,peak=0;
 await discover(input,{searxUrl:'',maxQueries:2,concurrency:2,delayMs:0,read:async()=>{active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,5));active--;return {status:200,body:'{"results":[]}'};}});
 assert.equal(peak,1);
});

test('partial engines with zero accepted results preserve retry positions',async()=>{
 const result=await discover(input,{searxUrl:'https://search.example/',maxQueries:2,delayMs:0,read:async()=>({status:200,body:JSON.stringify({results:[],unresponsive_engines:[['engine','timeout']]})})});
 assert.deepEqual(result.retryCursors,[0,1]);assert.equal(result.nextCursor,2);
});

test('invalid discovery diagnostics classify reasons without exposing URLs',async()=>{
 const result=await discover(input,{maxQueries:1,searxUrl:'https://search.example/',read:async()=>({status:200,body:JSON.stringify({results:[{url:'ftp://public.example/'},{url:'https://public.example/?token=example'},{url:'https://public.example/%ZZ'}, {url:'not-a-url'}]})})});
 assert.equal(result.reports[0].discardedInvalid,4);
 assert.deepEqual(result.reports[0].invalidReasons,{unsupported_scheme:1,credential_like_query:1,malformed_uri_encoding:1,invalid_url:1});
 assert.equal(result.sources.length,0);
});

test('ordinary HTTP discovery references upgrade to HTTPS without weakening authority checks',async()=>{
 const result=await discover(input,{maxQueries:1,searxUrl:'https://search.example/',read:async()=>({status:200,body:JSON.stringify({results:[{url:'http://paint-fixture.example-domain.com/impermeabilizantes',title:'Tinta impermeabilizante'},{url:'http://user:pass@paint.example/',title:'Tinta impermeabilizante'},{url:'http://paint.example:8080/',title:'Tinta impermeabilizante'}]})})});
 assert.deepEqual(result.sources,['https://paint-fixture.example-domain.com/impermeabilizantes']);
 assert.equal(result.reports[0].httpsUpgraded,1);
 assert.deepEqual(result.reports[0].invalidReasons,{embedded_credentials:1,unsupported_port:1});
});

test('failed retry rotates behind other pending queries instead of starving them',async()=>{
 const options={searxUrl:'https://search.example/',maxQueries:2,delayMs:0,read:async()=>({status:503,body:''})};
 const first=await discover(input,{...options,cursor:3,retryCursors:[0,1,2]});
 assert.deepEqual(first.reports.map(r=>r.position),[0,3]);
 assert.deepEqual(first.retryCursors,[1,2,0,3]);
 const second=await discover(input,{...options,cursor:first.nextCursor,retryCursors:first.retryCursors,planId:first.planId});
 assert.deepEqual(second.reports.map(r=>r.position),[1,4]);
 assert.deepEqual(second.retryCursors,[2,0,3,1,4]);
});

test('channel-specific search excludes unrelated domains and lookalike hosts without unwrapping redirects',async()=>{
 const local={...input,audience:'b2c'};
 const position=discoveryPlan(local).findIndex(x=>x.purpose==='channel_shopee');
 assert.ok(position>=0);
 const result=await discover(local,{cursor:position,maxQueries:1,searxUrl:'https://search.example/',read:async()=>({status:200,body:JSON.stringify({results:[{url:'https://unrelated.example/paint',title:'Tinta impermeabilizante'},{url:'https://shopee.com.br.evil.example/paint',title:'Tinta impermeabilizante'},{url:'https://shopee.com.br/paint',title:'Tinta impermeabilizante'}]})})});
 assert.deepEqual(result.sources,['https://shopee.com.br/paint']);assert.equal(result.reports[0].discardedChannel,2);
});

test('index quality rejects placeholders and intermediaries and reports only bounded engine labels',async()=>{
 const r=await discover(input,{maxQueries:1,searxUrl:'https://search.example/',read:async()=>({status:200,body:JSON.stringify({results:[{url:'https://example.com/tinta',title:'Tinta impermeabilizante',engine:'google'},{url:'https://www.google.com/url?q=public',title:'Tinta impermeabilizante',engines:['bing','untrusted-secret']},{url:'https://catalog-fixture.example-domain.com/tinta',title:'Tinta impermeabilizante',engine:'brave'}],unresponsive_engines:[['google','private details'],['untrusted-secret','timeout']]})})});
 assert.equal(r.sources.length,1);assert.deepEqual(r.reports[0].originIssues,{reserved_domain:1,redirect_intermediary:1});
 assert.deepEqual(r.reports[0].indexQuality,{observed:{google:1,bing:1,other:1,brave:1},accepted:{brave:1},rejected:{google:1,bing:1,other:1},failed:{google:1,other:1}});
 assert.equal(JSON.stringify(r.reports[0].indexQuality).includes('untrusted-secret'),false);
});
test('combined social discovery rejects non-social domains without changing the query plan',async()=>{
 const local={...input,audience:'b2c'};const position=discoveryPlan(local).findIndex(x=>x.purpose==='consumer_social');
 const r=await discover(local,{cursor:position,maxQueries:1,searxUrl:'https://search.example/',read:async()=>({status:200,body:JSON.stringify({results:[{url:'https://catalog-fixture.example-domain.com/tinta',title:'Tinta impermeabilizante'},{url:'https://www.instagram.com/p/fixture/',title:'Tinta impermeabilizante'}]})})});assert.deepEqual(r.sources,['https://www.instagram.com/p/fixture/']);assert.equal(r.reports[0].discardedChannel,1);
});
