// Use only after stopping JUST EGO; a complete database + blob snapshot.
import { cpSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=dirname(fileURLToPath(import.meta.url)), source=resolve(process.env.JUSTEGO_DATA||join(root,'data'));
if(process.argv[2]!=='--server-stopped')throw Error('Stop the server first; then node backup.mjs --server-stopped');
const stamp=new Date().toISOString().replace(/[:.]/g,'-');
const target=resolve(root,'backups',stamp);
if(!existsSync(source)||!readdirSync(source).includes('chat.sqlite'))throw Error('No database found');
mkdirSync(target,{recursive:true,mode:0o700});
cpSync(source,target,{recursive:true,errorOnExist:true,force:false,preserveTimestamps:true});
console.log('Backup: '+target+'; keep private and protect with encrypted storage.');
