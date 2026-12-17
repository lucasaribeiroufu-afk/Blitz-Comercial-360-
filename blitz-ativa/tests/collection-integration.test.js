import test from 'node:test';
import assert from 'node:assert/strict';
import {crawl} from '../crawler.js';
import {config} from '../config.js';
const base='https://fixture.example';
const input=(paths)=>config({query:'sulfato de alumínio',sources:paths.map(p=>base+p),maxDepth:1,maxPages:10});
const ok={status:200,body:'User-agent: *\nAllow: /',headers:{}};

test('permanent unsupported response is not retried; subsequent sources remain eligible',async()=>{
 const calls=[];
 const result=await crawl(input(['/one','/two']),{delayMs:0,read:async url=>{
  calls.push(url);
  if(url.endsWith('robots.txt'))return ok;
  if(url.endsWith('/one'))throw Error('Tipo de conteúdo fora do escopo.');
  return {status:200,body:'<html><body>Conteúdo institucional.</body></html>',headers:{}};
 }});
 assert.equal(calls.filter(u=>u.endsWith('/one')).length,1);
 assert.equal(result.pages[0].diagnostic,'unsupported_content');
 assert.ok(calls.includes(base+'/two'));
});

test('robots access refusal is reused for same origin without further requests',async()=>{
 const calls=[];
 const result=await crawl(input(['/one','/two']),{delayMs:0,read:async url=>{calls.push(url);return {status:403,headers:{},body:''};}});
 assert.deepEqual(calls,[base+'/robots.txt']);
 assert.equal(result.pages.length,2);
 assert.ok(result.pages.every(p=>p.status==='blocked'&&p.diagnostic==='access_refused'));
});

test('HTTP 429 prevents subsequent requests to same origin during current collection',async()=>{
 const calls=[];
 const result=await crawl(input(['/one','/two']),{delayMs:0,read:async url=>{
  calls.push(url);return url.endsWith('robots.txt')?ok:{status:429,headers:{},body:''};
 }});
 assert.deepEqual(calls,[base+'/robots.txt',base+'/one']);
 assert.ok(result.pages.every(p=>p.diagnostic==='access_refused'));
});

test('remaining deadline is passed to actual request and no retry on exhausted budget',async()=>{
 const timeouts=[];
 const result=await crawl(input(['/one']),{delayMs:0,deadline:Date.now()+650,read:async(url,options)=>{
  timeouts.push(options.timeout);return url.endsWith('robots.txt')?ok:{status:503,body:'',headers:{}};
 }});
 assert.ok(timeouts.length>=1);
 assert.ok(timeouts.every(n=>n>0&&n<=650));
 assert.equal(result.pages[0].attempts,1);
});

test('two transient DNS errors defer same host only and preserve other eligible hosts',async()=>{
 const calls=[];
 const result=await crawl({...input(['/one','/two']),sources:[base+'/one',base+'/two','https://other.example/three']},{delayMs:0,read:async(url)=>{
  calls.push(url);
  if(url.startsWith(base))throw Object.assign(Error('DNS failure'),{code:'EAI_AGAIN'});
  return url.endsWith('robots.txt')?ok:{status:200,body:'<html>Public content</html>',headers:{}};
 }});
 assert.deepEqual(calls,[base+'/robots.txt',base+'/robots.txt','https://other.example/robots.txt','https://other.example/three']);
 assert.equal(result.pages[1].deferred,true);assert.equal(result.pages[2].status,'collected');
});
