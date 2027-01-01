import {createHash,randomBytes} from 'node:crypto';
const STATE='__Host-blitz-oauth',SESSION='__Host-blitz-session';
const random=()=>randomBytes(32).toString('base64url');
const digest=v=>createHash('sha256').update(v).digest('base64url');
const valid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const cookie=(name,value,age)=>name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
function readCookie(req,name){
 const values=(req.headers.cookie||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='));
 return values.length===1&&valid(values[0].slice(name.length+1))?values[0].slice(name.length+1):null;
}
export function createOwnerAuth({env,origin,clock=Date.now,providerFetch=fetch}){
 const {BLITZ_GITHUB_CLIENT_ID:client,BLITZ_GITHUB_CLIENT_SECRET:secret,BLITZ_GITHUB_OWNER_ID:owner}=env;
 const requested=[client,secret,owner].some(x=>x!==undefined);
 const configured=/^[A-Za-z0-9_]{10,100}$/.test(client||'')&&/^[A-Za-z0-9_]{20,200}$/.test(secret||'')&&/^[1-9][0-9]{0,15}$/.test(owner||'');
 const callback=origin+'/auth/github/callback',flows=new Map(),sessions=new Map();
 const prune=()=>{const now=clock();for(const m of [flows,sessions])for(const [k,v] of m)if(v.expires<=now)m.delete(k);};
 const redirect=(res,location,cookies=[])=>{if(cookies.length)res.setHeader('Set-Cookie',cookies);res.writeHead(303,{Location:location});res.end();};
 const session=req=>{prune();const key=readCookie(req,SESSION);return configured&&key&&sessions.has(digest(key));};
 const fail=res=>redirect(res,'/?login=failed',[cookie(STATE,'',0)]);
 let windowStart=clock(),attempts=0;
 async function handle(req,res,send){
  const url=new URL(req.url,origin);
  if(url.pathname==='/api/session'&&req.method==='GET')return send(res,200,{mode:requested?'github':'temporary',configured:requested?configured:undefined,authenticated:!!session(req)});
  if(!['/auth/github','/auth/github/callback','/auth/logout'].includes(url.pathname))return false;
  if(!configured)return send(res,503,{error:'Login do proprietário ainda não configurado.'});
  prune();
  if(url.pathname==='/auth/logout'){
   if(req.method!=='POST')return send(res,405,{error:'Método não permitido.'});
   if(req.headers.origin!==origin)return send(res,403,{error:'Origem não permitida.'});
   const key=readCookie(req,SESSION);if(key)sessions.delete(digest(key));
   res.setHeader('Set-Cookie',cookie(SESSION,'',0));return send(res,200,{authenticated:false});
  }
  if(req.method!=='GET')return send(res,405,{error:'Método não permitido.'});
  if(url.pathname==='/auth/github'){
   if(clock()-windowStart>=60000){windowStart=clock();attempts=0;}
   if(attempts>=12||flows.size>=32)return send(res,429,{error:'Limite de login. Aguarde um minuto.'});
   attempts++;
   const state=random(),verifier=random(),binding=random();
   flows.set(digest(state),{binding:digest(binding),verifier,expires:clock()+600000});
   const params=new URLSearchParams({client_id:client,redirect_uri:callback,state,code_challenge:digest(verifier),code_challenge_method:'S256',scope:''});
   return redirect(res,'https://github.com/login/oauth/authorize?'+params,[cookie(STATE,binding,600)]);
  }
  const state=url.searchParams.get('state'),code=url.searchParams.get('code'),binding=readCookie(req,STATE);
  if(url.searchParams.getAll('state').length!==1||url.searchParams.getAll('code').length!==1||!valid(state)||!binding||!code||code.length>256)return fail(res);
  const key=digest(state),flow=flows.get(key);
  if(!flow||flow.binding!==digest(binding))return fail(res);
  flows.delete(key);
  try{
   const r=await providerFetch('https://github.com/login/oauth/access_token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:client,client_secret:secret,code,redirect_uri:callback,code_verifier:flow.verifier})});
   if(!r.ok)throw Error();
   const t=await r.json();
   if(typeof t.access_token!=='string'||!t.access_token||t.access_token.length>512||String(t.token_type).toLowerCase()!=='bearer'||t.scope!=='')throw Error();
   const u=await providerFetch('https://api.github.com/user',{redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+t.access_token,'User-Agent':'Blitz360-owner-auth'}});
   if(!u.ok)throw Error();
   const identity=await u.json();
   if(!Number.isSafeInteger(identity.id)||String(identity.id)!==owner)throw Error();
   const old=readCookie(req,SESSION);if(old)sessions.delete(digest(old));
   prune();if(sessions.size>=8)sessions.delete(sessions.keys().next().value);
   const sid=random();sessions.set(digest(sid),{expires:clock()+28800000});
   return redirect(res,'/',[cookie(STATE,'',0),cookie(SESSION,sid,28800)]);
  }catch{return fail(res);}
 }
 return {requested,configured,session,handle};
}
