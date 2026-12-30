import {createHash} from 'node:crypto';
import {prioritizePlan} from './sourceProductivity.js';
import {marketDemandQueries} from '../semantic-intent/market-demand.mjs';
import {adaptivePlan} from '../semantic-intent/adaptive.mjs';
import {setTimeout as sleep} from 'node:timers/promises';
import {canonicalUrl} from './config.js';
import {applicationQueries,applicationEvidence} from './applicationDiscovery.js';
import {semanticCore} from './semanticCore.js';
import {discoveryRelevant} from './relevance.js';
import {spreadSourcesByHost,summarizeHostMix} from './collection-policy.js';
import {referenceIssue,engineAudit} from './indexQuality.js';
import {rawRead} from './http.js';
import infrastructure from './infrastructure.json' with {type:'json'};

export function discoveryPlan(input) {
  const region = input.location === 'Brasil' ? '' : input.location;
  const regionalProduct = [input.query,region].filter(Boolean).join(' ');
  const companyDemand = {purpose:'business_demand', query:`${regionalProduct} ("solicitação de cotação" OR "aquisição de" OR "contratação de" OR "pedido de orçamento")`};
  const consumerDemand = {purpose:'consumer_demand', query:`${regionalProduct} ("quero comprar" OR "onde comprar" OR "quanto custa" OR "quanto fica")`};
  const regional = {purpose:'regional', query:regionalProduct};
  const social = {purpose:'social', query:`${input.query} (site:instagram.com OR site:facebook.com OR site:tiktok.com OR site:youtube.com)`};
  const competitors = {purpose:'competitors', query:input.query};

  if(input.focus==='commercial_prospects'){
    const core=semanticCore(input.query)||input.query;
    const product=[core,region].filter(Boolean).join(' ');
    return [{purpose:'commercial_catalog',query:product+' (distribuidora OR atacado OR loja)'},
      companyDemand,...applicationQueries(input)].filter((v,i,a)=>a.findIndex(x=>x.query===v.query)===i);
  }
  const plans = {
    b2b:[companyDemand,regional,competitors,social],
    b2c:[consumerDemand,social,regional,{purpose:'experiences', query:`${input.query} (site:reclameaqui.com.br OR "usei e gostei" OR "não funcionou")`}],
    both:[companyDemand,consumerDemand,regional,social],
  };
  const base = plans[input.audience];
  const semantic = adaptivePlan({product:input.query,region,mode:input.wide ? 'expanded' : 'auto',maxQueries:28});
  const additions = semantic.queries.filter(row=>row.term !== input.query).map(row=>({purpose:`semantic_${row.dimension}`,query:row.query,semanticTerm:row.term,sector:row.sector}));
  const intent = '("quero comprar" OR "onde comprar" OR "preciso" OR "alguém indica" OR "cotação" OR "qual o preço")';
  const channels = [
    ['facebook_groups','site:facebook.com/groups'],
    ['instagram','site:instagram.com'],
    ['youtube','site:youtube.com'],
    ['tiktok','site:tiktok.com'],
    ['facebook_public','site:facebook.com'],
    ['mercado_livre','site:mercadolivre.com.br'],
    ['shopee','site:shopee.com.br'],
    ['reclame_aqui','site:reclameaqui.com.br'],
    ['forums','(site:reddit.com OR fórum)']
  ];
  const channelQueries=channels.map(([channel,site])=>({purpose:'channel_'+channel,query:regionalProduct+' '+site+' '+intent}));
  const problem=semantic.queries.find(row=>row.dimension==='problem');
  const problemQueries=problem?channels.slice(0,5).map(([channel,site])=>({purpose:'problem_'+channel,query:problem.query+' '+site,semanticTerm:problem.term})):[];
  const core=semanticCore(input.query);
  const broad = core && input.audience!=='b2c' ? [{purpose:'broad_procurement_discovery',query:['"'+core+'"',region,'(edital OR pregão OR aquisição OR cotação)'].filter(Boolean).join(' ')}] : [];
  const consumerFirst = input.audience==='b2c' ? [
    {purpose:'consumer_quote',query:`${regionalProduct} ("me passa o valor" OR "pode me mandar o orçamento" OR "quanto fica" OR "tem pronta entrega")`},
    {purpose:'consumer_forum',query:`${regionalProduct} (site:reddit.com OR fórum OR "perguntas e respostas") ("onde compro" OR "alguém indica" OR "preciso comprar")`},
    {purpose:'consumer_social',query:`${regionalProduct} (site:facebook.com/groups OR site:instagram.com OR site:youtube.com OR site:tiktok.com) ("quero comprar" OR "qual o valor" OR "vocês entregam")`}
  ] : [];
  const plan = [...base.slice(0,input.audience === 'both' ? 2 : 1),...consumerFirst,...broad,...applicationQueries(input).slice(0,2),...additions.slice(0,2),...marketDemandQueries(input).slice(0,2),...channelQueries.flatMap((row,i)=>[row,...marketDemandQueries(input).slice(i+2,i+3)]),...additions.slice(2),...problemQueries,...applicationQueries(input).slice(2),...marketDemandQueries(input).slice(channelQueries.length+2),...base.slice(input.audience === 'both' ? 2 : 1)];
  return plan.filter((item,index)=>plan.findIndex(other=>other.query === item.query) === index);
}

// Channel-restricted queries must actually point to the named platform. Never unwrap redirects.
const CHANNEL_DOMAINS={facebook_groups:['facebook.com'],facebook_public:['facebook.com'],instagram:['instagram.com'],youtube:['youtube.com','youtu.be'],tiktok:['tiktok.com'],mercado_livre:['mercadolivre.com.br'],shopee:['shopee.com.br'],reclame_aqui:['reclameaqui.com.br']};
export function channelAllows(purpose,link){
 if(['social','consumer_social'].includes(purpose)){
  const u=new URL(link);const host=u.hostname.toLowerCase();
  return ['facebook.com','instagram.com','youtube.com','youtu.be','tiktok.com'].some(domain=>host===domain||host.endsWith('.'+domain));
 }
 const channel=purpose.replace(/^(channel|problem)_/,'');
 const domains=CHANNEL_DOMAINS[channel];
 if(!domains||! /^(channel|problem)_/.test(purpose))return true;
 const url=new URL(link),host=url.hostname.toLowerCase();
 if(!domains.some(domain=>host===domain||host.endsWith('.'+domain)))return false;
 return channel!=='facebook_groups'||/^\/groups(?:\/|$)/.test(url.pathname);
}

// Search results supply discovery URLs only. Qualification always reads the original page.
export async function discover(input, {read = rawRead, deadline = Infinity,
  searxUrl = process.env.BLITZ_ATIVA_SEARXNG_URL || infrastructure.searxUrl, authToken = process.env.BLITZ_ATIVA_SEARXNG_AUTH_TOKEN, maxQueries = 4, cursor = 0, retryCursors: pendingRetries = [], planId: previousPlanId, delayMs = 1100, cache, concurrency = 1, productivityHistory = []} = {}) {
  const reports = [], candidates = new Map();
  const groups = [];
  const engine = searxUrl ? 'SearXNG configurado' : 'Mwmbl público';
  const fullPlan = prioritizePlan(discoveryPlan(input),productivityHistory,input.audience==='both'?2:1);
  const planId = createHash('sha256').update(JSON.stringify(fullPlan)).digest('hex');
  const changed = previousPlanId != null && previousPlanId !== planId;
  const start = !changed && Number.isInteger(cursor) ? Math.max(0,Math.min(cursor,fullPlan.length)) : 0;
  const retryCursors = [...new Set((!changed && Array.isArray(pendingRetries) ? pendingRetries : []).filter(n=>Number.isInteger(n)&&n>=0&&n<start))];
  const budget = Math.max(1,Math.min(8,searxUrl ? maxQueries : Math.min(2,maxQueries)));
  const retryBudget = retryCursors.length && start < fullPlan.length && budget > 1 ? 1 : start >= fullPlan.length ? budget : 0;
  const indices = [...retryCursors.slice(0,retryBudget),...Array.from({length:Math.min(budget-retryBudget,fullPlan.length-start)},(_,i)=>start+i)].slice(0,budget);
  let nextCursor = start, blocked = false;
  const width = searxUrl ? Math.max(1,Math.min(2,Math.floor(Number(concurrency)||1))) : 1;
  const execute = async position => {
    const search = fullPlan[position];
    const report = {source:engine,kind:'discovery',query:search.query,purpose:search.purpose,position,status:'running',retrievedAt:new Date().toISOString()};
    reports.push(report);
    try {
      const url = new URL(searxUrl ? canonicalUrl(searxUrl) : 'https://api.mwmbl.org/api/v2/search/');
      if (searxUrl) {
        if (url.pathname !== '/' || url.search || url.hash) throw Error('SearXNG exige uma origem HTTPS sem caminho.');
        url.pathname = '/search';url.searchParams.set('format','json');url.searchParams.set('language','pt-BR');
      }
      url.searchParams.set('q',search.query);
      const cached = cache?.get(url.href);
      let data;
      if (cached) {
        data=cached.data;report.retrievedAt=cached.retrievedAt;report.cacheHit=true;
      } else {
      const response = await read(url.href,{timeout:Math.max(1,Math.min(searxUrl ? 16000 : 3500,deadline-Date.now())),
        ...(searxUrl && authToken ? {authorization:`Bearer ${authToken}`} : {})});
      if (response.status !== 200) throw Error(`HTTP ${response.status}`);
      data = JSON.parse(response.body);
      if (!Array.isArray(data?.results)) throw Error('Resposta de descoberta inválida.');
      cache?.set(url.href,data,report.retrievedAt);
      report.cacheHit=false;
      }
      const group = [];
      const audit=engineAudit(data);
      report.examined = Math.min(20,data.results.length);
      for (const item of data.results.slice(0,20)) {
        let outcome='rejected';
        try {
          // Upgrade only ordinary HTTP discovery references. The crawler still
          // requires public DNS, verified HTTPS and original-page evidence.
          let candidateUrl=item.url;
          const candidate=new URL(candidateUrl);
          if(candidate.protocol==='http:' && !candidate.username && !candidate.password && !candidate.port){
            candidate.protocol='https:';
            candidateUrl=candidate.href;
            report.httpsUpgraded=(report.httpsUpgraded||0)+1;
          }
          const link = canonicalUrl(candidateUrl);
          if(!channelAllows(search.purpose,link)){report.discardedChannel=(report.discardedChannel||0)+1;continue;}
          const snippet=`${item.title || ''} ${item.content || ''} ${decodeURIComponent(new URL(link).pathname)}`;
          if (!(search.applicationTerm ? applicationEvidence(snippet,input)===search.applicationTerm || !!applicationEvidence(snippet,input) : discoveryRelevant(snippet,search.semanticTerm ? {...input,alternatives:[...(input.alternatives || []),search.semanticTerm]} : input))) {
            report.discardedIrrelevant = (report.discardedIrrelevant || 0)+1;continue;
          }
          if (/\.(pdf|zip|jpg|jpeg|png|mp4)$/i.test(new URL(link).pathname)) {report.discardedFormat=(report.discardedFormat||0)+1;continue;}
          const issue=referenceIssue(link);
          if(issue){report.discardedOrigin=(report.discardedOrigin||0)+1;report.originIssues??={};report.originIssues[issue]=(report.originIssues[issue]||0)+1;continue;}
          outcome='accepted';group.push(link);
          if (!candidates.has(link)) candidates.set(link,{url:link,title:String(item.title || '').slice(0,300),
            purpose:search.purpose,query:search.query,source:engine,retrievedAt:report.retrievedAt,status:'discovered'});
        } catch (error) {
          report.discardedInvalid=(report.discardedInvalid||0)+1;
          // Classify locally, without leaking URLs, query strings, or exception messages.
          const message=String(error?.message || '');
          const reason=error instanceof URIError ? 'malformed_uri_encoding' :
            message==='URL contém possível credencial.' ? 'credential_like_query' :
            message==='A fonte deve usar HTTPS público sem credenciais.' ? (() => {
              try {
                const u=new URL(item.url);
                return u.username||u.password ? 'embedded_credentials' : u.port ? 'unsupported_port' : 'unsupported_scheme';
              } catch {return 'invalid_url';}
            })() :
            error?.code==='ERR_INVALID_URL' ? 'invalid_url' : 'other_processing_error';
          report.invalidReasons ??= {};
          report.invalidReasons[reason]=(report.invalidReasons[reason]||0)+1;
        } finally {audit.record(item,outcome);}
      }
      report.indexQuality={observed:audit.observed,accepted:audit.accepted,rejected:audit.rejected,failed:audit.failed};
      report.accepted = group.length;
      report.hostMix=summarizeHostMix([...new Set(group)]);
      groups.push({position,group});
      report.status = 'collected';report.received = data.results.length;
      if (data.unresponsive_engines?.length) {report.status='limited';report.reason='Parte dos mecanismos de pesquisa está indisponível.';}
    } catch (error) {
      report.status = /HTTP (401|403|429)/.test(error.message) ? 'blocked' : 'failed';
      report.reason = error.message;
    }
    return report;
  };
  for(let offset=0;offset<indices.length;offset+=width){
    if(offset && delayMs>0) await sleep(delayMs);
    if(Date.now()+1500>=deadline){reports.push({source:engine,status:'limited',reason:'Janela de descoberta esgotada.'});break;}
    const wave=await Promise.all(indices.slice(offset,offset+width).map(execute));
    for(const report of wave){
      const position=report.position;
      nextCursor=Math.max(nextCursor,position+1);
      if(['failed','blocked'].includes(report.status)||(report.status==='limited'&&report.accepted===0)){
        // Rotate a failed retry to the tail, avoiding perpetual starvation of later retries.
        const prior=retryCursors.indexOf(position);
        if(prior>=0)retryCursors.splice(prior,1);
        retryCursors.push(position);
      }else{
        const i=retryCursors.indexOf(position);if(i>=0)retryCursors.splice(i,1);
      }
    }
    if(wave.some(report=>report.status==='blocked')){blocked=true;break;}
  }
  groups.sort((a,b)=>a.position-b.position);
  const ranked = spreadSourcesByHost(Array.from({length:20},(_,index)=>groups.map(({group})=>group[index])).flat().filter(Boolean),20);
  return {relevanceVersion:2,planId,planReset:changed,retryCursors,nextCursor,totalQueries:fullPlan.length,hasMore:!blocked && (nextCursor<fullPlan.length || retryCursors.length>0),blocked,querySources:groups.map(({position,group})=>({position,sources:[...new Set(group)]})),sources:ranked,candidates:ranked.map(url=>candidates.get(url)),reports,
    coverage:searxUrl ? 'Índice do SearXNG configurado, incluindo consultas por redes e experiências.' :
      'Índice público Mwmbl com cobertura limitada. Acesso anônimo sujeito à quota e disponibilidade do serviço. SearXNG próprio amplia as consultas.'};
}
