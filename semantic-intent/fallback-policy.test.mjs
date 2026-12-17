import test from 'node:test';
import assert from 'node:assert/strict';
import {fallbackReason, mergeFallback} from './fallback-policy.mjs';

const opts = {authenticated: true, remainingMs: 18000};
const base = {sources: [], reports: [{position: 4,status:'collected',examined:20,accepted:0}],
  candidates:[], nextCursor: 5, retryCursors: [1], planId:'primary', blocked:false, hasMore:true};

test('a successful but irrelevant index result permits one bounded diversification attempt', () => {
  assert.equal(fallbackReason(base,opts),'primary_no_relevant_sources');
  assert.equal(fallbackReason({...base,reports:[{position:4,status:'failed'}]},opts),'primary_unavailable_or_partial');
});

test('access refusal is never bypassed by switching providers', () => {
  for (const status of [401,403,429]) {
    assert.equal(fallbackReason({...base,reports:[{position:4,status:'failed',reason:'HTTP '+status}]},opts),null);
  }
  assert.equal(fallbackReason({...base,blocked:true},opts),null);
  assert.equal(fallbackReason({...base,reports:[{position:4,status:'blocked'}]},opts),null);
});

test('fallback requires budget, original index attempt and empty useful source set', () => {
  assert.equal(fallbackReason(base,{...opts,remainingMs:5000}),null);
  assert.equal(fallbackReason(base,{...opts,authenticated:false}),null);
  assert.equal(fallbackReason({...base,sources:['https://a.example']},opts),null);
  assert.equal(fallbackReason({...base,reports:[{...base.reports[0],cacheHit:true}]},opts),null);
  assert.equal(fallbackReason({...base,reports:[{status:'limited'}]},opts),null);
});

test('merge deduplicates URL candidates and never changes primary retry progression', () => {
  const a='https://example.org/a', b='https://example.org/b';
  const first={...base,sources:[a],candidates:[{url:a,source:'primary'}]};
  const second={sources:[a,b],candidates:[{url:a,source:'fallback'},{url:b,source:'fallback'}],
    reports:[{position:1,status:'collected'}],nextCursor:99,retryCursors:[],planId:'fallback',blocked:false};
  const result=mergeFallback(first,second,'primary_no_relevant_sources');
  assert.deepEqual(result.sources,[a,b]);
  assert.deepEqual(result.candidates.map(c=>c.source),['primary','fallback']);
  assert.equal(result.nextCursor,5);
  assert.deepEqual(result.retryCursors,[1]);
  assert.equal(result.planId,'primary');
  assert.equal(result.fallback.primaryProgressPreserved,true);
  assert.equal(result.reports.length,2);
});

test('fallback refusal is reported independently without replacing primary coverage', () => {
  const result=mergeFallback(base,{sources:[],candidates:[],reports:[{status:'blocked'}],blocked:true},'primary_unavailable_or_partial');
  assert.equal(result.fallback.blocked,true);
  assert.equal(result.blocked,false);
  assert.equal(result.hasMore,true);
});

test('single-host concentration can diversify before original collection, never after index refusal',()=>{
 const p={...base,sources:Array.from({length:5},(_,i)=>'https://a.example/'+i)};
 assert.equal(fallbackReason(p,opts),'primary_single_host_concentration');
 assert.equal(fallbackReason({...p,reports:[{position:1,status:'blocked'}]},opts),null);
 assert.equal(fallbackReason({...p,sources:[...p.sources,'https://b.example/']},opts),null);
});
test('fallback contributes an independent origin even when primary has reached capacity',()=>{
 const primary={...base,sources:Array.from({length:20},(_,i)=>'https://a.example/'+i)};
 const result=mergeFallback(primary,{sources:['https://b.example/new'],candidates:[],reports:[]},'primary_single_host_concentration');
 assert.equal(result.sources[1],'https://b.example/new');assert.equal(result.sources.length,20);assert.equal(result.fallback.combinedHostMix.uniqueHosts,2);
});
