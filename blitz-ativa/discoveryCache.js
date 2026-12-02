// Job-scoped bounded discovery cache. No global sharing, credentials or failed responses.
export function createDiscoveryCache({ttlMs=120000,maxEntries=64,now=Date.now}={}){
 const entries=new Map();
 return {
  get(key){const hit=entries.get(key);if(!hit)return null;
   if(now()-hit.time>=ttlMs){entries.delete(key);return null;}
   return {data:structuredClone(hit.data),retrievedAt:hit.retrievedAt};},
  set(key,data,retrievedAt){
   if(!Array.isArray(data?.results)||data.results.length===0||data.unresponsive_engines?.length)return;
   entries.delete(key);
   while(entries.size>=Math.max(1,maxEntries))entries.delete(entries.keys().next().value);
   entries.set(key,{time:now(),data:structuredClone({results:data.results.slice(0,20)}),retrievedAt});
  }
 };
}
