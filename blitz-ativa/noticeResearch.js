import {productRelevant} from './relevance.js';
import {identity} from './extract.js';
// Only public, explicitly labelled institutional notices. Never infer buyer from publisher.
export function noticeResearch(documents,input){
 const rows=new Map();
 for(const doc of documents||[]){
  if(!doc?.url||!doc?.body)continue;
  let url;try{url=new URL(doc.url);}catch{continue;}
  if(url.protocol!=='https:')continue;
  if(doc.format==='pdf'){
   // A positive publication must contain its own named buyer, process and product.
   // Never join an annulment or another notice on the same page.
   const blocks=String(doc.body).split(/(?:^|\n)\s*Aviso de Licita[çc][ãa]o\s*(?:\n|$)/iu).slice(1);
   for(const block of blocks){
    const text=block.split(/\n\s*(?:\.{6,}|Poder Legislativo|Homologa[çc][ãa]o|Revoga[çc][ãa]o|Anula[çc][ãa]o)/iu)[0].replace(/\s+/g,' ').slice(0,2500);
    const match=/^\s*A\s+(Superintend[êe]ncia\s+.{5,150}?)\s+torna p[úu]blico o Preg[ãa]o Eletr[ôo]nico n[º°.]?\s*(\d{1,5}\/\d{4})\s*:/iu.exec(text);
    if(!match||!productRelevant(text,input))continue;
    const name=match[1], process=match[2], evidenceUrl=doc.url+'#page='+doc.page;
    const key=identity(name.toLowerCase()+':'+process+':'+evidenceUrl);
    rows.set(key,{businessName:name,region:null,product:input.query,evidenceUrl,website:null,status:'business_relevance_only',purchaseIntent:'not_assessed',buyerRole:'named_institutional_notice_candidate',requiredChannels:['whatsapp','instagram','email'],reviewRequired:true,noticeEvidence:{buyerLabel:match[0],process,productExcerpt:text.slice(0,1200),observedAt:doc.fetchedAt||null,deadlineVerified:false,contentHash:doc.contentHash,page:doc.page}});
   }
   continue;
  }
  const body=String(doc.body).replace(/\s+/g,' ').slice(0,24000);
  if(!/\b(licita[çc][ãa]o|preg[ãa]o|edital|contrata[çc][ãa]o)\b/i.test(body))continue;
  // Require contiguous product terms in a local excerpt, not scattered across a portal.
  const snippets=body.match(/[^.!?;]{1,350}/g)||[];
  const product=snippets.find(x=>productRelevant(x,input));
  if(!product)continue;
  const match=/(?:órgão contratante|órgão comprador|entidade contratante|unidade compradora|contratante)\s*[:–-]\s*(.{5,180}?)(?=\s+(?:CNPJ|Objeto|Edital|Pregão|Modalidade|Município|UASG|Data|Valor|Unidade|Situação|Processo)\s*[:–-]|[;|]|$)/iu.exec(body);
  if(!match)continue;
  const name=match[1].trim();
  // Restrict to institutional names, never use a named individual.
  if(!/\b(prefeitura|municip[ií]pio|companhia|servi[çc]o|superintend[êe]ncia|autarquia|secretaria|departamento|universidade|instituto|funda[çc][ãa]o|cons[óo]rcio|estado)\b/i.test(name))continue;
  const key=identity(name.toLowerCase()+':'+doc.url);
  rows.set(key,{businessName:name,region:null,product:input.query,evidenceUrl:doc.url,website:null,status:'business_relevance_only',purchaseIntent:'not_assessed',buyerRole:'named_institutional_notice_candidate',requiredChannels:['whatsapp','instagram','email'],reviewRequired:true,noticeEvidence:{buyerLabel:match[0],productExcerpt:product.trim(),observedAt:doc.fetchedAt||null,deadlineVerified:false}});
 }
 return [...rows.values()].slice(0,30);
}
