import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {TrialStore,monthLater,emailIdentity} from './store.mjs';
import {createServer} from './server.mjs';
import {issueTrial} from './issuer.mjs';
import {mergeKeyChanges} from './atomic-keys.mjs';
const profile={name:'测试用户',company:'测试企业有限公司',phone:'13800000001',email:'one@example.com',consent:true};
function setup(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wsc-trial-test-'));let now=Date.parse('2026-11-23T04:00:00Z');const store=new TrialStore({file:dir+'/trial.db',secret:crypto.randomBytes(32).toString('hex'),now:()=>now,requireWorker:false});t.after(()=>{store.close();fs.rmSync(dir,{recursive:true,force:true});});return {store,dir,advance:ms=>now+=ms};}
function requestAndMail(store,p=profile){const r=store.request(p,'1.2.3.4'),j=store.poll('test');assert.equal(j.kind,'mail');store.complete({...j,ok:true});return {token:r.token,code:j.payload.code};}
test('calendar month, UTC+8 and leap-year end boundaries',()=>{assert.equal(monthLater(Date.parse('2026-11-23T04:00Z')),'2026-12-23');assert.equal(monthLater(Date.parse('2027-01-31T04:00Z')),'2027-02-28');assert.equal(monthLater(Date.parse('2028-01-31T04:00Z')),'2028-02-29');assert.equal(monthLater(Date.parse('2026-11-30T17:00Z')),'2027-01-01');});
test('gmail aliases deduplicate and invalid emails reject',()=>{assert.equal(emailIdentity('A.b+two@googlemail.com').identity,'ab@gmail.com');assert.throws(()=>emailIdentity('bad\r\n@example.com'));});
test('required profile and consent are enforced, no jobs on rejection',t=>{const {store}=setup(t);for(const x of [{name:''},{company:''},{phone:'1'},{consent:false}])assert.throws(()=>store.request({...profile,...x},'ip'));assert.equal(store.poll('test'),null);});
test('OTP, provisioning, CRM outbox and recovery preserve the same key and expiry',t=>{const {store,advance}=setup(t);const {token,code}=requestAndMail(store);assert.throws(()=>store.verify(token,'000000'));assert.equal(store.verify(token,code).state,'pending');assert.equal(store.status(token).key,undefined);const j=store.poll('test');assert.equal(j.kind,'grant');assert.throws(()=>store.complete({...j,ok:true,key:'wrong',expires:j.payload.expires}));store.complete({...j,ok:true,key:j.payload.key,expires:j.payload.expires});const active=store.status(token);assert.equal(active.plan,'free');assert.equal(active.expires,'2026-12-23');assert.equal(active.limit,1000);assert.equal(active.body_limit,100);assert.equal(store.verify(token,code).key,active.key);const lead=store.crmNext();assert.equal(lead.profile.company,profile.company);assert.equal(lead.phone_verified,false);assert.ok(!JSON.stringify(lead).includes(active.key));store.crmAck(lead.id);assert.equal(store.crmNext(),null);advance(86400000);const recovery=requestAndMail(store);assert.equal(store.verify(recovery.token,recovery.code).key,active.key);assert.equal(store.poll('test'),null);assert.equal(store.status(recovery.token).expires,active.expires);});
test('same phone cannot claim under another email and old accounts cannot renew trials',t=>{const {store,advance}=setup(t);const a=requestAndMail(store);store.verify(a.token,a.code);const j=store.poll('test');store.complete({...j,ok:true,key:j.payload.key,expires:j.payload.expires});const b=requestAndMail(store,{...profile,email:'two@example.com'});assert.throws(()=>store.verify(b.token,b.code),/手机号已领取/);advance(32*86400000);const c=requestAndMail(store);assert.equal(store.verify(c.token,c.code).state,'expired');assert.equal(store.poll('test'),null);});
test('OTP expires, rate limits survive store operations and attempts are bounded',t=>{const {store,advance}=setup(t);const a=requestAndMail(store);assert.throws(()=>store.request(profile,'ip'),e=>e.status===429);for(let i=0;i<6;i++)assert.throws(()=>store.verify(a.token,'000000'));assert.throws(()=>store.verify(a.token,a.code),/失效/);advance(61000);const b=requestAndMail(store);advance(600001);assert.throws(()=>store.verify(b.token,b.code),/失效/);});
test('worker replays grants idempotently and does not alter paid keys',t=>{const {dir}=setup(t),file=dir+'/keys.json';const paid={wsc_pro_paid:{plan:'pro',expires:'2027-01-01',note:'paid'}};fs.writeFileSync(file,JSON.stringify(paid));const p={id:crypto.randomUUID(),key:'wsc_free_'+crypto.randomBytes(16).toString('hex'),expires:'2026-12-23',profile};assert.deepEqual(issueTrial(dir,p),issueTrial(dir,p));assert.deepEqual(JSON.parse(fs.readFileSync(file)).wsc_pro_paid,paid.wsc_pro_paid);const same={...p,key:'wsc_free_'+crypto.randomBytes(16).toString('hex')};assert.throws(()=>issueTrial(dir,same));assert.throws(()=>issueTrial(dir,{...p,key:'wsc_pro_bad'}));});
test('key merges preserve concurrent unrelated grants and reject conflicting edits',t=>{const {dir}=setup(t),file=dir+'/keys.json',base={a:{plan:'pro'}};fs.writeFileSync(file,JSON.stringify({...base,b:{plan:'free'}}));const merged=mergeKeyChanges(file,base,{...base,c:{plan:'free'}});assert.deepEqual(Object.keys(merged),['a','b','c']);assert.throws(()=>mergeKeyChanges(file,{a:{plan:'free'}},{a:{plan:'enterprise'}}));});
test('lease authentication and persisted private material',t=>{const {store}=setup(t);store.request(profile,'ip');const j=store.poll('test');assert.throws(()=>store.complete({...j,lease:'wrong',ok:true}));const raw=JSON.stringify(store.db.prepare('SELECT * FROM challenges').all())+JSON.stringify(store.db.prepare('SELECT * FROM jobs').all());assert.ok(!raw.includes(profile.email));assert.ok(!raw.includes(j.payload.code));});
test('different recipients get independent keys and their own month from receipt',t=>{const {store,advance}=setup(t);const a=requestAndMail(store);store.verify(a.token,a.code);const j=store.poll('test');store.complete({...j,ok:true,key:j.payload.key,expires:j.payload.expires});advance(3*86400000);const b=requestAndMail(store,{...profile,phone:'13800000002',email:'second@example.com'});store.verify(b.token,b.code);const k=store.poll('test');store.complete({...k,ok:true,key:k.payload.key,expires:k.payload.expires});assert.notEqual(j.payload.key,store.status(b.token).key);assert.equal(store.status(b.token).expires,'2026-12-26');assert.equal(j.payload.expires,'2026-12-23');});
test('verified grant and recovery session survive reopening the durable store',t=>{const {store,dir}=setup(t);const {token,code}=requestAndMail(store);store.verify(token,code);const j=store.poll('test');store.complete({...j,ok:true,key:j.payload.key,expires:j.payload.expires});const reopened=new TrialStore({file:dir+'/trial.db',secret:store.key.toString('hex'),now:store.now,requireWorker:false});try{assert.equal(reopened.status(token).key,j.payload.key);assert.equal(reopened.crmNext().id,j.payload.id);assert.equal(reopened.poll('test'),null);}finally{reopened.close();}});
test('HTTP origin/auth/size boundaries and private session cookie',async t=>{const {store}=setup(t);const server=createServer({store,workerToken:'test-worker-secret',crmToken:'test-crm-secret',origin:'http://test.local',secureCookie:false});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const url='http://127.0.0.1:'+server.address().port+'/api/mcp-trial/';const post=(endpoint,body={},headers={})=>fetch(url+endpoint,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});assert.equal((await post('request',profile)).status,403);assert.equal((await post('internal/poll')).status,401);assert.equal((await post('internal/crm/poll',{}, {Authorization:'Bearer test-worker-secret'})).status,401);const r=await post('request',profile,{Origin:'http://test.local'});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/SameSite=Strict/);assert.ok(!(await r.text()).includes('token'));const noSession=await fetch(url+'status');assert.equal(noSession.status,401);});

test('channel is linked to the original verified trial, never overwritten on recovery',t=>{
 const {store,advance}=setup(t);
 const a=requestAndMail(store,{...profile,market:'workbuddy',market_via:'tag'});
 const pending=store.verify(a.token,a.code);
 assert.match(pending.trial_ref,/^WS-[0-9A-F]{12}$/);
 const j=store.poll('test');
 store.complete({...j,ok:true,key:j.payload.key,expires:j.payload.expires});
 advance(90000);
 const b=requestAndMail(store,{...profile,market:'wps',market_via:'manual'});
 assert.equal(store.verify(b.token,b.code).trial_ref,pending.trial_ref);
 const lead=store.crmNext();
 assert.equal(lead.trial_ref,pending.trial_ref);
 assert.equal(lead.market,'workbuddy');
 assert.equal(lead.market_via,'tag');
 assert.equal(lead.source,'mcp-selfserve');
 assert.ok(!JSON.stringify(lead).includes(j.payload.key));
});
test('unknown or arbitrary market inputs never enter the ledger',t=>{
 const {store}=setup(t);
 const a=requestAndMail(store,{...profile,market:'not-a-market.example?email=private',market_via:'evil'});
 store.verify(a.token,a.code);
 const j=store.poll('test');
 assert.equal(j.payload.profile.market,'unknown');
 assert.equal(j.payload.profile.market_via,'unknown');
});
