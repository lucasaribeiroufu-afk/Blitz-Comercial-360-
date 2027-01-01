// Narrow public source reader, not a DOM or a general-purpose crawler.
// No CSS selector engine, script interpretation, or external parser.
import robotsParser from 'robots-parser';
import {setTimeout as sleep} from 'node:timers/promises';
import {rawRead,userAgent} from '../blitz-ativa/http.js';
import {canonicalUrl} from '../blitz-ativa/config.js';
const skip = new Set(['script','style','template','noscript','svg','iframe','textarea','xmp','object']);
const named = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',aacute:'á',agrave:'à',acirc:'â',atilde:'ã',eacute:'é',ecirc:'ê',iacute:'í',oacute:'ó',ocirc:'ô',otilde:'õ',uacute:'ú',ccedil:'ç',deg:'°'};
const decode = s=>s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,12});/gi,(m,k)=>{
 const n=k[0]==='#'?(k[1].toLowerCase()==='x'?parseInt(k.slice(2),16):Number(k.slice(1))):0;
 if(n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff))return String.fromCodePoint(n);
 return named[k.toLowerCase()]??m;
});
export function projectPageText(html){
 if(typeof html!=='string'||html.length>1_500_000)throw Error('Documento fora do limite.');
 const parts=[];let length=0,i=0,title='',inTitle=false;
 const lower=html.replace(/[A-Z]/g,c=>c.toLowerCase());
 while(i<html.length&&length<24000){
  if(html[i]!=='<'){
   let end=html.indexOf('<',i);if(end<0)end=html.length;
   const value=decode(html.slice(i,Math.min(end,i+24000-length)));
   parts.push(value);length+=value.length+1;if(inTitle)title=(title+value).slice(0,300);
   i=end;continue;
  }
  if(html.startsWith('<!--',i)){
   const end=html.indexOf('-->',i+4);if(end<0)throw Error('Comentário incompleto.');i=end+3;continue;
  }
  let end=i+1,quote='';
  for(;end<html.length&&end-i<=16384;end++){
   const c=html[end];
   if(quote){if(c===quote)quote='';}
   else if(c==='"'||c==="'")quote=c;
   else if(c==='>')break;
  }
  if(end>=html.length||end-i>16384)throw Error('Marcação incompleta ou extensa.');
  const tag=lower.slice(i+1,end).match(/^\s*(\/?)\s*([a-z][a-z0-9:-]*)\b/);
  i=end+1;
  if(!tag)continue;
  if(tag[2]==='title')inTitle=!tag[1];
  if(!tag[1]&&skip.has(tag[2])){
   // Raw content is never evidence; require a syntactically bounded closing tag.
   const close=new RegExp('</'+tag[2]+'\\s*>','g');close.lastIndex=i;
   const match=close.exec(lower);if(!match)throw Error('Bloco não textual incompleto.');
   i=match.index+match[0].length;
  }
 }
 return {title,body:parts.join(' ').slice(0,24000)};
}
export async function crawlReviewedPage(options,{read=rawRead,delayMs=1100,deadline=Date.now()+22000}={}){
 if(options.sources?.length!==1||options.maxPages!==1||options.maxDepth!==0||options.discover!==false)throw Error('Escopo de fonte inválido.');
 const original=canonicalUrl(options.sources[0]);let current=original,last=0;
 const origin=new URL(original).origin,policies=new Map();
 const paced=async(url,minimum=delayMs)=>{
  const wait=Math.max(0,last+minimum-Date.now());
  if(Date.now()+wait+100>=deadline)throw Error('Janela encerrada.');
  await sleep(wait);last=Date.now();
  return read(url,{timeout:Math.min(8000,Math.max(1,deadline-last-25)),maxBytes:1_500_000});
 };
 try{
  for(let redirects=0;redirects<=3;redirects++){
   if(new URL(current).origin!==origin)return {pages:[{url:original,status:'blocked'}],documents:[]};
   if(!policies.has(origin)){
    const robotsUrl=origin+'/robots.txt',r=await paced(robotsUrl);
    if(![200,404].includes(r.status))return {pages:[{url:original,status:[401,403,429].includes(r.status)?'blocked':'failed'}],documents:[]};
    policies.set(origin,robotsParser(robotsUrl,r.status===200?r.body:''));
   }
   const rules=policies.get(origin),minimum=Math.max(delayMs,Number(rules.getCrawlDelay(userAgent)||0)*1000);
   if(rules.isAllowed(current,userAgent)===false||minimum>60000)return {pages:[{url:original,status:'blocked'}],documents:[]};
   const r=await paced(current,minimum);
   if([301,302,303,307,308].includes(r.status)&&r.headers?.location){current=canonicalUrl(new URL(r.headers.location,current).href);continue;}
   if(r.status!==200)return {pages:[{url:original,status:[401,403,429].includes(r.status)?'blocked':'failed'}],documents:[]};
   if(!/^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(r.headers?.['content-type']||''))throw Error('Não HTML.');
   const doc=projectPageText(r.body);
   if(/captcha|verify you are human|just a moment|access denied|sign in to continue/i.test(doc.title)||/<input\b[^>]{0,2048}\btype\s*=\s*["']?password\b/i.test(r.body))return {pages:[{url:original,status:'blocked'}],documents:[]};
   return {pages:[{url:original,status:'collected'}],documents:[{url:current,...doc,fetchedAt:new Date().toISOString()}]};
  }
 }catch{return {pages:[{url:original,status:'failed'}],documents:[]};}
 return {pages:[{url:original,status:'failed'}],documents:[]};
}
