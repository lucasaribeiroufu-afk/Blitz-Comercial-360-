// A different public index may diversify empty searches, not bypass access refusal.
// Primary cursor, plan and retries remain authoritative; fallback is discovery only.
export function fallbackReason(primary, {authenticated, remainingMs}) {
  if (!authenticated || remainingMs <= 5000 || primary?.blocked ||
      !Array.isArray(primary?.sources) || primary.sources.length ||
      !Array.isArray(primary?.reports)) return null;
  if (primary.reports.some(r => r.status === 'blocked' ||
      /HTTP (401|403|429)\b/.test(String(r.reason || '')))) return null;
  const attempts = primary.reports.filter(r => Number.isInteger(r.position) && r.cacheHit !== true);
  if (!attempts.length) return null;
  if (attempts.some(r => ['failed', 'limited'].includes(r.status))) return 'primary_unavailable_or_partial';
  if (attempts.every(r => r.status === 'collected')) return 'primary_no_relevant_sources';
  return null;
}

export function mergeFallback(primary, fallback, reason) {
  const sources = [...new Set([...primary.sources, ...fallback.sources])].slice(0, 20);
  const candidates = new Map();
  for (const candidate of [...primary.candidates, ...fallback.candidates]) {
    if (sources.includes(candidate.url) && !candidates.has(candidate.url)) candidates.set(candidate.url, candidate);
  }
  return {
    ...primary,
    sources,
    candidates: sources.map(url => candidates.get(url)).filter(Boolean),
    reports: [...primary.reports, ...fallback.reports],
    fallback: {attempted: true, source: 'Mwmbl', reason, sources: fallback.sources.length,
      blocked: Boolean(fallback.blocked), primaryProgressPreserved: true}
  };
}
