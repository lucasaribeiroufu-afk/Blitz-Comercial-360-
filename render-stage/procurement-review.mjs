// Read one public procurement notice. No contact extraction, no automated outreach or lead transfer.
import {productRadarInput,compatibleProduct,pncpNoticeSource,reviewPncpNotice} from '../src/server/productRadar.js';
import {canonicalUrl} from '../blitz-ativa/config.js';
const fold=x=>String(x??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const procurement= /\b(?:cotacao|cotacoes|licitacao|licitacoes|edital|editais|compras|contratacoes|contratacao|chamamento|fornecedores|aquisicao)\b/;
const titleMarker=/\b(?:cotacao de precos|pedido de cotacao|edital|aviso de compra|aviso de contratacao|chamamento de fornecedores|solicitacao de proposta|solicitacao de cotacao)\b/;
const closed=/\b(?:contratacao encerrada|contratacao cancelada|contratacao suspensa|cotacao encerrada|cotacao cancelada|cotacao suspensa|licitacao encerrada|licitacao cancelada|licitacao suspensa|homologad[ao]|revogad[ao]|anulad[ao]|prazo encerrado)\b/;
const open=/\b(?:contratacao aberta|cotacao aberta|licitacao aberta|recebendo propostas|recebimento de propostas aberto|aberto para propostas)\b/;
const months=['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const dpat='(\\d{1,2}) de ('+months.join('|')+') de (\\d{4})';
const range=new RegExp('\\bde '+dpat+' (?:a|ate) '+dpat+',? ate (\\d{1,2})h(?:(\\d{2}))?\\s*\\(horario de brasilia\\)','g');
function instant(day,month,year,hour=0,minute=0){
 const y=Number(year),m=months.indexOf(month),d=Number(day),h=Number(hour),min=Number(minute);
 if(y<2000||y>2100||m<0||d<1||d>31||h>23||min>59)return NaN;
 const dt=new Date(Date.UTC(y,m,d,h,min));
 if(dt.getUTCDate()!==d||dt.getUTCMonth()!==m)return NaN;
 return dt.getTime()+10800000;
}
export function procurementSource(raw){
 if(typeof raw!=='string'||raw.length>500)throw new RangeError('Informe a URL HTTPS de um aviso de compra público.');
 let u;try{u=new URL(raw);}catch{throw new RangeError('URL de fonte inválida.');}
 if(u.search||u.hash||u.username||u.password||u.protocol!=='https:'||u.port||!/(?:\.gov\.br|\.org\.br|\.edu\.br|\.com\.br)$/.test(u.hostname)||!procurement.test(fold(u.pathname).replace(/[-_/]/g,' '))||u.pathname.includes('%'))throw new RangeError('Use uma página institucional brasileira de compras, sem parâmetros ou fragmentos.');
 return canonicalUrl(u.href);
}
export function classifyProcurement(doc,input,now){
 const title=fold(doc?.title),body=fold(doc?.body);
 if(!titleMarker.test(title)||!compatibleProduct(input.product,title))return {status:'product_or_notice_not_verified'};
 if(input.city){
  const city=input.city.replace(/[.*+?^$\{\}()|[\]\\]/g,'\\$&');
  const local=new RegExp('\\b(?:localidade|local de entrega|municipio de entrega)\\s*[:–-]?\\s*'+city+'\\s*[-/–,]\\s*'+input.uf.toLowerCase()+'\\b');
  if(!local.test(body))return {status:'region_not_verified'};
 }
 if(closed.test(body))return {status:'closed_or_conflicting_status'};
 if(!open.test(body))return {status:'open_status_not_verified'};
 const windows=[...body.matchAll(range)];
 if(windows.length!==1)return {status:'deadline_not_verified'};
 const r=windows[0],start=instant(r[1],r[2],r[3]),end=instant(r[4],r[5],r[6],r[7],r[8]||0);
 const publication=[...body.matchAll(new RegExp('\\bpublicado(?: em)? '+dpat,'g'))];
 if(publication.length!==1)return {status:'publication_not_verified'};
 const pub=instant(publication[0][1],publication[0][2],publication[0][3]);
 if(![start,end,pub,now].every(Number.isFinite)||pub>now||start>=end||pub>end)return {status:'deadline_not_verified'};
 if(now>=end)return {status:'expired'};
 // Day-only opening data cannot establish already-open status on opening day.
 if(now<start+86400000)return {status:'opening_time_not_verified'};
 return {status:'documented_open_request',publishedDate:new Date(pub-10800000).toISOString().slice(0,10),proposalDeadline:new Date(end).toISOString(),signals:['product_in_notice_title','open_status','published_date','future_proposal_deadline',...(input.city?['explicit_delivery_region']:[])]};
}
const defaultRead=async (options,settings)=>(await import('./reviewed-page.mjs')).crawlReviewedPage(options,settings);
export async function reviewProcurement(body,{crawl=defaultRead,clock=Date.now,transport=fetch}={}){
 if(pncpNoticeSource(body.sourceUrl))return reviewPncpNotice(body,{clock,transport});
 const input=productRadarInput(body),url=procurementSource(body.sourceUrl),start=clock();
 const base={product:input.product,location:input.location,sourceUrl:url,sourceHost:new URL(url).hostname,purchaseConfirmed:false,contactAuthorized:false,commercialReady:false,organizationIdentityVerified:false,observedAt:new Date(start).toISOString()};
 let result;try{result=await crawl({sources:[url],maxPages:1,maxDepth:0,discover:false},{deadline:Date.now()+22000});}catch{return {...base,status:'source_unavailable'};}
 const check=result?.pages?.[0];
 if(check?.url!==url||check.status!=='collected')return {...base,status:check?.status==='blocked'?'source_blocked':'source_unavailable'};
 const doc=result.documents?.[0];
 try{if(!doc||new URL(procurementSource(doc.url)).origin!==new URL(url).origin)return {...base,status:'source_unavailable'};}catch{return {...base,status:'source_unavailable'};}
 const stamp=Date.parse(doc.fetchedAt);
 if(!Number.isFinite(stamp)||stamp<start-60000||stamp>clock()+1000)return {...base,status:'source_unavailable'};
 return {...base,observedAt:doc.fetchedAt,...classifyProcurement(doc,input,clock())};
}
