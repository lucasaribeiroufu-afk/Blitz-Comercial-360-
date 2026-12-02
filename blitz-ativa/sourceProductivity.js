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
