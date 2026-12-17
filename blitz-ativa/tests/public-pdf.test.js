import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePublicPdf,REVIEWED_PDF_SOURCES,MAX_REVIEWED_PDF_BYTES} from '../publicPdf.js';
import {noticeResearch} from '../noticeResearch.js';
import {crawl} from '../crawler.js';
const url=[...REVIEWED_PDF_SOURCES][0];
const buffer=Buffer.from('%PDF-1.4\nfixture');
const spawn=(name,args,opts)=>({status:0,stdout:'first page\fsecond page\f'});
const input={query:'sulfato de alumínio líquido isento de ferro',alternatives:[]};
test('PDF extraction bounds pages, hashes and provenance without executing shell',()=>{
 const result=parsePublicPdf(buffer,url,{spawn:(name,args,opts)=>{
  assert.equal(name,'pdftotext');assert.equal(opts.shell,undefined);assert.deepEqual(Object.keys(opts.env),['PATH','LANG']);
  assert.ok(opts.timeout<=2500);assert.equal(opts.input,buffer);
  return spawn();
 }});
 assert.deepEqual(result.documents.map(d=>d.page),[1,2]);assert.equal(result.contentHash.length,64);assert.deepEqual(result.records,[]);
});
test('PDF rejects unreviewed URLs, incorrect magic, oversized content and deadline',()=>{
 assert.throws(()=>parsePublicPdf(buffer,'https://example.org/test.pdf',{spawn}),/autorizado/);
 assert.throws(()=>parsePublicPdf(Buffer.from('HTML'),url,{spawn}),/inválido/);
 assert.throws(()=>parsePublicPdf(Buffer.alloc(MAX_REVIEWED_PDF_BYTES+1),url,{spawn}),/limite/);
 assert.throws(()=>parsePublicPdf(buffer,url,{spawn,deadline:0}),/janela/);
});
test('PDF rejects extractor failure and image-only documents',()=>{
 assert.throws(()=>parsePublicPdf(buffer,url,{spawn:()=>({status:1})}),/falhou/);
 assert.throws(()=>parsePublicPdf(buffer,url,{spawn:()=>({status:0,stdout:' \f '})}),/sem texto/);
});
test('notice on PDF does not mix cancellation, process number and buyer; remains review only',()=>{
 const result=noticeResearch([{format:'pdf',page:11,url,contentHash:'hash',body:'Anulação do Pregão 06/2026, sulfato de alumínio líquido isento de ferro.\nAviso de Licitação\nA Superintendência Autônoma de Água e Esgoto de São José do Rio Pardo torna público o Pregão Eletrônico nº 11/2026: aquisição de sulfato de alumínio líquido isento de ferro.\n......\nPoder Legislativo'}],input);
 assert.equal(result.length,1);assert.equal(result[0].noticeEvidence.process,'11/2026');
 assert.equal(result[0].purchaseIntent,'not_assessed');assert.equal(result[0].evidenceUrl,url+'#page=11');
 assert.equal(result[0].noticeEvidence.deadlineVerified,false);
 assert.deepEqual(noticeResearch([{format:'pdf',page:11,url,body:'Anulação do pregão 06/2026: sulfato de alumínio líquido isento de ferro.'}],input),[]);
});
test('crawler does not request PDF when robots refuses, or enable PDF on robots',async()=>{
 const calls=[];
 const result=await crawl({...input,sources:[url],maxPages:2,maxDepth:1},{delayMs:0,read:async(u,o)=>{
  calls.push([u,o.allowPdf]);return {status:200,headers:{},body:'User-agent: *\nDisallow: /'};
 }});
 assert.equal(result.pages[0].status,'blocked');assert.equal(calls.length,1);assert.equal(calls[0][1],undefined);
});
test('non-reviewed PDF download is never enabled by crawler',async()=>{
 const calls=[];
 await crawl({...input,sources:['https://fixture.example/other.pdf'],maxPages:1,maxDepth:1},{delayMs:0,read:async(u,o)=>{
  calls.push(o.allowPdf); return u.endsWith('robots.txt')?{status:200,body:'User-agent: *\nAllow: /',headers:{}}:{status:403,headers:{},body:''};
 }});
 assert.deepEqual(calls,[undefined,undefined]);
});

test('PDF machine diagnostics distinguish missing binary, timeout, output limit and no text',()=>{
 for(const [code,expected] of [['ENOENT','pdf_extractor_missing'],['ETIMEDOUT','pdf_extractor_timeout'],['ENOBUFS','pdf_output_limit']]){
  assert.throws(()=>parsePublicPdf(buffer,url,{spawn:()=>({error:{code}})}),error=>error.code===expected);
 }
 assert.throws(()=>parsePublicPdf(buffer,url,{spawn:()=>({status:0,stdout:' '})}),error=>error.code==='pdf_no_text');
});
