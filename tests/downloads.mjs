import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createDownloader, downloadCommand, isPublicIp, parseSafeUrl, enqueue, DownloadError } from '../src/downloads.js';
import { Store } from '../src/store.js'; import { makeHandler } from '../src/bot.js';
let pass=0,fail=0; const t=(n,c)=>{c?pass++:(fail++,console.log('FAIL',n));};
const throws=async(fn,part)=>{ try{ await fn(); return false; }catch(e){ return !part||String(e.message).includes(part); } };
const PDF=Buffer.from('%PDF-1.4\n%test\n'); const JPG=Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3,4]);
const res=(body,headers={},status=200)=>({status,headers:{'content-type':'application/pdf',...headers},body:[body]});
const transport=async url=>{
  const s=url.href;
  if(s.includes('/redir-private')) return res(Buffer.alloc(0),{location:'https://private.test/x.pdf'},302);
  if(s.includes('/redir')) return res(Buffer.alloc(0),{location:'https://files.test/ok.pdf'},302);
  if(s.includes('/ok.pdf')) return res(PDF);
  if(s.includes('/page')) return res(Buffer.from('<html>x</html>'),{'content-type':'text/html'});
  if(s.includes('/fake.pdf')) return res(Buffer.from('<html>not pdf</html>'));
  if(s.includes('/big.pdf')) return res(PDF,{'content-length':'99999999'});
  if(s.includes('/stream.pdf')) return {status:200,headers:{'content-type':'application/pdf'},body:[PDF,Buffer.alloc(5000)]};
  if(s.includes('/forbidden.pdf')) return res(Buffer.alloc(0),{},403);
  if(s.includes('t.me/channame/5')) return res(Buffer.from(`<a class="tgme_widget_message_photo_wrap" style="background-image:url('https://cdn4.telesco.pe/file/x.jpg')"></a>`),{'content-type':'text/html'});
  if(s.includes('t.me/channame/6')) return res(Buffer.from('<div>text only</div>'),{'content-type':'text/html'});
  if(s.includes('t.me/channame/7')) return res(Buffer.from(`<a class="tgme_widget_message_photo_wrap" style="background-image:url('https://evil.test/x.jpg')"></a>`),{'content-type':'text/html'});
  if(s.includes('telesco.pe')) return res(JPG,{'content-type':'image/jpeg'});
  return res(Buffer.alloc(0),{},404);
};
const lookupFn=async h=>[{address:h==='private.test'?'10.0.0.5':'93.184.216.34',family:4}];
const d=createDownloader({transport,lookupFn,maxBytes:2048,tmpDir:fs.mkdtempSync(path.join(os.tmpdir(),'dl-'))});

t('public v4', isPublicIp('93.184.216.34')); t('private v4', !isPublicIp('192.168.1.1'));
t('loopback', !isPublicIp('127.0.0.1')); t('cgnat', !isPublicIp('100.64.1.1'));
t('public v6', isPublicIp('2606:2800:220:1::1')); t('ula v6', !isPublicIp('fd00::1')); t('mapped private', !isPublicIp('::ffff:10.0.0.1'));
t('http refused', await throws(()=>parseSafeUrl('http://files.test/a.pdf'),'HTTPS'));
t('localhost refused', await throws(()=>parseSafeUrl('https://localhost/a.pdf')));
t('credentials refused', await throws(()=>parseSafeUrl('https://u:p@files.test/a.pdf')));
t('odd port refused', await throws(()=>parseSafeUrl('https://files.test:8443/a.pdf')));
t('youtube refused', await throws(()=>parseSafeUrl('https://www.youtube.com/watch?v=x'),'محمي'));
t('spotify refused', await throws(()=>parseSafeUrl('https://open.spotify.com/track/x')));
t('dns private refused', await throws(()=>d.downloadFile('https://private.test/ok.pdf'),'خاص'));
t('redirect to private refused', await throws(()=>d.downloadFile('https://files.test/redir-private'),'خاص'));
let f=await d.downloadFile('https://files.test/redir'); t('redirect ok pdf', f.ext==='pdf'&&f.bytes===PDF.length); fs.rmSync(f.path);
t('html refused', await throws(()=>d.downloadFile('https://files.test/page'),'صفحة'));
t('apk refused', await throws(()=>d.downloadFile('https://files.test/game.apk'),'APK'));
t('exe refused', await throws(()=>d.downloadFile('https://files.test/x.exe')));
t('magic mismatch', await throws(()=>d.downloadFile('https://files.test/fake.pdf'),'ما مطابق'));
t('content-length cap', await throws(()=>d.downloadFile('https://files.test/big.pdf')));
t('streamed cap', await throws(()=>d.downloadFile('https://files.test/stream.pdf')));
t('403 honest', await throws(()=>d.downloadFile('https://files.test/forbidden.pdf'),'تسجيل دخول'));
t('404 honest', await throws(()=>d.downloadFile('https://files.test/no.pdf'),'404'));

f=await d.downloadTelegram('https://t.me/channame/5');
t('telegram photo stub', f.ext==='jpg'&&f.filename==='telegram-channame-5.jpg'); fs.rmSync(f.path);
t('telegram text only', await throws(()=>d.downloadTelegram('https://t.me/channame/6'),'ما فيه'));
t('telegram evil media host', await throws(()=>d.downloadTelegram('https://t.me/channame/7'),'غير مسموح'));
t('telegram joinchat refused', await throws(()=>d.downloadTelegram('https://t.me/joinchat/123')));
t('telegram channel only refused', await throws(()=>d.downloadTelegram('https://t.me/channame')));

// command: sends then cleans temp
let sent=null;
const out=await downloadCommand('ملف','https://files.test/ok.pdf',{downloader:d,sendFile:async x=>{sent={...x,existed:fs.existsSync(x.path)};}});
t('command sent', out.includes('تم')&&sent.existed&&sent.mimetype==='application/pdf');
t('temp cleaned', !fs.existsSync(sent.path));
t('usage', (await downloadCommand('ملف','',{downloader:d,sendFile:async()=>{}})).includes('.ملف'));

// queue: 1 active + 2 waiting, fourth refused
let release; const gate=new Promise(r=>release=r);
const jobs=[enqueue(()=>gate),enqueue(async()=>1),enqueue(async()=>2)];
t('queue full', await throws(()=>enqueue(async()=>3),'شغالة'));
release(); await Promise.all(jobs); t('queue drained', true);

// silent in non-activated group
const store=new Store(fs.mkdtempSync(path.join(os.tmpdir(),'dlstore-')));
const h=makeHandler({store,ai:async()=>'x',downloader:d}); let files=0;
const r=await h({chat:'9@g.us',sender:'249111111111@s.whatsapp.net',isGroup:true,text:'.ملف https://files.test/ok.pdf',
  send:async()=>{},sendFile:async()=>files++,now:Date.now()});
t('silent non-activated', r===null&&files===0);

console.log(`downloads ${pass}/${pass+fail}`); if(fail) process.exit(1);
