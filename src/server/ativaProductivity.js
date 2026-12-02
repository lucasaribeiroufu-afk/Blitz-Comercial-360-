import {createHash} from 'node:crypto';
import {summarizeProductivity} from '../../blitz-ativa/sourceProductivity.js';
const DAY=86400000;
const normalized=v=>String(v??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
export function productivityKey(input){
 return createHash('sha256').update(JSON.stringify([normalized(input.query),normalized(input.location),input.audience,Boolean(input.wide),[...(input.alternatives||[])].map(normalized).sort()])).digest('hex');
}
// Repeated transactions for the same job replace its contribution, never add it twice.
export function updateProductivity(previous,jobId,reports,now=Date.now()){
 const entries=(Array.isArray(previous?.entries)?previous.entries:[]).filter(e=>e.jobId!==jobId&&e.at>now-30*DAY);
 const observations=reports.filter(r=>r.kind==='discovery'&&typeof r.purpose==='string').slice(-80).map(r=>({
  purpose:r.purpose,status:r.status,examined:r.examined||0,accepted:r.accepted||0,cacheHit:r.cacheHit===true
 }));
 if(observations.length)entries.push({jobId,at:now,reports:observations});
 return {version:1,entries:entries.slice(-20),updatedAt:now};
}
export function readProductivity(state,now=Date.now()){
 if(state?.version!==1)return [];
 return summarizeProductivity((state.entries||[]).filter(e=>e.at>now-30*DAY).flatMap(e=>e.reports));
}
