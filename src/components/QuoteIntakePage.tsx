import { useEffect, useState, type FormEvent } from 'react';
import { apiHeaders } from '../services/apiAuth';
import type { Contact } from '../types';
type Offer={id:string;product:string;seller:string;stock:number;prefixes:string[];active:boolean;intentVocabulary?:{approvedAliases:string[];excludedTerms:string[]};intentPlanError?:boolean;intentPlan?:{terms:string[];status:"plan_only";approvedAliases:string[];excludedTerms:string[]}};
async function call(body:Record<string,unknown>){
 const res=await fetch('/api/quote-requests',{method:'POST',headers:await apiHeaders(),body:JSON.stringify(body)});
 const data=await res.json();if(!res.ok)throw new Error(data.error||'Serviço indisponível');return data;
}
const input='w-full rounded-lg border border-zinc-700 bg-zinc-950 p-2.5 text-white';
const link=(id:string)=>new URL('/orcamento.html?id='+encodeURIComponent(id),window.location.origin).href;
function IntentVocabularyEditor({offer,onSaved}:{offer:Offer;onSaved:()=>Promise<void>}){
 const [aliases,setAliases]=useState((offer.intentVocabulary?.approvedAliases??[]).join('\n'));
 const [exclusions,setExclusions]=useState((offer.intentVocabulary?.excludedTerms??[]).join('\n'));
 const [reviewed,setReviewed]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 const [query,setQuery]=useState(''),[result,setResult]=useState('');
 const lines=(v:string)=>v.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 async function save(e:FormEvent){e.preventDefault();if(!reviewed)return;setBusy(true);setStatus('');setResult('');try{await call({action:'intent-config',id:offer.id,aliases:lines(aliases),exclusions:lines(exclusions),reviewed:true});setReviewed(false);setStatus('Vocabulário revisado salvo.');await onSaved();}catch(e){setStatus(e instanceof Error?e.message:'Falha ao salvar.');}finally{setBusy(false);}}
 async function match(e:FormEvent){e.preventDefault();setBusy(true);setResult('');try{const data=await call({action:'intent-match',id:offer.id,query});setResult(data.status==='match'?'Correspondência com termo cadastrado':data.status==='excluded'?'Expressão excluída':data.status==='unavailable'?'Oferta indisponível':'Sem correspondência aprovada');}catch(e){setResult(e instanceof Error?e.message:'Falha no teste.');}finally{setBusy(false);}}
 return <details className="mt-3 text-sm text-zinc-300"><summary className="cursor-pointer">Vocabulário de produto e teste</summary>
 <form onSubmit={save} className="mt-3 grid gap-2">
 <label>Sinônimos comerciais aprovados (um por linha, até 8)<textarea className={input} rows={3} maxLength={808} value={aliases} onChange={e=>{setAliases(e.target.value);setReviewed(false)}}/></label>
 <label>Termos incompatíveis (um por linha, até 8)<textarea className={input} rows={3} maxLength={808} value={exclusions} onChange={e=>{setExclusions(e.target.value);setReviewed(false)}}/></label>
 <label className="flex items-start gap-2"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>Revisei os termos para esta oferta; sinônimos não substituem a verificação técnica.</label>
 <button type="submit" disabled={busy||!reviewed} className="text-teal-300 disabled:opacity-50 text-left">Salvar vocabulário</button><p role="status">{status}</p></form>
 <form onSubmit={match} className="mt-2 grid gap-2"><label>Testar expressão de produto (sem dados de pessoas)<input className={input} value={query} required maxLength={180} onChange={e=>setQuery(e.target.value)} placeholder="Ex.: comprar tinta impermeabilizante"/></label><button disabled={busy} className="text-teal-300 text-left">Testar termos salvos</button><p role="status">{result}</p></form>
 {offer.intentPlanError&&<p className="text-amber-300">Vocabulário inválido: revise e salve antes de usar o plano.</p>}
 </details>;
}
export function QuoteIntakePage({contacts}:{contacts:Contact[]}){
 const [offers,setOffers]=useState<Offer[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [product,setProduct]=useState(''),[seller,setSeller]=useState(''),[stock,setStock]=useState(''),[prefixes,setPrefixes]=useState('');
 const refresh=async()=>{try{const d=await call({action:'list'});setOffers(d.offers||[]);}catch(e){setMessage(e instanceof Error?e.message:'Falha ao listar ofertas.');}};
 useEffect(()=>{void refresh()},[]);
 async function save(event:FormEvent){event.preventDefault();setBusy(true);setMessage('');try{await call({action:'save',product,seller,stock:Number(stock),prefixes});setMessage('Oferta criada. Compartilhe o link com compradores interessados.');setProduct('');setStock('');await refresh();}catch(e){setMessage(e instanceof Error?e.message:'Falha ao criar oferta.');}finally{setBusy(false);}}
 async function disable(id:string){setBusy(true);try{await call({action:'disable',id});setMessage('Oferta desativada.');await refresh();}catch(e){setMessage(e instanceof Error?e.message:'Falha ao desativar oferta.');}finally{setBusy(false);}}
 async function download(id:string){setBusy(true);try{const {receipt}=await call({action:'evidence',contactId:id,reviewed:true});const url=URL.createObjectURL(new Blob([JSON.stringify([receipt],null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='blitz-orcamento-revisao.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('Recibo privado exportado sem nome, contato ou endereço.');}catch(e){setMessage(e instanceof Error?e.message:'Falha ao exportar.');}finally{setBusy(false);}}
 const priorityRank={high:3,medium:2,low:1,unclassified:0};
 const labels={high:'Alta',medium:'Média',low:'Pesquisa',unclassified:'Não informado'};
 const quotes=contacts.filter(x=>x.id?.startsWith('quote-')).sort((a,b)=>(priorityRank[b.quoteIntent?.priority??'unclassified']??0)-(priorityRank[a.quoteIntent?.priority??'unclassified']??0));
 return <section className="max-w-4xl mx-auto space-y-5"><div><h1 className="text-2xl font-bold text-white">Blitz Intent 360 · Orçamentos</h1><p className="text-zinc-400 text-sm">Receba pedidos de PF e PJ por link e priorize pelo prazo declarado. Sem anúncios ou envios automáticos.</p></div>
 <form onSubmit={save} className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-3">
 <h2 className="text-lg font-semibold text-white">Nova oferta</h2><div className="grid sm:grid-cols-2 gap-3">
 <label className="text-sm text-zinc-300">Produto<input className={input} value={product} onChange={e=>setProduct(e.target.value)} required maxLength={120}/></label>
 <label className="text-sm text-zinc-300">Fornecedor<input className={input} value={seller} onChange={e=>setSeller(e.target.value)} required maxLength={100}/></label>
 <label className="text-sm text-zinc-300">Disponibilidade em unidades<input className={input} type="number" min="1" max="1000000" value={stock} onChange={e=>setStock(e.target.value)} required/></label>
 <label className="text-sm text-zinc-300">Prefixos de CEP (opcional)<input className={input} value={prefixes} onChange={e=>setPrefixes(e.target.value)} placeholder="38, 39"/></label>
 </div><button disabled={busy} className="rounded-lg bg-teal-500 px-4 py-2 font-semibold text-zinc-950 disabled:opacity-50">Criar link de orçamento</button></form>
 <p role="status" className="text-sm text-teal-300">{message}</p>
 <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-3"><h2 className="text-lg font-semibold text-white">Ofertas</h2>{!offers.length&&<p className="text-zinc-400">Nenhuma oferta cadastrada.</p>}{offers.map(o=><article key={o.id} className="border-t border-zinc-800 pt-3"><div className="flex items-center justify-between gap-2"><div className="min-w-0"><p className="text-white font-semibold truncate">{o.product}</p><p className="text-xs text-zinc-400">{o.stock} unidades · {o.active?'Ativa':'Desativada'}</p></div>{o.active&&<button disabled={busy} onClick={()=>void disable(o.id)} className="text-sm text-amber-300">Desativar</button>}</div>{o.active&&<div className="flex flex-wrap gap-3 mt-2"><a className="text-sm text-teal-300 underline" href={link(o.id)} target="_blank" rel="noreferrer">Abrir formulário</a><button className="text-sm text-teal-300" onClick={async()=>{try{await navigator.clipboard.writeText(link(o.id));setMessage('Link copiado.')}catch{setMessage('Não foi possível copiar. Abra o formulário e copie o endereço.')}}}>Copiar link</button></div>}{o.active&&o.intentPlan&&<details className="mt-3 text-sm text-zinc-300"><summary className="cursor-pointer">Termos de busca planejados</summary><p className="text-xs text-zinc-400 mt-2">Sugestões de palavras-chave; não são pesquisas observadas nem anúncios ativos.</p><ul className="list-disc pl-5 mt-2">{o.intentPlan.terms.map(t=><li key={t}>{t}</li>)}</ul>{!!o.intentPlan.excludedTerms?.length&&<p className="text-xs text-zinc-400 mt-2">Exclusões planejadas: {o.intentPlan.excludedTerms.join(", ")}</p>}</details>}{o.active&&<IntentVocabularyEditor offer={o} onSaved={refresh}/>}</article>)}</div>
 <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-3"><h2 className="text-lg font-semibold text-white">Pedidos recebidos</h2><p className="text-sm text-zinc-400">Prioridade histórica pelo prazo informado no envio; não confirma compra ou urgência atual. Revise antes de exportar para o Sherlock.</p>{!quotes.length&&<p className="text-zinc-400">Nenhum pedido recebido.</p>}{quotes.map(q=><article key={q.id} className="border-t border-zinc-800 pt-3 flex flex-wrap justify-between gap-2"><div><p className="text-white">{q.matchedProduct||'Orçamento'}</p><p className="text-xs text-zinc-400">{q.name} · {q.entityType||'Tipo não confirmado'}</p><p className="text-xs text-teal-300">Prioridade: {q.quoteIntent?(labels[q.quoteIntent.priority]??'Não informado'):'Não informado'}{q.quoteIntent?.contactPermission?.scope==='this_quote_only'?' · Retorno solicitado apenas sobre este orçamento':''}</p></div><button disabled={busy} onClick={()=>{if(q.id&&window.confirm('Confirma que revisou este pedido real? O recibo não contém dados de contato.'))void download(q.id)}} className="text-sm text-teal-300">Exportar evidência revisada</button></article>)}</div>
 </section>
}
