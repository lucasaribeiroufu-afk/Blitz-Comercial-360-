import test from 'node:test';
import assert from 'node:assert/strict';
import {commercialProductRadar,combinedProductRadar} from '../src/server/commercialProductRadar.js';
import {crawl} from '../blitz-ativa/crawler.js';
import {discover,discoveryPlan} from '../blitz-ativa/discovery.js';
const query='gel para massagem 5 kg',body={query,location:'Brasil'};
const url='https://commercial-fixture.example-domain.com/catalogo';
const website='https://commercial-fixture.example-domain.com/';
const organization={'@type':'Organization',name:'Distribuidora sintética',url:website,address:{addressLocality:'Uberlândia',addressRegion:'MG'}};
const html=(title,extra='',org=organization)=>'<html><head><title>'+title+'</title><script type="application/ld+json">'+JSON.stringify(org)+'</script></head><body><h1>'+title+'</h1><p>Loja distribuidora. Comprar no catálogo.</p>'+extra+'</body></html>';
const deps=(page,robots='')=>({env:{},crawlPages:(opts,settings)=>crawl(opts,{...settings,delayMs:0,read:async u=>u.endsWith('/robots.txt')?{status:200,body:robots,headers:{}}:{status:200,body:page,headers:{}}})});
test('commercial focus keeps existing discovery and prioritizes catalog plus business request',()=>{const plan=discoveryPlan({query,location:'Brasil',audience:'both',focus:'commercial_prospects'});assert.equal(plan[0].purpose,'commercial_catalog');assert.equal(plan[1].purpose,'business_demand');assert.ok(plan.some(p=>p.applicationTerm==='clinica de fisioterapia'))});
test('no authorized index or input means unavailable, no network or invented leads',async()=>{const r=await commercialProductRadar(body,{env:{},discoverPages:()=>{throw Error('unexpected')},crawlPages:()=>{throw Error('unexpected')}});assert.equal(r.discovery.status,'not_configured');assert.equal(r.prospects.length,0)});
test('blocked authorized index does not call crawler or switch provider',async()=>{let d=0,c=0;const r=await commercialProductRadar(body,{env:{BLITZ_ATIVA_SEARXNG_AUTH_TOKEN:'synthetic'},discoverPages:async(_input,opts)=>{d++;assert.equal(new URL(opts.searxUrl).hostname,'blitz-searxng.onrender.com');return {blocked:true,sources:[url],reports:[{position:0,status:'blocked'}]}},crawlPages:()=>{c++}});assert.equal(d,1);assert.equal(c,0);assert.equal(r.discovery.status,'blocked')});
test('page directly observed yields catalog and organization candidate, not buyer; L differs from kg',async()=>{for(const size of ['5 kg','5 L']){const r=await commercialProductRadar({...body,sourceUrls:[url]},deps(html('Gel para massagem '+size)));assert.equal(r.pages.observed,1);assert.equal(r.catalogReferences.length,1);assert.equal(r.catalogReferences[0].compatibility,size==='5 kg'?'title_match_review':'category_only');assert.equal(r.prospects.length,1);assert.equal(r.prospects[0].purchaseConfirmed,false);assert.equal(r.purchaseSignals.length,0)}});
test('robots denial and irrelevant page yield no prospects',async()=>{const b={...body,sourceUrls:[url]};const blocked=await commercialProductRadar(b,deps(html('Gel para massagem 5 kg'),'User-agent: *\nDisallow: /'));assert.equal(blocked.pages.blocked,1);assert.equal(blocked.prospects.length,0);assert.equal(blocked.catalogReferences.length,0);const other=await commercialProductRadar(b,deps(html('Autopeças e motores')));assert.equal(other.prospects.length,0);assert.equal(other.catalogReferences.length,0)});
test('invalid URLs fail before dispatch to both network paths',async()=>{for(const sourceUrls of [['https://127.0.0.1/'],['https://facebook.com/user'],['https://public.example/'],['https://example-domain.com/?token=abc'],[url,url,url,url]])await assert.rejects(combinedProductRadar({...body,sourceUrls},{publicSearch:()=>assert.fail('public network'),commercialSearch:()=>assert.fail('commercial network')}),RangeError)});
test('document without matching organization remains catalog reference, not invented company',async()=>{const r=await commercialProductRadar({...body,sourceUrls:[url]},deps(html('Gel para massagem 5 kg','',{'@type':'Organization',name:'Outra entidade',url:'https://other.example-domain.com/'})));assert.equal(r.catalogReferences.length,1);assert.equal(r.prospects.length,0)});
test('explicit organization signal separated from PF, no personal data returned',async()=>{const fetchedAt=new Date().toISOString(), intent='Precisamos comprar gel para massagem 5 kg';const record={key:'x',recordType:'purchase_mention',entityType:'pj',entityTypeBasis:'declared_source_type',name:'Organização sintética',intent,publishedAt:fetchedAt,evidence:{intent:{sourceUrl:url}}};const r=await commercialProductRadar({...body,sourceUrls:[url]},{env:{},crawlPages:async()=>({documents:[{url,title:'Pedido empresarial',body:intent,fetchedAt}],pages:[{status:'collected'}],pending:[],records:[record,{...record,key:'y',name:'Pessoa sintética',entityType:'pf'}]})});assert.equal(r.purchaseSignals.length,1);assert.equal(r.purchaseSignals[0].name,record.name);assert.equal(JSON.stringify(r).includes('Pessoa sintética'),false);assert.equal(r.purchaseSignals[0].purchaseConfirmed,false)});

test('configured automatic discovery passes indexed URLs through original-source crawler, never as buyer proofs',async()=>{
 const reads=[];
 const result=await commercialProductRadar(body,{
  env:{BLITZ_ATIVA_SEARXNG_AUTH_TOKEN:'synthetic-fixture'},
  discoverPages:(opts,settings)=>discover(opts,{...settings,delayMs:0,read:async(u,o)=>{
   reads.push(u);
   const address=new URL(u);
   assert.equal(address.hostname,'blitz-searxng.onrender.com');
   assert.equal(address.pathname,'/search');
   assert.match(address.searchParams.get('q'),/gel/i);
   assert.equal(o.authorization,'Bearer synthetic-fixture');
   return {status:200,body:JSON.stringify({results:[{url,title:'Distribuidora de gel para massagem 5 kg',content:'Gel para massagem para compra profissional'}],unresponsive_engines:[]})};
  }}),
  crawlPages:deps(html('Gel para massagem 5 kg')).crawlPages
 });
 assert.equal(reads.length,2);
 assert.equal(result.discovery.source,'SearXNG');
 assert.equal(result.discovery.discovered,1);
 assert.equal(result.pages.observed,1);
 assert.equal(result.prospects.length,1);
 assert.equal(result.purchaseSignals.length,0);
 assert.equal(result.prospects[0].purchaseConfirmed,false);
});

test('server-only regional directory discovers a URL without input URLs or the shared SearXNG',async()=>{
 const {createRegionalPlaceIndex}=await import('../src/server/regionalPlaceIndex.js');
 const local={query,location:'Uberlândia - MG'};
 const regionalIndex=createRegionalPlaceIndex({release:'2026-12-16.0',region:local.location,observedAt:new Date().toISOString(),rows:[
   {id:'fixture',name:'Distribuidora sintética',category:'medical_supply',confidence:.95,operatingStatus:'open',websites:[website]}
 ]});
 const r=await commercialProductRadar(local,{...deps(html('Gel para massagem 5 kg')),regionalIndex,discoverPages:()=>assert.fail('Shared index')});
 assert.equal(r.discovery.source,'Overture Maps Places');
 assert.equal(r.directoryReferences.length,1);
 assert.equal(r.pages.observed,1);
 assert.equal(r.prospects.length,1);
 assert.equal(r.prospects[0].purchaseConfirmed,false);
});
