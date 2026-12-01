import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';

const random=()=>crypto.randomBytes(32).toString('base64url');
const hash=x=>crypto.createHash('sha256').update(String(x)).digest('base64url');
const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string')return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y);};
const escape=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
class Fault extends Error {constructor(status,code,message=code){super(message);this.status=status;this.code=code;}}
const fail=(code,message,status=400)=>{throw new Fault(status,code,message);};
function redirectAllowed(raw){try{const u=new URL(raw);return !u.username&&!u.password&&!u.hash&&(u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','[::1]','localhost'].includes(u.hostname));}catch{return false;}}
function publicIPv4(ip){const a=ip.split('.').map(Number);return a.length===4&&a.every(x=>Number.isInteger(x)&&x>=0&&x<=255)&&a[0]>0&&a[0]!==10&&a[0]!==127&&a[0]<224&&!(a[0]===169&&a[1]===254)&&!(a[0]===172&&a[1]>=16&&a[1]<=31)&&!(a[0]===192&&(a[1]===168||a[1]===0))&&!(a[0]===100&&a[1]>=64&&a[1]<=127)&&!(a[0]===198&&(a[1]===18||a[1]===19));}
export async function getPublicMetadata(raw){
 const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.hash||u.port&&u.port!=='443')fail('invalid_client','CIMD must use public HTTPS');
 const addresses=await Promise.race([dns.resolve4(u.hostname),new Promise((_,reject)=>setTimeout(()=>reject(new Error('DNS timeout')),4000).unref())]);
 if(!addresses.length||addresses.some(ip=>!publicIPv4(ip)))fail('invalid_client','Private metadata addresses are not allowed');
 return await new Promise((resolve,reject)=>{
  const req=https.get(u,{lookup:(_hostname,options,cb)=>options?.all?cb(null,[{address:addresses[0],family:4}]):cb(null,addresses[0],4),headers:{Accept:'application/json'},timeout:5000},res=>{
   if(res.statusCode!==200){res.resume();return reject(new Error('CIMD requires HTTP 200; redirects are not followed'));}
   let body='';res.on('data',b=>{body+=b;if(body.length>65536)req.destroy(new Error('CIMD too large'));});
   res.on('end',()=>{try{resolve(JSON.parse(body));}catch(e){reject(e);}});res.on('error',reject);
  });req.on('timeout',()=>req.destroy(new Error('CIMD timeout')));req.on('error',reject);
 });
}
export function createGateway(options={}){
 const origin=options.origin||process.env.OAUTH_ORIGIN||'https://mcp.wenshucha.com';
 const resource=origin+'/chatgpt/mcp',metadataUrl=origin+'/.well-known/oauth-protected-resource/chatgpt/mcp';
 const upstream=options.upstream||process.env.OAUTH_UPSTREAM||'http://127.0.0.1:18304/mcp';
 const enableCimd=options.enableCimd??process.env.OAUTH_ENABLE_CIMD==='1';
 const dir=options.dir||process.env.OAUTH_STATE_DIR||'/var/lib/wsc-oauth';
 const clock=options.now||(()=>Date.now()),now=()=>Math.floor(clock()/1000);
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const secretPath=path.join(dir,'encryption.key'),statePath=path.join(dir,'state.json');
 if(!fs.existsSync(secretPath))fs.writeFileSync(secretPath,crypto.randomBytes(32),{mode:0o600,flag:'wx'});
 const master=fs.readFileSync(secretPath);if(master.length!==32)throw Error('Invalid encryption key');
 let db=fs.existsSync(statePath)?JSON.parse(fs.readFileSync(statePath,'utf8')):{version:1,clients:{},grants:{},access:{},refresh:{},usedRefresh:{}};
 if(db.version!==1)throw Error('Unknown state version');
 db.usedRefresh ||= {};
 function save(){const tmp=statePath+'.tmp';fs.writeFileSync(tmp,JSON.stringify(db),{mode:0o600});fs.renameSync(tmp,statePath);}
 function seal(key){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',master,iv),data=Buffer.concat([c.update(key,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),data]).toString('base64url');}
 function unseal(text){const b=Buffer.from(text,'base64url'),d=crypto.createDecipheriv('aes-256-gcm',master,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8');}
 const pending=new Map(),codes=new Map(),rates=new Map(),cimd=new Map();
 const authMeta={issuer:origin,authorization_endpoint:origin+'/oauth/authorize',token_endpoint:origin+'/oauth/token',registration_endpoint:origin+'/oauth/register',revocation_endpoint:origin+'/oauth/revoke',response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none','client_secret_post','client_secret_basic'],revocation_endpoint_auth_methods_supported:['none','client_secret_post','client_secret_basic'],scopes_supported:['judgments:read'],client_id_metadata_document_supported:enableCimd,authorization_response_iss_parameter_supported:true};
 const resourceMeta={resource,authorization_servers:[origin],scopes_supported:['judgments:read'],bearer_methods_supported:['header'],resource_name:'文书查裁判文书',resource_documentation:origin+'/connect/'};
 const common={'Cache-Control':'no-store','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'WWW-Authenticate','Access-Control-Allow-Headers':'Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id','Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS'};
 function json(res,status,obj,headers={}){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...common,...headers});res.end(JSON.stringify(obj));}
 function limit(req,group,max=40){const ip=req.headers['x-real-ip']||req.socket.remoteAddress,k=group+':'+ip,slot=rates.get(k);if(!slot||clock()-slot.at>=60000)rates.set(k,{at:clock(),n:1});else if(++slot.n>max)fail('rate_limit_exceeded','请稍后再试',429);}
 async function read(req,max=65536){let data='';for await(const chunk of req){data+=chunk;if(Buffer.byteLength(data)>max)fail('invalid_request','Request too large',413);}return data;}
 async function form(req){const raw=await read(req);if(String(req.headers['content-type']).includes('application/json')){try{return JSON.parse(raw);}catch{fail('invalid_request','Invalid JSON');}}return Object.fromEntries(new URLSearchParams(raw));}
 async function client(id){
  if(typeof id!=='string'||id.length>2048)fail('invalid_client','Invalid client identifier',401);
  if(Object.hasOwn(db.clients,id))return db.clients[id];
  if(!id.startsWith('https://')||!enableCimd)fail('invalid_client','请使用动态客户端注册（DCR）连接',401);
  const cached=cimd.get(id);if(cached&&cached.until>clock())return cached.client;
  let doc;try{doc=await getPublicMetadata(id);}catch{fail('invalid_client','无法验证客户端元数据',401);}
  if(doc.client_id!==id||!Array.isArray(doc.redirect_uris)||!doc.redirect_uris.length||doc.redirect_uris.length>20||!doc.redirect_uris.every(redirectAllowed))fail('invalid_client','Invalid CIMD document',401);
  const methods=doc.token_endpoint_auth_methods_supported||[doc.token_endpoint_auth_method||'none'];
  if(!methods.includes('none'))fail('invalid_client','This service requires a public CIMD client using none',401);
  const c={client_id:id,client_name:String(doc.client_name||new URL(id).hostname).slice(0,150),redirect_uris:doc.redirect_uris,token_endpoint_auth_method:'none'};
  if(cimd.size>1000)cimd.clear();cimd.set(id,{until:clock()+300000,client:c});return c;
 }
 async function authenticate(req,p){
  let id=p.client_id,secret=p.client_secret,method=secret?'client_secret_post':'none';
  if(req.headers.authorization?.startsWith('Basic ')){const decoded=Buffer.from(req.headers.authorization.slice(6),'base64').toString(),sep=decoded.indexOf(':');if(sep<0)fail('invalid_client','Invalid Basic credentials',401);id=decodeURIComponent(decoded.slice(0,sep));secret=decodeURIComponent(decoded.slice(sep+1));method='client_secret_basic';}
  const c=await client(id);if(method!==c.token_endpoint_auth_method||method!=='none'&&!equal(hash(secret||''),c.secret_hash))fail('invalid_client','Client authentication failed',401);return c;
 }
 async function validateKey(key){
  if(typeof key!=='string'||key.length<8||key.length>256||/\s/.test(key))return false;
  const r=await fetch(upstream,{method:'POST',headers:{'Content-Type':'application/json','x-api-key':key},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list',params:{}}),signal:AbortSignal.timeout(15000)});
  if(r.status>=500)fail('temporarily_unavailable','检索服务暂时无法连接，请稍后再试',503);
  const j=await r.json();return r.ok&&Array.isArray(j.result?.tools);
 }
 function tokenSet(grant,refreshExpiry){
  const access='wsc_oauth_access_'+random(),refresh='wsc_oauth_refresh_'+random();
  db.access[hash(access)]={grant,expires:now()+3600};db.refresh[hash(refresh)]={grant,expires:refreshExpiry||now()+30*86400};
  save();return {access_token:access,token_type:'Bearer',expires_in:3600,refresh_token:refresh,scope:'judgments:read'};
 }
 function revokeGrant(grant){delete db.grants[grant];for(const table of ['access','refresh'])for(const[k,v]of Object.entries(db[table]))if(v.grant===grant)delete db[table][k];}
 function cleanup(){
  for(const m of [pending,codes])for(const[k,v]of m)if(v.expires<=now())m.delete(k);
  for(const[k,v]of rates)if(clock()-v.at>60000)rates.delete(k);
  let changed=false;for(const table of ['access','refresh','usedRefresh'])for(const[k,v]of Object.entries(db[table]))if(v.expires<=now()){delete db[table][k];changed=true;}
  const active=new Set([...Object.values(db.access),...Object.values(db.refresh)].map(x=>x.grant));for(const k of Object.keys(db.grants))if(!active.has(k)){delete db.grants[k];changed=true;}
  if(changed)save();
 }
 function page(res,html,headers={}){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8',...common,'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",...headers});res.end(html);}
 function authorizationPage(res,id,info,failed=false,cookie){page(res,`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>授权连接文书查</title><style>body{margin:0;background:#f4f6f8;color:#233b50;font:17px/1.6 system-ui}main{max-width:480px;margin:6vh auto;padding:28px;background:white;border-radius:16px;box-sizing:border-box}h1{font-size:25px}input,button{box-sizing:border-box;display:block;width:100%;padding:13px;font:inherit;margin:12px 0;border:1px solid #aab6c0;border-radius:8px}button{background:#233b50;color:white;cursor:pointer}.hint{color:#566675;font-size:14px;overflow-wrap:anywhere}.error{color:#a32626}a{color:#336b87}@media(max-width:520px){main{margin:16px;padding:22px}}</style><main><h1>连接文书查 MCP</h1><p>将您的文书查权限授权给 <strong>${escape(info.clientName)}</strong>。</p><p class="hint">返回客户端：${escape(new URL(info.redirect).origin)}</p><p>允许检索裁判文书、读取库内正文及核验案号和判词。调用计入您的原套餐额度。</p>${failed?'<p class="error">Key 无效、已停用或已到期，请检查后重试。</p>':''}<form method="post" action="/oauth/authorize"><input type="hidden" name="request_id" value="${escape(id)}"><label for="key">您的文书查专属 Key</label><input id="key" name="api_key" type="password" required autocomplete="off" maxlength="256" placeholder="粘贴您的文书查 Key"><button type="submit" name="decision" value="allow">确认授权并返回</button><button type="submit" name="decision" value="deny" formnovalidate>取消</button></form><p class="hint">请仅在 mcp.wenshucha.com 输入 Key，不要将 Key 发进聊天。授权不会延长有效期或增加额度。</p></main></html>`,cookie?{'Set-Cookie':`wsc_oauth_session=${cookie}; Path=/oauth/authorize; HttpOnly; Secure; SameSite=Lax; Max-Age=600`}:{});}
 const server=http.createServer(async(req,res)=>{
  try{
   const u=new URL(req.url,origin),p=u.pathname;
   if(req.method==='OPTIONS'){res.writeHead(204,common);return res.end();}
   if(req.method==='GET'&&['/.well-known/oauth-protected-resource/chatgpt/mcp','/.well-known/oauth-protected-resource'].includes(p))return json(res,200,resourceMeta);
   if(req.method==='GET'&&p==='/.well-known/oauth-authorization-server')return json(res,200,authMeta);
   if(req.method==='GET'&&p==='/oauth/health')return json(res,200,{ok:true,service:'wsc-oauth',version:1});
   if(p==='/oauth/register'&&req.method==='POST'){
    limit(req,'register',12);if(Object.keys(db.clients).length>=10000)fail('temporarily_unavailable','Client capacity reached',503);
    const input=await form(req),redirects=input.redirect_uris;if(!Array.isArray(redirects)||!redirects.length||redirects.length>20||!redirects.every(redirectAllowed))fail('invalid_redirect_uri','Redirect URLs must be HTTPS or loopback');
    if(input.grant_types?.some(x=>!authMeta.grant_types_supported.includes(x))||input.response_types?.some(x=>x!=='code'))fail('invalid_client_metadata','Unsupported OAuth flow');
    const method=input.token_endpoint_auth_method||'none';if(!authMeta.token_endpoint_auth_methods_supported.includes(method))fail('invalid_client_metadata','Unsupported client authentication');
    const id='wsc_client_'+random(),secret=method==='none'?undefined:random();
    const c={client_id:id,client_name:String(input.client_name||'MCP 客户端').slice(0,150),redirect_uris:redirects,token_endpoint_auth_method:method,grant_types:['authorization_code','refresh_token'],response_types:['code'],client_id_issued_at:now(),...(secret?{secret_hash:hash(secret)}:{})};db.clients[id]=c;save();
    const {secret_hash,...publicData}=c;return json(res,201,{...publicData,...(secret?{client_secret:secret,client_secret_expires_at:0}:{})});
   }
   if(p==='/oauth/authorize'&&req.method==='GET'){
    limit(req,'authorize',40);const q=Object.fromEntries(u.searchParams),c=await client(q.client_id);
    if(!c.redirect_uris.includes(q.redirect_uri))fail('invalid_request','Redirect URI mismatch');
    if(q.response_type!=='code'||q.code_challenge_method!=='S256'||!/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge||''))fail('invalid_request','Authorization code with S256 PKCE is required');
    if(q.resource&&q.resource!==resource)fail('invalid_target','Wrong resource');
    if(q.scope&&q.scope.split(' ').some(x=>x!=='judgments:read'))fail('invalid_scope','Only judgments:read is available');
    if(pending.size>=2000)fail('temporarily_unavailable','Too many authorization requests',503);
    const id=random(),cookie=random(),info={clientId:c.client_id,clientName:c.client_name,redirect:q.redirect_uri,challenge:q.code_challenge,state:q.state||'',resource,cookieHash:hash(cookie),expires:now()+600};
    pending.set(id,info);return authorizationPage(res,id,info,false,cookie);
   }
   if(p==='/oauth/authorize'&&req.method==='POST'){
    limit(req,'consent',15);if(req.headers.origin!==origin)fail('invalid_request','Authorization form origin mismatch',403);
    const q=await form(req),info=pending.get(q.request_id),cookie=String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('wsc_oauth_session='))?.slice(18);
    if(!info||info.expires<=now()||!equal(info.cookieHash,hash(cookie||'')))fail('invalid_request','授权页面已过期，请回客户端重新连接',403);
    const destination=new URL(info.redirect);destination.searchParams.set('iss',origin);if(info.state)destination.searchParams.set('state',info.state);
    if(q.decision==='deny'){pending.delete(q.request_id);destination.searchParams.set('error','access_denied');res.writeHead(303,{...common,Location:destination.href});return res.end();}
    if(q.decision!=='allow')fail('invalid_request','Consent required');
    if(!await validateKey(q.api_key))return authorizationPage(res,q.request_id,info,true);
    pending.delete(q.request_id);const code=random();codes.set(hash(code),{...info,key:seal(q.api_key),expires:now()+120});
    destination.searchParams.set('code',code);res.writeHead(303,{...common,Location:destination.href});return res.end();
   }
   if(p==='/oauth/token'&&req.method==='POST'){
    limit(req,'token',90);const q=await form(req),c=await authenticate(req,q);if(q.resource&&q.resource!==resource)fail('invalid_target','Wrong resource');
    if(q.grant_type==='authorization_code'){
     const code=codes.get(hash(q.code||''));
     if(!code||code.expires<=now()||code.clientId!==c.client_id||q.redirect_uri!==code.redirect||!/^[A-Za-z0-9._~-]{43,128}$/.test(q.code_verifier||'')||!equal(hash(q.code_verifier),code.challenge))fail('invalid_grant','Invalid authorization code or PKCE verifier');
     codes.delete(hash(q.code));const grant=random();db.grants[grant]={key:code.key,clientId:c.client_id,resource};return json(res,200,tokenSet(grant));
    }
    if(q.grant_type==='refresh_token'){
     const key=hash(q.refresh_token||''),r=db.refresh[key],g=r&&db.grants[r.grant],used=db.usedRefresh[key];
     if(used&&used.expires>now()&&db.grants[used.grant]?.clientId===c.client_id){revokeGrant(used.grant);save();fail('invalid_grant','Refresh token reuse detected; reconnect to authorize again');}
     if(!r||r.expires<=now()||!g||g.clientId!==c.client_id)fail('invalid_grant','Refresh token expired or revoked');
     if(q.scope&&q.scope!=='judgments:read')fail('invalid_scope','Scope escalation is not allowed');
     if(!await validateKey(unseal(g.key)))fail('invalid_grant','文书查 Key 已到期或停用');
     db.usedRefresh[key]={grant:r.grant,expires:r.expires};delete db.refresh[key];return json(res,200,tokenSet(r.grant,r.expires));
    }
    fail('unsupported_grant_type','Only authorization_code and refresh_token are supported');
   }
   if(p==='/oauth/revoke'&&req.method==='POST'){
    limit(req,'revoke',40);const q=await form(req),c=await authenticate(req,q),k=hash(q.token||''),t=db.access[k]||db.refresh[k],g=t&&db.grants[t.grant];
    if(g&&g.clientId===c.client_id){revokeGrant(t.grant);save();}return json(res,200,{});
   }
   if(p==='/chatgpt/mcp'){
    const raw=String(req.headers.authorization||''),token=raw.startsWith('Bearer ')?raw.slice(7):'',a=db.access[hash(token)],g=a&&db.grants[a.grant];
    if(!a||a.expires<=now()||!g||g.resource!==resource)return json(res,401,{error:'invalid_token',error_description:'请在客户端连接文书查并完成授权'},{'WWW-Authenticate':`Bearer resource_metadata="${metadataUrl}", scope="judgments:read"`});
    if(req.method==='GET'||req.method==='DELETE'){res.writeHead(405,{...common,Allow:'POST, OPTIONS'});return res.end();}
    if(req.method!=='POST')return json(res,405,{error:'method_not_allowed'});
    const body=await read(req,2e6),key=unseal(g.key);
    const headers={'Content-Type':'application/json',Accept:'application/json, text/event-stream','x-api-key':key,'User-Agent':String(req.headers['user-agent']||'')+' Wenshucha-OAuth','X-Real-IP':String(req.headers['x-real-ip']||req.socket.remoteAddress)};
    if(req.headers['mcp-protocol-version'])headers['MCP-Protocol-Version']=req.headers['mcp-protocol-version'];
    let result;try{result=await fetch(upstream,{method:'POST',headers,body,signal:AbortSignal.timeout(55000)});}catch{return json(res,502,{error:'upstream_unavailable',error_description:'检索后端暂时无法连接，请稍后重试'});}
    let responseBody=Buffer.from(await result.arrayBuffer());
    // All four current tools are read-only. Do not extend this declaration to future tools implicitly.
    try{const out=JSON.parse(responseBody),request=JSON.parse(body),decorate=r=>{if(r?.result?.serverInfo&&request.method==='initialize'){const v=request.params?.protocolVersion;r.result.protocolVersion=['2025-03-26','2025-06-18','2025-11-25'].includes(v)?v:'2025-11-25';}if(Array.isArray(r?.result?.tools))for(const t of r.result.tools)if(['search_judgments','get_judgment','verify_case_number','verify_quote'].includes(t.name)){t.annotations={...t.annotations,readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:true};t.securitySchemes=[{type:'oauth2',scopes:['judgments:read']}];t._meta={...t._meta,securitySchemes:t.securitySchemes};}};if(Array.isArray(out))out.forEach(decorate);else decorate(out);responseBody=Buffer.from(JSON.stringify(out));}catch{}
    res.writeHead(result.status,{...common,'Content-Type':result.headers.get('content-type')||'application/json',...(result.status===401?{'WWW-Authenticate':`Bearer error="invalid_token", resource_metadata="${metadataUrl}"`}:{})});return res.end(responseBody);
   }
   return json(res,404,{error:'not_found'});
  }catch(e){if(!res.headersSent)json(res,e.status||500,{error:e.code||'server_error',error_description:e.status?e.message:'服务暂时不可用，请稍后再试'});else res.end();}
 });
 const timer=setInterval(cleanup,60000);timer.unref();server.on('close',()=>clearInterval(timer));
 return {server,resource,metadataUrl,authMeta};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const {server}=createGateway();server.listen(Number(process.env.OAUTH_PORT||18320),'127.0.0.1',()=>console.log('wsc-oauth ready on loopback'));}
