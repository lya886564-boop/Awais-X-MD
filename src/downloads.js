// Clean, original safe downloader. Public direct files and public Telegram
// post media only. No accounts, cookies, keys, unofficial APIs, or bypasses.
import dns from 'node:dns/promises';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const MAX_BYTES = 32 * 1024 * 1024;
const TIMEOUT_MS = 45_000;
export class DownloadError extends Error {}

// Streaming / protected services are refused outright, not worked around.
const BLOCKED = ['youtube.com','youtu.be','googlevideo.com','spotify.com','soundcloud.com',
  'netflix.com','disneyplus.com','primevideo.com','hulu.com','hbomax.com','max.com',
  'music.apple.com','deezer.com','tidal.com','twitch.tv','vimeo.com','dailymotion.com'];
const hostIs = (h, d) => h === d || h.endsWith('.' + d);

export function isPublicIp(ip) {
  if (net.isIPv4(ip)) {
    const [a,b,c] = ip.split('.').map(Number);
    if (a===0||a===10||a===127||a>=224) return false;
    if (a===100 && b>=64 && b<=127) return false;
    if (a===169 && b===254) return false;
    if (a===172 && b>=16 && b<=31) return false;
    if (a===192 && (b===168 || b===0 || b===88)) return false;
    if (a===198 && (b===18 || b===19 || (b===51 && c===100))) return false;
    if (a===203 && b===0 && c===113) return false;
    return true;
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    const mapped = s.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicIp(mapped[1]);
    const first = parseInt(s.split(':')[0] || '0', 16);
    if (first < 0x2000 || first > 0x3fff) return false;      // global unicast only
    if (s.startsWith('2001:db8:') || s.startsWith('2001:0:')) return false;
    return true;
  }
  return false;
}

export function parseSafeUrl(raw, { allowedHosts = null } = {}) {
  let u;
  try { u = new URL(String(raw||'').trim()); } catch { throw new DownloadError('الرابط ما صحيح.'); }
  if (u.protocol !== 'https:') throw new DownloadError('بقبل روابط HTTPS العامة بس.');
  if (u.username || u.password) throw new DownloadError('روابط فيها بيانات دخول مرفوضة.');
  if (u.port && u.port !== '443') throw new DownloadError('المنفذ ده مرفوض.');
  const h = u.hostname.toLowerCase();
  if (!h || h==='localhost' || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.') && !net.isIP(h))
    throw new DownloadError('المضيف ده مرفوض.');
  if (net.isIP(h) && !isPublicIp(h)) throw new DownloadError('العناوين الخاصة والداخلية مرفوضة.');
  if (BLOCKED.some(d => hostIs(h,d))) throw new DownloadError('الموقع ده محمي أو بثّي، ما بنزّل منه ولا بتجاوز قيوده.');
  if (allowedHosts && !allowedHosts.some(d => hostIs(h,d))) throw new DownloadError('الرابط طلع لمضيف غير مسموح.');
  u.hash = '';
  return u;
}

const TYPES = {
  pdf:['application/pdf'], jpg:['image/jpeg'], jpeg:['image/jpeg'], png:['image/png'],
  gif:['image/gif'], webp:['image/webp'], mp3:['audio/mpeg'], ogg:['audio/ogg','application/ogg'],
  wav:['audio/wav','audio/x-wav'], m4a:['audio/mp4','audio/x-m4a'], mp4:['video/mp4'],
  webm:['video/webm'], zip:['application/zip','application/x-zip-compressed'],
  docx:['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  xlsx:['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  pptx:['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  epub:['application/epub+zip'], txt:['text/plain'], md:['text/markdown','text/plain'],
  csv:['text/csv','text/plain'], json:['application/json','text/plain'],
};
const starts = (b, arr, off=0) => arr.every((v,i)=>b[off+i]===v);
const ascii = (b, s, off=0) => b.subarray(off, off+s.length).toString('latin1') === s;
export function magicOk(ext, b) {
  switch (ext) {
    case 'pdf': return ascii(b,'%PDF-');
    case 'jpg': case 'jpeg': return starts(b,[0xff,0xd8,0xff]);
    case 'png': return starts(b,[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
    case 'gif': return ascii(b,'GIF8');
    case 'webp': return ascii(b,'RIFF') && ascii(b,'WEBP',8);
    case 'wav': return ascii(b,'RIFF') && ascii(b,'WAVE',8);
    case 'ogg': return ascii(b,'OggS');
    case 'mp3': return ascii(b,'ID3') || (b[0]===0xff && (b[1]&0xe0)===0xe0);
    case 'mp4': case 'm4a': return ascii(b,'ftyp',4);
    case 'webm': return starts(b,[0x1a,0x45,0xdf,0xa3]);
    case 'zip': case 'docx': case 'xlsx': case 'pptx': case 'epub': return starts(b,[0x50,0x4b,0x03,0x04]);
    case 'txt': case 'md': case 'csv': case 'json': {
      if (b.includes(0)) return false;
      const s = b.toString('utf8').trimStart().toLowerCase();
      return !s.startsWith('<!doctype') && !s.startsWith('<html') && !s.startsWith('<?php');
    }
    default: return false;
  }
}

export function safeFilename(name, ext) {
  let base = 'file';
  try { base = path.basename(decodeURIComponent(String(name||''))); } catch {}
  base = base.replace(/\.[^.]*$/,'').replace(/[^\p{L}\p{N}._-]+/gu,'_')
    .replace(/^\.+|\.+$/g,'').slice(0,70) || 'file';
  return `${base}.${ext}`;
}

function nameFrom(url, headers) {
  const cd = headers['content-disposition'] || '';
  const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  return m ? m[1] : path.basename(url.pathname);
}

async function pinnedLookup(hostname, lookupFn) {
  if (net.isIP(hostname)) {
    if (!isPublicIp(hostname)) throw new DownloadError('العناوين الخاصة والداخلية مرفوضة.');
    const a = { address: hostname, family: net.isIPv6(hostname)?6:4 };
    return (_h, o, cb) => (typeof o==='function' ? o(null,a.address,a.family) : o?.all ? cb(null,[a]) : cb(null,a.address,a.family));
  }
  let addrs;
  try { addrs = await lookupFn(hostname, { all:true, verbatim:true }); }
  catch { throw new DownloadError('ما قدرت أوصل للمضيف.'); }
  if (!addrs?.length || !addrs.every(a => isPublicIp(a.address)))
    throw new DownloadError('المضيف بيحل لعنوان خاص أو داخلي، مرفوض.');
  const a = addrs.find(x=>x.family===4) || addrs[0];   // pin validated IP: no rebinding
  return (_h, o, cb) => (typeof o==='function' ? o(null,a.address,a.family) : o?.all ? cb(null,[a]) : cb(null,a.address,a.family));
}

function realTransport(url, { lookup, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method:'GET', lookup, servername:url.hostname,
      headers:{ 'user-agent':'obito-uchiha-bot/1.0', accept:'*/*' } }, res =>
      resolve({ status:res.statusCode, headers:res.headers, body:res }));
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', reject); req.end();
  });
}

export function createDownloader({ transport = realTransport, lookupFn = dns.lookup,
  maxBytes = MAX_BYTES, timeoutMs = TIMEOUT_MS, tmpDir = os.tmpdir() } = {}) {

  async function safeGet(raw, opts = {}) {
    let url = parseSafeUrl(raw, opts);
    for (let hop=0; hop<=5; hop++) {
      const lookup = await pinnedLookup(url.hostname, lookupFn);
      let res;
      try { res = await transport(url, { lookup, timeoutMs }); }
      catch { throw new DownloadError('الاتصال فشل أو انتهت المهلة.'); }
      if ([301,302,303,307,308].includes(res.status)) {
        res.body?.destroy?.();
        const loc = res.headers.location;
        if (!loc || hop===5) throw new DownloadError('تحويلات كثيرة أو ناقصة.');
        url = parseSafeUrl(new URL(loc, url).href, opts);   // every redirect revalidated
        continue;
      }
      if (res.status === 401 || res.status === 403) { res.body?.destroy?.();
        throw new DownloadError('المصدر طلب تسجيل دخول أو رفض الوصول؛ ما بتجاوز كده.'); }
      if (res.status === 404) { res.body?.destroy?.(); throw new DownloadError('الملف ما موجود (404).'); }
      if (res.status !== 200) { res.body?.destroy?.(); throw new DownloadError(`المصدر رد بحالة ${res.status}.`); }
      return { ...res, url };
    }
  }

  async function readLimited(body, limit, sink) {
    const deadline = Date.now() + timeoutMs; let total=0; const chunks=[];
    for await (const chunk of body) {
      const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += b.length;
      if (total > limit) { body.destroy?.(); throw new DownloadError(`الحجم أكبر من ${Math.round(limit/1048576)}MB.`); }
      if (Date.now() > deadline) { body.destroy?.(); throw new DownloadError('انتهت مهلة التنزيل.'); }
      if (sink) await sink(b); else chunks.push(b);
    }
    return { total, buffer: sink ? null : Buffer.concat(chunks) };
  }

  async function downloadFile(raw, opts = {}) {
    const pre = parseSafeUrl(raw, opts);
    const preExt = (path.extname(pre.pathname).slice(1)||'').toLowerCase();
    if (!opts.filename && preExt && !TYPES[preExt]) throw new DownloadError('نوع الملف ده ما مسموح (لا برامج أو سكربتات أو APK).');
    const res = await safeGet(raw, opts);
    const mime = String(res.headers['content-type']||'').split(';')[0].trim().toLowerCase();
    if (mime==='text/html' || mime==='application/xhtml+xml') { res.body?.destroy?.();
      throw new DownloadError('دي صفحة ويب، ما ملف مباشر. اديني رابط الملف نفسه.'); }
    const len = Number(res.headers['content-length']||0);
    if (len > maxBytes) { res.body?.destroy?.(); throw new DownloadError(`الحجم أكبر من ${Math.round(maxBytes/1048576)}MB.`); }
    const suggested = opts.filename || nameFrom(res.url, res.headers);
    let ext = (path.extname(suggested).slice(1) || '').toLowerCase();
    if (ext && !TYPES[ext]) { res.body?.destroy?.();
      throw new DownloadError('نوع الملف ده ما مسموح (لا برامج أو سكربتات أو APK).'); }
    if (!ext) ext = Object.keys(TYPES).find(e => TYPES[e].includes(mime)) || '';
    if (!ext) { res.body?.destroy?.(); throw new DownloadError('ما عرفت نوع ملف آمن من الرابط.'); }
    if (mime && mime!=='application/octet-stream' && !TYPES[ext].includes(mime)) {
      res.body?.destroy?.(); throw new DownloadError('نوع المحتوى ما مطابق لامتداد الملف.'); }
    const file = path.join(tmpDir, `luna-dl-${crypto.randomBytes(8).toString('hex')}`);
    const ws = fs.createWriteStream(file, { mode:0o600 });
    let head = Buffer.alloc(0);
    try {
      const { total } = await readLimited(res.body, maxBytes, b => new Promise((ok,bad)=>{
        if (head.length < 65536) head = Buffer.concat([head,b]).subarray(0,65536);
        ws.write(b, e => e?bad(e):ok());
      }));
      await new Promise((ok,bad)=>ws.end(e=>e?bad(e):ok()));
      if (!total || !magicOk(ext, head)) throw new DownloadError('محتوى الملف ما مطابق لنوعه، رفضته.');
      return { path:file, filename:safeFilename(suggested, ext), mimetype:TYPES[ext][0], bytes:total, ext };
    } catch (e) { ws.destroy(); fs.rmSync(file,{force:true}); throw e; }
  }

  async function downloadTelegram(raw) {
    const u = parseSafeUrl(raw, { allowedHosts:['t.me','telegram.me'] });
    const m = u.pathname.match(/^\/([A-Za-z][\w]{4,31})\/(\d+)\/?$/);
    if (!m || ['joinchat','addstickers','proxy','socks'].includes(m[1].toLowerCase()))
      throw new DownloadError('اديني رابط منشور تيليغرام عام زي https://t.me/channel/123');
    const page = await safeGet(`https://t.me/${m[1]}/${m[2]}?embed=1`, { allowedHosts:['t.me','telegram.me'] });
    const { buffer } = await readLimited(page.body, 1024*1024);
    const html = buffer.toString('utf8').replace(/&amp;/g,'&').replace(/\\\//g,'/');
    const pick = (...res) => { for (const r of res) { const x = html.match(r); if (x) return x[1]; } return null; };
    const video = pick(/<video[^>]+src="([^"]+)"/i, /property="og:video"[^>]+content="([^"]+)"/i,
      /content="([^"]+)"[^>]+property="og:video"/i);
    const photo = video ? null : pick(/tgme_widget_message_photo_wrap[^>]*background-image:url\('([^']+)'\)/i,
      /background-image:url\('([^']+)'\)[^>]*tgme_widget_message_photo/i);
    const media = video || photo;
    if (!media) throw new DownloadError('المنشور العام ده ما فيه صورة أو فيديو ظاهر في الصفحة العامة (الملفات المرفقة والخاصة ما بتتاخد).');
    return downloadFile(media, { allowedHosts:['telesco.pe','t.me','telegram.me','telegram.org','cdn-telegram.org'],
      filename:`telegram-${m[1]}-${m[2]}.${video?'mp4':'jpg'}` });
  }
  return { downloadFile, downloadTelegram, safeGet };
}

// One active download + two waiting, so 256MB hosting is not flooded.
let active = 0; const waiting = [];
export function enqueue(job) {
  if (active >= 1 && waiting.length >= 2) return Promise.reject(new DownloadError('في تنزيلات شغالة، جرّب بعد شوية.'));
  return new Promise((resolve, reject) => {
    const run = async () => { active++;
      try { resolve(await job()); } catch(e){ reject(e); }
      finally { active--; waiting.shift()?.(); } };
    active < 1 ? run() : waiting.push(run);
  });
}

const defaultDownloader = createDownloader();
export async function downloadCommand(cmd, arg, ctx) {
  if (!['ملف','تلجرام','تيليغرام','تحميل_تلجرام'].includes(cmd)) return undefined;
  const url = String(arg||'').match(/https?:\/\/\S+/)?.[0];
  if (!url) return cmd==='ملف' ? 'استخدم: .ملف <رابط HTTPS مباشر عام>' : 'استخدم: .تلجرام <رابط منشور عام>';
  if (!ctx.sendFile) return 'إرسال الملفات ما متاح في القناة دي.';
  const d = ctx.downloader || defaultDownloader;
  try {
    return await enqueue(async () => {
      const f = cmd==='ملف' ? await d.downloadFile(url) : await d.downloadTelegram(url);
      try {
        await ctx.sendFile({ ...f, caption:`${f.filename} (${(f.bytes/1048576).toFixed(2)}MB)` });
      } finally { fs.rmSync(f.path, { force:true }); }
      return 'تم إرسال الملف.';
    });
  } catch (e) { return e instanceof DownloadError ? e.message : 'التنزيل فشل.'; }
}
