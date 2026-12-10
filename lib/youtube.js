'use strict';

/**
 * ⚡ AWAIS HACKER MD- YouTube engine
 *
 *  search(query)            -> naam se YouTube pe video dhundta hai (yt-search, fallback play-dl)
 *  download('audio'|'video', url) -> kai tareeko se download try karta hai:
 *       1. Invidious (public instances, direct googlevideo links)
 *       2. Piped (public instances, direct googlevideo links)
 *       3. cobalt (community instances; api.cobalt.tools now needs a JWT key, so it is last)
 *       4. ytdl-core          (direct)
 *       5. play-dl            (direct, sirf audio)
 *       6. baaki backup APIs  (vreden, paxsenix)
 *
 *  API ka response format badal jaye tab bhi chalta hai - JSON ke andar se
 *  download link khud dhundh leta hai (pickDownloadUrl).
 *
 *  Naya API add karna ho to neeche PROVIDERS list me ek line add karo.
 *  DEAD (removed 2026-12-09): eliteprotech (404 Vercel), siputzx (404),
 *  ryzendesu + agatz (parked domains). Cobalt main instance needs JWT auth now.
 */

let axios = null, yts = null, ytdl = null, playdl = null;
try { axios = require('axios'); } catch (e) {}
try { yts = require('yt-search'); } catch (e) {}
try { ytdl = require('@distube/ytdl-core'); } catch (e) {}
try { playdl = require('play-dl'); } catch (e) {}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const LIMITS = {
    audioMaxBytes: 50 * 1024 * 1024,
    videoMaxBytes: 64 * 1024 * 1024,
    videoInlineMaxBytes: 16 * 1024 * 1024, // isse bada ho to document bana ke bhejte hain
    audioMinBytes: 5 * 1024,
    videoMinBytes: 20 * 1024,
    maxAudioSeconds: 60 * 60,
    maxVideoSeconds: 30 * 60
};

// ── Backup/Primary APIs (sab sirf URL leti hain) ───────────────
// DEAD providers removed 2026-12-09 (eliteprotech/siputzx 404, ryzendesu/agatz parked).
// vreden + paxsenix could not be verified from the sandbox (connection blocked there),
// so they stay as last-resort backups — they may still work from the host.
const PROVIDERS = [
    { name: 'vreden',
      audio: 'https://api.vreden.my.id/api/ytmp3?url=',
      video: 'https://api.vreden.my.id/api/ytmp4?url=' },
    { name: 'paxsenix', audio: 'https://api.paxsenix.biz.id/yt-mp3?url=' }
];

// ── Invidious + Piped (free, no key): direct googlevideo links ──
// Instances go up and down, so several are tried in order. These could not be
// verified from the sandbox (its proxy blocks them); they need a live test.
const INVIDIOUS_HOSTS = [
    'https://iv.datura.network',
    'https://invidious.privacyredirect.com',
    'https://iv.melmac.space',
    'https://invidious.nikkosphere.com'
];
const PIPED_HOSTS = [
    'https://pipedapi.leptons.xyz',
    'https://pipedapi.r4fo.com',
    'https://pipedapi.kavin.rocks',
    'https://pipedapi-libre.kavin.rocks'
];
// Cobalt community instances first (no auth); the official one needs a JWT key now.
const COBALT_HOSTS = ['https://co.wukko.com', 'https://co.eepy.space', 'https://api.cobalt.tools'];

// ── Small helpers ──────────────────────────────────────────────
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Errors are logged to Hostless, so keep enough of the message to see the real
// reason (the old 90-char slice hid yt-dlp's actual error completely).
const errMsg = e => String(e && e.message ? e.message : e).slice(0, 300);

function withTimeout(promise, ms, label) {
    let timer;
    const t = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(label || 'timeout')), ms); });
    return Promise.race([promise, t]).finally(() => clearTimeout(timer));
}

async function retry(fn, tries, delay) {
    let last;
    for (let i = 0; i < Math.max(1, tries); i++) {
        try { return await fn(); }
        catch (e) { last = e; if (i < tries - 1) await sleep(delay || 1200); }
    }
    throw last;
}

function collectStream(stream, ms, maxBytes) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0, done = false, timer = null;
        const finish = (err, val) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            if (err) { try { stream.destroy(); } catch (e) {} reject(err); }
            else resolve(val);
        };
        timer = setTimeout(() => finish(new Error('timeout')), ms);
        stream.on('data', c => {
            size += c.length;
            if (size > maxBytes) return finish(new Error('file bahut badi hai'));
            chunks.push(c);
        });
        stream.on('end', () => finish(null, Buffer.concat(chunks)));
        stream.on('error', e => finish(e));
    });
}

// ── URL helpers ────────────────────────────────────────────────
const YT_RE = /(?:youtube\.com\/(?:watch\?(?:[^\s]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/i;

function extractVideoId(text) {
    const m = String(text || '').match(YT_RE);
    return m ? m[1] : null;
}

// Text me se YouTube link nikaal ke clean "watch?v=" form me deta hai (nahi mila to null)
function normalizeUrl(text) {
    const id = extractVideoId(text);
    return id ? `https://www.youtube.com/watch?v=${id}` : null;
}

function thumbnailFor(id) {
    return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
}

// ── Search (naam -> video) ─────────────────────────────────────
async function search(query) {
    if (yts) {
        for (let i = 0; i < 2; i++) {
            try {
                const res = await withTimeout(yts(query), 15000, 'search timeout');
                const list = (res && res.videos) || [];
                const v = list.find(x => x && x.url && x.seconds > 0) || list.find(x => x && x.url);
                if (v) return {
                    url: v.url, title: v.title, thumbnail: v.thumbnail,
                    duration: v.timestamp || '', seconds: v.seconds || 0,
                    author: (v.author && v.author.name) || ''
                };
                break; // search chali par kuch nahi mila
            } catch (e) {
                console.log('[YT-SEARCH] yt-search fail:', errMsg(e));
                await sleep(800);
            }
        }
    }
    if (playdl) {
        try {
            const r = await withTimeout(playdl.search(query, { limit: 3, source: { youtube: 'video' } }), 15000, 'search timeout');
            const v = (r || []).find(x => x && x.url);
            if (v) return {
                url: v.url, title: v.title,
                thumbnail: (v.thumbnails && v.thumbnails[0] && v.thumbnails[0].url) || thumbnailFor(extractVideoId(v.url)),
                duration: v.durationRaw || '', seconds: v.durationInSec || 0,
                author: (v.channel && v.channel.name) || ''
            };
        } catch (e) {
            console.log('[YT-SEARCH] play-dl fail:', errMsg(e));
        }
    }
    return null;
}

// ── API response parsing (kisi bhi JSON shape me link dhundta hai) ──
const SKIP_KEY = /thumb|image|img|cover|poster|avatar|channel|author|icon|logo|banner/i;
const GOOD_KEY = /download|dl|link|url|file|mp3|mp4|audio|video|stream/i;

function pickDownloadUrl(data, ytUrl) {
    const found = [];
    const walk = (node, key, depth) => {
        if (node == null || depth > 7) return;
        if (typeof node === 'string') {
            const s = node.trim();
            if (!/^https?:\/\//i.test(s)) return;
            if (SKIP_KEY.test(key)) return;
            if (/(?:youtube\.com|youtu\.be|ytimg\.com)\//i.test(s)) return;
            if (/\.(jpe?g|png|webp|gif|svg)(\?|#|$)/i.test(s)) return; // photo/thumbnail download link nahi hota
            if (ytUrl && s === ytUrl) return;
            let score = 0;
            if (GOOD_KEY.test(key)) score += 2;
            if (/\.(mp3|mp4|m4a|webm|opus|aac)(\?|#|$)/i.test(s)) score += 3;
            if (/download|dl|file|stream/i.test(s)) score += 1;
            found.push({ url: s, score });
            return;
        }
        if (Array.isArray(node)) { node.forEach(n => walk(n, key, depth + 1)); return; }
        if (typeof node === 'object') for (const k of Object.keys(node)) walk(node[k], k, depth + 1);
    };
    walk(data, '', 0);
    if (!found.length) return null;
    found.sort((a, b) => b.score - a.score);
    return found[0].url;
}

function pickTitle(d) {
    // BFS: kisi bhi gehrai pe "title" key dhundta hai
    const queue = [[d, 0]];
    while (queue.length) {
        const [node, depth] = queue.shift();
        if (!node || typeof node !== 'object' || depth > 5) continue;
        if (!Array.isArray(node) && typeof node.title === 'string' && node.title.trim()) return node.title.trim();
        for (const k of Object.keys(node)) queue.push([node[k], depth + 1]);
    }
    return '';
}

function parseApiResponse(data, ytUrl) {
    if (data == null) return null;
    if (typeof data === 'string') {
        const s = data.trim();
        return /^https?:\/\/\S+$/i.test(s) ? { dl: s, title: '' } : null;
    }
    if (data.status === false || data.success === false || data.ok === false) {
        throw new Error('API ne error bheja: ' + String(data.message || data.error || 'status false').slice(0, 60));
    }
    const dl = pickDownloadUrl(data, ytUrl);
    return dl ? { dl, title: pickTitle(data) } : null;
}

async function callProvider(p, kind, ytUrl) {
    const base = p[kind];
    if (!base) return null;
    const r = await axios.get(base + encodeURIComponent(ytUrl), {
        timeout: 30000,
        headers: { 'User-Agent': UA, 'Accept': 'application/json,*/*' }
    });
    return parseApiResponse(r.data, ytUrl);
}

async function callCobalt(kind, ytUrl, quality, host) {
    const vq = quality === 'high' ? '1440' : quality === 'medium' ? '1080' : '480';
    const body = kind === 'audio'
        ? { url: ytUrl, downloadMode: 'audio', audioFormat: 'mp3', filenameStyle: 'basic' }
        : { url: ytUrl, downloadMode: 'auto', filenameStyle: 'basic', videoQuality: vq };
    const r = await axios.post((host || 'https://api.cobalt.tools').replace(/\/$/, '') + '/', body, {
        timeout: 20000,
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'User-Agent': UA }
    });
    const d = r.data || {};
    if (d.status === 'error') throw new Error('cobalt: ' + String((d.error && d.error.code) || 'error').slice(0, 60));
    if (d.url) return { dl: d.url, title: '' };
    if (Array.isArray(d.picker) && d.picker[0] && d.picker[0].url) return { dl: d.picker[0].url, title: '' };
    return null;
}

// Invidious: /api/v1/videos/<id> -> formatStreams (combined video) + adaptiveFormats (audio-only).
// Audio: highest-bitrate audio/* adaptive format. Video: best combined formatStream.
async function callInvidious(kind, videoId) {
    if (!videoId) return null;
    for (const host of INVIDIOUS_HOSTS) {
        try {
            const r = await axios.get(`${host}/api/v1/videos/${videoId}`, {
                timeout: 10000, headers: { 'User-Agent': UA, 'Accept': 'application/json' }
            });
            const d = r.data || {};
            if (kind === 'audio') {
                const aud = (d.adaptiveFormats || []).filter(f => f && f.url && /^audio\//i.test(String(f.type || '')));
                aud.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
                if (aud[0]) return { dl: aud[0].url, title: d.title || '' };
            } else {
                const vids = (d.formatStreams || []).filter(f => f && f.url);
                const pick = vids.find(f => /720p/.test(String(f.quality || ''))) || vids.find(f => /360p/.test(String(f.quality || ''))) || vids[0];
                if (pick) return { dl: pick.url, title: d.title || '' };
            }
        } catch (e) { /* next instance */ }
    }
    return null;
}

// Piped: /streams/<id> -> audioStreams + videoStreams (direct googlevideo links).
async function callPiped(kind, videoId) {
    if (!videoId) return null;
    for (const host of PIPED_HOSTS) {
        try {
            const r = await axios.get(`${host}/streams/${videoId}`, {
                timeout: 10000, headers: { 'User-Agent': UA, 'Accept': 'application/json' }
            });
            const d = r.data || {};
            if (kind === 'audio') {
                const aud = (d.audioStreams || []).filter(f => f && f.url);
                aud.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
                const m4a = aud.find(f => /m4a/i.test(String(f.format || '')));
                if (m4a || aud[0]) return { dl: (m4a || aud[0]).url, title: d.title || '' };
            } else {
                const vids = (d.videoStreams || []).filter(f => f && f.url && !f.videoOnly);
                const pick = vids.find(f => /360p/.test(String(f.quality || ''))) || vids.find(f => /720p/.test(String(f.quality || ''))) || vids[0];
                if (pick) return { dl: pick.url, title: d.title || '' };
            }
        } catch (e) { /* next instance */ }
    }
    return null;
}

// ── Buffer download + validation ───────────────────────────────
async function fetchBuffer(url, kind) {
    const max = kind === 'audio' ? LIMITS.audioMaxBytes : LIMITS.videoMaxBytes;
    const r = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: kind === 'audio' ? 90000 : 150000,
        maxContentLength: max, maxBodyLength: max, maxRedirects: 5,
        headers: { 'User-Agent': UA, 'Accept': '*/*' }
    });
    return Buffer.from(r.data);
}

// HTML / JSON error page ko media samajhne se bachata hai
function isMedia(buf, kind) {
    if (!buf || !buf.length) return false;
    const min = kind === 'audio' ? LIMITS.audioMinBytes : LIMITS.videoMinBytes;
    if (buf.length < min) return false;
    const first = buf[0];
    if (first === 0x3c || first === 0x7b) return false; // '<' ya '{'
    return true;
}

// ── Direct methods ─────────────────────────────────────────────
// ffmpeg (system ffmpeg first, else bundled ffmpeg-static) — for merging
// high-quality video-only + audio streams into one MP4.
let ffmpeg = null;
try { ffmpeg = require('fluent-ffmpeg'); } catch (e) {}
(function pickFfmpeg() {
    if (!ffmpeg) return;
    if (process.env.FFMPEG_PATH) return ffmpeg.setFfmpegPath(process.env.FFMPEG_PATH);
    try {
        require('child_process').execSync('ffmpeg -version', { stdio: 'ignore' });
        return; // system ffmpeg is in PATH
    } catch (e) {}
    try { ffmpeg.setFfmpegPath(require('ffmpeg-static')); } catch (e) {}
})();

// Merge a video-only buffer and an audio-only buffer into one MP4 buffer.
async function mergeVideoAudio(videoBuf, audioBuf, audioExt) {
    if (!ffmpeg) throw new Error('ffmpeg nahi hai');
    const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
    const id = crypto.randomBytes(8).toString('hex');
    const dir = os.tmpdir();
    const vPath = path.join(dir, `itachi_${id}_v.mp4`);
    const aPath = path.join(dir, `itachi_${id}_a.${audioExt || 'm4a'}`);
    const oPath = path.join(dir, `itachi_${id}_out.mp4`);
    try {
        fs.writeFileSync(vPath, videoBuf);
        fs.writeFileSync(aPath, audioBuf);
        await new Promise((resolve, reject) => {
            ffmpeg(vPath).input(aPath)
                .outputOptions(['-c:v copy', '-c:a aac', '-shortest', '-movflags +faststart'])
                .on('end', resolve).on('error', reject).save(oPath);
        });
        return fs.readFileSync(oPath);
    } finally {
        [vPath, aPath, oPath].forEach(p => { try { fs.unlinkSync(p); } catch (e) {} });
    }
}

// ── yt-dlp (standalone binary, no Python needed) ────────────────
// The most reliable YouTube downloader in 2026: ytdl-core / play-dl
// get blocked by YouTube's bot checks from datacenter IPs, while
// yt-dlp (with the android player client) still works. The binary
// (~30MB) is downloaded once from GitHub releases into os.tmpdir()
// and reused; if it cannot be fetched, the other methods still run.
// Set YTDLP_PATH env var to use a preinstalled binary instead.
const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux';
// NOTE (live diagnosis 2026-12-10 17:21 CAT + sandbox 18:00 CAT): yt-dlp with
// the android client alone stopped working on Hostless — extraction failed
// with exit 1, while ytdl-core got YouTube's "Sign in to confirm you're not
// a bot": the Hostless datacenter IP is flagged. Invidious/Piped instances
// are dead from here too (checked 2026-12-10: all 000/451/502/521), and
// cobalt/vreden/paxsenix fail on Hostless DNS. Sandbox digging on the exact
// failing video (YY2BjQ7wv-o) showed the real cause is FLAKINESS, not the
// client: YouTube's player API returns an empty format list about 1 in 3
// requests for this video ("Requested format is not available"), while the
// same call works the other 2 times (format 18); popular videos work every
// time. So yt-dlp now tries each player client twice (two rounds) — a retry
// usually catches a good response. player_skip=webpage was tried and DROPPED:
// it breaks the web client ("new_player_ytcfg" bug in this yt-dlp build).
// Errors now keep 400 chars so the real reason is visible.
const YTDLP_CLIENTS = ['android', 'ios', 'web'];
let ytdlpPath = null, ytdlpTriedAt = 0;
async function ensureYtdlp() {
    if (process.env.YTDLP_PATH) { ytdlpPath = process.env.YTDLP_PATH; return ytdlpPath; }
    if (ytdlpPath) return ytdlpPath;
    // One transient failure used to disable yt-dlp until the next redeploy;
    // allow a retry after 10 minutes instead.
    if (Date.now() - ytdlpTriedAt < 10 * 60 * 1000) return null;
    ytdlpTriedAt = Date.now();
    try {
        const fs = require('fs'), path = require('path'), os = require('os');
        const p = path.join(os.tmpdir(), 'yt-dlp');
        if (!fs.existsSync(p) || fs.statSync(p).size < 1000000) {
            const t0 = Date.now();
            console.log('[YT] downloading yt-dlp binary...');
            const r = await axios.get(YTDLP_URL, { responseType: 'arraybuffer', timeout: 120000, maxRedirects: 5, headers: { 'User-Agent': UA } });
            const buf = Buffer.from(r.data);
            console.log('[YT] yt-dlp downloaded: ' + (buf.length / 1048576).toFixed(1) + 'MB in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
            fs.writeFileSync(p, buf);
            fs.chmodSync(p, 0o755);
        }
        // Sanity: a real Linux binary starts with the ELF magic. If GitHub
        // answered with an HTML error page instead, say so and drop the file.
        const head = fs.readFileSync(p).subarray(0, 4).toString('latin1');
        if (head !== '\x7fELF') {
            console.log('[YT] yt-dlp download is not a binary, first bytes: ' + JSON.stringify(fs.readFileSync(p, 'utf8').slice(0, 200)));
            try { fs.unlinkSync(p); } catch (e) {}
            return null;
        }
        const { execFile } = require('child_process');
        try {
            const ver = await new Promise((resolve, reject) => {
                execFile(p, ['--version'], { timeout: 60000 }, (e, so) => e ? reject(e) : resolve(String(so || '').trim()));
            });
            console.log('[YT] yt-dlp ready: ' + ver);
        } catch (e) {
            if (e && e.killed) {
                // Timed out = slow CPU, not a dead binary. The real download
                // calls have 120s+ timeouts, so let them try anyway.
                console.log('[YT] yt-dlp --version timed out (slow CPU), will try it anyway');
            } else {
                console.log('[YT] yt-dlp --version failed:', errMsg(e));
                return null;
            }
        }
        ytdlpPath = p;
        return p;
    } catch (e) { console.log('[YT] yt-dlp unavailable:', errMsg(e)); return null; }
}

async function viaYtdlp(kind, ytUrl, quality) {
    const bin = await ensureYtdlp();
    if (!bin) return null;
    const { spawn } = require('child_process');
    let ffmpegLoc = null;
    try { ffmpegLoc = require('ffmpeg-static'); } catch (e) {}
    let lastErr = null;
    // جولتين على العملاء (android, ios, web): رد يوتيوب متقلب — نفس الطلب
    // بيرجع قائمة صيغ فاضية مرة من كل ~3 مرات للفيديو ده، والمحاولة التانية
    // غالباً بتنجح. كل محاولة فاشلة بتاخد ~10 ثواني بس.
    for (let round = 0; round < 2; round++) {
    for (const client of YTDLP_CLIENTS) {
        const args = ['--no-playlist', '--no-warnings', '--no-check-certificates',
            '--extractor-args', `youtube:player_client=${client}`,
            '--socket-timeout', '30', '--force-ipv4'];
        if (ffmpegLoc) args.push('--ffmpeg-location', ffmpegLoc);
        if (kind === 'audio') {
            args.push('-f', 'bestaudio[ext=m4a]/bestaudio/best');
        } else if (quality === 'medium' || quality === 'high') {
            const h = quality === 'high' ? 1440 : 1080;
            if (ffmpegLoc) args.push('-f', `bestvideo[height<=${h}][ext=mp4]+bestaudio[ext=m4a]/best[height<=${h}][ext=mp4]/best`);
            else args.push('-f', `best[height<=${h}][ext=mp4]/best[ext=mp4]/best`);
        } else {
            args.push('-f', 'best[height<=360][ext=mp4]/best[ext=mp4]/best');
        }
        args.push('-o', '-', ytUrl);
        try {
            return await new Promise((resolve, reject) => {
                const max = kind === 'audio' ? LIMITS.audioMaxBytes : LIMITS.videoMaxBytes;
                const child = spawn(bin, args, { timeout: kind === 'audio' ? 120000 : 180000 });
                const chunks = [];
                let size = 0, errText = '';
                child.stdout.on('data', c => { size += c.length; if (size > max) { try { child.kill(); } catch (e) {} } else chunks.push(c); });
                child.stderr.on('data', c => { errText += String(c).slice(0, 1000); });
                child.on('error', e => reject(e));
                child.on('close', code => {
                    const buf = Buffer.concat(chunks);
                    if (code === 0 && isMedia(buf, kind)) return resolve({ buffer: buf, title: '' });
                    reject(new Error(`yt-dlp (${client}) exit ${code === null ? 'killed' : code}: ${errText.slice(0, 400)}`));
                });
            });
        } catch (e) {
            lastErr = e;
            console.log('[YT] yt-dlp (' + client + ') fail:', errMsg(e));
        }
    }
    }
    throw lastErr || new Error('yt-dlp failed for all clients');
}

async function viaYtdl(kind, ytUrl, quality) {
    if (!ytdl || !ytdl.validateURL(ytUrl)) return null;
    const info = await withTimeout(
        ytdl.getInfo(ytUrl, { requestOptions: { headers: { 'User-Agent': UA } } }), 25000, 'getInfo timeout');
    let format;
    if (kind === 'audio') {
        format = ytdl.chooseFormat(info.formats, { filter: 'audioonly', quality: 'highestaudio' });
    } else if (quality === 'medium' || quality === 'high') {
        // 1080p / 1440p are video-only on YouTube: download video + audio and merge.
        const wantLabel = quality === 'high' ? '1440p' : '1080p';
        const videoOnly = ytdl.filterFormats(info.formats, f => f.container === 'mp4' && f.hasVideo && !f.hasAudio);
        const vFormat = videoOnly.find(f => f.qualityLabel === wantLabel)
            || videoOnly.find(f => f.qualityLabel === '1080p')
            || videoOnly.find(f => f.qualityLabel === '720p')
            || videoOnly[0];
        const aFormat = ytdl.chooseFormat(info.formats, { filter: 'audioonly', quality: 'highestaudio' });
        if (vFormat && aFormat) {
            try {
                const max = LIMITS.videoMaxBytes;
                const vBuf = await collectStream(ytdl.downloadFromInfo(info, { format: vFormat }), 150000, max);
                const aBuf = await collectStream(ytdl.downloadFromInfo(info, { format: aFormat }), 90000, LIMITS.audioMaxBytes);
                const merged = await mergeVideoAudio(vBuf, aBuf, aFormat.container || 'm4a');
                if (merged.length > LIMITS.videoMaxBytes) throw new Error('merged file too big');
                return { buffer: merged, title: (info.videoDetails && info.videoDetails.title) || '', qualityLabel: vFormat.qualityLabel };
            } catch (e) {
                console.log('[YT] merge fail, falling back to combined:', errMsg(e));
            }
        }
        // Fallback: best combined mp4 with audio (usually 720p max)
        const formats = ytdl.filterFormats(info.formats, f => f.container === 'mp4' && f.hasVideo && f.hasAudio);
        format = formats.find(f => f.qualityLabel === '720p') || formats.find(f => f.qualityLabel === '480p') || formats[0];
    } else {
        const formats = ytdl.filterFormats(info.formats, f => f.container === 'mp4' && f.hasVideo && f.hasAudio);
        format = formats.find(f => f.qualityLabel === '480p') || formats.find(f => f.qualityLabel === '360p') || formats[0];
    }
    if (!format) return null;
    const max = kind === 'audio' ? LIMITS.audioMaxBytes : LIMITS.videoMaxBytes;
    const buffer = await collectStream(ytdl.downloadFromInfo(info, { format }), kind === 'audio' ? 90000 : 150000, max);
    return { buffer, title: (info.videoDetails && info.videoDetails.title) || '', qualityLabel: format.qualityLabel || '' };
}

async function viaPlayDlAudio(ytUrl) {
    if (!playdl) return null;
    const s = await withTimeout(playdl.stream(ytUrl, { quality: 2 }), 25000, 'play-dl timeout');
    const buffer = await collectStream(s.stream, 90000, LIMITS.audioMaxBytes);
    return { buffer, title: '' };
}

// ── Main: download ─────────────────────────────────────────────
function buildMethods(kind, ytUrl, quality) {
    const methods = [];
    const videoId = extractVideoId(ytUrl);
    const viaApi = p => async () => {
        const r = await retry(() => callProvider(p, kind, ytUrl), p.retries || 1, 1500);
        if (!r || !r.dl) return null;
        return { buffer: await fetchBuffer(r.dl, kind), title: r.title };
    };
    const viaDirect = async (fn) => {
        const r = await fn();
        if (!r || !r.dl) return null;
        return { buffer: await fetchBuffer(r.dl, kind), title: r.title };
    };
    const viaCobaltHost = h => async () => viaDirect(() => callCobalt(kind, ytUrl, quality, h));

    if (kind === 'video' && (quality === 'medium' || quality === 'high')) {
        // High quality first: yt-dlp (merges 1080p/1440p itself), then cobalt (already merged), then ytdl merge.
        methods.push(['yt-dlp', () => viaYtdlp(kind, ytUrl, quality)]);
        COBALT_HOSTS.forEach(h => methods.push(['cobalt:' + h.replace(/^https?:\/\//, ''), viaCobaltHost(h)]));
        methods.push(['ytdl-core', () => viaYtdl(kind, ytUrl, quality)]);
        methods.push(['piped', () => viaDirect(() => callPiped(kind, videoId))]);
        methods.push(['invidious', () => viaDirect(() => callInvidious(kind, videoId))]);
        PROVIDERS.filter(p => p[kind]).forEach(p => methods.push([p.name, viaApi(p)]));
        return methods;
    }
    // Audio (and low video): yt-dlp first — it is the only method that
    // reliably gets past YouTube's bot checks from datacenter IPs.
    methods.push(['yt-dlp', () => viaYtdlp(kind, ytUrl, quality)]);
    methods.push(['invidious', () => viaDirect(() => callInvidious(kind, videoId))]);
    methods.push(['piped', () => viaDirect(() => callPiped(kind, videoId))]);
    COBALT_HOSTS.slice(0, 2).forEach(h => methods.push(['cobalt:' + h.replace(/^https?:\/\//, ''), viaCobaltHost(h)]));
    methods.push(['ytdl-core', () => viaYtdl(kind, ytUrl, quality)]);
    if (kind === 'audio') methods.push(['play-dl', () => viaPlayDlAudio(ytUrl)]);
    PROVIDERS.filter(p => p[kind]).forEach(p => methods.push([p.name, viaApi(p)]));
    methods.push(['cobalt:api.cobalt.tools', viaCobaltHost('https://api.cobalt.tools')]);
    return methods;
}

/**
 * @param {'audio'|'video'} kind
 * @param {string} ytUrl  clean YouTube URL
 * @param {(msg:string)=>void} [log]
 * @param {'low'|'medium'|'high'} [quality]  video quality: low=360p, medium=1080p, high=1440p (2K)
 * @returns {Promise<{ok:true,buffer:Buffer,title:string,source:string,qualityLabel:string}|{ok:false,errors:string[]}>}
 */
async function download(kind, ytUrl, log, quality) {
    log = log || (() => {});
    quality = quality === 'medium' || quality === 'high' ? quality : 'low';
    const qualityLabel = kind === 'video' ? (quality === 'high' ? '1440p' : quality === 'medium' ? '1080p' : '360p') : '';
    if (!axios) return { ok: false, errors: ['axios install nahi hai (npm install karo)'] };
    const errors = [];
    for (const [name, fn] of buildMethods(kind, ytUrl, quality)) {
        try {
            log(`${name} try ho raha hai...`);
            const r = await fn();
            if (r && isMedia(r.buffer, kind)) {
                log(`${name} kaam kiya ✅ (${r.buffer.length} bytes)`);
                return { ok: true, buffer: r.buffer, title: r.title || '', source: name, qualityLabel: r.qualityLabel || qualityLabel };
            }
            errors.push(`${name}: khaali/galat file`);
            log(`${name}: khaali/galat file`);
        } catch (e) {
            errors.push(`${name}: ${errMsg(e)}`);
            log(`${name} fail: ${errMsg(e)}`);
        }
    }
    return { ok: false, errors };
}

module.exports = {
    LIMITS, PROVIDERS,
    extractVideoId, normalizeUrl, thumbnailFor,
    search, download, viaYtdlp, ensureYtdlp,
    pickDownloadUrl, pickTitle, parseApiResponse, isMedia // tests ke liye
};
