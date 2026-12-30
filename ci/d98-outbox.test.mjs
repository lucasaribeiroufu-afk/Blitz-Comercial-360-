import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,createHmac} from 'node:crypto';
import {signedQuoteEnvelope} from '../src/server/quoteTransfer.js';
import {SyntheticOutbox} from './d98-outbox.mjs';
const ids=['D98-SYNTHETIC-A','D98-SYNTHETIC-B'], key='1'.repeat(64), now=1000000, mode='D98-SYNTHETIC-LOCAL-ONLY';
const env=(t=now)=>signedQuoteEnvelope(ids,key,t);
const ack=(e,over={})=>{
  const payload=Buffer.from(JSON.stringify({version:1,batchDigest:createHash('sha256').update(e.payload).digest('hex'),selected:2,added:2,already_present:0,approved:0,messages_sent:0,...over})).toString('base64url');
  return {payload,signature:createHmac('sha256',Buffer.from(key,'hex')).update('blitz-sherlock-quote-v1:ack:'+payload).digest('hex')};
};
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'d98-'));const file=join(dir,'queue.sqlite');let db=new SyntheticOutbox(file,{mode});t.after(()=>{try{db.close()}catch{}rmSync(dir,{recursive:true,force:true});});return {db,file,id:db.enqueue(ids,now).id};}
test('mode closed by default',()=>assert.throws(()=>new SyntheticOutbox(':memory:'),/Isolated/));
test('non-synthetic and duplicates rejected',t=>{const {db}=fixture(t);for(const v of [['real'],[ids[0],ids[0]],[],[null]])assert.throws(()=>db.enqueue(v,now));});
test('stable id and no reset on duplicate enqueue',t=>{const {db,id}=fixture(t);const q=db.claim(id,ids,env(),now);assert.equal(db.enqueue([...ids].reverse(),now).lease,q.lease);});
test('reject mismatched batch or envelope',t=>{const {db,id}=fixture(t);assert.throws(()=>db.claim(id,[ids[0]],env(),now));assert.throws(()=>db.claim(id,ids,signedQuoteEnvelope([ids[0]],key,now),now));assert.throws(()=>db.claim(id,ids,env(now-1),now));});
test('second connection cannot claim active lease',t=>{const {db,id,file}=fixture(t);const another=new SyntheticOutbox(file,{mode});t.after(()=>another.close());assert.ok(db.claim(id,ids,env(),now));assert.equal(another.claim(id,ids,env(),now),null);});
test('durable state survives reopen',t=>{const {db,id,file}=fixture(t);db.claim(id,ids,env(),now);const another=new SyntheticOutbox(file,{mode});t.after(()=>another.close());assert.equal(another.get(id).state,'in_flight');assert.equal(another.get(id).attempts,1);});
test('timeout is uncertain, not success, no automatic retry',t=>{const {db,id}=fixture(t);const r=db.claim(id,ids,env(),now);assert.equal(db.uncertain(id,r.lease,now+8000),true);assert.equal(db.get(id).state,'uncertain');assert.equal(db.claim(id,ids,env(now+68000),now+68000),null);});
test('reviewed retry requires elapsed backoff',t=>{const {db,id}=fixture(t);const r=db.claim(id,ids,env(),now);db.uncertain(id,r.lease,now+8000);assert.equal(db.claim(id,ids,env(now+67999),now+67999,{reviewedRetry:true}),null);assert.equal(db.claim(id,ids,env(now+68000),now+68000,{reviewedRetry:true}).attempts,2);});
test('expired lease never implies success and stale ack rejected',t=>{const {db,id}=fixture(t);const e=env(),r=db.claim(id,ids,e,now);assert.equal(db.confirm(id,r.lease,ack(e),e,key,now+90000),false);assert.equal(db.get(id).state,'uncertain');});
test('bad signature and wrong digest cannot confirm',t=>{const {db,id}=fixture(t);const e=env(),r=db.claim(id,ids,e,now);assert.throws(()=>db.confirm(id,r.lease,{...ack(e),signature:'0'.repeat(64)},e,key,now+10));assert.throws(()=>db.confirm(id,r.lease,ack(e,{batchDigest:'0'.repeat(64)}),e,key,now+10));assert.equal(db.get(id).state,'in_flight');});
test('contact approval or incorrect count rejected',t=>{const {db,id}=fixture(t);const e=env(),r=db.claim(id,ids,e,now);for(const over of [{approved:1},{messages_sent:1},{added:1}])assert.throws(()=>db.confirm(id,r.lease,ack(e,over),e,key,now+1));});
test('proper authenticated ack verifies exactly once, no further claim',t=>{const {db,id}=fixture(t);const e=env(),r=db.claim(id,ids,e,now);assert.equal(db.confirm(id,r.lease,ack(e),e,key,now+1),true);assert.equal(db.confirm(id,r.lease,ack(e),e,key,now+1),false);assert.equal(db.claim(id,ids,env(now+2),now+2),null);assert.equal(db.get(id).state,'verified');});
test('second uncertain attempt goes to review, never a third',t=>{const {db,id}=fixture(t);const a=db.claim(id,ids,env(),now);db.uncertain(id,a.lease,now+1);const b=db.claim(id,ids,env(now+60001),now+60001,{reviewedRetry:true});db.uncertain(id,b.lease,now+60002);assert.equal(db.get(id).state,'review');assert.equal(db.claim(id,ids,env(now+120002),now+120002,{reviewedRetry:true}),null);});
test('old acknowledgement cannot finalize replacement attempt',t=>{const {db,id}=fixture(t);const e=env(),a=db.claim(id,ids,e,now);db.uncertain(id,a.lease,now+1);const e2=env(now+60001),b=db.claim(id,ids,e2,now+60001,{reviewedRetry:true});assert.equal(db.confirm(id,a.lease,ack(e),e,key,now+60002),false);assert.equal(db.confirm(id,b.lease,ack(e),e,key,now+60002),false);assert.equal(db.confirm(id,b.lease,ack(e2,{added:0,already_present:2}),e2,key,now+60002),true);});
