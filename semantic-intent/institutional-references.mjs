// Export bounded public institutional discovery references, not verified buyers.
export function institutionalReferences(discovery, reviewedHosts = []) {
  // Request-scoped exact domains only; inclusion is not an identity approval.
  const hosts = new Set((Array.isArray(reviewedHosts) ? reviewedHosts : []).slice(0,20).filter(h => typeof h === 'string' && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(h)));
  const output = new Map();
  for (const row of (Array.isArray(discovery?.candidates) ? discovery.candidates : []).slice(0,20)) {
    if (row?.source !== 'SearXNG configurado' || row.status !== 'discovered') continue;
    try {
      const u=new URL(row.url);
      if(u.protocol!=='https:' || u.username || u.password || u.port || u.search || u.hash || (!/(^|\.)gov\.br$/.test(u.hostname) && !hosts.has(u.hostname))) continue;
      if(!Number.isFinite(Date.parse(row.retrievedAt))) continue;
      output.set(u.href,{url:u.href,retrievedAt:row.retrievedAt,provider:'searxng',reviewed:false,purchaseIntent:'not_assessed'});
    } catch {}
  }
  return [...output.values()];
}
