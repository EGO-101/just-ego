import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
const base='http://127.0.0.1:18788';
const sampleSecret='TEST-only-not-a-production-secret-123456';
test('public-preview registration permits normal users yet protects admin', {timeout:60000}, async()=>{
 const parent=path.resolve(tmpdir());
 const data=mkdtempSync(path.join(parent,'justego-preview-test-'));
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'18788',HOST:'127.0.0.1',JUSTEGO_DATA:data,RENDER_PREVIEW:'yes',REGISTRATION_TOKEN:sampleSecret},stdio:['ignore','pipe','inherit']});
 try{
   for(let i=0;i<80;i++){try{if((await fetch(base+'/api/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,100));}
   async function reg(username,invite){const body={username,password:'demo-only-password',display:username};if(invite)body.invite=invite;const r=await fetch(base+'/api/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(r.status,200);return {user:await r.json(),cookie:r.headers.get('set-cookie').split(';')[0]};}
   const a=await reg('ordinary');assert.equal(a.user.admin,0);
   assert.equal((await fetch(base+'/api/admin',{headers:{Cookie:a.cookie}})).status,403);
   const b=await reg('owner',sampleSecret);assert.equal(b.user.admin,1);
   assert.equal((await fetch(base+'/api/admin',{headers:{Cookie:b.cookie}})).status,200);
   const c=await reg('another',sampleSecret);assert.equal(c.user.admin,0);
   const d=await reg('friend');assert.equal(d.user.admin,0);
   const info=await (await fetch(base+'/api/info')).json();assert.equal(info.maxFile,100*1024**2);
   console.log('PASS ordinary first signup, friend signup without invite, designated admin only, admin denial and preview limit.');
 }finally{if(child.exitCode===null){const done=once(child,'exit');child.kill();await done;}
 if(path.dirname(path.resolve(data))===parent&&path.basename(data).startsWith('justego-preview-test-'))rmSync(data,{recursive:true,force:true});}
});

