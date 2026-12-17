import test from 'node:test';
import assert from 'node:assert/strict';
import {planSources,collectionDiagnostic,retryableCollection,summarizeCollection,collectionRetryPositions,summarizeHostMix,spreadSourcesByHost} from '../collection-policy.js';

test('explicit sources retain priority while discovered and institutional originals alternate',()=>{
 const p=planSources(['a','b'],['s1','s2'],['d1','d2','d3'],6);
 assert.deepEqual(p.sources,['a','b','d1','s1','d2','s2']);
 assert.equal(p.origins.d1,'discovered');
});
test('deduplication preserves first origin and does not consume capacity twice',()=>{
 const p=planSources(['a'],['a','b'],['a','c','d'],4);
 assert.deepEqual(p.sources,['a','c','b','d']);
 assert.equal(p.origins.a,'explicit');
});
test('no discovery preserves seeds and source cap',()=>{
 assert.deepEqual(planSources(['a','b'],['c','d'],[],3).sources,['a','b','c']);
});
test('diagnostics distinguish failures without exposing URLs or credentials',()=>{
 for(const [error,expected] of [
  [Object.assign(new Error('private raw URL'),{code:'ENOTFOUND'}),'dns_not_found'],
  [Object.assign(new Error('certificate expired'),{code:'CERT_HAS_EXPIRED'}),'tls_error'],
  [new Error('Tempo limite da fonte.'),'upstream_timeout'],
  [new Error('robots_bloqueado'),'robots_denied'],
  [new Error('robots_indisponivel HTTP 403'),'access_refused'],
  [new Error('HTTP 404'),'http_error'],
  [new Error('HTTP 503'),'http_transient'],
  [new Error('Tipo de conteúdo fora do escopo.'),'unsupported_content'],
  [new Error('janela_de_execucao_esgotada'),'budget_exhausted'],
  [new Error('Endereço privado ou reservado bloqueado.'),'private_address'],
 ])assert.equal(collectionDiagnostic(error),expected);
});
test('only transient conditions may be retried',()=>{
 for(const reason of ['access_refused','robots_denied','tls_error','dns_not_found','unsupported_content','http_error','budget_exhausted'])assert.equal(retryableCollection(reason),false);
 for(const reason of ['dns_transient','connection_error','http_transient','upstream_timeout'])assert.equal(retryableCollection(reason),true);
});
test('summary accounts for original sources and never exports their addresses',()=>{
 const p=planSources(['https://a.test'],['https://b.test'],['https://c.test']);
 const s=summarizeCollection([{url:'https://a.test',status:'blocked',diagnostic:'access_refused'},{url:'https://c.test',status:'collected'}],p);
 assert.deepEqual(s.planned,{explicit:1,discovered:1,institutional:1});
 assert.equal(s.unattemptedInitial,1);
 assert.equal(s.byOrigin.discovered.collected,1);
 assert.equal(s.byDiagnostic['blocked:access_refused'],1);
 assert.equal(JSON.stringify(s).includes('https://'),false);
});

test('all transient original failures restore productive query positions without rewinding cursor',()=>{
 const primary={nextCursor:10,retryCursors:[3],reports:[{position:7,accepted:2},{position:8,accepted:0},{position:9,accepted:1}]};
 assert.deepEqual(collectionRetryPositions(primary,[{status:'failed',diagnostic:'dns_transient'}]),{retryCursors:[3,7,9],requeued:2});
 assert.deepEqual(collectionRetryPositions(primary,[{status:'blocked',diagnostic:'access_refused'}]),{retryCursors:[3],requeued:0});
 assert.deepEqual(collectionRetryPositions(primary,[{status:'collected',diagnostic:'none'},{status:'failed',diagnostic:'dns_transient'}]),{retryCursors:[3],requeued:0});
});

test('query-specific recovery preserves productive transient and unattempted groups without retrying blocked or collected groups',()=>{
 const primary={nextCursor:8,retryCursors:[0],querySources:[{position:1,sources:['a']},{position:2,sources:['b']},{position:3,sources:['c']},{position:4,sources:['d']},{position:5,sources:['a','b']},{position:6,sources:['e']}]};
 const pages=[{url:'a',status:'failed',diagnostic:'dns_transient'},{url:'b',status:'collected'},{url:'c',status:'blocked',diagnostic:'access_refused'},{url:'e',status:'failed',diagnostic:'budget_exhausted'}];
 assert.deepEqual(collectionRetryPositions(primary,pages),{retryCursors:[0,1,4,6],requeued:3});
});
test('collection summary distinguishes deferred pages from actual read attempts and phases',()=>{
 const s=summarizeCollection([{url:'a',status:'failed',diagnostic:'dns_transient',phase:'robots',attempts:2,networkReadAttempts:2},{url:'b',status:'failed',diagnostic:'dns_transient',phase:'robots',deferred:true,attempts:1,networkReadAttempts:0},{url:'c',status:'collected',phase:'extract',attempts:1,networkReadAttempts:2}],planSources(['a','b','c']));
 assert.deepEqual(s.byPhase,{robots:2,extract:1});assert.equal(s.deferred,1);assert.equal(s.retries,1);assert.equal(s.networkReadAttempts,4);assert.equal(JSON.stringify(s).includes('https://'),false);
});

test('origin diversity prioritizes distinct hosts without dropping later references within capacity',()=>{
 const a='https://private-source.example/';const b='https://www.reddit.com/';const c='https://shop.shopee.com.br/';
 assert.deepEqual(spreadSourcesByHost([a+'1',a+'2',a+'3',b+'1',c+'1',a+'1'],4),[a+'1',b+'1',c+'1',a+'2']);
});
test('host audit distinguishes platform categories and does not reveal arbitrary hostnames',()=>{
 const v=summarizeHostMix(['https://private-source.example/a','https://private-source.example/b','https://shop.shopee.com.br/1','https://shopee.com.br.evil.example/2']);
 assert.deepEqual(v,{uniqueHosts:3,maxReferencesPerHost:2,byCategory:{other:3,shopee:1},invalid:0});assert.equal(JSON.stringify(v).includes('private-source'),false);
});
test('actual read hosts remain aggregate and differ from initial origins after redirects',()=>{
 const s=summarizeCollection([{url:'https://private.example/a',status:'failed',diagnostic:'dns_transient',networkReadAttempts:2,networkReadHosts:['private.example','www.reddit.com']}],planSources(['https://private.example/a']));
 assert.equal(s.hostMix.networkReads.uniqueHosts,2);assert.deepEqual(s.hostMix.networkReads.byCategory,{other:1,reddit:1});assert.equal(JSON.stringify(s).includes('private.example'),false);
});
