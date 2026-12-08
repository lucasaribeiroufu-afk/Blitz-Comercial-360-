// Export bounded public institutional discovery references, not verified buyers.
export function institutionalReferences(discovery) {
  const output = new Map();
  for (const row of (Array.isArray(discovery?.candidates) ? discovery.candidates : []).slice(0,20)) {
    if (row?.source !== 'SearXNG configurado' || row.status !== 'discovered') continue;
    try {
      const u=new URL(row.url);
      if(u.protocol!=='https:' || u.username || u.password || u.port || u.search || u.hash || !/(^|\.)gov\.br$/.test(u.hostname)) continue;
      if(!Number.isFinite(Date.parse(row.retrievedAt))) continue;
      output.set(u.href,{url:u.href,retrievedAt:row.retrievedAt,provider:'searxng',reviewed:false,purchaseIntent:'not_assessed'});
    } catch {}
  }
  return [...output.values()];
}
