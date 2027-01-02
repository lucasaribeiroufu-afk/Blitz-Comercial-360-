import {createServer} from 'node:http';
import {createHash,timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createOwnerAuth} from './owner-auth.mjs';
import {createIntentService,createPostgresIntentStore,intentFailureCategory} from './intent-stage.mjs';
import {searchPublicIntent} from './public-intent.mjs';
import {reviewProcurement} from './procurement-review.mjs';
import {bulkRadar,bulkInput} from './bulk-radar.mjs';
import {catalogRadar,catalogInput} from './catalog-radar.mjs';
import {liveBusinessRadar} from './business-radar.mjs';
import {productRadar,productRadarInput} from '../src/server/productRadar.js';
import {loadRegionalReviewArtifact,projectRegionalReport,prospectTransferConfig,transferReviewedProspects,ProspectTransferError} from '../src/server/regionalProspectTransfer.js';
const ORIGIN='https://blitz360-staging.onrender.com';
const HEX=/^[a-f0-9]{64}$/;
const hash=x=>createHash('sha256').update(x).digest('hex');
export function renderStageEnabled(env){
 return env.BLITZ_RENDER_STAGE==='1'&&env.RENDER==='true'&&env.RENDER_SERVICE_ID==='srv-dbo7ovbm8hqs73fpr3b0'&&env.RENDER_GIT_BRANCH==='d101-product-radar-staging'&&env.RENDER_GIT_REPO_SLUG?.toLowerCase()==='lucasaribeiroufu-afk/blitz-comercial-360-'&&env.RENDER_EXTERNAL_URL===ORIGIN&&env.IS_PULL_REQUEST==='false'&&!env.VERCEL&&!env.VERCEL_ENV;
}
function ready(env,now){
 const until=Date.parse(env.BLITZ_RENDER_OPERATOR_EXPIRES||'');
 return renderStageEnabled(env)&&HEX.test(env.BLITZ_RENDER_OPERATOR_SHA256||'')&&Number.isFinite(until)&&until>now&&until-now<=86400000&&env.BLITZ_RENDER_OPERATOR_SHA256!==hash(env.SHERLOCK_PROSPECT_BRIDGE_KEY||'');
}
function authorized(req,env){
 const token=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'')?.[1];
 return !!token&&timingSafeEqual(Buffer.from(hash(token),'hex'),Buffer.from(env.BLITZ_RENDER_OPERATOR_SHA256,'hex'));
}
async function jsonBody(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw new RangeError('JSON obrigatório.');
 let size=0;const chunks=[];
 for await(const c of req){size+=c.length;if(size>8192)throw new RangeError('Solicitação grande demais.');chunks.push(c);}
 let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new RangeError('JSON inválido.');}
 if(!body||typeof body!=='object'||Array.isArray(body))throw new RangeError('Solicitação inválida.');
 return body;
}
function exact(body,names){return Object.keys(body).sort().join(',')===names.split(',').sort().join(',');}
export function createStageServer({env=process.env,clock=Date.now,search=body=>productRadar(body,{modalities:[6,8]}),businessSearch=liveBusinessRadar,bulkSearch=bulkRadar,catalogSearch=catalogRadar,procurementReview=reviewProcurement,artifact=()=>loadRegionalReviewArtifact(env),transfer=transferReviewedProspects,providerFetch=fetch,intentStore=null}={}){
 let busy=false,actions=0;
 const ownerAuth=createOwnerAuth({env,origin:ORIGIN,clock,providerFetch});
 const intent=createIntentService({store:intentStore,origin:ORIGIN,clock});
 let publicWindow=clock(),publicAttempts=0;
 const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
 return createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Strict-Transport-Security','max-age=31536000');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  if(!renderStageEnabled(env))return send(res,503,{error:'Ambiente isolado não habilitado.'});
  if(req.method==='GET'&&req.url==='/healthz')return send(res,200,{status:'ok',mode:'isolated-stage',productionAccess:false});
  // Mobile/share links can append tracking parameters. Only the literal root
  // accepts a query string; do not normalize or loosen protected/API paths.
  const panel=req.url==='/'||req.url?.startsWith('/?');
  const intakePanel=req.url==='/interesse'||req.url?.startsWith('/interesse?');
  if(req.method==='GET'&&(panel||intakePanel||['/stage.js','/stage.css','/intent-form.js'].includes(req.url))){
   const name=panel?'index.html':intakePanel?'interesse.html':req.url.slice(1);
   try{const data=await readFile(new URL(name,import.meta.url));res.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});return res.end(data);}
   catch{return send(res,500,{error:'Interface indisponível.'});}
  }
  if(req.url?.startsWith('/auth/')||req.url==='/api/session'){try{const result=await ownerAuth.handle(req,res,send);if(result!==false)return;}catch{return send(res,400,{error:'Solicitação inválida.'});}}
  if(['/api/intake/read','/api/intake/submit','/api/intake/revoke'].includes(req.url)){
   if(req.method!=='POST')return send(res,405,{error:'Método não permitido.'});
   if(req.headers.origin!==ORIGIN)return send(res,403,{error:'Origem não permitida.'});
   if(clock()-publicWindow>=60000){publicWindow=clock();publicAttempts=0;}
   if(++publicAttempts>60)return send(res,429,{error:'Limite de teste. Aguarde um minuto.'});
   try{return send(res,200,await intent.publicAction(req.url.split('/').pop(),await jsonBody(req)));}
   catch(e){return send(res,e instanceof RangeError?400:503,{error:e instanceof RangeError?e.message:'Base de testes indisponível.'});}
  }
  if(req.url!=='/api/stage')return send(res,404,{error:'Rota indisponível.'});
  if(req.method!=='POST')return send(res,405,{error:'Método não permitido.'});
  if(ownerAuth.requested){
   if(!ownerAuth.configured)return send(res,503,{error:'Login do proprietário ainda não configurado.'});
   if(req.headers.origin!==ORIGIN)return send(res,403,{error:'Origem não permitida.'});
   if(!ownerAuth.session(req))return send(res,401,{error:'Entre novamente com GitHub.'});
  }else{
   if(!ready(env,clock()))return send(res,503,{error:'Acesso temporário indisponível.'});
   if(req.headers.origin&&req.headers.origin!==ORIGIN)return send(res,403,{error:'Origem não permitida.'});
   if(!authorized(req,env))return send(res,401,{error:'Acesso restrito ao operador.'});
  }
  if(busy||actions>=20)return send(res,429,{error:'Limite de teste atingido ou operação em curso.'});
  busy=true;actions++;
  try{
   const body=await jsonBody(req);
   if(body.action==='search-public-intent'&&exact(body,'action,query,location'))return send(res,200,await searchPublicIntent(body,{env,clock}));
   if(body.action==='review-procurement'&&exact(body,'action,query,location,sourceUrl'))return send(res,200,await procurementReview(body,{clock}));
   if(['search-intent','create-intent-link'].includes(body.action)){
    if(!ownerAuth.requested||!ownerAuth.configured||!ownerAuth.session(req))return send(res,401,{error:'Login do proprietário obrigatório.'});
    try{return send(res,200,await intent.owner(body));}catch(e){if(e instanceof RangeError)throw e;console.warn('Blitz intent store: '+intentFailureCategory(e));return send(res,503,{error:'Base de pedidos temporariamente indisponível.'});}
   }
   if(body.action==='scan-catalog'&&exact(body,'action,query,location,minimumQuantity,minimumValue,unit,page,catalogCode')){
    catalogInput(body);return send(res,200,await catalogSearch(body));
   }
   if(body.action==='scan-bulk'&&exact(body,'action,query,location,minimumQuantity,minimumValue,unit,page,batch')){
    bulkInput(body);return send(res,200,await bulkSearch(body));
   }
   if(body.action==='scan-public'&&exact(body,'action,query,location')){
    productRadarInput(body);
    return send(res,200,await search(body));
   }
   if(body.action==='scan-business'&&exact(body,'action,query,location')){
    productRadarInput(body);
    return send(res,200,await businessSearch(body));
   }
   if(body.action==='review-directory'&&exact(body,'action,query,location')){
    const input=productRadarInput(body);const {report,runId,commit}=await artifact();
    if(input.product!==report.product||input.location!==report.location)throw new RangeError('Sem relatório auditado para este produto e região.');
    const rows=projectRegionalReport(report,report.directory.map(r=>r.id),{runId,commit,now:clock()});
    let transferConfigured=false;try{prospectTransferConfig(env);transferConfigured=true;}catch{}
    return send(res,200,{product:input.product,location:input.location,source:'Overture Maps Places',observedAt:report.discovery.observedAt,attribution:report.discovery.attribution,mode:'archived_directory',candidates:rows.map(r=>({id:r.place_id,name:r.business_name,website:r.website,category:r.category,pageStatus:r.page_status,purchaseConfirmed:false,contactAuthorized:false})),transferConfigured});
   }
   if(body.action==='transfer-selection'&&exact(body,'action,query,location,selectedIds')){
    const input=productRadarInput(body);const {report,runId,commit}=await artifact();
    if(input.product!==report.product||input.location!==report.location)throw new RangeError('Seleção fora do relatório auditado.');
    let rows;try{rows=projectRegionalReport(report,body.selectedIds,{runId,commit,now:clock()});}catch{throw new RangeError('Seleção inválida.');}
    return send(res,200,await transfer(rows,prospectTransferConfig(env)));
   }
   return send(res,400,{error:'Operação não permitida.'});
  }catch(e){
   if(e instanceof RangeError)return send(res,400,{error:e.message});
   if(e instanceof ProspectTransferError&&e.kind==='conflict')return send(res,409,{error:'Conflito; revise a fonte.'});
   if(e instanceof ProspectTransferError&&e.kind==='rejected')return send(res,400,{error:'Receptor rejeitou a solicitação.'});
   return send(res,503,{error:'Resultado indisponível ou não confirmado. Aguarde e reenvie a mesma seleção manualmente.'});
  }finally{busy=false;}
 }).setTimeout(35000);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const port=Number(process.env.PORT||10000);
 if(!Number.isSafeInteger(port)||port<1||port>65535||!renderStageEnabled(process.env))throw Error('Invalid isolated staging runtime');
 let intentStore=null;
 try{intentStore=await createPostgresIntentStore(process.env);}catch{console.warn('Base de intenção isolada não configurada; módulo indisponível.');}
 createStageServer({intentStore}).listen(port,'0.0.0.0');
}
