import fs from 'node:fs';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
const base='https://mcp.wenshucha.com',resource=base+'/chatgpt/mcp',ua='Wenshucha-QA-OAuth-20261201';
let key=process.env.OAUTH_TEST_KEY;
if(process.env.WSC_CUSTOMER_NOTE){
 const note=process.env.WSC_CUSTOMER_NOTE;
 const code=`const fs=require('fs');const entries=Object.entries(JSON.parse(fs.readFileSync('/Users/jack/wsc-mcp/keys.json','utf8')));const matches=entries.filter(([k,v])=>(v.note||'').includes(${JSON.stringify(note)})&&!v.revoked);if(matches.length!==1)throw Error('Customer match is not unique');process.stdout.write(JSON.stringify({key:matches[0][0],plan:matches[0][1].plan,expires:matches[0][1].expires}));`;
 const quote=s=>"'"+s.replace(/'/g,"'\\''")+"'";
 const account=JSON.parse(execFileSync('/usr/bin/ssh',['-4','-B','en0','-o','BatchMode=yes','-o','ConnectTimeout=8','jack@jackdemac-mini.local','/Users/jack/node22/bin/node -e '+quote(code)],{encoding:'utf8'}));
 key=account.key;console.log(JSON.stringify({customer:note,plan:account.plan,expires:account.expires}));
}
if(!key)throw Error('OAUTH_TEST_KEY or WSC_CUSTOMER_NOTE required');
const call=(url,options={})=>fetch(url.startsWith('https://')?url:base+url,{redirect:'manual',signal:AbortSignal.timeout(65000),...options,headers:{'User-Agent':ua,...options.headers}});
const post=(url,data,headers={})=>call(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(data)});
const assert=(ok,label)=>{if(!ok)throw Error(label);};
let r=await call(resource,{method:'POST'});assert(r.status===401&&r.headers.get('www-authenticate')?.includes('resource_metadata'),'Discovery challenge');
const prm=await(await call('/.well-known/oauth-protected-resource/chatgpt/mcp')).json();assert(prm.resource===resource,'Resource metadata');
const metadata=await(await call('/.well-known/oauth-authorization-server')).json();
let c=await(await call(metadata.registration_endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client_name:ua,redirect_uris:['https://qa.wenshucha.com/oauth/callback'],token_endpoint_auth_method:'none'})})).json();assert(c.client_id,'DCR');
const verifier=crypto.randomBytes(32).toString('base64url'),challenge=crypto.createHash('sha256').update(verifier).digest('base64url');
const q={client_id:c.client_id,redirect_uri:c.redirect_uris[0],response_type:'code',code_challenge:challenge,code_challenge_method:'S256',resource,scope:'judgments:read',state:crypto.randomBytes(12).toString('hex')};
r=await call(metadata.authorization_endpoint+'?'+new URLSearchParams(q));assert(r.status===200,'Authorization page');
const cookie=r.headers.get('set-cookie')?.split(';')[0],html=await r.text(),request=html.match(/name="request_id" value="([^"]+)"/)?.[1];assert(request&&cookie,'Authorization form');
r=await post('/oauth/authorize',{request_id:request,api_key:key,decision:'allow'},{Origin:base,Cookie:cookie});assert(r.status===303,'Consent key validation');
const callback=new URL(r.headers.get('location'));assert(callback.searchParams.get('state')===q.state&&callback.searchParams.get('iss')===base,'OAuth callback');
r=await post(metadata.token_endpoint,{client_id:c.client_id,grant_type:'authorization_code',code:callback.searchParams.get('code'),code_verifier:verifier,redirect_uri:q.redirect_uri,resource});assert(r.status===200,'Token exchange');const t=await r.json();
const rpc=async(method,params={})=>{
 const r=await call(resource,{method:'POST',headers:{Authorization:'Bearer '+t.access_token,'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}),j=await r.json();assert(r.status===200&&!j.error&&!j.result?.isError,method+' failed');return j.result;
};
try{
 for(const [name,url,headers]of [
  ['OAuth',resource,{Authorization:'Bearer '+t.access_token}],
  ['API Key',base+'/mcp',{'x-api-key':key}],
  ['Bearer',base+'/mcp',{Authorization:'Bearer '+key}],
 ]){
  const sdk=new Client({name:ua+'-'+name,version:'1'}),transport=new StreamableHTTPClientTransport(new URL(url),{requestInit:{headers:{...headers,'User-Agent':ua}}});
  try{await sdk.connect(transport);const listed=await sdk.listTools();assert(listed.tools.length===4,name+' SDK tools');await sdk.ping();}finally{await sdk.close();}
 }
 console.log(JSON.stringify({phase:'official_sdk_passed',modes:['OAuth','x-api-key','Bearer'],tools:4}));
 const initialized=await rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:ua,version:'1'}});assert(initialized.serverInfo,'initialize');
 const tools=await rpc('tools/list');assert(tools.tools?.length===4&&tools.tools.every(x=>x.annotations?.readOnlyHint),'tools/list read-only annotations');
 const search=JSON.parse((await rpc('tools/call',{name:'search_judgments',arguments:{q:'买卖合同纠纷',pageSize:2}})).content[0].text);
 assert(search.total>0&&search.results?.length,'Real search results');
 const chosen=search.results.find(x=>x.has_body);assert(chosen,'Result has body');
 const body=JSON.parse((await rpc('tools/call',{name:'get_judgment',arguments:{caseNo:chosen.caseNo,include_body:true}})).content[0].text);
 const lengths=(body.matches||[]).map((m,i)=>({field:`matches[${i}].body`,chars:typeof m.body==='string'?m.body.length:0}));
 assert(body.found&&lengths.some(x=>x.chars>=100),'Real judgment body');
 console.log(JSON.stringify({phase:'real_tools_passed',total:search.total,caseNo:chosen.caseNo,bodyFields:lengths}));
 r=await post(metadata.token_endpoint,{client_id:c.client_id,grant_type:'refresh_token',refresh_token:t.refresh_token,resource});assert(r.status===200,'Refresh');const refreshed=await r.json();
 r=await call(resource,{method:'POST',headers:{Authorization:'Bearer '+refreshed.access_token,'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:3,method:'tools/list'})});assert(r.status===200,'Refreshed access token');
 await post('/oauth/revoke',{client_id:c.client_id,token:refreshed.refresh_token});
 r=await call(resource,{method:'POST',headers:{Authorization:'Bearer '+refreshed.access_token}});assert(r.status===401,'Revocation');
 assert(metadata.client_id_metadata_document_supported===false,'DCR selected instead of unreachable CIMD');
 console.log(JSON.stringify({ok:true,transport:'public HTTPS OAuth',tests:['401 discovery','resource metadata','DCR','S256 PKCE','consent','issuer/state callback','token exchange','initialize','four read-only tools','real search','real judgment body','refresh','revocation'],total:search.total,caseNo:chosen.caseNo,bodyFields:lengths,quota:body._quota,clientUI:'Not yet verified inside customer ChatGPT account'}));
}finally{
 await post('/oauth/revoke',{client_id:c.client_id,token:t.access_token}).catch(()=>{});
}
