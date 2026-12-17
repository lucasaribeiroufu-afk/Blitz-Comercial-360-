// Aggregate only; never log individual names, text, profile URLs or record keys.
export function consumerFunnel(records, now=Date.now()) {
 const out={pfDeclared:0,pjDeclared:0,unknown:0,consumerReview:0,consumerFresh24h:0,consumerFresh7d:0,consumerCurrent30d:0,consumerTimeUncertain:0,consumerHistoricalOrNonBuying:0,approved:0};
 const seen=new Set();
 for(const row of records||[]){
  if(!row?.key||seen.has(row.key)||row.verificationStatus!=='source_observed')continue;
  seen.add(row.key);
  if(row.entityType==='pj'){out.pjDeclared++;continue;}
  if(row.entityType==='pf'&&row.entityTypeBasis==='declared_source_type')out.pfDeclared++;
  else if(row.entityType==='unknown'||row.entityType==='pf')out.unknown++;
  else continue;
  const age=now-Date.parse(row.publishedAt);
  if(!['purchase_mention','price_question','service_question','repurchase_interest'].includes(row.recordType)||row.historical||!Number.isFinite(age)||age<0||age>30*86400000){
   out.consumerHistoricalOrNonBuying++;continue;
  }
  out.consumerReview++;out.consumerCurrent30d++;
  if(age<=7*86400000)out.consumerFresh7d++;
  if(row.publishedPrecision!=='instant')out.consumerTimeUncertain++;
  if(age<=86400000&&row.publishedPrecision==='instant')out.consumerFresh24h++;
 }
 return out;
}
