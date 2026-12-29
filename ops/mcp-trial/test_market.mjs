import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const script=readFileSync(new URL('../../assets/mcp-market.js',import.meta.url),'utf8');
const db=new Map();
function run(search='',referrer=''){
 const select={add(o){this.options.push(o.value);},options:[],addEventListener(ev,f){this.change=f;}};
 const method={},memo={};
 const document={referrer,getElementById(n){return {'mcp-market':select,'mcp-market-method':method,'mcp-market-memo':memo}[n];}};
 vm.runInNewContext(script,{URLSearchParams,URL,document,location:{search},sessionStorage:{getItem:k=>db.get(k),setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)},Option:class {constructor(name,value){this.value=value;}}});
 return {select,method,memo};
}
test('recognized origins survive navigation, can be cleared, and never persist links or secrets',()=>{
 const options=run().select.options;
 const backend=readFileSync(new URL('store.mjs',import.meta.url),'utf8');
 assert.deepEqual(options,JSON.parse(backend.match(/const channels = new Set\((.*?)\);/)[1]));
 for (const key of options) {
  assert.equal(run('?utm_source='+key+'&secret=hidden').select.value,key);
  assert.ok(!JSON.stringify([...db]).includes('hidden'));
  assert.equal(run().select.value,key);
 }
 assert.equal(run('?utm_source=minimax-code').select.value,'minimax_code');
 assert.equal(run('?utm_source=bad').select.value,'');
 assert.equal(run('','https://workbuddy.cn.other.example/').select.value,'');
 let a=run('','https://www.workbuddy.cn/share/');
 assert.equal(a.method.value,'referrer');
 assert.match(a.memo.textContent,/MCP-workbuddy/);
 a.select.change();assert.equal(a.method.value,'manual');
 assert.equal(run('?wsc_qa=1&utm_source=trae').select.value,'');
});
