import {useState,type FormEvent} from 'react';
import {apiHeaders} from '../services/apiAuth';
type Offer={id:string;product:string;active:boolean};
type Candidate={sourceUrl:string;itemNumber:number;organization:string;description:string;location:string;proposalDeadline:string;observedAt:string};
type DirectoryReference={id:string;name:string;website:string;operatingStatus:string;status:string};
type Commercial={directoryReferences?:DirectoryReference[];status:string;discovery:{status:string;queries:number;discovered:number};pages:{observed:number;blocked:number;failed:number;pending:number};prospects:{name:string;sourceUrl:string;website:string;location:string;basis:string;compatibility:string;observedAt:string}[];catalogReferences:{title:string;sourceUrl:string;compatibility:string;observedAt:string}[];purchaseSignals:{name:string;sourceUrl:string;publishedAt:string}[]};
type Result={product:string;location:string;elapsedMs:number;publicDemand:{status:string;requests:number;notices:number;items:number;failures:number;excludedStatuses:number;candidates:Candidate[]};voluntaryQuotes:{counts:null};commercial?:Commercial};
const input='w-full rounded-lg border border-zinc-700 bg-zinc-950 p-2.5 text-white';
const normalized=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/\s+/g,' ');
export function ProductRadarPanel({offers}:{offers:Offer[]}){
 const [query,setQuery]=useState(''),[location,setLocation]=useState('Brasil'),[sources,setSources]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<Result|null>(null);
 const [reviewIds,setReviewIds]=useState<string[]>([]),[reviewStatus,setReviewStatus]=useState(''),[reviewUnconfirmed,setReviewUnconfirmed]=useState(false);
 async function search(e:FormEvent){e.preventDefault();setBusy(true);setError('');setResult(null);setReviewIds([]);setReviewStatus('');setReviewUnconfirmed(false);
  try{const r=await fetch('/api/demand-radar',{method:'POST',headers:await apiHeaders(),body:JSON.stringify({action:'product-radar-v1',query,location,sourceUrls:sources.split('\n').map(s=>s.trim()).filter(Boolean)}),signal:AbortSignal.timeout(30000)});const d=await r.json();if(!r.ok)throw Error(d.error||'Fonte indisponível');setResult(d);}
  catch(e){setError(e instanceof Error?e.message:'Fonte indisponível');}
  finally{setBusy(false);}
 }
 const selected=result&&result.product===query.trim()&&result.location===location.trim()?result:null;
 async function review(){if(!selected||!reviewIds.length)return;setBusy(true);setError('');setReviewStatus('');setReviewUnconfirmed(false);
  const unknown=()=>{setReviewUnconfirmed(true);setReviewStatus('Gravação não confirmada. O servidor gratuito pode estar despertando. Aguarde cerca de um minuto e reenvie a mesma seleção; o Sherlock não cria duplicatas. Nenhum resultado é presumido.');};
  try{
   const r=await fetch('/api/demand-radar',{method:'POST',headers:await apiHeaders(),body:JSON.stringify({action:'regional-prospect-review-v1',query:selected.product,location:selected.location,selectedIds:reviewIds}),signal:AbortSignal.timeout(25000)});
   if(r.status===409){setError('Registro conflitante. Revise a fonte antes de repetir.');return;}
   if(r.status===400||r.status===401||r.status===403){setError('Solicitação rejeitada. Verifique a seleção e sua autorização.');return;}
   if(!r.ok){unknown();return;}
   const d=await r.json();
   if(d.status!=='verified'||d.selected!==reviewIds.length||!Number.isSafeInteger(d.added)||!Number.isSafeInteger(d.alreadyPresent)||d.added<0||d.alreadyPresent<0||d.added+d.alreadyPresent!==d.selected||d.contactAuthorized!==false||d.purchaseConfirmed!==false||d.messagesSent!==0){unknown();return;}
   setReviewStatus('Sherlock confirmou: '+d.added+' novos, '+d.alreadyPresent+' já presentes. Nenhum contato autorizado.');
  }catch{unknown();}finally{setBusy(false);}
 }

 const eligible=offers.filter(o=>o.active&&normalized(o.product)===normalized(query)&&query.trim());
 return <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-3">
 <h2 className="text-lg font-semibold text-white">Radar por produto · homologação</h2>
 <form onSubmit={search} className="grid sm:grid-cols-2 gap-3"><label className="text-sm text-zinc-300">Produto<input required maxLength={120} value={query} disabled={busy} onChange={e=>{setQuery(e.target.value);setResult(null)}} className={input}/></label>
 <label className="text-sm text-zinc-300">Região<input required value={location} disabled={busy} onChange={e=>{setLocation(e.target.value);setResult(null)}} className={input} placeholder="Brasil ou Cidade - UF"/></label>
 <label className="text-sm text-zinc-300 sm:col-span-2">Páginas comerciais (opcional, até três URLs)<textarea value={sources} disabled={busy} onChange={e=>{setSources(e.target.value);setResult(null)}} className={input} placeholder="https://..." rows={2}/></label>
 <button disabled={busy} className="text-teal-300 text-left">{busy?'Consultando fontes…':'Buscar oportunidades'}</button></form>
 {error&&<p role="alert" className="text-amber-300 text-sm">{error}</p>}
 {selected&&<div aria-live="polite" className="space-y-2"><p className="text-sm text-zinc-400">PNCP: {selected.publicDemand.status==='unavailable'?'Indisponível':selected.publicDemand.status==='partial'?'Resposta parcial':'Amostra limitada'} · {selected.publicDemand.notices} editais observados · {selected.publicDemand.items} itens · {Math.round(selected.elapsedMs/1000)} s · {selected.publicDemand.failures} falhas · {selected.publicDemand.excludedStatuses} excluídos por situação</p>
 <p className="text-sm text-zinc-300">{selected.publicDemand.candidates.length} candidatos institucionais para revisão técnica. Não são compras confirmadas.</p>
 {selected.publicDemand.candidates.map(c=><article key={c.sourceUrl+':'+c.itemNumber} className="border-t border-zinc-800 pt-2 text-sm"><p className="font-semibold text-white">{c.organization}</p><p className="text-zinc-300">{c.description}</p><p className="text-xs text-zinc-400">{c.location} · Item {c.itemNumber} · Prazo {new Date(c.proposalDeadline).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}</p><a href={c.sourceUrl} target="_blank" rel="noreferrer" className="underline text-teal-300">Conferir edital original</a></article>)}</div>}
 {selected?.commercial&&<div className="border-t border-zinc-800 pt-3 space-y-2"><h3 className="font-semibold text-white">Prospecção comercial</h3>
 <p className="text-xs text-zinc-400">Busca: {selected.commercial.discovery.status==='not_configured'?'Credencial de busca não configurada':selected.commercial.discovery.status==='manual_sources'?'Fontes informadas para revisão':selected.commercial.discovery.status} · {selected.commercial.pages.observed} páginas observadas · {selected.commercial.pages.blocked} bloqueadas · {selected.commercial.pages.failed} falhas · {selected.commercial.pages.pending} pendentes.</p>
 <p className="text-sm text-zinc-300">{selected.commercial.prospects.length} organizações potenciais · {selected.commercial.catalogReferences.length} referências de catálogo · {selected.commercial.purchaseSignals.length} sinais empresariais para revisão. Nenhum comprova compra.</p>
 {!!selected.commercial.directoryReferences?.length&&<div className="space-y-2 border-t border-zinc-800 pt-3"><p className="text-sm text-zinc-300">Referências regionais para revisão, não são compradores. Selecione estabelecimentos para encaminhar à fila privada.</p>
 {selected.commercial.directoryReferences.map(p=><div key={p.id} className="text-sm flex items-start gap-2"><input type="checkbox" disabled={busy} checked={reviewIds.includes(p.id)} onChange={e=>{setReviewIds(prev=>e.target.checked?[...prev,p.id]:prev.filter(id=>id!==p.id));setReviewStatus('');setReviewUnconfirmed(false);}}/><div><p className="text-white">{p.name}</p><a className="text-teal-300 underline" href={p.website} target="_blank" rel="noreferrer">Site de referência</a><p className="text-zinc-400">Situação: {p.operatingStatus==='open'?'informada como aberta':'não confirmada'}</p></div></div>)}
 <button type="button" disabled={busy||!reviewIds.length} onClick={review} className="text-teal-300 disabled:opacity-50">{busy?'Aguardando confirmação…':reviewUnconfirmed?'Reenviar mesma seleção':'Encaminhar selecionados ao Sherlock'}</button>{reviewStatus&&<p role="status" className="text-teal-300 text-sm">{reviewStatus}</p>}</div>}
 {selected.commercial.prospects.map(p=><article key={p.website} className="text-sm border-t border-zinc-800 pt-2"><p className="text-white font-semibold">{p.name}</p><p className="text-zinc-400">{p.basis==='related_catalog'?'Catálogo relacionado':'Atividade relacionada'} · {p.location||'Localidade não verificada'} · {new Date(p.observedAt).toLocaleString('pt-BR')}</p><a className="text-teal-300 underline" href={p.sourceUrl} target="_blank" rel="noreferrer">Evidência original</a></article>)}
 {selected.commercial.catalogReferences.map(p=><article key={p.sourceUrl} className="text-sm text-zinc-300"><a className="text-teal-300 underline" href={p.sourceUrl} target="_blank" rel="noreferrer">{p.title}</a> · {p.compatibility==='category_only'?'Categoria relacionada; especificação não confirmada':'Correspondência no título; revisão técnica'}</article>)}
 {selected.commercial.purchaseSignals.map(p=><article key={p.sourceUrl+p.publishedAt} className="text-sm"><a className="text-teal-300 underline" href={p.sourceUrl} target="_blank" rel="noreferrer">{p.name} · pedido público para revisão</a></article>)}</div>}
 <div className="border-t border-zinc-800 pt-3"><h3 className="text-sm font-semibold text-white">Pedidos voluntários de PF e PJ</h3><p className="text-xs text-zinc-400">As ofertas próprias abaixo recebem pedidos voluntários. Esta busca não consulta a base de pedidos, nem identifica pesquisas anônimas.</p>
 {eligible.map(o=><a key={o.id} href={'/orcamento.html?id='+encodeURIComponent(o.id)} target="_blank" rel="noreferrer" className="block text-teal-300 text-sm underline">Abrir orçamento: {o.product}</a>)}
 {!!query.trim()&&!eligible.length&&<p className="text-xs text-zinc-400">Nenhuma oferta ativa com esse nome. Cadastre a oferta abaixo para habilitar o formulário.</p>}</div>
 </section>
}
