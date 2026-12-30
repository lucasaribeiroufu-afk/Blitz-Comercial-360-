// Isolated synthetic laboratory only. Never deploy this SQLite store to ephemeral hosting.
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { verifyQuoteAcknowledgement } from '../src/server/quoteTransfer.js';
const sha = s => createHash('sha256').update(s).digest('hex');
const MAX_ATTEMPTS = 2, LEASE = 90_000, WAIT = 60_000;
const digest = /^[a-f0-9]{64}$/;
const synthetic = /^D98-SYNTHETIC-[A-Z0-9]{1,32}$/;
export class SyntheticOutbox {
  constructor(file, { mode } = {}) {
    if (mode !== 'D98-SYNTHETIC-LOCAL-ONLY') throw Error('Isolated mode required');
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS queue (
      id TEXT PRIMARY KEY, count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 100),
      state TEXT NOT NULL CHECK(state IN ('queued','in_flight','uncertain','verified','review')),
      attempts INTEGER NOT NULL CHECK(attempts BETWEEN 0 AND 2),
      not_before INTEGER NOT NULL, lease TEXT, lease_until INTEGER, envelope_digest TEXT
    )`);
  }
  close(){this.db.close();}
  get(id){if(!digest.test(id))throw Error('Invalid id');return this.db.prepare('SELECT * FROM queue WHERE id=?').get(id);}
  tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const result=fn();this.db.exec('COMMIT');return result;}catch(err){this.db.exec('ROLLBACK');throw err;}}
  enqueue(ids, now){
    if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(x=>typeof x!=='string'||!synthetic.test(x))||new Set(ids).size!==ids.length)throw Error('Synthetic fixtures only');
    this.time(now);const id=sha(JSON.stringify([...ids].sort()));
    this.db.prepare("INSERT OR IGNORE INTO queue VALUES (?,?,'queued',0,?,NULL,NULL,NULL)").run(id,ids.length,now);return this.get(id);
  }
  time(now){if(!Number.isSafeInteger(now)||now<0||now>Number.MAX_SAFE_INTEGER-LEASE)throw Error('Invalid time');}
  expire(id,now){this.time(now);this.db.prepare("UPDATE queue SET state=CASE WHEN attempts>=2 THEN 'review' ELSE 'uncertain' END,not_before=?,lease=NULL,lease_until=NULL,envelope_digest=NULL WHERE id=? AND state='in_flight' AND lease_until<=?").run(now+WAIT,id,now);return this.get(id);}
  claim(id,ids,envelope,now,{reviewedRetry=false}={}){
    this.time(now);if(!Array.isArray(ids)||ids.some(x=>typeof x!=='string'||!synthetic.test(x))||sha(JSON.stringify([...ids].sort()))!==id)throw Error('Batch mismatch');
    if(!envelope||typeof envelope.payload!=='string'||envelope.payload.length>8192)throw Error('Invalid envelope');
    let decoded;try{decoded=JSON.parse(Buffer.from(envelope.payload,'base64url').toString('utf8'));}catch{throw Error('Invalid envelope');}
    // Fixture envelopes must contain exactly the reviewed synthetic identifiers, not real data.
    if(decoded.version!==1||decoded.audience!=='sherlock-quote-review'||decoded.issuedAt!==now||decoded.expiresAt!==now+600000||!Array.isArray(decoded.receipts)||decoded.receipts.some(x=>typeof x!=='string'||!synthetic.test(x))||sha(JSON.stringify([...decoded.receipts].sort()))!==id)throw Error('Envelope mismatch');
    return this.tx(()=>{const r=this.expire(id,now);if(!r||r.attempts>=MAX_ATTEMPTS||now<r.not_before||!(r.state==='queued'||(r.state==='uncertain'&&reviewedRetry===true)))return null;
      const lease=randomUUID();this.db.prepare("UPDATE queue SET state='in_flight',attempts=attempts+1,lease=?,lease_until=?,envelope_digest=? WHERE id=?").run(lease,now+LEASE,sha(envelope.payload),id);return this.get(id);});
  }
  uncertain(id,lease,now){this.time(now);return this.tx(()=>{const r=this.expire(id,now);if(!r||r.state!=='in_flight'||r.lease!==lease)return false;this.db.prepare("UPDATE queue SET state=CASE WHEN attempts>=2 THEN 'review' ELSE 'uncertain' END,not_before=?,lease=NULL,lease_until=NULL,envelope_digest=NULL WHERE id=?").run(now+WAIT,id);return true;});}
  confirm(id,lease,ack,envelope,secret,now){this.time(now);return this.tx(()=>{const r=this.expire(id,now);if(!r||r.state!=='in_flight'||r.lease!==lease||sha(envelope.payload)!==r.envelope_digest)return false;
    verifyQuoteAcknowledgement(ack,envelope,secret,r.count);this.db.prepare("UPDATE queue SET state='verified',lease=NULL,lease_until=NULL,envelope_digest=NULL WHERE id=?").run(id);return true;});}
}
