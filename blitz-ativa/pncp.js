import {rawRead} from './http.js';
import {coreMatches} from './semanticCore.js';
import {identity} from './extract.js';
import {normalize} from '../src/server/verifiedSearch.js';
import {setTimeout as sleep} from 'node:timers/promises';

const day = date => new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Sao_Paulo'}).format(date).replaceAll('-', '');
const dateValue = value => Date.parse(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(value || '') ? value + '-03:00' : value);
const words = text => normalize(text).split(' ').filter(word => word.length > 2 && !['para','com','dos','das'].includes(word));
export function matchesProduct(text, query) {
  const tokens = new Set(words(text));
  return words(query).every(word => tokens.has(word) || tokens.has(word + 's') ||
    (word.endsWith('s') && tokens.has(word.slice(0, -1))));
}

export async function procurement(options, {read = rawRead, now = Date.now(), delayMs = 1000, deadline: outerDeadline = Infinity} = {}) {
  const records = [], reports = [], seen = new Set(), seenItems = new Set();
  let requests = 0;
  const deadline = Math.min(Date.now() + 120000,outerDeadline);
  const parts = options.location.split(/[,\-]/).map(part => part.trim()).filter(Boolean);
  const national = normalize(options.location) === 'brasil';
  const uf = parts.at(-1)?.toUpperCase();
  if (!national && !(parts.length === 2 && /^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(uf)))
    throw Error('Para PNCP use Brasil ou Cidade, UF.');
  async function get(path) {
    let url=new URL(path,'https://pncp.gov.br');
    for(let redirects=0;redirects<=2;redirects++){
      if (requests >= 40 || Date.now() >= deadline) throw Error('Limite de 40 requisições ou 120 segundos PNCP atingido.');
      if (requests++) await sleep(delayMs);
      if(Date.now() >= deadline) throw Error('Janela de coleta PNCP esgotada.');
      const response=await read(url.href,{timeout:Math.max(1,Math.min(20000,deadline-Date.now())),maxBytes:4000000});
      if([301,302,307,308].includes(response.status)){
        const location=response.headers?.location;
        if(typeof location!=='string'||!location.trim()){
          // A malformed redirect is not followed. A single canonical trailing-slash
          // variant of the same official resource may be tried, within the budget.
          if(redirects===0 && url.pathname.startsWith('/api/pncp/') && !url.pathname.endsWith('/')){
            url.pathname+='/';continue;
          }
          throw Error('PNCP redirect missing location');
        }
        if(redirects===2)throw Error('PNCP redirect limit');
        const target=new URL(location,url);
        const resource=p=>p.replace(/^\/pncp-api\//,'/api/pncp/').replace(/\/$/,'');
        if(target.origin!=='https://pncp.gov.br'||target.username||target.password||target.search!==url.search||resource(target.pathname)!==resource(url.pathname))throw Error('PNCP redirect rejected');
        url=target;continue;
      }
      if(response.status===204)return {data:[],totalPaginas:0};
      if(response.status!==200)throw Error(`PNCP HTTP ${response.status}`);
      try{return JSON.parse(response.body);}catch{throw Error("PNCP invalid JSON");}
    }
  }
  async function scanNotice(notice,report) {
          const match = /^(\d{14})-1-(\d+)\/(\d{4})$/.exec(notice.numeroControlePNCP || '');
          const published = dateValue(notice.dataPublicacaoPncp);
          const proposalDeadline = dateValue(notice.dataEncerramentoProposta);
          const opening = dateValue(notice.dataAberturaProposta);
          if (!match || seen.has(match[0]) || !notice.orgaoEntidade?.razaoSocial ||
              /cancelad|anulad|revogad|suspens|encerrad|homologad/i.test(notice.situacaoCompraNome || '') || !Number.isFinite(published) || published > now || !(opening <= now && proposalDeadline > now) ||
              (!national && (normalize(notice.unidadeOrgao?.municipioNome) !== normalize(parts[0]) || notice.unidadeOrgao?.ufSigla !== uf))) return;
          // Mark a notice complete only after all its item pages were collected.
          // Fetch item text even when the generic procurement title omits the product.
          let itemEnd = false;
          for (let itemPage = 1; itemPage <= 3; itemPage++) {
            const path = `/api/pncp/v1/orgaos/${match[1]}/compras/${match[3]}/${Number(match[2])}`;
            let payload;
            try {payload = await get(path + `/itens?pagina=${itemPage}&tamanhoPagina=50`);}
            catch(error) {
              report.itemFailures=(report.itemFailures||0)+1;
              report.itemsLimited=true;
              report.itemDiagnostic=error.message;
              if(/HTTP (401|403|429)/.test(error.message)) throw error;
              break;
            }
            const items = Array.isArray(payload) ? payload : payload.data;
            if (!Array.isArray(items)) throw Error('Itens PNCP em formato inesperado.');
            for (const item of items.filter(item => ([options.query,...(options.alternatives||[])].some(query=>matchesProduct([item.descricao,item.informacaoComplementar].filter(Boolean).join(' '), query)) || coreMatches([item.descricao,item.informacaoComplementar].filter(Boolean).join(' '),options.query))
              && !/cancelad|anulad|revogad|homologad|fracassad|desert/i.test(item.situacaoCompraItemNome || ''))) {
              const intent = [item.descricao,item.informacaoComplementar].filter(x=>typeof x==='string'&&x.trim()).join(' | ');
              const strictMatch=[options.query,...(options.alternatives||[])].some(query=>matchesProduct(intent,query));
              const sourceUrl = `https://pncp.gov.br/app/editais/${match[1]}/${match[3]}/${Number(match[2])}`;
              const itemKey=identity(`${match[0]}:${item.numeroItem}`);
              if(seenItems.has(itemKey)) continue;
              seenItems.add(itemKey);
              records.push({key:itemKey, recordType:'purchase_mention',
                name:notice.orgaoEntidade.razaoSocial, cnpj:match[1], profileUrl:sourceUrl,
                location:[notice.unidadeOrgao?.municipioNome, notice.unidadeOrgao?.ufSigla].filter(Boolean).join(' - '),
                intent, matchedProduct:options.query, productMatch:strictMatch?'lexical_full':'semantic_core', technicalCompatibility:'not_assessed', itemNumber:item.numeroItem, publishedAt:new Date(published).toISOString(),
                proposalDeadline:new Date(proposalDeadline).toISOString(), proposalChannel:notice.linkSistemaOrigem || '',
                quantity:item.quantidade, unit:item.unidadeMedida, estimatedUnitPrice:item.valorUnitarioEstimado, estimatedTotalPrice:item.valorTotal, platform:'website',
                verificationStatus:'source_observed', evidence:{intent:{value:intent, excerpt:intent,
                  source:'PNCP · item de contratação com prazo aberto', sourceUrl, retrievedAt:new Date(now).toISOString()}}});
            }
            if (items.length < 50) {itemEnd = true; break;}
          }
          if (!itemEnd) report.itemsLimited = true;
          else seen.add(match[0]);
  }
  // GPT-provided public PNCP links are hints, not evidence. Verify the official
  // metadata and items directly before running the broad national scan.
  const targets=new Map();
  for(const source of options.sources || []){
    try{
      const u=new URL(source);
      const m=/^\/(?:app\/)?editais\/(\d{14})\/(\d{4})\/(\d{1,9})\/?$/.exec(u.pathname);
      if(u.origin==='https://pncp.gov.br' && !u.username && !u.password && m && Number(m[3])>0){
        targets.set(`${m[1]}-1-${Number(m[3])}/${m[2]}`,`/api/pncp/v1/orgaos/${m[1]}/compras/${m[2]}/${Number(m[3])}`);
      }
    }catch{}
  }
  for(const [id,path] of [...targets].slice(0,3)){
    const report={source:'PNCP',strategy:'direct_notice',noticeId:id,status:'collected',received:0};
    try{
      let notice;
      try { notice=await get(path); }
      catch(error) {
        // Probe the official consultation API only for a failed route, not access refusals.
        if(!/PNCP (?:HTTP (?:404|405)|redirect missing location|redirect limit)/.test(error.message))throw error;
        notice=await get(path.replace('/api/pncp/v1/','/api/consulta/v1/'));
        report.metadataRoute='consulta_fallback';
      }
      const parsed=/^(\d{14})-1-(\d+)\/(\d{4})$/.exec(notice.numeroControlePNCP || '');
      if(!parsed || `${parsed[1]}-1-${Number(parsed[2])}/${parsed[3]}`!==id)throw Error('PNCP identity mismatch');
      report.received=1;
      await scanNotice(notice,report);
    }catch(error){report.status='failed';report.reason=error.message;}
    reports.push(report);
    if(/HTTP (401|403|429)/.test(report.reason||''))return {records,reports};
  }
  for (const modality of [6,8,9]) {
    let exhausted = false;
    for (let page = 1; page <= options.pncpPages; page++) {
      const params = new URLSearchParams({dataFinal:day(new Date(now + 30 * 86400000)),
        codigoModalidadeContratacao:String(modality), pagina:String(page), tamanhoPagina:'50'});
      if (!national) params.set('uf', uf);
      const report = {source:'PNCP', modality, page, status:'collected', received:0};
      try {
        const response = await get('/api/consulta/v1/contratacoes/proposta?' + params);
        const notices = response.data;
        if (!Array.isArray(notices)) throw Error('Formato inesperado PNCP.');
        report.received = notices.length;
        // Prioritize notices with explicit product words; still sample generic titles.
        const priority = notice => {
          const title = String(notice.objetoCompra || '')+' '+String(notice.informacaoComplementar || '');
          const tokens = new Set(words(title));
          return words(options.query).filter(word=>tokens.has(word)).length;
        };
        const ordered = [...notices].sort((a,b)=>priority(b)-priority(a));
        // Bound per-page item work so unrelated generic notices cannot consume the whole budget.
        const shortlist=ordered.filter(n=>priority(n)>0).slice(0,6);
        const generic=ordered.filter(n=>priority(n)===0).slice(0,2);
        if(shortlist.length+generic.length<ordered.length) report.itemsLimited=true;
        for (const notice of [...shortlist,...generic]) {
          if(requests>=40 || Date.now()>=deadline){report.itemsLimited=true;report.itemDiagnostic='PNCP budget exhausted';break;}
          await scanNotice(notice,report);
        }
        exhausted = notices.length < 50 || Number(response.totalPaginas) <= page;
      } catch (error) {report.status = 'failed'; report.reason = error.message;}
      reports.push(report);
      if (exhausted || report.status === 'failed') break;
    }
    if (!exhausted) reports.push({source:'PNCP', modality, status:'limited', reason:'Amostra atingiu limite de páginas ou houve falha.'});
  }
  return {records, reports};
}
