// Deterministic source selection and safe, bounded diagnostic categories.
// Original pages remain the evidence; neither index hits nor source selection qualify buyers.
// Hostname stays internal; report only fixed categories and counts.
const HOST_CATEGORIES={facebook:['facebook.com'],instagram:['instagram.com'],youtube:['youtube.com','youtu.be'],tiktok:['tiktok.com'],mercado_livre:['mercadolivre.com.br'],shopee:['shopee.com.br'],reclame_aqui:['reclameaqui.com.br'],reddit:['reddit.com'],public_procurement:['pncp.gov.br']};
function hostOf(url){try{return new URL(url).hostname.toLowerCase().replace(/\.$/,'');}catch{return null;}}
function hostCategory(host){
 for(const [category,domains] of Object.entries(HOST_CATEGORIES))
  if(domains.some(domain=>host===domain||host.endsWith('.'+domain)))return category;
 return 'other';
}
export function summarizeHostMix(urls=[]){
 const hosts=new Map(),byCategory={};let invalid=0;
 for(const url of urls){const host=hostOf(url);if(!host){invalid++;continue;}hosts.set(host,(hosts.get(host)||0)+1);const k=hostCategory(host);byCategory[k]=(byCategory[k]||0)+1;}
 return {uniqueHosts:hosts.size,maxReferencesPerHost:Math.max(0,...hosts.values()),byCategory,invalid};
}
export function spreadSourcesByHost(urls=[],limit=20){
 const buckets=new Map();
 for(const url of new Set(urls)){const host=hostOf(url);if(!host)continue;if(!buckets.has(host))buckets.set(host,[]);buckets.get(host).push(url);}
 const result=[];for(let i=0;result.length<limit;i++){let added=false;for(const bucket of buckets.values()){if(i<bucket.length){result.push(bucket[i]);added=true;if(result.length===limit)break;}}if(!added)break;}
 return result;
}

export function planSources(explicit=[], seeds=[], discovered=[], limit=20) {
  const origins=new Map();
  const add=(url,origin)=>{if(!origins.has(url)&&origins.size<limit) origins.set(url,origin);};
  for(const url of explicit)add(url,'explicit');
  for(let i=0;i<Math.max(seeds.length,discovered.length)&&origins.size<limit;i++){
    if(i<discovered.length)add(discovered[i],'discovered');
    if(i<seeds.length)add(seeds[i],'institutional');
  }
  return {sources:[...origins.keys()],origins:Object.fromEntries(origins)};
}

export function collectionDiagnostic(error) {
  const message=String(error?.message??error??'');
  const code=String(error?.code??'');
  const http=message.match(/\bHTTP (\d{3})\b/);
  if(/janela_de_execucao_esgotada/.test(message))return 'budget_exhausted';
  if(/robots_bloqueado/.test(message))return 'robots_denied';
  if(/crawl_delay_excede/.test(message))return 'crawl_delay';
  if(http&&['401','403','429'].includes(http[1]))return 'access_refused';
  if(/robots_indisponivel/.test(message))return 'robots_unavailable';
  if(/redirecionamento/.test(message))return 'redirect_restricted';
  if(/privado|reservado/i.test(message))return 'private_address';
  if(/Tipo de conteúdo fora do escopo/.test(message))return 'unsupported_content';
  if(['pdf_extractor_missing','pdf_extractor_timeout','pdf_output_limit','pdf_extractor_error','pdf_no_text'].includes(code))return code;
  if(/^PDF /.test(message))return 'pdf_unreadable';
  if(/Documento excede/.test(message))return 'size_limit';
  if(/ENOTFOUND/.test(code+' '+message))return 'dns_not_found';
  if(/EAI_AGAIN/.test(code+' '+message))return 'dns_transient';
  if(/CERT|TLS|SSL/i.test(code+' '+message))return 'tls_error';
  if(/ETIMEDOUT|Tempo limite|timeout/i.test(code+' '+message))return 'upstream_timeout';
  if(/ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH/.test(code+' '+message))return 'connection_error';
  if(http)return Number(http[1])>=500||http[1]==='408'?'http_transient':'http_error';
  return 'collection_error';
}

export function retryableCollection(diagnostic) {
  return ['dns_transient','upstream_timeout','connection_error','http_transient'].includes(diagnostic);
}

export function summarizeCollection(pages=[],plan={sources:[],origins:{}}) {
  const byDiagnostic={},byOrigin={},byPhase={};
  const readUrls=[];
  let deferred=0,retries=0,networkReadAttempts=0;
  const planned={explicit:0,discovered:0,institutional:0};
  for(const url of plan.sources)planned[plan.origins[url]]++;
  for(const page of pages){
    const origin=plan.origins[page.url]||'linked';
    if(page.deferred)deferred++;
    retries+=Math.max(0,(page.attempts||1)-1);
    networkReadAttempts+=page.networkReadAttempts||0;
    for(const host of page.networkReadHosts||[])readUrls.push('https://'+host+'/');
    const phase=['robots','document','extract'].includes(page.phase)?page.phase:'unknown';
    byPhase[phase]=(byPhase[phase]||0)+1;
    const diagnostic=page.status==='collected'?'none':page.diagnostic||'collection_error';
    const key=page.status+':'+diagnostic;
    byDiagnostic[key]=(byDiagnostic[key]||0)+1;
    const bucket=byOrigin[origin]??={attempted:0,collected:0,blocked:0,failed:0};
    bucket.attempted++;
    if(['collected','blocked','failed'].includes(page.status))bucket[page.status]++;
  }
  return {planned,byOrigin,byDiagnostic,byPhase,deferred,retries,networkReadAttempts,hostMix:{planned:summarizeHostMix(plan.sources),reported:summarizeHostMix(pages.map(p=>p.url)),networkReads:summarizeHostMix(readUrls)},unattemptedInitial:plan.sources.filter(url=>!pages.some(p=>p.url===url)).length};
}

// Preserve query positions after a purely transient collection failure. Never retry an access refusal.
export function collectionRetryPositions(primary, pageReports){
 const existing=[...new Set(primary?.retryCursors||[])];
 if(Array.isArray(primary?.querySources)){
  const outcomes=new Map(pageReports.map(p=>[p.url,p]));
  const positions=primary.querySources.filter(g=>Number.isInteger(g.position)&&g.position>=0&&g.position<primary.nextCursor&&g.sources?.length&&g.sources.every(url=>{const p=outcomes.get(url);return !p||(p.status==='failed'&&(retryableCollection(p.diagnostic)||p.diagnostic==='budget_exhausted'));})).map(g=>g.position);
  const retryCursors=[...new Set([...existing,...positions])];
  return {retryCursors,requeued:retryCursors.length-existing.length};
 }
 if(!pageReports.length||pageReports.some(p=>p.status!=='failed'||!retryableCollection(p.diagnostic)))return {retryCursors:existing,requeued:0};
 const positions=(primary.reports||[]).filter(r=>Number.isInteger(r.position)&&r.position>=0&&r.position<primary.nextCursor&&r.accepted>0).map(r=>r.position);
 const retryCursors=[...new Set([...existing,...positions])].filter(n=>Number.isInteger(n)&&n>=0&&n<primary.nextCursor);
 return {retryCursors,requeued:retryCursors.length-existing.length};
}
