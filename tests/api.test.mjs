import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
const id=()=>randomBytes(16).toString('hex');
const digest=b=>createHash('sha256').update(b).digest('hex');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const base='http://127.0.0.1:18787';
const data=mkdtempSync(path.join(process.env.TEST_DATA_PARENT||os.tmpdir(),'justego-api-'));let child;
async function start(){
 child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'18787',HOST:'127.0.0.1',JUSTEGO_DATA:data},stdio:['ignore','pipe','inherit']});child.stdout.on('data',x=>process.stdout.write(x));
 for(let k=0;k<80;k++){try{if((await fetch(base+'/api/health')).ok)return}catch{}await sleep(100)}throw Error('server did not start');
}
async function stop(){if(child&&child.exitCode===null){const done=once(child,'exit');child.kill();await done;}}
class Client{cookie='';async req(url,method='GET',b,headers={}){const r=await fetch(base+'/api'+url,{method,headers:{...headers,...(this.cookie?{Cookie:this.cookie}:{}),...(b!==undefined&&!Buffer.isBuffer(b)?{'Content-Type':'application/json'}:{})},...(b===undefined?{}:{body:Buffer.isBuffer(b)?b:JSON.stringify(b)})});if(r.headers.get('set-cookie'))this.cookie=r.headers.get('set-cookie').split(';')[0];if(url.startsWith('/files/')&&r.ok)return {r,bytes:Buffer.from(await r.arrayBuffer())};return {r,b:await r.json()}}async ok(...args){const {r,b}=await this.req(...args);assert.ok(r.ok,JSON.stringify(b));return b}}
test('real server, accounts, groups, chunk resume across restart, access controls, range, SHA-256', {timeout:600000},async()=>{
 try{await start();const a=new Client(),b=new Client(),c=new Client();
 const au=await a.ok('/register','POST',{username:'alpha',password:'example-test-123',display:'Alpha'});const bu=await b.ok('/register','POST',{username:'beta',password:'example-test-123',display:'Beta'});const cu=await c.ok('/register','POST',{username:'gamma',password:'example-test-123',display:'Gamma'});
 assert.equal(au.admin,1);assert.equal(bu.admin,0);assert.equal((await b.req('/admin')).r.status,403);
 const {id:cid}=await a.ok('/chats','POST',{kind:'direct',members:[bu.id]});
 assert.equal((await c.req('/chats/'+cid+'/messages')).r.status,404);
 const clientId=id();let msg=await a.ok('/chats/'+cid+'/messages','POST',{body:'hello',clientId});assert.equal((await a.ok('/chats/'+cid+'/messages','POST',{body:'hello',clientId})).id,msg.id);
 assert.equal((await b.ok('/chats/'+cid+'/messages'))[0].body,'hello');
 assert.equal((await c.req('/messages/'+msg.id,'PATCH',{body:'bad'})).r.status,404);
 await a.ok('/messages/'+msg.id,'PATCH',{body:'hello updated'});await b.ok('/chats/'+cid+'/messages','POST',{body:'reply',clientId:id(),replyId:msg.id});assert.equal((await b.ok('/chats/'+cid+'/messages')).length,2);
 const group=await a.ok('/chats','POST',{kind:'group',name:'Group test',members:[bu.id,cu.id]});await c.ok('/chats/'+group.id+'/messages','POST',{clientId:id(),body:'group works'});assert.equal((await b.ok('/chats/'+group.id+'/messages')).length,1);
 const size=(Number(process.env.TEST_MIB)||100)*1024**2, block=Buffer.alloc(8*1024**2,0x5a);
 const up=await a.ok('/uploads','POST',{cid,name:'../sample.iso',size,mime:'application/octet-stream',fingerprint:digest('sample')});assert.equal(up.name,'.._sample.iso');
 assert.equal((await b.req('/uploads/'+up.id)).r.status,404);
 const patch=(key,offset,buf)=>a.ok('/uploads/'+key,'PATCH',buf,{'Content-Type':'application/octet-stream','Upload-Offset':String(offset)});
 const h=createHash('sha256');let offset=0;const t=performance.now();
 for(let i=0;i<2;i++){const p=block.subarray(0,Math.min(block.length,size-offset));let r=await patch(up.id,offset,p);offset=r.offset;h.update(p);if(offset===size)break}
 assert.equal((await a.req('/uploads/'+up.id,'PATCH',Buffer.from('x'),{'Content-Type':'application/octet-stream','Upload-Offset':'0'})).r.status,409);
 await stop();await start();assert.equal((await a.ok('/uploads/'+up.id)).offset,offset);
 while(offset<size){const bytes=block.subarray(0,Math.min(block.length,size-offset));const r=await patch(up.id,offset,bytes);offset=r.offset;h.update(bytes)}
 const sha=h.digest('hex');let ready=await a.ok('/uploads/'+up.id+'/finish','POST',{sha});assert.equal(ready.sha,sha);
 await a.ok('/chats/'+cid+'/messages','POST',{clientId:id(),fileId:up.id,body:''});
 assert.equal((await c.req('/files/'+up.id)).r.status,404);
 const range=await b.req('/files/'+up.id,'GET',undefined,{Range:'bytes=0-1023'});assert.equal(range.r.status,206);assert.equal(range.bytes.length,1024);assert.equal(range.r.headers.get('content-range'),'bytes 0-1023/'+size);assert.equal(range.r.headers.get('x-file-sha256'),sha);
 assert.match(range.r.headers.get('content-disposition'),/^attachment/);
 const streamed=await fetch(base+'/api/files/'+up.id,{headers:{Cookie:b.cookie}});const downloaded=createHash('sha256');let n=0;for await(const chunk of streamed.body){downloaded.update(chunk);n+=chunk.length}assert.equal(n,size);assert.equal(downloaded.digest('hex'),sha);
 console.log('PASS '+(size/1024**2)+' MiB upload/restart/resume, stream-download SHA match; elapsed '+((performance.now()-t)/1000).toFixed(2)+'s');
 const bad=await a.ok('/uploads','POST',{cid,name:'test.exe',size:3,mime:'application/x-msdownload',fingerprint:digest('bad')});await patch(bad.id,0,Buffer.from('abc'));assert.equal((await a.req('/uploads/'+bad.id+'/finish','POST',{sha:digest('xyz')})).r.status,422);
 assert.equal((await a.req('/uploads','POST',{cid,name:'huge',size:21*1024**3,fingerprint:digest('huge')})).r.status,413);
 assert.equal((await a.req('/chats/'+cid+'/messages','POST',{clientId:id(),body:'forged'},{Origin:'https://example.org'})).r.status,403);
 await a.ok('/admin/users/'+cu.id,'PATCH',{disabled:true});assert.equal((await c.req('/me')).r.status,401);assert.equal((await c.req('/login','POST',{username:'gamma',password:'example-test-123'})).r.status,401);
 await a.ok('/admin/users/'+cu.id,'PATCH',{disabled:false});await c.ok('/login','POST',{username:'gamma',password:'example-test-123'});
 await a.ok('/logout','POST',{});assert.equal((await a.req('/me')).r.status,401);
 console.log('PASS membership, private downloads, message dedup, edit/reply, group, admin, bad hash, size limit, CSRF check, logout');
 }finally{await stop();rmSync(data,{recursive:true,force:true})}
});
