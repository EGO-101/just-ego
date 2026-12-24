import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import {once} from 'node:events';import {randomBytes} from 'node:crypto';
const base='http://127.0.0.1:18789',secret='academy-test-only-code-1234567890',uid=()=>randomBytes(16).toString('hex');
test('academy roles, supervised classes, private chat boundary, own password and maintenance', {timeout:120000},async()=>{
 const parent=path.resolve(tmpdir()),data=mkdtempSync(path.join(parent,'je-academy-test-'));const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'18789',HOST:'127.0.0.1',JUSTEGO_DATA:data,RENDER_PREVIEW:'yes',REGISTRATION_TOKEN:secret},stdio:['ignore','pipe','inherit']});
 try{for(let i=0;i<100;i++){try{if((await fetch(base+'/api/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,100));}
 async function req(path,method='GET',body,cookie){const r=await fetch(base+'/api'+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,b:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};}
 const reg=(username,invite)=>req('/register','POST',{username,display:username,password:'demo-password-123',...(invite?{invite}:{})});
 const a=await reg('student1'),b=await reg('student2'),t=await reg('teacher1'),c=await reg('teacher2');assert.equal(a.b.admin,0);assert.equal(t.b.admin,0);
 assert.equal((await req('/admin/claim','POST',{code:'wrong'},t.cookie)).status,403);
 assert.equal((await req('/admin/claim','POST',{code:secret},t.cookie)).status,200);
 assert.equal((await req('/admin/claim','POST',{code:secret},c.cookie)).status,409);
 const p=await req('/chats','POST',{kind:'direct',members:[b.b.id]},a.cookie);
 const g=await req('/chats','POST',{kind:'group',name:'Supervised class',members:[b.b.id],supervised:true},a.cookie);
 assert.equal(p.status,200);assert.equal(g.status,200);
 const m=await req('/chats/'+g.b.id+'/messages','POST',{clientId:uid(),body:'[[sticker:0-1]]'},a.cookie);
 const priv=await req('/chats/'+p.b.id+'/messages','POST',{clientId:uid(),body:'private'},a.cookie);
 assert.equal((await req('/chats/'+p.b.id+'/messages','GET',undefined,t.cookie)).status,404);
 assert.equal((await req('/admin/classes/'+p.b.id+'/join','POST',{},t.cookie)).status,404);
 assert.equal((await req('/chats/'+g.b.id+'/messages','GET',undefined,t.cookie)).status,404);
 const admin=await req('/admin','GET',undefined,t.cookie);assert.equal(admin.status,200);assert.equal(admin.b.classes.length,1);assert.ok(!('hash' in admin.b.users[0]));assert.ok(!('salt' in admin.b.users[0]));
 assert.equal((await req('/admin/classes/'+g.b.id+'/join','POST',{},t.cookie)).status,200);
 const teacherMsg=await req('/chats/'+g.b.id+'/messages','POST',{clientId:uid(),body:'Teacher announcement'},t.cookie);assert.equal(teacherMsg.b.uid,t.b.id);assert.equal(teacherMsg.b.author_admin,1);
 assert.equal((await req('/messages/'+m.b.id,'DELETE',undefined,b.cookie)).status,403);
 assert.equal((await req('/messages/'+m.b.id,'DELETE',undefined,t.cookie)).status,200);
 assert.equal((await req('/messages/'+priv.b.id,'DELETE',undefined,t.cookie)).status,404);
 const lookup=await req('/chats/'+g.b.id+'/messages','GET',undefined,b.cookie);assert.equal(lookup.b.find(x=>x.id===m.b.id).moderated,1);
 assert.equal((await req('/admin/users/'+c.b.id+'/role','PATCH',{admin:true},t.cookie)).status,200);
 assert.equal((await req('/me','GET',undefined,c.cookie)).status,401);
 const c2=await req('/login','POST',{username:'teacher2',password:'demo-password-123'});assert.equal(c2.b.admin,1);
 assert.equal((await req('/admin/users/'+t.b.id+'/role','PATCH',{admin:false},t.cookie)).status,403);
 assert.equal((await req('/admin/users/'+c.b.id+'/role','PATCH',{admin:false},t.cookie)).status,200);
 assert.equal((await req('/admin/settings','PATCH',{signupOpen:false,messagesOpen:false,uploadsOpen:false},t.cookie)).status,200);
 assert.equal((await req('/chats/'+g.b.id+'/messages','POST',{clientId:uid(),body:'paused'},a.cookie)).status,403);
 assert.equal((await req('/chats/'+g.b.id+'/messages','POST',{clientId:uid(),body:'teacher during maintenance'},t.cookie)).status,200);
 assert.equal((await reg('blocked_signup')).status,403);
 assert.equal((await req('/admin/settings','PATCH',{signupOpen:true,messagesOpen:true,uploadsOpen:true},t.cookie)).status,200);
 assert.equal((await req('/me/password','POST',{currentPassword:'demo-password-123',newPassword:'changed-demo-password'},a.cookie)).status,200);
 assert.equal((await req('/me','GET',undefined,a.cookie)).status,401);
 console.log('PASS classroom join and attributable teacher messages; private chat inaccessible; moderation, roles, maintenance, password self-change.');
 }finally{if(child.exitCode===null){const done=once(child,'exit');child.kill();await done;}if(path.dirname(path.resolve(data))===parent&&path.basename(data).startsWith('je-academy-test-'))rmSync(data,{recursive:true,force:true});}
});

