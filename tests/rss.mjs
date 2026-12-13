await import('@whiskeysockets/baileys');
const {makeHandler}=await import('../src/bot.js');
const {Store}=await import('../src/store.js');
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const s=new Store(fs.mkdtempSync(path.join(os.tmpdir(),'rss-'))); s.state.activated['1@g.us']=true;
const h=makeHandler({store:s,ai:async()=>'x'});
for(let i=0;i<200;i++) await h({chat:'1@g.us',sender:'249111111111@s.whatsapp.net',isGroup:true,text:'.القائمة ألعاب',send:async()=>{},now:Date.now()+i*20000});
console.log('RSS MB',Math.round(process.memoryUsage().rss/1048576),'heap MB',Math.round(process.memoryUsage().heapUsed/1048576));
