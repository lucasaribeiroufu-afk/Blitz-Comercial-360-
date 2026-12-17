import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

// Only individually reviewed public documents; never parse PDFs discovered by crawling.
export const MAX_REVIEWED_PDF_BYTES = 6000000;
export const REVIEWED_PDF_SOURCES = new Set([
 'https://dosp.com.br/diario/sp/sao-jose-do-rio-pardo/2026-12-11/ed-1949-919970-678be2a3b2dd.pdf',
]);
export function parsePublicPdf(buffer, url, {deadline=Infinity, spawn=spawnSync, now=Date.now()}={}){
 if(!REVIEWED_PDF_SOURCES.has(url))throw Error('PDF não autorizado.');
 if(!Buffer.isBuffer(buffer)||buffer.length>MAX_REVIEWED_PDF_BYTES||buffer.subarray(0,5).toString()!=='%PDF-')throw Error('PDF inválido ou excede limite.');
 const timeout=Math.min(2500,deadline-Date.now()-25);
 if(timeout<=0)throw Error('janela_de_execucao_esgotada');
 // No shell, no inherited credentials, no URLs passed to the subprocess.
 const result=spawn('pdftotext',['-f','1','-l','12','-enc','UTF-8','-','-'],{
  input:buffer,timeout,maxBuffer:384000,encoding:'utf8',env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8'},windowsHide:true
 });
 if(result.error){
  const code=result.error.code;
  const diagnostic=code==='ENOENT'?'pdf_extractor_missing':code==='ETIMEDOUT'?'pdf_extractor_timeout':code==='ENOBUFS'?'pdf_output_limit':'pdf_extractor_error';
  throw Object.assign(Error('PDF extração indisponível ou falhou.'),{code:diagnostic});
 }
 if(result.status!==0||typeof result.stdout!=='string')throw Object.assign(Error('PDF extração indisponível ou falhou.'),{code:'pdf_extractor_error'});
 const contentHash=createHash('sha256').update(buffer).digest('hex');
 const documents=result.stdout.split('\f').slice(0,12).map((body,index)=>({
  url,title:'Documento público',body:body.slice(0,24000).trim(),page:index+1,
  format:'pdf',contentHash,fetchedAt:new Date(now).toISOString()
 })).filter(doc=>doc.body);
 if(!documents.length)throw Object.assign(Error('PDF sem texto extraível.'),{code:'pdf_no_text'});
 return {documents,contentHash,records:[],links:[]};
}
