import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createStageServer,renderStageEnabled} from '../render-stage/server.mjs';
import {ProspectTransferError} from '../src/server/regionalProspectTransfer.js';
const now=Date.parse('2027-01-01T12:00:00Z'),token='1'.repeat(64),id='abcdef12-3456-1234-1234-123456789abc';
const env={BLITZ_RENDER_STAGE:'1',RENDER:'true',RENDER_SERVICE_ID:'srv-dbo7ovbm8hqs73fpr3b0',RENDER_GIT_BRANCH:'d101-product-radar-staging',RENDER_GIT_REPO_SLUG:'lucasaribeiroufu-afk/Blitz-Comercial-360-',RENDER_EXTERNAL_URL:'https://blitz360-staging.onrender.com',IS_PULL_REQUEST:'false',BLITZ_RENDER_OPERATOR_SHA256:createHash('sha256').update(token).digest('hex'),BLITZ_RENDER_OPERATOR_EXPIRES:'2027-01-01T12:45:00Z',BLITZ_PROSPECT_TRANSFER_ENABLED:'staging',SHERLOCK_PROSPECT_BRIDGE_KEY:'2'.repeat(64),SHERLOCK_PROSPECT_BRIDGE_URL:'https://sherlock-quote-bridge-staging.onrender.com/prospect-bridge'};
const query='gel para massagem 5 kg',location='Uberlândia - MG';
const report={probe:'autonomous_regional_index_real_snapshot_and_original_sites',commercialReady:false,contactAuthorized:false,product:query,location,discovery:{source:'Overture Maps Places',attribution:'https://docs.overturemaps.org/attribution/',region:location,release:'2026-12-16.0',observedAt:'2026-12-31T11:59:00Z',discovered:1,status:'limited'},directory:[{id,name:'Clínica Teste',website:'https://www.clinica-teste.com.br/',category:'physical_therapy',operatingStatus:'unconfirmed',confidence:.8,status:'directory_only',purchaseConfirmed:false,contactAuthorized:false}],pageChecks:[]};
const artifact=async()=>({report,runId:'1234',commit:'a'.repeat(40)});
async function using(opts,fn){
 const server=createStageServer(opts);server.listen(0,'127.0.0.1');await once(server,'listening');
 const root='http://127.0.0.1:'+server.address().port;
 const post=(body,auth=token,headers={})=>fetch(root+'/api/stage',{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{}),...headers},body:JSON.stringify(body)});
 try{await fn(root,post);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
}
test('exact Render identity, never enables Vercel or other branch/service',()=>{
 assert.equal(renderStageEnabled(env),true);
 for(const overrides of [{RENDER_SERVICE_ID:'other'},{RENDER_GIT_BRANCH:'main'},{RENDER:'false'},{IS_PULL_REQUEST:'true'},{VERCEL_ENV:'preview'},{RENDER_EXTERNAL_URL:'https://wrong.onrender.com'},{BLITZ_RENDER_STAGE:'0'}])assert.equal(renderStageEnabled({...env,...overrides}),false);
});
test('real HTTP denies unknown service, missing/expired owner and production paths',async()=>{
 await using({env:{...env,RENDER_SERVICE_ID:'wrong'}},async(root)=>assert.equal((await fetch(root+'/healthz')).status,503));
 let calls=0;
 await using({env,clock:()=>now,artifact:async()=>{calls++;return artifact()}},async(root,post)=>{
  assert.equal((await fetch(root+'/healthz')).status,200);
  const html=await fetch(root+'/');assert.equal(html.status,200);assert.match(html.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.equal((await fetch(root+'/api/crm')).status,404);
  const b={action:'review-directory',query,location};
  assert.equal((await post(b,'')).status,401);assert.equal((await post(b,'9'.repeat(64))).status,401);
  assert.equal((await post(b,token,{Origin:'https://wrong.example'})).status,403);assert.equal(calls,0);
 });
 await using({env:{...env,BLITZ_RENDER_OPERATOR_EXPIRES:'2027-01-01T11:00:00Z'},clock:()=>now},async(_,post)=>assert.equal((await post({action:'review-directory',query,location})).status,503));
});
test('protected directory and transfer selection share exact report; no arbitrary injection',async()=>{
 let calls=0;
 await using({env,clock:()=>now,artifact,transfer:async(rows,cfg)=>{calls++;assert.equal(rows.length,1);assert.equal(rows[0].place_id,id);assert.equal(rows[0].synthetic,false);assert.equal(cfg.url,env.SHERLOCK_PROSPECT_BRIDGE_URL);return {status:'verified',added:1,alreadyPresent:0,selected:1,purchaseConfirmed:false,contactAuthorized:false,messagesSent:0};}},async(_,post)=>{
  let r=await post({action:'review-directory',query,location});assert.equal(r.status,200);
  const d=await r.json();assert.equal(d.mode,'archived_directory');assert.equal(d.candidates[0].purchaseConfirmed,false);assert.equal(d.candidates[0].id,id);assert.equal(d.transferConfigured,true);
  const b={action:'transfer-selection',query,location,selectedIds:[id]};
  assert.equal((await post({...b,query:'outro'})).status,400);
  assert.equal((await post({...b,selectedIds:[id,id]})).status,400);
  assert.equal((await post({...b,rows:[{}]})).status,400);
  assert.equal(calls,0);
  r=await post(b);assert.equal(r.status,200);assert.equal((await r.json()).added,1);assert.equal(calls,1);
 });
});
test('isolated API distinguishes conflict and unconfirmed, no auto retries',async()=>{
 let calls=0,kind='conflict';
 await using({env,clock:()=>now,artifact,transfer:async()=>{calls++;throw new ProspectTransferError(kind);}},async(_,post)=>{
  const b={action:'transfer-selection',query,location,selectedIds:[id]};
  assert.equal((await post(b)).status,409);kind='unconfirmed';assert.equal((await post(b)).status,503);assert.equal(calls,2);
 });
});
test('bounded public scan is owner-only and budget limits require manual action',async()=>{
 let calls=0;await using({env,clock:()=>now,search:async body=>{calls++;return {product:body.query,location:body.location,publicDemand:{candidates:[]}}}},async(_,post)=>{
 const b={action:'scan-public',query,location};
 for(let i=0;i<20;i++)assert.equal((await post(b)).status,200);
 assert.equal((await post(b)).status,429);assert.equal(calls,20);
 });
});

test('live business route uses owner protection and exact input; no injected URL or false transfer',async()=>{
 let calls=0;
 await using({env,clock:()=>now,businessSearch:async b=>{calls++;return {mode:'live_reviewed_sources',product:b.query,candidates:[],checks:[],contactAuthorized:false,purchaseConfirmed:false}}},async(_,post)=>{
  const b={action:'scan-business',query,location};
  assert.equal((await post(b,'')).status,401);
  assert.equal((await post({...b,sourceUrls:['https://127.0.0.1/']})).status,400);
  assert.equal((await post(b,token,{Origin:'https://invalid.example'})).status,403);
  const r=await post(b);assert.equal(r.status,200);assert.equal((await r.json()).purchaseConfirmed,false);assert.equal(calls,1);
 });
});
test('live business pilot requires fresh exact original evidence and rejects wrong product/region',async()=>{
 const {liveBusinessRadar}=await import('../render-stage/business-radar.mjs');
 let calls=0;const stamp=new Date(now).toISOString();
 const crawlPages=async(opts,settings)=>{
  calls++;assert.equal(opts.maxPages,1);assert.equal(opts.maxDepth,0);assert.ok(settings.deadline>Date.now());
  const url=opts.sources[0];
  if(url.includes('udhdistribuidora'))return {pages:[{url,status:'collected'}],documents:[{url,title:'UDH Distribuidora Hospitalar',body:'Equipamentos de fisioterapia em Uberlândia',fetchedAt:stamp}]};
  if(url.includes('clinicacoluna360'))return {pages:[{url,status:'blocked'}],documents:[{url,title:'Clínica Coluna 360',body:'Fisioterapia Uberlândia',fetchedAt:stamp}]};
  return {pages:[{url,status:'collected'}],documents:[{url:'https://other.example/',title:'Coluna Lab',body:'Fisioterapia Uberlândia',fetchedAt:stamp}]};
 };
 const options={clock:()=>now,crawlPages};
 for(const b of [{query:'gel para massagem 5 L',location},{query:'cimento',location},{query,location:'Brasil'},{query,location:'Paracatu - MG'}])assert.equal((await liveBusinessRadar(b,options)).status,'unsupported_scope');
 assert.equal(calls,0);
 const result=await liveBusinessRadar({query,location},options);
 assert.equal(calls,3);assert.equal(result.status,'partial');assert.equal(result.candidates.length,1);
 assert.equal(result.candidates[0].role,'potential_reseller');assert.equal(result.candidates[0].purchaseConfirmed,false);assert.equal(result.candidates[0].contactAuthorized,false);
 assert.equal(result.checks[1].status,'blocked');assert.equal(result.checks[2].evidence,'not_confirmed');
});

const githubEnv={...env,BLITZ_GITHUB_CLIENT_ID:'example_client_123',BLITZ_GITHUB_CLIENT_SECRET:'synthetic_secret_for_tests_only',BLITZ_GITHUB_OWNER_ID:'123456'};
const origin=env.RENDER_EXTERNAL_URL;
const extractCookie=(res,name)=>res.headers.getSetCookie().find(s=>s.startsWith(name+'='))?.split(';')[0];
test('GitHub owner login over HTTP: PKCE, single use, cookie security, origin, logout and no bearer bypass',async()=>{
 let calls=0,identity=123456,lastVerifier;
 const providerFetch=async(url,opts)=>{
  calls++;assert.equal(opts.redirect,'error');
  if(url==='https://github.com/login/oauth/access_token'){
   assert.equal(opts.body.get('redirect_uri'),origin+'/auth/github/callback');lastVerifier=opts.body.get('code_verifier');
   return new Response(JSON.stringify({access_token:'synthetic-only',scope:'',token_type:'bearer'}));
  }
  assert.equal(url,'https://api.github.com/user');assert.equal(opts.headers.Authorization,'Bearer synthetic-only');
  return new Response(JSON.stringify({id:identity,login:'owner-test'}));
 };
 await using({env:githubEnv,clock:()=>now,artifact,providerFetch},async(root,post)=>{
  const b={action:'review-directory',query,location},headers={Origin:origin};
  assert.equal((await post(b,token,headers)).status,401);
  assert.equal((await fetch(root+'/api/session')).status,200);
  async function start(){
   const r=await fetch(root+'/auth/github',{redirect:'manual'});
   assert.equal(r.status,303);
   const u=new URL(r.headers.get('location'));
   assert.equal(u.origin,'https://github.com');assert.equal(u.searchParams.get('scope'),'');
   assert.equal(u.searchParams.get('code_challenge_method'),'S256');
   const binding=extractCookie(r,'__Host-blitz-oauth');
   assert.match(r.headers.getSetCookie()[0],/Path=\/; HttpOnly; Secure; SameSite=Lax/);
   return {binding,challenge:u.searchParams.get('code_challenge'),path:'/auth/github/callback?code=mock-code&state='+u.searchParams.get('state')};
  }
  const f=await start();
  const wrong=await fetch(root+f.path,{redirect:'manual'});assert.equal(wrong.headers.get('location'),'/?login=failed');assert.equal(calls,0);
  const ok=await fetch(root+f.path,{redirect:'manual',headers:{Cookie:f.binding}});
  assert.equal(ok.headers.get('location'),'/');assert.equal(calls,2);
  assert.equal(createHash('sha256').update(lastVerifier).digest('base64url'),f.challenge);
  const sid=extractCookie(ok,'__Host-blitz-session');assert.ok(sid);
  assert.match(ok.headers.getSetCookie()[1],/Path=\/; HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await (await fetch(root+'/api/session',{headers:{Cookie:sid}})).json()).authenticated,true);
  assert.equal((await post(b,'',{Cookie:sid})).status,403);
  assert.equal((await post(b,'',{Cookie:sid,Origin:'https://evil.example'})).status,403);
  assert.equal((await post(b,'',{Cookie:sid,...headers})).status,200);
  assert.equal((await post(b,'',{Cookie:sid+'; '+sid,...headers})).status,401);
  const replay=await fetch(root+f.path,{redirect:'manual',headers:{Cookie:f.binding}});assert.equal(replay.headers.get('location'),'/?login=failed');assert.equal(calls,2);
  assert.equal((await fetch(root+'/auth/logout',{method:'POST',headers:{Cookie:sid,Origin:'https://evil.example'}})).status,403);
  assert.equal((await fetch(root+'/auth/logout',{method:'POST',headers:{Cookie:sid,...headers}})).status,200);
  assert.equal((await post(b,'',{Cookie:sid,...headers})).status,401);
  identity=987654;const stranger=await start();
  const denied=await fetch(root+stranger.path,{redirect:'manual',headers:{Cookie:stranger.binding}});
  assert.equal(denied.headers.get('location'),'/?login=failed');assert.equal(extractCookie(denied,'__Host-blitz-session'),undefined);
 });
});
test('GitHub misconfiguration fails closed and never falls back to bearer',async()=>{
 await using({env:{...githubEnv,BLITZ_GITHUB_OWNER_ID:''},clock:()=>now},async(root,post)=>{
  assert.equal((await (await fetch(root+'/api/session')).json()).configured,false);
  assert.equal((await fetch(root+'/auth/github',{redirect:'manual'})).status,503);
  assert.equal((await post({action:'review-directory',query,location},token,{Origin:origin})).status,503);
 });
});
test('GitHub expired state, excess scope and session expiration are denied',async()=>{
 let time=now,scope='',calls=0;
 const providerFetch=async url=>{calls++;return new Response(JSON.stringify(url.includes('access_token')?{access_token:'synthetic',scope,token_type:'bearer'}:{id:123456}));};
 await using({env:githubEnv,clock:()=>time,artifact,providerFetch},async(root,post)=>{
  async function start(){
   const r=await fetch(root+'/auth/github',{redirect:'manual'}),u=new URL(r.headers.get('location'));
   return {path:'/auth/github/callback?state='+u.searchParams.get('state')+'&code=mock',headers:{Cookie:extractCookie(r,'__Host-blitz-oauth')},redirect:'manual'};
  }
  let f=await start();time+=600001;
  assert.equal((await fetch(root+f.path,f)).headers.get('location'),'/?login=failed');assert.equal(calls,0);
  scope='repo';f=await start();assert.equal((await fetch(root+f.path,f)).headers.get('location'),'/?login=failed');assert.equal(calls,1);
  scope='';f=await start();const r=await fetch(root+f.path,f),sid=extractCookie(r,'__Host-blitz-session');assert.ok(sid);
  time+=28800001;assert.equal((await post({action:'review-directory',query,location},'',{Origin:origin,Cookie:sid})).status,401);
 });
});

test('mobile and shared root links render the same safe panel without broadening protected routes',async()=>{
 await using({env:githubEnv,clock:()=>now},async(root,post)=>{
  const base=await fetch(root+'/');
  const html=await base.text();
  assert.equal(base.status,200);
  for(const suffix of ['?utm_source=chatgpt.com','?login=failed&utm_source=chatgpt.com','?next=https%3A%2F%2Fevil.example%2F','?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E','?']){
   const r=await fetch(root+'/'+suffix,{redirect:'manual'});
   assert.equal(r.status,200,suffix);
   assert.match(r.headers.get('content-type'),/^text\/html/);
   assert.equal(r.headers.get('cache-control'),'no-store');
   assert.equal(await r.text(),html,'query not reflected');
   assert.equal(r.headers.get('location'),null);
  }
  for(const path of ['/unknown?utm_source=chatgpt.com','/api/stage?utm_source=chatgpt.com','/stage.js?unexpected=1','//evil.example/','/auth/not-found']){
   assert.equal((await fetch(root+path,{redirect:'manual'})).status,404,path);
  }
  assert.equal((await fetch(root+'/?utm_source=chatgpt.com',{method:'POST'})).status,404);
  assert.equal((await post({action:'scan-public',query,location},'',{Origin:origin})).status,401);
 });
});

test('generic first-party PF/PJ intent flow requires owner, consent, synthetic contact and supports revocation',async()=>{
 const rows=new Map();
 const store={
  async issue(q){rows.set(q.inviteHash,{...q,state:'issued'});},
  async read(h,now){const r=rows.get(h);return r?.state==='issued'&&r.inviteUntil>now?{product:r.product,region:r.region,buyerType:r.buyerType}:null;},
  async submit(v){const r=rows.get(v.inviteHash);if(r?.state!=='issued'||r.inviteUntil<=v.now)return false;Object.assign(r,v,{state:'submitted',requestedAt:v.now});return true;},
  async revoke(h){const r=[...rows.values()].find(x=>x.revokeHash===h&&x.state==='submitted');if(r){r.state='revoked';r.contact=null;}},
  async search(q){return [...rows.values()].filter(r=>r.state==='submitted'&&r.productKey===q.productKey&&r.regionKey===q.regionKey&&r.buyerType===q.buyerType).map(r=>({id:r.id,product:r.product,region:r.region,buyerType:r.buyerType,quantity:r.quantity,horizon:r.horizon,requestedAt:r.requestedAt}));}
 };
 const providerFetch=async url=>new Response(JSON.stringify(url.includes('access_token')?{access_token:'synthetic',scope:'',token_type:'bearer'}:{id:123456}));
 await using({env:githubEnv,clock:()=>now,intentStore:store,providerFetch},async(root,post)=>{
  const b={action:'create-intent-link',query:'Produto genérico 25 kg',location:'Belo Horizonte - MG',buyerType:'pf'};
  assert.equal((await post(b,'',{Origin:origin})).status,401);
  const login=await fetch(root+'/auth/github',{redirect:'manual'}),u=new URL(login.headers.get('location'));
  const callback=await fetch(root+'/auth/github/callback?code=test&state='+u.searchParams.get('state'),{redirect:'manual',headers:{Cookie:extractCookie(login,'__Host-blitz-oauth')}});
  const headers={Origin:origin,Cookie:extractCookie(callback,'__Host-blitz-session')};
  const a=await post(b,'',headers);assert.equal(a.status,200);
  const d=await a.json(),token=new URL(d.link).hash.slice(1);assert.equal(d.synthetic,true);
  const request=(act,body,originHeader=origin)=>fetch(root+'/api/intake/'+act,{method:'POST',headers:{'Content-Type':'application/json',Origin:originHeader},body:JSON.stringify(body)});
  assert.equal((await request('read',{token},'https://evil.example')).status,403);
  assert.equal((await (await request('read',{token})).json()).buyerType,'pf');
  const body={token,contact:'sample@example.test',quantity:2,horizon:'within_7_days',consent:true};
  assert.equal((await request('submit',{...body,contact:'person@example.org'})).status,400);
  assert.equal((await request('submit',{...body,consent:false})).status,400);
  const submitted=await (await request('submit',body)).json();assert.equal(submitted.status,'submitted');assert.equal(submitted.contactAuthorized,false);
  assert.equal((await (await request('submit',body)).json()).status,'unavailable');
  const q={...b,action:'search-intent'};
  const found=await (await post({...q,query:'produto generico 25 kg'},'',headers)).json();
  assert.equal(found.candidates.length,1);assert.equal(found.realBuyers,0);assert.equal(found.candidates[0].contact,undefined);
  for(const filter of [{buyerType:'pj'},{query:'outro produto'},{location:'Uberlândia - MG'}])assert.equal((await (await post({...q,...filter},'',headers)).json()).candidates.length,0);
  assert.equal((await (await request('revoke',{revocationCode:submitted.revocationCode})).json()).status,'processed');
  assert.equal((await (await post(q,'',headers)).json()).candidates.length,0);
  assert.equal([...rows.values()][0].contact,null);
 });
});

test('public interest discovery is product-agnostic, credential-gated and never identifies buyers from snippets',async()=>{
 const {searchPublicIntent}=await import('../render-stage/public-intent.mjs');
 const b={query:'Tênis esportivo',location:'Belo Horizonte - MG'};let calls=0;
 const no=await searchPublicIntent(b,{env:{},read:async()=>{calls++;throw Error()}});
 assert.equal(no.status,'discovery_not_configured');assert.equal(calls,0);
 assert.ok(no.plans.every(x=>x.query.includes(b.query)&&x.query.includes(b.location)));
 assert.equal(no.identityAvailable,false);
 const yes=await searchPublicIntent({query:'Gel físio',location:'Brasil'},{env:{BLITZ_STAGE_SEARCH_TOKEN:'a'.repeat(64)},read:async(url,options)=>{
  calls++;assert.equal(new URL(url).origin,'https://blitz-searxng.onrender.com');assert.equal(options.authorization,'Bearer '+'a'.repeat(64));
  return {status:200,body:JSON.stringify({results:[{url:'https://example.org/post',title:'Gel físio – pedido de cotação',content:'telefone fictício'},{url:'https://127.0.0.1/private'},{url:'https://example.org/post'},{url:'https://instagram.com/example'}]})};
 }});
 assert.equal(calls,2);assert.equal(yes.candidates.length,1);assert.equal(yes.candidates[0].status,'reference_requires_original_review');
 assert.equal(yes.indexed,8);assert.equal(yes.rejected,6);assert.equal(yes.candidates[0].content,undefined);assert.equal(yes.candidates[0].purchaseConfirmed,false);
 assert.equal(yes.contactAuthorized,false);
});

test('intent diagnostic emits only a fixed category, never the raw exception',async()=>{
 const {intentFailureCategory}=await import('../render-stage/intent-stage.mjs');
 assert.equal(intentFailureCategory({code:'28P01',message:'private credential'}),'authentication');
 assert.equal(intentFailureCategory({code:'UNABLE_TO_VERIFY_LEAF_SIGNATURE'}),'tls_verification');
 assert.equal(intentFailureCategory({code:'42501'}),'authorization');
 assert.equal(intentFailureCategory({code:'postgresql://secret'}),'unclassified');
 assert.equal(intentFailureCategory(null),'unclassified');
});

test('Supabase staging pins the official root CA and rejects unexpected DSN',async()=>{
 const {createPostgresIntentStore}=await import('../render-stage/intent-stage.mjs');
 const {X509Certificate}=await import('node:crypto');
 const {readFile}=await import('node:fs/promises');
 const ca=new X509Certificate(await readFile(new URL('../render-stage/supabase-root-2021.pem',import.meta.url)));
 assert.equal(ca.fingerprint256,'80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA');
 assert.equal(ca.ca,true);
 await assert.rejects(createPostgresIntentStore({BLITZ_INTENT_STAGE_DSN:'postgresql://postgres:fake@example.org:5432/postgres'}));
 if(new URL(import.meta.url).pathname.includes('/.stage-runtime/')){
  const isolated=await createPostgresIntentStore({BLITZ_INTENT_STAGE_DSN:'postgresql://blitz_intent_stage_runtime.srjknomyfoojjepyburx:fake@aws-0-us-east-2.pooler.supabase.com:5432/postgres'});
  await isolated.close();
 }
});

test('invitation deadline is exactly 24 hours from one clock sample',async()=>{
 const {createIntentService}=await import('../render-stage/intent-stage.mjs');
 let ticks=0, row;
 const service=createIntentService({origin,clock:()=>now+(++ticks),store:{async issue(q){row=q;}}});
 const r=await service.owner({action:'create-intent-link',query:'Produto de teste',location:'Brasil',buyerType:'pj'});
 assert.equal(ticks,1);
 assert.equal(Date.parse(r.expiresAt)-Date.parse(row.createdAt),86400000);
 assert.equal(row.inviteUntil,r.expiresAt);
});


test('index signal rejects unrelated, selling-only, wrong region and wrong quantity without returning snippets',async()=>{
 const {relevantIndexReference}=await import('../render-stage/public-intent.mjs');
 const {productRadarInput}=await import('../src/server/productRadar.js');
 const input=productRadarInput({query:'Gel para massagem 5 kg',location:'Uberlândia - MG'});
 const match={title:'Pedido de cotação – gel para massagem 5 kg',content:'Uberlândia'};
 assert.equal(relevantIndexReference(match,input),true);
 for(const item of [{title:'Rua em Belo Horizonte',content:'CEP'},{title:'Gel para massagem 5 kg',content:'Uberlândia – promoção venda'}, {...match,content:'Belo Horizonte'}, {...match,title:'Pedido de cotação – gel para massagem 1 kg'}])assert.equal(relevantIndexReference(item,input),false);
});

test('public procurement review route is owner protected and accepts exact fields only',async()=>{
 let calls=0;
 const b={action:'review-procurement',query,location,sourceUrl:'https://example.org.br/compras/aviso-1'};
 await using({env,clock:()=>now,procurementReview:async input=>{calls++;assert.deepEqual(input,b);return {status:'documented_open_request',purchaseConfirmed:false,contactAuthorized:false};}},async(_,post)=>{
  assert.equal((await post(b,'')).status,401);
  assert.equal((await post({...b,contact:'ficticio@example.test'})).status,400);
  assert.equal(calls,0);
  const r=await post(b);assert.equal(r.status,200);assert.equal((await r.json()).purchaseConfirmed,false);assert.equal(calls,1);
 });
});

test('procurement classifier rejects ambiguous and expired notices on 30 synthetic labelled cases',async()=>{
 const {classifyProcurement}=await import('../render-stage/procurement-review.mjs');
 const {productRadarInput}=await import('../src/server/productRadar.js');
 const base='Contratação aberta. Publicado 28 de dezembro de 2026. Propostas: de 28 de dezembro de 2026 a 4 de janeiro de 2027, até 17h (horário de Brasília).';
 let accepted=0,rejected=0;
 for(const product of ['Papel sulfite A4','Gel para massagem 5 kg','Bomba hidráulica','Tênis esportivo','Embalagem plástica']){
  const input=productRadarInput({query:product,location:'Brasil'});
  const title='Cotação de preços nº 1/2026 – aquisição de '+product;
  const fixtures=[
   [{title,body:base},now,true],
   [{title,body:base},Date.parse('2027-01-04T20:00:00Z'),false],
   [{title:'Venda promocional '+product,body:base},now,false],
   [{title:'Cotação de preços de item incompatível',body:base},now,false],
   [{title,body:base+' Contratação suspensa.'},now,false],
   [{title,body:base.replace('4 de janeiro de 2027','31 de fevereiro de 2027')},now,false],
  ];
  for(const [doc,time,expected] of fixtures){
   const actual=classifyProcurement(doc,input,time).status==='documented_open_request';
   assert.equal(actual,expected,product+' '+JSON.stringify(doc));if(actual)accepted++;else rejected++;
  }
 }
 assert.equal(accepted,5);assert.equal(rejected,25);
 const input=productRadarInput({query:'Papel sulfite A4',location:'Uberlândia - MG'}),title='Cotação de preços: aquisição de papel sulfite A4';
 assert.equal(classifyProcurement({title,body:base+' Sede Uberlândia - MG'},input,now).status,'region_not_verified');
 assert.equal(classifyProcurement({title,body:base+' Local de entrega: Uberlândia - MG'},input,now).status,'documented_open_request');
});

test('procurement source rejects private, social, query and non-procurement URLs and emits no contact or page body',async()=>{
 const {reviewProcurement,procurementSource}=await import('../render-stage/procurement-review.mjs');
 for(const u of ['http://example.com.br/compras/1','https://127.0.0.1/compras/1','https://example.com.br/perfil','https://example.com.br/compras/1?token=x','https://user:secret@example.com.br/compras/1','https://example.com.br/compras/1#x','https://instagram.com/compras/1'])assert.throws(()=>procurementSource(u),RangeError);
 const url='https://example.org.br/compras/aviso-1',b={query:'Bomba hidráulica',location:'Brasil',sourceUrl:url};
 const doc={url,title:'Cotação de preços de bomba hidráulica',body:'Contratação aberta. Publicado 28 de dezembro de 2026. De 28 de dezembro de 2026 a 4 de janeiro de 2027, até 17h (horário de Brasília). Contato ficticio@example.test',fetchedAt:new Date(now).toISOString()};
 const result=await reviewProcurement(b,{clock:()=>now,crawl:async()=>({pages:[{url,status:'collected'}],documents:[doc]})});
 assert.equal(result.status,'documented_open_request');assert.equal(result.organizationIdentityVerified,false);assert.equal(result.commercialReady,false);assert.equal(result.contactAuthorized,false);assert.doesNotMatch(JSON.stringify(result),/ficticio|example\.test|Contato/);
 const blocked=await reviewProcurement(b,{clock:()=>now,crawl:async()=>({pages:[{url,status:'blocked'}],documents:[]})});
 assert.equal(blocked.status,'source_blocked');
});

test('PNCP structured review separates product, packaging, status, region and origin',async()=>{
 const {reviewPncpNotice,pncpNoticeSource}=await import('../src/server/productRadar.js');
 const sourceUrl='https://pncp.gov.br/app/editais/88084942000146/2026/653';
 const clock=()=>Date.parse('2027-01-02T00:00:00Z');
 const n={numeroControlePNCP:'88084942000146-1-000653/2026',orgaoEntidade:{cnpj:'88084942000146',razaoSocial:'Instituição de teste'},unidadeOrgao:{municipioNome:'Pinheiro Machado',ufSigla:'RS'},situacaoCompraId:1,situacaoCompraNome:'Divulgada no PNCP',dataPublicacaoPncp:'2026-12-16T10:01:54',dataAberturaProposta:'2026-12-16T11:00:00',dataEncerramentoProposta:'2027-01-04T14:00:00'};
 const item={numeroItem:26,descricao:'Gel condutor, embalagem de 1 kg ou 1 l, conforme TR',quantidade:10,valorUnitarioEstimado:12.9,situacaoCompraItem:1,situacaoCompraItemNome:'Em andamento',temResultado:false};
 const check=(query,location='Brasil',notice=n,items=[item])=>reviewPncpNotice({query,location,sourceUrl},{clock,transport:async(url,options)=>{
  assert.equal(new URL(url).origin,'https://pncp.gov.br');assert.equal(options.redirect,'error');
  return Response.json(url.includes('/itens?')?items:notice);
 }});
 const result=await check('Gel condutor');
 assert.equal(result.status,'documented_open_request');assert.equal(result.matches[0].quantity,10);assert.equal(result.matches[0].estimatedUnitPrice,12.9);assert.equal(result.purchaseConfirmed,false);
 for(const q of ['gel para massagem 5 kg','gel condutor 5 kg','gel condutor ultrassom','gel condutor 1 kg'])assert.equal((await check(q)).status,'product_or_notice_not_verified');
 assert.equal((await check('gel condutor','Uberlândia - MG')).status,'region_not_verified');
 assert.equal((await check('gel condutor','Brasil',{...n,dataEncerramentoProposta:'2026-12-29T14:00:00'})).status,'expired');
 assert.equal((await check('gel condutor','Brasil',n,[{...item,situacaoCompraItem:2}])).status,'product_or_notice_not_verified');
 assert.equal((await check('gel condutor','Brasil',n,[{...item,temResultado:true}])).status,'product_or_notice_not_verified');
 assert.equal((await check('gel condutor','Brasil',{...n,numeroControlePNCP:'88084942000146-1-000654/2026'})).status,'source_unavailable');
 assert.equal(pncpNoticeSource(sourceUrl+'?x=1'),null);
 assert.equal(pncpNoticeSource(sourceUrl.replace('pncp.gov.br','example.com.br')),null);
});

test('staging PNCP scan queries two official modalities without claiming coverage',async()=>{
 const {productRadar}=await import('../src/server/productRadar.js');
 const seen=[];
 const r=await productRadar({query:'gel para massagem 5 kg',location:'Brasil'},{modalities:[6,8],transport:async(url)=>{
  seen.push(new URL(url).searchParams.get('codigoModalidadeContratacao'));return Response.json({data:[]});
 }});
 assert.deepEqual(seen.sort(),['6','8']);assert.equal(r.publicDemand.truncated,true);assert.equal(r.publicDemand.requests,2);assert.equal(r.commercialReady,false);
});

test('catalog terminology recognizes ultrasonic transmission, not unrelated accessories or sizes',async()=>{
 const {compatibleProduct}=await import('../src/server/productRadar.js');
 assert.equal(compatibleProduct('gel condutor ultrassom','GEL - APLICACAO: TRANSMISSAO DAS ONDAS ULTRASSONICAS;'),true);
 assert.equal(compatibleProduct('gel para massagem 5 kg','GEL - APLICACAO: TRANSMISSAO DAS ONDAS ULTRASSONICAS;'),false);
 assert.equal(compatibleProduct('gel condutor ultrassom 5 kg','GEL - APLICACAO: TRANSMISSAO DAS ONDAS ULTRASSONICAS;'),false);
 assert.equal(compatibleProduct('gel condutor','AQUECEDOR GEL CONDUTOR'),false);
 assert.equal(compatibleProduct('aquecedor gel condutor','AQUECEDOR GEL CONDUTOR'),true);
});

test('multi-modality scan stops immediately on provider refusal, preserving the reported reason',async()=>{
 const {productRadar}=await import('../src/server/productRadar.js');
 let calls=0;
 const r=await productRadar({query:'gel',location:'Brasil'},{modalities:[6,8],transport:async()=>{calls++;return new Response(null,{status:401});}});
 assert.equal(calls,1);assert.equal(r.publicDemand.reason,'HTTP 401');assert.equal(r.publicDemand.failures,1);assert.equal(r.publicDemand.status,'unavailable');
});

test('bulk radar filters only verified official items, ranks values and rejects inconsistent estimates',async()=>{
 const {bulkRadar}=await import('../render-stage/bulk-radar.mjs');
 const input={query:'gel para ultrassom',location:'Brasil',minimumQuantity:100,minimumValue:1000,unit:'unit',page:1,batch:1};
 const notice={numeroControlePNCP:'26388330000190-1-000171/2026',orgaoEntidade:{cnpj:'26388330000190',razaoSocial:'Instituição de teste'},unidadeOrgao:{municipioNome:'Belo Horizonte',ufSigla:'MG'},situacaoCompraId:1,situacaoCompraNome:'Divulgada no PNCP',dataPublicacaoPncp:'2026-12-28T10:01:54',dataAberturaProposta:'2026-12-28T11:00:00',dataEncerramentoProposta:'2027-01-05T09:00:00'};
 const item={numeroItem:1,descricao:'GEL - APLICACAO: TRANSMISSAO DAS ONDAS ULTRASSONICAS;',quantidade:1050,unidadeMedida:'1,00 UNIDADE',valorUnitarioEstimado:6.922,valorTotal:7268.1,situacaoCompraItem:1,situacaoCompraItemNome:'Em andamento'};
 let calls=0;
 const result=await bulkRadar(input,{clock:()=>now,transport:async(url,options)=>{
  calls++;const u=new URL(url);assert.equal(u.origin,'https://pncp.gov.br');assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,undefined);
  if(u.pathname==='/api/search/')return Response.json({total:107,items:[{numero_controle_pncp:notice.numeroControlePNCP,url:'https://malicious.example/secret'},{numero_controle_pncp:notice.numeroControlePNCP},{numero_controle_pncp:'invalid'}]});
  if(!u.pathname.endsWith('/itens'))return Response.json(notice);
  return Response.json([item,{...item,numeroItem:2,quantidade:10,valorTotal:69.22},{...item,numeroItem:3,unidadeMedida:'LITRO'},{...item,numeroItem:4,valorTotal:1},{...item,numeroItem:5,descricao:'Gel massagem'},{...item,numeroItem:6,temResultado:true},{...item,numeroItem:7,orcamentoSigiloso:true}]);
 }});
 assert.equal(calls,3);assert.equal(result.indexTotal,107);assert.equal(result.uniqueReferences,1);assert.equal(result.itemsExamined,7);assert.equal(result.candidates.length,1);assert.equal(result.candidates[0].estimatedTotal,7268.1);assert.equal(result.candidates[0].quantity,1050);assert.equal(result.belowMinimum,1);assert.equal(result.unitMismatch,1);assert.equal(result.unknownValue,2);assert.equal(result.purchaseConfirmed,false);assert.equal(result.limited,true);
});
test('bulk index fail closed on refusal, bounded pagination and owner-only exact route',async()=>{
 const {bulkRadar,bulkInput}=await import('../render-stage/bulk-radar.mjs');
 const input={action:'scan-bulk',query,location,minimumQuantity:100,minimumValue:0,unit:'all',page:1,batch:1};
 let calls=0;const d=await bulkRadar(input,{transport:async()=>{calls++;return new Response(null,{status:429});}});
 assert.equal(calls,1);assert.equal(d.stopped,'HTTP 429');assert.equal(d.status,'discovery_unavailable');
 for(const b of [{...input,minimumQuantity:-1},{...input,minimumValue:'100'},{...input,page:0},{...input,batch:4},{...input,unit:'invalid'}])assert.throws(()=>bulkInput(b),RangeError);
 let verified=0;await using({env,clock:()=>now,bulkSearch:async()=>{verified++;return {candidates:[],purchaseConfirmed:false};}},async(_,post)=>{
  assert.equal((await post(input,'')).status,401);assert.equal((await post({...input,sourceUrl:'https://example.com'})).status,400);assert.equal((await post({...input,batch:4})).status,400);assert.equal((await post(input)).status,200);assert.equal(verified,1);
 });
});

test('bulk batches reuse bounded index references only, refresh official items each time',async()=>{
 const {bulkRadar}=await import('../render-stage/bulk-radar.mjs');
 const {compatibleProduct}=await import('../src/server/productRadar.js');
 assert.equal(compatibleProduct('gel para ultrassom 1 litro','GEL P/ ULTRASSOM 1LT'),true);
 assert.equal(compatibleProduct('gel para ultrassom 5 kg','GEL P/ ULTRASSOM 1LT'),false);
 const b={query:'gel para ultrassom',location:'Brasil',minimumQuantity:100,minimumValue:0,unit:'all',page:1,batch:1};
 const cache=new Map();let indexCalls=0,details=0;
 const transport=async url=>{
  const u=new URL(url);
  if(u.pathname==='/api/search/'){indexCalls++;return Response.json({total:9,items:Array.from({length:9},(_,i)=>({numero_controle_pncp:'26388330000190-1-'+String(i+1).padStart(6,'0')+'/2026'}))});}
  details++;return new Response(null,{status:404});
 };
 let a=await bulkRadar(b,{transport,cache,clock:()=>now});
 assert.equal(a.noticesChecked,8);assert.equal(indexCalls,1);assert.equal(details,8);
 a=await bulkRadar({...b,batch:2},{transport,cache,clock:()=>now+1000});
 assert.equal(a.noticesChecked,1);assert.equal(a.indexStatus,'cached_references');assert.equal(indexCalls,1);assert.equal(details,9);
 assert.equal(cache.size,1);
});

test('CATMAT discovery verifies exact original item rather than historical listing or supplier data',async()=>{
 const {catalogRadar}=await import('../render-stage/catalog-radar.mjs');
 const input={query:'gel para ultrassom',location:'Brasil',minimumQuantity:1000,minimumValue:0,unit:'all',page:1,catalogCode:438929};
 const active='15126437000305-1-005141/2026',expired='56023443000152-1-000786/2026';
 const row=(control,cnpj,item,quantity)=>({numeroControlePNCPCompra:control,orgaoEntidadeCnpj:cnpj,numeroItemPncp:item,codItemCatalogo:438929,situacaoCompraItem:'1',quantidade:quantity,nomeFornecedor:'PRIVATE_TEST_DO_NOT_PROJECT'});
 const paths=[];
 const transport=async url=>{
  const u=new URL(url);paths.push(u.pathname);
  if(u.origin==='https://dadosabertos.compras.gov.br'){
   if(u.pathname.includes('modulo-material'))return Response.json({resultado:[{codigoItem:438929,statusItem:true,descricaoItem:'Gel para exame médico'}]});
   return Response.json({totalRegistros:3,resultado:[row(expired,'56023443000152',4,22317),row(active,'15126437000305',58,6329),{...row(active,'15126437000305',59,8000),situacaoCompraItem:'2'}]});
  }
  assert.equal(u.origin,'https://pncp.gov.br');
  const isActive=u.pathname.includes('15126437000305');
  if(u.pathname.includes('/api/consulta/'))return Response.json({numeroControlePNCP:isActive?active:expired,orgaoEntidade:{cnpj:isActive?'15126437000305':'56023443000152',razaoSocial:'Organização de teste'},unidadeOrgao:{municipioNome:'Natal',ufSigla:'RN'},situacaoCompraId:1,situacaoCompraNome:'Divulgada no PNCP',dataPublicacaoPncp:'2026-12-17T04:00:00',dataAberturaProposta:'2026-12-17T05:00:00',dataEncerramentoProposta:isActive?'2027-01-07T09:00:00':'2026-12-29T09:00:00'});
  assert.match(u.pathname,/\/itens\/58$/);
  return Response.json({numeroItem:58,descricao:'GEL CONDUTOR PARA ULTRASSONOGRAFIA. FRASCO 240 A 300 GRAMAS',catalogoCodigoItem:'438929',quantidade:6329,unidadeMedida:'Frasco G',valorUnitarioEstimado:0,valorTotal:0,orcamentoSigiloso:true,situacaoCompraItem:1,situacaoCompraItemNome:'Em andamento'});
 };
 const r=await catalogRadar(input,{transport,clock:()=>now});
 assert.equal(r.candidates.length,1);assert.equal(r.candidates[0].quantity,6329);assert.equal(r.candidates[0].estimatedTotal,null);assert.equal(r.noticesChecked,2);assert.equal(r.itemsExamined,1);assert.equal(r.openHints,2);assert.equal(r.contactAuthorized,false);assert.equal(JSON.stringify(r).includes('PRIVATE_TEST'),false);
 assert.ok(!paths.some(p=>p.endsWith('/itens/4')));
 const filtered=await catalogRadar({...input,minimumValue:1},{transport,clock:()=>now});assert.equal(filtered.candidates.length,0);assert.equal(filtered.unknownValue,1);
});
test('CATMAT action is owner-only, strictly bounded, rejects catalog mismatch and stops on refusal',async()=>{
 const {catalogInput,catalogRadar}=await import('../render-stage/catalog-radar.mjs');
 const b={action:'scan-catalog',query,location,minimumQuantity:100,minimumValue:0,unit:'all',page:1,catalogCode:438929};
 assert.throws(()=>catalogInput({...b,catalogCode:'438929'}),RangeError);
 let requests=0;const r=await catalogRadar(b,{transport:async()=>{requests++;return new Response(null,{status:403});}});assert.equal(requests,1);assert.equal(r.stopped,'HTTP 403');assert.equal(r.status,'discovery_unavailable');
 const no=await catalogRadar(b,{transport:async()=>Response.json({resultado:[{codigoItem:438929,statusItem:false}]})});assert.equal(no.status,'catalog_not_verified');
 let calls=0;await using({env,clock:()=>now,catalogSearch:async()=>{calls++;return {candidates:[],purchaseConfirmed:false};}},async(_,post)=>{
  assert.equal((await post(b,'')).status,401);assert.equal((await post({...b,sourceUrl:'https://example.com'})).status,400);assert.equal((await post({...b,catalogCode:0})).status,400);assert.equal((await post(b)).status,200);assert.equal(calls,1);
 });
});

test('keyword search suggests explicit official material codes even below quantity threshold, never guesses',async()=>{
 const {bulkRadar}=await import('../render-stage/bulk-radar.mjs');
 const control='15126437000305-1-005141/2026';
 const input={query:'papel a4',location:'Brasil',minimumQuantity:1000,minimumValue:0,unit:'all',page:1,batch:1};
 const item={descricao:'PAPEL A4',quantidade:10,unidadeMedida:'Resma',situacaoCompraItem:1,situacaoCompraItemNome:'Em andamento',catalogo:{id:1,statusAtivo:true},materialOuServico:'M',catalogoCodigoItem:'123456'};
 const transport=async url=>{
  const p=new URL(url).pathname;
  if(p==='/api/search/')return Response.json({total:1,items:[{numero_controle_pncp:control}]});
  if(p.includes('/api/consulta/'))return Response.json({numeroControlePNCP:control,orgaoEntidade:{cnpj:'15126437000305',razaoSocial:'Instituição de teste'},situacaoCompraId:1,dataPublicacaoPncp:'2026-12-17T04:00:00',dataAberturaProposta:'2026-12-17T05:00:00',dataEncerramentoProposta:'2027-01-07T09:00:00'});
  return Response.json([{...item,numeroItem:1},{...item,numeroItem:2},{...item,numeroItem:3,materialOuServico:'S',catalogoCodigoItem:'654321'},{...item,numeroItem:4,catalogo:{id:99,statusAtivo:true},catalogoCodigoItem:'111111'},{...item,numeroItem:5,descricao:'TONER 987654',catalogoCodigoItem:'987654'},{...item,numeroItem:6,catalogoCodigoItem:'000000'},{...item,numeroItem:7,catalogoCodigoItem:'555555',situacaoCompraItem:2},{...item,numeroItem:8,catalogo:{id:1,statusAtivo:false},catalogoCodigoItem:'222222'}]);
 };
 const r=await bulkRadar(input,{transport,clock:()=>now});
 assert.equal(r.candidates.length,0);assert.deepEqual(r.catalogSuggestions.map(x=>x.code),[123456]);assert.equal(r.catalogSuggestions[0].catalogVerified,false);assert.equal(r.catalogSuggestions[0].itemNumber,1);assert.equal(r.contactAuthorized,false);
});
