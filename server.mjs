import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import websocket from '@fastify/websocket';
import rateLimit from '@fastify/rate-limit';
import staticPlugin from '@fastify/static';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash, timingSafeEqual, argon2 } from 'node:crypto';
import { promisify } from 'node:util';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, createReadStream, statSync, statfsSync, existsSync, unlinkSync, openSync, closeSync } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';

const root=path.dirname(fileURLToPath(import.meta.url));
const data=path.resolve(process.env.JUSTEGO_DATA || path.join(root,'data'));
const blobs=path.join(data,'blobs');
mkdirSync(blobs,{recursive:true,mode:0o700});
const port=Number(process.env.PORT||8787), host=process.env.HOST||'127.0.0.1';
const tls=process.env.TLS_CERT && process.env.TLS_KEY;
if (host !== '127.0.0.1' && host !== '::1' && !tls && process.env.ALLOW_INSECURE_LAN !=='yes') throw Error('Non-loopback access requires TLS. See README.');
const preview=process.env.RENDER_PREVIEW==='yes';
if(preview&&(!process.env.REGISTRATION_TOKEN||process.env.REGISTRATION_TOKEN.length<24))throw Error('Render preview requires a strong registration token');
const maxDefault=preview?100*1024**2:20*1024**3, quotaDefault=preview?300*1024**2:50*1024**3, chunkLimit=8*1024**2;
const db=new DatabaseSync(path.join(data,'chat.sqlite'));
db.exec(`PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE NOT NULL, display TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, disabled INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('direct','group')), name TEXT NOT NULL, owner TEXT NOT NULL REFERENCES users(id), created INTEGER NOT NULL, direct_key TEXT UNIQUE, supervised INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS members(cid TEXT REFERENCES conversations(id) ON DELETE CASCADE, uid TEXT REFERENCES users(id), read_at INTEGER NOT NULL DEFAULT 0, delivered_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(cid,uid));
CREATE TABLE IF NOT EXISTS uploads(id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(id), cid TEXT NOT NULL REFERENCES conversations(id), name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, offset INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', sha TEXT, fingerprint TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, cid TEXT NOT NULL REFERENCES conversations(id), uid TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL, file_id TEXT UNIQUE REFERENCES uploads(id), reply_id TEXT REFERENCES messages(id), client_id TEXT NOT NULL, created INTEGER NOT NULL, edited INTEGER, deleted INTEGER NOT NULL DEFAULT 0, moderated INTEGER NOT NULL DEFAULT 0, UNIQUE(uid,client_id));
CREATE INDEX IF NOT EXISTS message_cid_time ON messages(cid,created);
CREATE INDEX IF NOT EXISTS upload_uid_status ON uploads(uid,status);
CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY,value INTEGER NOT NULL);
INSERT OR IGNORE INTO settings VALUES('max_file',${maxDefault}),('quota',${quotaDefault}),('signup_open',1),('uploads_open',1),('messages_open',1);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, uid TEXT, event TEXT NOT NULL, detail TEXT NOT NULL, created INTEGER NOT NULL);`);
if(!db.prepare('PRAGMA table_info(members)').all().some(x=>x.name==='delivered_at'))db.exec('ALTER TABLE members ADD COLUMN delivered_at INTEGER NOT NULL DEFAULT 0');
if(!db.prepare('PRAGMA table_info(users)').all().some(x=>x.name==='disabled'))db.exec('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0');
if(!db.prepare('PRAGMA table_info(conversations)').all().some(x=>x.name==='supervised'))db.exec('ALTER TABLE conversations ADD COLUMN supervised INTEGER NOT NULL DEFAULT 0');
if(!db.prepare('PRAGMA table_info(messages)').all().some(x=>x.name==='moderated'))db.exec('ALTER TABLE messages ADD COLUMN moderated INTEGER NOT NULL DEFAULT 0');
const q=(sql,...a)=>db.prepare(sql).get(...a), all=(sql,...a)=>db.prepare(sql).all(...a), run=(sql,...a)=>db.prepare(sql).run(...a);
const now=()=>Date.now(), id=()=>randomBytes(16).toString('hex'), sha=x=>createHash('sha256').update(x).digest('hex');
const argon=promisify(argon2);
let kdfActive=0;
const pw=async(password,salt)=>{if(kdfActive>=2)fail(429,'Too many authentication requests. Retry shortly.');kdfActive++;try{return await argon('argon2id',{message:Buffer.from(password),nonce:Buffer.from(salt,'hex'),parallelism:1,tagLength:32,memory:65536,passes:3});}finally{kdfActive--;}};
const fail=(status,msg)=>{const e=Error(msg);e.statusCode=status;throw e};
const audit=(uid,event,detail='')=>run('INSERT INTO audit(uid,event,detail,created) VALUES(?,?,?,?)',uid,event,String(detail).slice(0,500),now());
const setting=key=>q('SELECT value FROM settings WHERE name=?',key).value;
const getUser=token=> token ? q('SELECT users.id,username,display,admin FROM sessions JOIN users ON uid=users.id WHERE token=? AND expires>? AND users.disabled=0',sha(token),now()) : null;
const access=(uid,cid)=>{if(!q('SELECT 1 FROM members WHERE cid=? AND uid=?',cid,uid))fail(404,'Suhbat topilmadi');};
const validateString=(x,max=100)=>typeof x==='string'&&x.length<=max;
const isId=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const fname=x=>{ if(!validateString(x,255)||!x.trim())fail(400,'Fayl nomi noto‘g‘ri');return x.replace(/[\\/\u0000-\u001f\u007f]/g,'_').trim(); };
const socketMap=new Map(), locks=new Set();
const emit=(uid,msg)=>{for(const ws of socketMap.get(uid)||[]) if(ws.readyState===1)ws.send(JSON.stringify(msg));};
const broadcast=(cid,msg)=>{for(const row of all('SELECT uid FROM members WHERE cid=?',cid))emit(row.uid,msg);};
const presence=uid=>{for(const row of all('SELECT DISTINCT b.uid FROM members a JOIN members b ON a.cid=b.cid WHERE a.uid=?',uid))emit(row.uid,{type:'presence',uid,online:!!socketMap.get(uid)?.size});};
const fpath=key=>path.join(blobs,key);
const app=Fastify({logger:false,bodyLimit:1024*1024, ...(tls?{https:{cert:readFileSync(process.env.TLS_CERT),key:readFileSync(process.env.TLS_KEY)}}:{})});
await app.register(cookie);
await app.register(websocket,{options:{maxPayload:4096}});
await app.register(rateLimit,{global:true,max:1000,timeWindow:'1 minute'});
await app.register(staticPlugin,{root:path.join(root,'dist'),index:'index.html',wildcard:false});
app.addHook('onRequest',async(req,rep)=>{
  rep.header('X-Content-Type-Options','nosniff').header('Referrer-Policy','no-referrer').header('X-Frame-Options','DENY').header('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' ws: wss:; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  if(tls)rep.header('Strict-Transport-Security','max-age=31536000');
  if(req.url.startsWith('/api/')||req.url==='/ws')rep.header('Cache-Control','no-store');
  if(!['GET','HEAD','OPTIONS'].includes(req.method) || req.url==='/ws'){
    const origin=req.headers.origin;
    const expected=(tls?'https':'http')+'://'+req.headers.host;
    if(origin && origin!==expected && origin!==(process.env.PUBLIC_ORIGIN||process.env.RENDER_EXTERNAL_URL))fail(403,'Origin rad etildi');
    if(req.headers['sec-fetch-site']==='cross-site')fail(403,'Cross-site rad etildi');
  }
});
app.setErrorHandler((e,req,rep)=>{if((e.statusCode>=400 && e.statusCode<500)||e.statusCode===507)rep.code(e.statusCode).send({error:e.message});else{console.error(e);rep.code(500).send({error:'Server xatosi'});}});
const auth=async req=>{req.user=getUser(req.cookies.je_session);if(!req.user)fail(401,'Kirish kerak');};
const admin=async req=>{await auth(req);if(!req.user.admin)fail(403,'Ruxsat yo‘q');};
function session(req,rep,uid){
  const token=randomBytes(32).toString('hex');
  run('DELETE FROM sessions WHERE expires<?',now());
  run('INSERT INTO sessions VALUES(?,?,?)',sha(token),uid,now()+7*86400000);
  rep.setCookie('je_session',token,{path:'/',httpOnly:true,secure:!!tls||process.env.SECURE_COOKIE==='yes',sameSite:'strict',maxAge:7*86400});
}
const credentials=b=>{const u=typeof b?.username==='string'?b.username.trim():null, p=b?.password;
 if(typeof u!=='string'||!/^[a-zA-Z0-9_.-]{3,32}$/.test(u)||typeof p!=='string'||p.length<8||p.length>128)fail(400,'Login 3–32 belgi, parol 8–128 belgi bo‘lsin');return [u,p];};
const authRate={config:{rateLimit:{max:10,timeWindow:'1 minute'}}};
app.post('/api/register',authRate,async(req,rep)=>{
  const [u,p]=credentials(req.body);
  const display=(typeof req.body.display==='string'?req.body.display:u).trim();
  const adminRequest=preview && typeof req.body.invite==='string' && req.body.invite===process.env.REGISTRATION_TOKEN;
  if(!setting('signup_open')&&!adminRequest&&q('SELECT COUNT(*) n FROM users').n>0)fail(403,'Registration is temporarily closed.');
  if(!preview && process.env.REGISTRATION_TOKEN && q('SELECT COUNT(*) n FROM users').n>0 && req.body.invite!==process.env.REGISTRATION_TOKEN)fail(403,'Taklif kodi talab qilinadi');
  if(preview && !adminRequest && q('SELECT COUNT(*) n FROM users').n>=50)fail(429,'Preview account limit reached.');
  if(!validateString(display,60)||!display)fail(400,'Ism noto‘g‘ri');
  if(q('SELECT 1 FROM users WHERE username=?',u))fail(409,'Login band');
  const salt=randomBytes(16).toString('hex'), hash=(await pw(p,salt)).toString('hex');
  const uid=id();
  const totalUsers=q('SELECT COUNT(*) n FROM users').n;
  if(preview&&!adminRequest&&totalUsers>=50)fail(429,'Preview account limit reached.');
  const isAdmin=preview?(adminRequest&&!q('SELECT 1 FROM users WHERE admin=1')?1:0):(totalUsers===0?1:0);
  try{run('INSERT INTO users(id,username,display,salt,hash,admin,created) VALUES(?,?,?,?,?,?,?)',uid,u,display,salt,hash,isAdmin,now());}catch(e){if(e.code?.startsWith('ERR_SQLITE'))fail(409,'Login band');throw e}
  session(req,rep,uid);audit(uid,'register');
  return q('SELECT id,username,display,admin FROM users WHERE id=?',uid);
});
app.post('/api/login',authRate,async(req,rep)=>{
  const [u,p]=credentials(req.body);const usr=q('SELECT * FROM users WHERE username=?',u);
  const hash=await pw(p,usr?.salt||'00000000000000000000000000000000');
  if(!usr||usr.disabled||!timingSafeEqual(hash,Buffer.from(usr.hash,'hex')))fail(401,'Login yoki parol xato');
  session(req,rep,usr.id);audit(usr.id,'login');return {id:usr.id,username:usr.username,display:usr.display,admin:usr.admin};
});
app.post('/api/logout',{preHandler:auth},async(req,rep)=>{run('DELETE FROM sessions WHERE token=?',sha(req.cookies.je_session));for(const s of socketMap.get(req.user.id)||[])s.close(1000,'logout');rep.clearCookie('je_session',{path:'/'});return {ok:true}});
app.get('/api/me',{preHandler:auth},async req=>({...req.user,maxFile:setting('max_file'),quota:setting('quota')}));
app.get('/api/users',{preHandler:auth},async req=>all('SELECT id,display,username FROM users WHERE id!=? AND disabled=0 AND (username LIKE ? OR display LIKE ?) ORDER BY display LIMIT 50',req.user.id,'%'+String(req.query.q||'').slice(0,80)+'%','%'+String(req.query.q||'').slice(0,80)+'%').map(u=>({...u,online:!!socketMap.get(u.id)?.size})));
function conversations(uid){
  return all('SELECT c.*,m.read_at FROM conversations c JOIN members m ON c.id=m.cid WHERE m.uid=? ORDER BY c.created DESC',uid).map(c=>{
    const members=all('SELECT u.id,u.display,u.username,m.read_at,m.delivered_at FROM members m JOIN users u ON m.uid=u.id WHERE m.cid=?',c.id).map(u=>({...u,online:!!socketMap.get(u.id)?.size}));
    const last=q('SELECT body,created,deleted,file_id FROM messages WHERE cid=? ORDER BY created DESC,rowid DESC LIMIT 1',c.id);
    const unread=q('SELECT COUNT(*) n FROM messages WHERE cid=? AND created>? AND uid!=? AND deleted=0',c.id,c.read_at,uid).n;
    return {id:c.id,kind:c.kind,supervised:!!c.supervised,name:c.kind==='direct'?(members.find(u=>u.id!==uid)?.display||c.name):c.name,members,last,unread,created:c.created};
  }).sort((a,b)=>(b.last?.created||b.created)-(a.last?.created||a.created));
}
app.get('/api/chats',{preHandler:auth},async req=>conversations(req.user.id));
app.post('/api/chats/:cid/delivered',{preHandler:auth},async req=>{
 const cid=req.params.cid,uid=req.user.id;access(uid,cid);
 const at=q('SELECT COALESCE(MAX(created),0) t FROM messages WHERE cid=?',cid).t;
 const r=run('UPDATE members SET delivered_at=? WHERE cid=? AND uid=? AND delivered_at<?',at,cid,uid,at);
 if(r.changes)broadcast(cid,{type:'delivered',cid,uid,at});
 return {ok:true};
});
app.post('/api/chats',{preHandler:auth},async req=>{
  const uid=req.user.id,b=req.body||{}, isGroup=b.kind==='group';
  const others=[...new Set(Array.isArray(b.members)?b.members:[])].filter(x=>x!==uid);
  if(others.length<1||others.length>30||(!isGroup&&others.length!==1)||others.some(x=>!isId(x)||!q('SELECT 1 FROM users WHERE id=?',x)))fail(400,'Ishtirokchilar noto‘g‘ri');
  const name=isGroup?String(b.name||'').trim():'';
  if(isGroup&&(!name||name.length>80))fail(400,'Guruh nomi kerak');
  const dk=isGroup?null:[uid,others[0]].sort().join(':');
  const existing=dk&&q('SELECT id FROM conversations WHERE direct_key=?',dk);
  if(existing)return {id:existing.id};
  const cid=id();const supervised=!!(isGroup&&b.supervised===true);
  db.exec('BEGIN');try{run('INSERT INTO conversations(id,kind,name,owner,created,direct_key,supervised) VALUES(?,?,?,?,?,?,?)',cid,isGroup?'group':'direct',name,uid,now(),dk,supervised?1:0);for(const u of [uid,...others])run('INSERT INTO members(cid,uid) VALUES(?,?)',cid,u);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
  broadcast(cid,{type:'chat',cid});return {id:cid};
});
function msg(mid){return q(`SELECT m.*,u.display,u.admin author_admin, f.name filename,f.size filesize,f.mime mime,f.sha sha,
  r.body reply_body,ru.display reply_display FROM messages m JOIN users u ON m.uid=u.id LEFT JOIN uploads f ON m.file_id=f.id LEFT JOIN messages r ON m.reply_id=r.id LEFT JOIN users ru ON r.uid=ru.id WHERE m.id=?`,mid);}
const msgSelect=`SELECT m.*,u.display,u.admin author_admin,f.name filename,f.size filesize,f.mime mime,f.sha sha,r.body reply_body,ru.display reply_display FROM messages m JOIN users u ON m.uid=u.id LEFT JOIN uploads f ON m.file_id=f.id LEFT JOIN messages r ON m.reply_id=r.id LEFT JOIN users ru ON r.uid=ru.id`;
app.get('/api/chats/:cid/messages',{preHandler:auth},async req=>{
  access(req.user.id,req.params.cid);
  const before=Number(req.query.before||0)||Number.MAX_SAFE_INTEGER, search=String(req.query.q||'').slice(0,100);
  return all(msgSelect+' WHERE m.cid=? AND m.created<? AND (?=\'\' OR m.body LIKE ? OR f.name LIKE ?) ORDER BY m.created DESC,m.rowid DESC LIMIT 100',req.params.cid,before,search,'%'+search+'%','%'+search+'%').reverse();
});
app.post('/api/chats/:cid/read',{preHandler:auth},async req=>{access(req.user.id,req.params.cid);const at=q('SELECT COALESCE(MAX(created),0) t FROM messages WHERE cid=?',req.params.cid).t;run('UPDATE members SET read_at=MAX(read_at,?),delivered_at=MAX(delivered_at,?) WHERE cid=? AND uid=?',at,at,req.params.cid,req.user.id);broadcast(req.params.cid,{type:'read',cid:req.params.cid,uid:req.user.id,at});return {ok:true};});
function createMessage(uid,cid,b){
  access(uid,cid);
  if(!setting('messages_open')&&!q('SELECT admin FROM users WHERE id=?',uid)?.admin)fail(403,'Messaging is temporarily paused.');
  if(!isId(b.clientId)||!validateString(b.body||'',8000))fail(400,'Xabar noto‘g‘ri');
  const prior=q('SELECT id,cid FROM messages WHERE uid=? AND client_id=?',uid,b.clientId);if(prior){if(prior.cid!==cid)fail(409,'Xabar ID takrorlangan');return msg(prior.id);}
  const text=(b.body||'').trim(), fid=b.fileId||null, reply=b.replyId||null;
  if(!text&&!fid)fail(400,'Xabar bo‘sh');
  if(reply&&!q('SELECT 1 FROM messages WHERE id=? AND cid=? AND deleted=0',reply,cid))fail(400,'Javob xabari topilmadi');
  if(fid&&!q("SELECT 1 FROM uploads WHERE id=? AND cid=? AND uid=? AND status='ready'",fid,cid,uid))fail(404,'Fayl tayyor emas');
  if(fid&&q('SELECT id FROM messages WHERE file_id=?',fid))fail(409,'Fayl allaqachon yuborilgan');
  const mid=id();run('INSERT INTO messages(id,cid,uid,body,file_id,reply_id,client_id,created) VALUES(?,?,?,?,?,?,?,?)',mid,cid,uid,text,fid,reply,b.clientId,now());
  const m=msg(mid);broadcast(cid,{type:'message',cid,message:m});return m;
}
app.post('/api/chats/:cid/messages',{preHandler:auth},async req=>createMessage(req.user.id,req.params.cid,req.body||{}));
app.patch('/api/messages/:mid',{preHandler:auth},async req=>{
 const m=q('SELECT * FROM messages WHERE id=? AND uid=? AND deleted=0',req.params.mid,req.user.id);if(!m)fail(404,'Xabar topilmadi');
 const body=req.body?.body;if(!validateString(body,8000)||(!body.trim()&&!m.file_id))fail(400,'Xabar noto‘g‘ri');
 run('UPDATE messages SET body=?,edited=? WHERE id=?',body.trim(),now(),m.id);const updated=msg(m.id);broadcast(m.cid,{type:'message',cid:m.cid,message:updated});return updated;
});
app.delete('/api/messages/:mid',{preHandler:auth},async req=>{
 const m=q('SELECT * FROM messages WHERE id=? AND deleted=0',req.params.mid);
 if(!m)fail(404,'Message not found');
 access(req.user.id,m.cid);
 const isModerating=m.uid!==req.user.id;
 if(isModerating&&(!req.user.admin||!q("SELECT 1 FROM conversations WHERE id=? AND kind='group' AND supervised=1",m.cid)))fail(403,'Only your own messages or supervised class messages can be removed');
 run("UPDATE messages SET deleted=1,body='',moderated=? WHERE id=?",isModerating?1:0,m.id);
 if(m.file_id){run("UPDATE uploads SET status='deleted' WHERE id=?",m.file_id);try{unlinkSync(fpath(m.file_id))}catch{}}
 if(isModerating)audit(req.user.id,'class_message_removed',m.id);
 broadcast(m.cid,{type:'message',cid:m.cid,message:msg(m.id)});return {ok:true};
});
const free=()=>{const s=statfsSync(blobs);return s.bavail*s.bsize;};
const used=uid=>q("SELECT COALESCE(SUM(size),0) n FROM uploads WHERE uid=? AND status IN ('pending','ready')",uid).n;
function ownedUpload(uid,uploadId){const r=q('SELECT * FROM uploads WHERE id=? AND uid=?',uploadId,uid);if(!r||!['pending','ready'].includes(r.status))fail(404,'Uzatma topilmadi');access(uid,r.cid);return r;}
app.get('/api/uploads',{preHandler:auth},async req=>all("SELECT id,cid,name,size,offset,status,fingerprint,sha,created FROM uploads WHERE uid=? AND (status='pending' OR (status='ready' AND NOT EXISTS(SELECT 1 FROM messages WHERE file_id=uploads.id))) ORDER BY created DESC",req.user.id));
app.post('/api/uploads',{preHandler:auth},async req=>{
 const b=req.body||{}, uid=req.user.id;access(uid,b.cid);
 if(!setting('uploads_open')&&!req.user.admin)fail(403,'New uploads are temporarily paused.');
 if(!Number.isSafeInteger(b.size)||b.size<0||b.size>setting('max_file'))fail(413,'Fayl hajmi limitdan katta');
 const name=fname(b.name);if(!/^[a-f0-9]{64}$/.test(b.fingerprint||''))fail(400,'Fayl identifikatori noto‘g‘ri');
 const prior=q("SELECT * FROM uploads WHERE uid=? AND cid=? AND fingerprint=? AND name=? AND size=? AND status='pending' ORDER BY created DESC LIMIT 1",uid,b.cid,b.fingerprint,name,b.size);if(prior)return prior;
 if(used(uid)+b.size>setting('quota'))fail(413,'Foydalanuvchi kvotasi tugagan');
 const reserved=q("SELECT COALESCE(SUM(size-offset),0) n FROM uploads WHERE status='pending'").n;
 if(preview&&b.size+q("SELECT COALESCE(SUM(size),0)n FROM uploads WHERE status IN ('pending','ready')").n>1024**3)fail(507,'Preview disk kvotasi tugadi');
 if(b.size+reserved+64*1024**2>free())fail(507,'Diskdagi bo‘sh joy yetmaydi');
 const key=id();closeSync(openSync(fpath(key),'wx',0o600));
 run('INSERT INTO uploads(id,uid,cid,name,mime,size,fingerprint,created) VALUES(?,?,?,?,?,?,?,?)',key,uid,b.cid,name,String(b.mime||'application/octet-stream').slice(0,120),b.size,b.fingerprint,now());
 audit(uid,'upload_created',key+' '+b.size);return ownedUpload(uid,key);
});
// Stream a bounded chunk directly to disk. Offset is committed only after fsync.
app.addContentTypeParser('application/octet-stream',(req,payload,done)=>done(null,payload));
app.get('/api/uploads/:id',{preHandler:auth},async req=>ownedUpload(req.user.id,req.params.id));
app.patch('/api/uploads/:id',{preHandler:auth,bodyLimit:chunkLimit},async(req,rep)=>{
 const key=req.params.id, uid=req.user.id;const r=ownedUpload(uid,key);
 if(r.status!=='pending')fail(409,'Uzatma yopilgan');
 const offset=Number(req.headers['upload-offset']), len=Number(req.headers['content-length']);
 if(!Number.isSafeInteger(offset)||offset!==r.offset){rep.header('Upload-Offset',r.offset);fail(409,'Offset mos emas');}
 if(!Number.isSafeInteger(len)||len<1||len>chunkLimit||offset+len>r.size)fail(400,'Qism hajmi noto‘g‘ri');
 if(locks.has(key))fail(409,'Uzatma band');locks.add(key);
 let file, received=0;
 try{
  file=await open(fpath(key),'r+');await file.truncate(offset);
  for await(const chunk of req.body){received+=chunk.length;if(received>len)fail(400,'Qism uzunligi xato');let written=0;while(written<chunk.length){const w=await file.write(chunk,written,chunk.length-written,offset+received-chunk.length+written);written+=w.bytesWritten;}}
  if(received!==len)fail(400,'Qism to‘liq kelmadi');
  await file.sync();run('UPDATE uploads SET offset=? WHERE id=?',offset+len,key);
  return {offset:offset+len,size:r.size};
 }catch(e){if(file){await file.truncate(offset).catch(()=>{});await file.sync().catch(()=>{});}throw e;}
 finally{if(file)await file.close().catch(()=>{});locks.delete(key);}
});
app.post('/api/uploads/:id/finish',{preHandler:auth},async req=>{
 const key=req.params.id,uid=req.user.id,r=ownedUpload(uid,key);if(r.status==='ready')return r;
 if(r.offset!==r.size||locks.has(key))fail(409,'Fayl hali to‘liq kelmagan');
 const expected=req.body?.sha;if(!/^[a-f0-9]{64}$/.test(expected||''))fail(400,'SHA-256 kerak');
 locks.add(key);try{
 const h=createHash('sha256');for await(const chunk of createReadStream(fpath(key)))h.update(chunk);const digest=h.digest('hex');
 if(digest!==expected){run("UPDATE uploads SET status='corrupt' WHERE id=?",key);unlinkSync(fpath(key));audit(uid,'hash_mismatch',key);fail(422,'SHA-256 mos kelmadi, qayta yuboring');}
 run("UPDATE uploads SET status='ready',sha=? WHERE id=?",digest,key);audit(uid,'upload_ready',key);return ownedUpload(uid,key);
 }finally{locks.delete(key);}
});
app.delete('/api/uploads/:id',{preHandler:auth},async req=>{
 const r=ownedUpload(req.user.id,req.params.id);if(locks.has(r.id)||q('SELECT 1 FROM messages WHERE file_id=?',r.id))fail(409,'Fayl band yoki yuborilgan');
 run("UPDATE uploads SET status='cancelled' WHERE id=?",r.id);try{unlinkSync(fpath(r.id))}catch{};return {ok:true};
});
app.get('/api/files/:id',{preHandler:auth},async(req,rep)=>{
 const r=q("SELECT u.* FROM uploads u JOIN messages m ON m.file_id=u.id WHERE u.id=? AND u.status='ready' AND m.deleted=0",req.params.id);
 if(!r)fail(404,'Fayl topilmadi');access(req.user.id,r.cid);
 if(!existsSync(fpath(r.id)))fail(404,'Fayl mavjud emas');
 rep.header('Accept-Ranges','bytes').header('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(r.name)).header('X-File-SHA256',r.sha).type('application/octet-stream');
 let start=0,end=r.size-1;const range=req.headers.range;
 if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m||(!m[1]&&!m[2])||!r.size){rep.header('Content-Range','bytes */'+r.size);fail(416,'Range noto‘g‘ri');}
 if(!m[1]){const suffix=Number(m[2]);start=Math.max(0,r.size-suffix);}else{start=Number(m[1]);if(m[2])end=Math.min(Number(m[2]),end);}
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>end||start>=r.size){rep.header('Content-Range','bytes */'+r.size);fail(416,'Range noto‘g‘ri');}
 rep.code(206).header('Content-Range',`bytes ${start}-${end}/${r.size}`);}
 rep.header('Content-Length',Math.max(0,end-start+1));
 return r.size?rep.send(createReadStream(fpath(r.id),{start,end})):rep.send(Buffer.alloc(0));
});
app.post('/api/admin/claim',{preHandler:auth,...authRate},async req=>{
 const expected=process.env.REGISTRATION_TOKEN;
 const supplied=req.body?.code;
 if(!preview||!expected||typeof supplied!=='string'||supplied.length>256||Buffer.byteLength(supplied)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(supplied),Buffer.from(expected)))fail(403,'Administrator code is invalid');
 if(q('SELECT 1 FROM users WHERE admin=1'))fail(409,'An administrator already exists');
 run('UPDATE users SET admin=1 WHERE id=?',req.user.id);
 audit(req.user.id,'admin_claim');return {ok:true};
});
function revokeUser(uid,reason){run('DELETE FROM sessions WHERE uid=?',uid);for(const s of socketMap.get(uid)||[])s.close(1008,reason);}
app.get('/api/admin',{preHandler:admin},async()=>({
 users:all('SELECT id,username,display,admin,disabled,created FROM users ORDER BY created').map(u=>({...u,used:used(u.id),online:!!socketMap.get(u.id)?.size})),
 settings:{maxFile:setting('max_file'),quota:setting('quota'),signupOpen:!!setting('signup_open'),uploadsOpen:!!setting('uploads_open'),messagesOpen:!!setting('messages_open')},
 limits:{maxFile:preview?100*1024**2:1024**4,quota:preview?300*1024**2:1024**4,preview},
 disk:{free:free(),used:q("SELECT COALESCE(SUM(offset),0)n FROM uploads WHERE status IN ('pending','ready')").n},
 classes:all("SELECT c.id,c.name,c.created,(SELECT COUNT(*) FROM members WHERE cid=c.id) members FROM conversations c WHERE c.kind='group' AND c.supervised=1 ORDER BY c.created DESC"),
 counts:{chats:q('SELECT COUNT(*) n FROM conversations').n,messages:q('SELECT COUNT(*) n FROM messages WHERE deleted=0').n,files:q("SELECT COUNT(*) n FROM uploads WHERE status='ready'").n,online:socketMap.size},
 active:all("SELECT id,uid,size,offset,status,created FROM uploads WHERE status='pending' ORDER BY created DESC LIMIT 100"),
 audit:all('SELECT event,detail,created FROM audit ORDER BY id DESC LIMIT 80')
}));
app.post('/api/admin/classes/:id/join',{preHandler:admin},async req=>{
 const room=q("SELECT id FROM conversations WHERE id=? AND kind='group' AND supervised=1",req.params.id);
 if(!room)fail(404,'Supervised class not found');
 const result=run('INSERT OR IGNORE INTO members(cid,uid) VALUES(?,?)',room.id,req.user.id);
 if(result.changes){audit(req.user.id,'teacher_joined_class',room.id);broadcast(room.id,{type:'chat',cid:room.id});}
 return {id:room.id};
});
app.post('/api/me/password',{preHandler:auth,...authRate},async(req,rep)=>{
 const {currentPassword,newPassword}=req.body||{};
 if(typeof currentPassword!=='string'||currentPassword.length>128||typeof newPassword!=='string'||newPassword.length<8||newPassword.length>128)fail(400,'Password must be 8-128 characters');
 const user=q('SELECT hash,salt FROM users WHERE id=?',req.user.id);
 const hash=await pw(currentPassword,user.salt);
 if(!timingSafeEqual(hash,Buffer.from(user.hash,'hex')))fail(401,'Current password is incorrect');
 const salt=randomBytes(16).toString('hex'),next=(await pw(newPassword,salt)).toString('hex');
 run('UPDATE users SET salt=?,hash=? WHERE id=?',salt,next,req.user.id);
 revokeUser(req.user.id,'password_changed');rep.clearCookie('je_session',{path:'/'});audit(req.user.id,'password_changed');return {ok:true};
});
app.patch('/api/admin/users/:id',{preHandler:admin},async req=>{
 const target=q('SELECT id,admin,disabled FROM users WHERE id=?',req.params.id);
 if(!target)fail(404,'Account not found');
 if(target.admin||target.id===req.user.id)fail(403,'Administrator cannot be blocked');
 if(typeof req.body?.disabled!=='boolean')fail(400,'Invalid status');
 run('UPDATE users SET disabled=? WHERE id=?',req.body.disabled?1:0,target.id);
 if(req.body.disabled)revokeUser(target.id,'disabled');
 audit(req.user.id,req.body.disabled?'user_disabled':'user_enabled',target.id);return {ok:true};
});
app.patch('/api/admin/users/:id/role',{preHandler:admin},async req=>{
 const target=q('SELECT id,admin,disabled FROM users WHERE id=?',req.params.id);
 if(!target)fail(404,'Account not found');
 if(target.id===req.user.id)fail(403,'You cannot change your own admin role');
 if(typeof req.body?.admin!=='boolean'||(target.disabled&&req.body.admin))fail(400,'Invalid role');
 if(target.admin&&!req.body.admin&&q('SELECT COUNT(*) n FROM users WHERE admin=1 AND disabled=0').n<=1)fail(409,'Last administrator must be retained');
 run('UPDATE users SET admin=? WHERE id=?',req.body.admin?1:0,target.id);
 revokeUser(target.id,'role_changed');audit(req.user.id,req.body.admin?'admin_granted':'admin_revoked',target.id);return {ok:true};
});
app.post('/api/admin/users/:id/revoke-sessions',{preHandler:admin},async req=>{
 const target=q('SELECT id,admin FROM users WHERE id=?',req.params.id);
 if(!target)fail(404,'Account not found');
 if(target.id===req.user.id||target.admin)fail(403,'Administrator sessions protected');
 revokeUser(target.id,'admin_revoked_session');audit(req.user.id,'sessions_revoked',target.id);return {ok:true};
});
app.patch('/api/admin/users/:id/display',{preHandler:admin},async req=>{
 const target=q('SELECT id,admin FROM users WHERE id=?',req.params.id);const name=req.body?.display;
 if(!target)fail(404,'Account not found');
 if(target.admin&&target.id!==req.user.id)fail(403,'Administrator name protected');
 if(!validateString(name,60)||!name.trim())fail(400,'Invalid name');
 run('UPDATE users SET display=? WHERE id=?',name.trim(),target.id);audit(req.user.id,'display_updated',target.id);return {ok:true};
});
app.post('/api/admin/uploads/:id/cancel',{preHandler:admin},async req=>{
 const u=q("SELECT id,uid,cid FROM uploads WHERE id=? AND status='pending'",req.params.id);
 if(!u)fail(404,'Pending transfer not found');
 if(locks.has(u.id))fail(409,'Transfer is writing a chunk; retry later');
 run("UPDATE uploads SET status='cancelled' WHERE id=? AND status='pending'",u.id);
 try{unlinkSync(fpath(u.id))}catch{};
 audit(req.user.id,'transfer_cancelled',u.id);emit(u.uid,{type:'transfer_cancelled',id:u.id});return {ok:true};
});
app.patch('/api/admin/settings',{preHandler:admin},async req=>{
 const b=req.body||{};
 const maxFile=b.maxFile??setting('max_file'),quota=b.quota??setting('quota');
 if(!Number.isSafeInteger(maxFile)||!Number.isSafeInteger(quota)||maxFile<1024**2||quota<maxFile||quota>1024**4||(preview&&(maxFile>100*1024**2||quota>300*1024**2)))fail(400,'Limit is outside allowed platform capacity');
 const switches=[['signupOpen','signup_open'],['uploadsOpen','uploads_open'],['messagesOpen','messages_open']];
 for(const [key] of switches)if(b[key]!==undefined&&typeof b[key]!=='boolean')fail(400,'Invalid switch');
 db.exec('BEGIN');try{
 run("UPDATE settings SET value=? WHERE name='max_file'",maxFile);run("UPDATE settings SET value=? WHERE name='quota'",quota);
 for(const [key,name] of switches)if(b[key]!==undefined)run('UPDATE settings SET value=? WHERE name=?',b[key]?1:0,name);
 db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e}
 audit(req.user.id,'settings_updated');return {ok:true};
});
app.post('/api/admin/cleanup',{preHandler:admin},async req=>{
 const rows=all("SELECT id FROM uploads WHERE status IN ('cancelled','corrupt','deleted') OR (status='pending' AND created<?)",now()-7*86400000);let count=0;
 for(const r of rows){if(locks.has(r.id))continue;try{unlinkSync(fpath(r.id))}catch{};run("UPDATE uploads SET status='cancelled' WHERE id=? AND status='pending'",r.id);count++;}
 audit(req.user.id,'cleanup',count);return {count};
});
app.get('/ws',{websocket:true,preHandler:auth},(socket,req)=>{
 const uid=req.user.id;let arr=socketMap.get(uid);if(!arr){arr=new Set();socketMap.set(uid,arr)}arr.add(socket);presence(uid);
 socket.on('message',raw=>{try{const b=JSON.parse(raw);if(b.type==='typing'&&isId(b.cid)&&q('SELECT 1 FROM members WHERE cid=? AND uid=?',b.cid,uid))broadcast(b.cid,{type:'typing',cid:b.cid,uid,display:req.user.display});
 if(b.type==='ping')socket.send(JSON.stringify({type:'pong'}));}catch{}});
 const timer=setInterval(()=>{if(!getUser(req.cookies.je_session)){socket.close(1008,'expired');return;}socket.ping();},30000);
 socket.on('close',()=>{clearInterval(timer);arr.delete(socket);if(!arr.size)socketMap.delete(uid);presence(uid);});
});
app.get('/api/health',async()=>({ok:true}));
app.get('/api/info',async()=>({preview,maxFile:setting('max_file'),quota:setting('quota'),signupOpen:!!setting('signup_open'),uploadsOpen:!!setting('uploads_open'),messagesOpen:!!setting('messages_open')}));
await app.listen({host,port});console.log('JUST EGO ready: '+(tls?'https':'http')+'://'+host+':'+port);
if(process.env.OPEN_BROWSER==='yes'&&process.platform==='win32'&&host==='127.0.0.1'&&!tls){
 const proc=spawn('cmd.exe',['/d','/c','start','','http://127.0.0.1:'+port+'/'],{detached:true,stdio:'ignore',windowsHide:true});
 proc.on('error',()=>{});proc.unref();
}
