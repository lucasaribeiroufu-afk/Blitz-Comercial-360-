// Aggregate query-purpose productivity without storing identities or contact details.
// Search relevance is not equivalent to independently reviewed purchase intent.
export function summarizeProductivity(reports=[]){
 const groups=new Map();
 for(const r of reports){
  if(!r || typeof r.purpose!=='string')continue;
  const key=r.purpose;
  const g=groups.get(key)||{purpose:key,attempts:0,available:0,failed:0,limited:0,examined:0,accepted:0,cacheHits:0};
  if(r.cacheHit===true){g.cacheHits++;groups.set(key,g);continue;}
  g.attempts++;
  if(['collected','limited'].includes(r.status))g.available++;
  if(['failed','blocked'].includes(r.status))g.failed++;
  if(r.status==='limited')g.limited++;
  g.examined+=Math.max(0,Number(r.examined)||0);
  g.accepted+=Math.min(Math.max(0,Number(r.examined)||0),Math.max(0,Number(r.accepted)||0));
  groups.set(key,g);
 }
 return [...groups.values()].map(g=>({...g,availability:g.attempts?g.available/g.attempts:null,
 relevance:g.examined?g.accepted/g.examined:null,
 discoveryScore:(g.accepted+1)/(g.examined+5)*(g.available+1)/(g.attempts+2),
 qualificationMeasured:false})).sort((a,b)=>b.discoveryScore-a.discoveryScore||a.purpose.localeCompare(b.purpose));
}

// Freeze this ranking for the lifetime of a plan. Retain mandatory first queries
// and reserve every other remaining slot for original-order exploration.
export function prioritizePlan(plan,history=[],protectedCount=2){
 const scores=new Map((Array.isArray(history)?history:[]).filter(r=>r&&typeof r.purpose==='string'&&r.attempts>=3&&Number.isFinite(r.discoveryScore)).map(r=>[r.purpose,r.discoveryScore]));
 const head=plan.slice(0,protectedCount), rest=plan.slice(protectedCount);
 if(!scores.size)return [...plan];
 const pool=rest.map((row,i)=>({row,i}));
 const out=[...head];
 while(pool.length){
  let best=0;
  for(let i=1;i<pool.length;i++){
   if((scores.get(pool[i].row.purpose)??0.1)>(scores.get(pool[best].row.purpose)??0.1))best=i;
  }
  out.push(pool.splice(best,1)[0].row);
  if(pool.length)out.push(pool.shift().row);
 }
 return out;
}
