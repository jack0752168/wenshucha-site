import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import {createGateway,getPublicMetadata} from './gateway.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wsc-oauth-test-'));
let seen=[];
const fake=http.createServer(async(req,res)=>{let text='';for await(const c of req)text+=c;const b=JSON.parse(text),key=req.headers['x-api-key'];seen.push({key,b});res.setHeader('Content-Type','application/json');if(key!=='wsc_test_valid'){res.writeHead(401);return res.end(JSON.stringify({error:'invalid key'}));}res.end(JSON.stringify({jsonrpc:'2.0',id:b.id,result:b.method==='tools/list'?{tools:[{name:'search_judgments'},{name:'get_judgment'}]}:{content:[{type:'text',text:JSON.stringify({found:true,body:'判决正文示例'})}]}}));});
await new Promise(r=>fake.listen(0,'127.0.0.1',r));
const upstream=`http://127.0.0.1:${fake.address().port}/mcp`;
let g=createGateway({dir,upstream});await new Promise(r=>g.server.listen(0,'127.0.0.1',r));let base=`http://127.0.0.1:${g.server.address().port}`;
const origin='https://mcp.wenshucha.com',resource=origin+'/chatgpt/mcp';
const req=(p,options={})=>fetch(base+p,{redirect:'manual',...options});
const post=(p,data,extra={})=>req(p,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',...extra},body:new URLSearchParams(data)});
let count=0;const check=(x,label)=>{assert(x,label);count++;};
async function register(method='none'){
 const r=await req('/oauth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_name:'Test Client',redirect_uris:['https://client.example/callback'],token_endpoint_auth_method:method})});check(r.status===201,'DCR');return await r.json();
}
async function consent(c){
 const verifier=crypto.randomBytes(32).toString('base64url'),challenge=crypto.createHash('sha256').update(verifier).digest('base64url');
 const query=new URLSearchParams({client_id:c.client_id,redirect_uri:c.redirect_uris[0],response_type:'code',code_challenge:challenge,code_challenge_method:'S256',scope:'judgments:read',resource,state:'state-exact'});
 let r=await req('/oauth/authorize?'+query);check(r.status===200,'Consent form');
 const cookie=r.headers.get('set-cookie').split(';')[0],html=await r.text(),id=html.match(/name="request_id" value="([^"]+)"/)[1];
 r=await post('/oauth/authorize',{request_id:id,decision:'allow',api_key:'wsc_test_valid'},{Origin:'https://attacker.example',Cookie:cookie});check(r.status===403,'CSRF blocked');
 r=await post('/oauth/authorize',{request_id:id,decision:'allow',api_key:'wsc_invalid'},{Origin:origin,Cookie:cookie});check(r.status===200&&(await r.text()).includes('Key 无效'),'Invalid key denied');
 r=await post('/oauth/authorize',{request_id:id,decision:'allow',api_key:'wsc_test_valid'},{Origin:origin,Cookie:cookie});check(r.status===303,'Consent accepted');
 const u=new URL(r.headers.get('location'));check(u.searchParams.get('state')==='state-exact'&&u.searchParams.get('iss')===origin,'State and issuer');
 return {verifier,code:u.searchParams.get('code')};
}
try{
 let r=await req('/chatgpt/mcp',{method:'POST'});check(r.status===401&&r.headers.get('www-authenticate').includes('resource_metadata='),'Discovery challenge');
 r=await req('/.well-known/oauth-authorization-server');let meta=await r.json();check(meta.code_challenge_methods_supported.includes('S256')&&meta.registration_endpoint&&meta.client_id_metadata_document_supported===false,'OAuth metadata uses DCR');
 const c=await register(),other=await register(),a=await consent(c);
 const args={grant_type:'authorization_code',client_id:c.client_id,code:a.code,redirect_uri:c.redirect_uris[0],resource,code_verifier:a.verifier};
 r=await post('/oauth/token',{...args,client_id:other.client_id});check(r.status===400,'Cross-client code denied');
 r=await post('/oauth/token',{...args,code_verifier:'x'.repeat(43)});check(r.status===400,'Wrong PKCE denied');
 r=await post('/oauth/token',{...args,resource:'https://wrong.example'});check(r.status===400,'Wrong audience denied');
 r=await post('/oauth/token',{...args,redirect_uri:'https://attacker.example'});check(r.status===400,'Wrong redirect denied');
 r=await post('/oauth/token',args);check(r.status===200,'Code exchange');let t=await r.json();check(t.access_token&&t.refresh_token&&t.expires_in===3600,'Token pair');
 r=await post('/oauth/token',args);check(r.status===400,'Code replay denied');
 r=await req('/chatgpt/mcp',{method:'POST',headers:{Authorization:'Bearer '+t.access_token,'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'get_judgment',arguments:{caseNo:'测试案号'}}})});check(r.status===200&&(await r.text()).includes('判决正文示例'),'Authenticated body proxy');
 check(seen.at(-1).key==='wsc_test_valid','Original account forwarded');
 check(!fs.readFileSync(path.join(dir,'state.json'),'utf8').includes('wsc_test_valid'),'Original key encrypted at rest');
 await new Promise(r=>g.server.close(r));g=createGateway({dir,upstream});await new Promise(r=>g.server.listen(0,'127.0.0.1',r));base=`http://127.0.0.1:${g.server.address().port}`;
 r=await req('/chatgpt/mcp',{method:'POST',headers:{Authorization:'Bearer '+t.access_token,'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:3,method:'tools/list'})});check(r.status===200,'Token survives restart');
 r=await post('/oauth/token',{grant_type:'refresh_token',client_id:c.client_id,refresh_token:t.refresh_token,resource});check(r.status===200,'Refresh token');const fresh=await r.json();
 r=await post('/oauth/token',{grant_type:'refresh_token',client_id:c.client_id,refresh_token:t.refresh_token,resource});check(r.status===400,'Refresh replay denied');
 r=await req('/chatgpt/mcp',{method:'POST',headers:{Authorization:'Bearer '+fresh.access_token}});check(r.status===401,'Reused refresh token revokes grant');
 const again=await consent(c);r=await post('/oauth/token',{...args,code:again.code,code_verifier:again.verifier});const toRevoke=await r.json();
 r=await post('/oauth/revoke',{client_id:c.client_id,token:toRevoke.refresh_token});check(r.status===200,'Revocation');
 r=await req('/chatgpt/mcp',{method:'POST',headers:{Authorization:'Bearer '+toRevoke.access_token}});check(r.status===401,'Revoked access denied');
 const confidential=await register('client_secret_post'),ca=await consent(confidential);
 r=await post('/oauth/token',{grant_type:'authorization_code',client_id:confidential.client_id,client_secret:confidential.client_secret,code:ca.code,code_verifier:ca.verifier,redirect_uri:confidential.redirect_uris[0],resource});check(r.status===200,'Confidential DCR exchange');
 await assert.rejects(()=>getPublicMetadata('https://127.0.0.1/metadata.json'));count++;
 r=await req('/oauth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({redirect_uris:['javascript:alert(1)']})});check(r.status===400,'Unsafe redirect denied');
 console.log(JSON.stringify({passed:count,scope:'Local OAuth protocol, PKCE, CSRF, audience/client/redirect binding, encrypted persistence, refresh, revocation, SSRF protection and upstream key forwarding'}));
}finally{await new Promise(r=>g.server.close(r));await new Promise(r=>fake.close(r));fs.rmSync(dir,{recursive:true,force:true});}
