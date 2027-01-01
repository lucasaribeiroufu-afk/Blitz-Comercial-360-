// Read-only CI probe of the same native HTTP entry point. No real credentials.
import {once} from 'node:events';
import {createHash,randomBytes} from 'node:crypto';
import {createStageServer} from '../render-stage/server.mjs';
if(process.env.D101_BUSINESS_PROBE!=='ONE_SHOT_PUBLIC'||process.env.GITHUB_REF!=='refs/heads/d101-product-radar-staging')throw Error('Isolated CI only');
const token=randomBytes(32).toString('hex');
const env={BLITZ_RENDER_STAGE:'1',RENDER:'true',RENDER_SERVICE_ID:'srv-dbo7ovbm8hqs73fpr3b0',RENDER_GIT_BRANCH:'d101-product-radar-staging',RENDER_GIT_REPO_SLUG:'lucasaribeiroufu-afk/Blitz-Comercial-360-',RENDER_EXTERNAL_URL:'https://blitz360-staging.onrender.com',IS_PULL_REQUEST:'false',BLITZ_RENDER_OPERATOR_SHA256:createHash('sha256').update(token).digest('hex'),BLITZ_RENDER_OPERATOR_EXPIRES:new Date(Date.now()+60000).toISOString()};
const s=createStageServer({env});s.listen(0,'127.0.0.1');await once(s,'listening');
try{
 const r=await fetch('http://127.0.0.1:'+s.address().port+'/api/stage',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000),body:JSON.stringify({action:'scan-business',query:'gel para massagem 5 kg',location:'Uberlândia - MG'})});
 if(!r.ok)throw Error('Stage HTTP '+r.status);
 const d=await r.json();
 if(d.mode!=='live_reviewed_sources'||d.checks.length!==3||d.purchaseConfirmed!==false||d.contactAuthorized!==false||d.candidates.some(x=>x.purchaseConfirmed!==false||x.contactAuthorized!==false))throw Error('Invalid result contract');
 console.log(JSON.stringify({probe:'render_stage_real_original_business_sources',http:r.status,...d}));
}finally{s.closeAllConnections();await new Promise(r=>s.close(r));}
