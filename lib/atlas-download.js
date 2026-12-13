'use strict';

/**
 * مسارات تحميل إضافية مكيّفة بإعادة تنفيذ نظيفة من أفكار Atlas-MD
 * (FantoX/Atlas-MD، رخصة MIT، Copyright (c) 2023 - FantoX).
 * لم يُنسخ كود Atlas ولا أي مفتاح/توكن/كوكيز منه، ولا يُشغَّل كوده.
 *
 * فقط الخدمات التي اختُبرت حياً من sandbox في 2026-12-13 ورجّعت وسائط
 * حقيقية: يوتيوب صوت/فيديو وإنستغرام وبينترست عبر api-faa، وتيك توك
 * عبر tikwm. لا فيسبوك (500)، ولا Nexray (X/ثريدز/ساوندكلاود/سبوتيفاي/
 * ميغا/Videy/Sfile: لا رد)، ولا ميديافاير (رابط الملف 403)، ولا تيليغرام
 * (غير موجود في Atlas أصلاً؛ مسار Itachi الحالي يبقى).
 *
 * محتوى عام فقط، بلا حسابات أو تجاوز خصوصية/DRM. كل رابط داخل يُتحقق من
 * مضيفه، وكل رابط وسائط راجع من المزوّد وكل توجيه يُتحقق ضد قائمة مضيفين
 * صريحة (SSRF)، مع حدود حجم ومهلة كلية وطابور واحد نشط وفحص بصمة الملف.
 */

const { DownloadError, createDeadline, ConcurrencyGate, isAllowedHttpsUrl } = require('./download-core');

const LIMITS = Object.freeze({
    audioMaxBytes: 24 * 1024 * 1024,
    videoMaxBytes: 48 * 1024 * 1024,
    socialVideoMaxBytes: 32 * 1024 * 1024,
    imageMaxBytes: 12 * 1024 * 1024,
    jsonMaxBytes: 512 * 1024,
    totalTimeoutMs: 150 * 1000,
    maxItems: 5,
    maxTikTokSeconds: 30 * 60
});

const gate = new ConcurrencyGate({ maxActive: 1, maxQueued: 2 });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

const INPUT_HOSTS = Object.freeze({
    youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtube-nocookie.com', 'youtube-nocookie.com'],
    tiktok: ['tiktok.com', 'www.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com', 'm.tiktok.com'],
    instagram: ['instagram.com', 'www.instagram.com'],
    pinterest: ['.pinterest.com', 'pin.it']
});
const MEDIA_HOSTS = Object.freeze({
    youtube: ['.aceimg.com', 'ytdownloader.tech', '.googlevideo.com'],
    tiktok: ['.tiktokcdn-us.com', '.tiktokcdn.com', '.tiktokcdn-eu.com', '.muscdn.com', 'tikwm.com', 'www.tikwm.com'],
    instagram: ['.cdninstagram.com', '.fbcdn.net'],
    pinterest: ['.pinimg.com']
});

function cleanInput(raw, platform) {
    const m = String(raw || '').match(/https:\/\/[^\s<>"']+/i);
    const value = (m ? m[0] : String(raw || '').trim()).replace(/[.,!?]+$/, '');
    if (!isAllowedHttpsUrl(value, INPUT_HOSTS[platform] || [])) {
        throw new DownloadError('INVALID_URL', { source: 'atlas-' + platform, terminal: true });
    }
    if (platform === 'instagram' && /\/stories\//i.test(new URL(value).pathname)) {
        throw new DownloadError('INVALID_URL', { source: 'atlas-instagram', terminal: true });
    }
    return value;
}

async function fetchBounded(url, allowedHosts, maxBytes, deadline, fetchImpl, source) {
    let current = url;
    for (let hop = 0; hop <= 3; hop++) {
        if (!isAllowedHttpsUrl(current, allowedHosts)) throw new DownloadError('SOURCE_FAILED', { source, detail: 'host not allowed' });
        deadline.assert(source);
        let r;
        try {
            r = await fetchImpl(current, {
                redirect: 'manual',
                signal: AbortSignal.timeout(Math.max(1, deadline.remainingMs())),
                headers: { 'user-agent': UA, accept: '*/*' }
            });
        } catch (e) {
            throw new DownloadError(deadline.expired() ? 'TIMEOUT' : 'NETWORK', { source, detail: e && e.message, cause: e });
        }
        if (r.status >= 300 && r.status < 400) {
            const loc = r.headers.get('location');
            if (!loc || hop === 3) throw new DownloadError('SOURCE_FAILED', { source });
            current = new URL(loc, current).toString();
            continue;
        }
        if (!r.ok) throw new DownloadError('SOURCE_FAILED', { source, detail: 'HTTP ' + r.status });
        const declared = Number(r.headers.get('content-length'));
        if (Number.isFinite(declared) && declared > maxBytes) throw new DownloadError('TOO_LARGE', { source, terminal: true });
        const chunks = []; let size = 0;
        if (r.body && typeof r.body.getReader === 'function') {
            const reader = r.body.getReader();
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                size += value.length;
                if (size > maxBytes) { try { await reader.cancel(); } catch {} throw new DownloadError('TOO_LARGE', { source, terminal: true }); }
                chunks.push(Buffer.from(value));
            }
        } else {
            const b = Buffer.from(await r.arrayBuffer());
            if (b.length > maxBytes) throw new DownloadError('TOO_LARGE', { source, terminal: true });
            chunks.push(b);
        }
        return { buffer: Buffer.concat(chunks), contentType: String(r.headers.get('content-type') || '').toLowerCase() };
    }
    throw new DownloadError('SOURCE_FAILED', { source });
}

async function fetchJson(url, host, deadline, fetchImpl, source) {
    const { buffer } = await fetchBounded(url, [host], LIMITS.jsonMaxBytes, deadline, fetchImpl, source);
    try { return JSON.parse(buffer.toString('utf8')); }
    catch (e) { throw new DownloadError('SOURCE_FAILED', { source, detail: 'bad json' }); }
}

function sniff(b) {
    if (!Buffer.isBuffer(b) || b.length < 12) return null;
    if (b.toString('latin1', 4, 8) === 'ftyp') return 'mp4';
    if (b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xFF && (b[1] & 0xE0) === 0xE0)) return 'mp3';
    if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'jpeg';
    if (b.readUInt32BE(0) === 0x89504E47) return 'png';
    if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
    if (b.toString('latin1', 0, 4) === 'OggS') return 'ogg';
    if (b.readUInt32BE(0) === 0x1A45DFA3) return 'webm';
    return null;
}
const KIND_TYPES = { audio: ['mp3', 'mp4', 'ogg', 'webm'], video: ['mp4', 'webm'], image: ['jpeg', 'png', 'webp'] };
const MIMES = { mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', ogg: 'audio/ogg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

async function fetchMedia(url, platform, kind, maxBytes, deadline, fetchImpl) {
    const source = 'atlas-' + platform;
    const { buffer } = await fetchBounded(String(url || ''), MEDIA_HOSTS[platform], maxBytes, deadline, fetchImpl, source);
    const type = sniff(buffer);
    if (!type || !(KIND_TYPES[kind] || []).includes(type) || buffer.length < 2048) {
        throw new DownloadError('INVALID_MEDIA', { source });
    }
    return { kind, buffer, mimetype: kind === 'audio' && type === 'mp4' ? 'audio/mp4' : MIMES[type], ext: type === 'jpeg' ? 'jpg' : type };
}

function run(fn, options = {}) {
    const fetchImpl = options.fetchImpl || fetch;
    const g = options.gate || gate;
    return g.run(() => fn(createDeadline(options.totalTimeoutMs || LIMITS.totalTimeoutMs), fetchImpl),
        { queueTimeoutMs: options.queueTimeoutMs || 120000 });
}

/** يوتيوب احتياطي: يرجع بنفس شكل lib/youtube.js عند النجاح، ويرمي DownloadError عند الفشل. */
async function youtube(kind, rawUrl, options = {}) {
    if (!['audio', 'video'].includes(kind)) throw new DownloadError('INVALID_URL');
    const url = cleanInput(rawUrl, 'youtube');
    return run(async (deadline, fetchImpl) => {
        const endpoint = kind === 'audio' ? 'ytmp3' : 'ytmp4';
        const j = await fetchJson(`https://api-faa.my.id/faa/${endpoint}?url=${encodeURIComponent(url)}`,
            'api-faa.my.id', deadline, fetchImpl, 'atlas-youtube');
        const mediaUrl = kind === 'audio' ? j?.result?.mp3 : j?.result?.download_url;
        if (!j?.status || !mediaUrl) throw new DownloadError('SOURCE_FAILED', { source: 'atlas-youtube' });
        const m = await fetchMedia(mediaUrl, 'youtube', kind,
            kind === 'audio' ? LIMITS.audioMaxBytes : LIMITS.videoMaxBytes, deadline, fetchImpl);
        return { ok: true, buffer: m.buffer, title: String(j.result.title || ''), duration: 0,
            source: 'atlas-api-faa', qualityLabel: kind === 'video' ? 'غير معروفة (مسار Atlas الاحتياطي)' : '' };
    }, options);
}

async function tiktok(rawUrl, options = {}) {
    const url = cleanInput(rawUrl, 'tiktok');
    return run(async (deadline, fetchImpl) => {
        let j = await fetchJson(`https://tikwm.com/api/?url=${encodeURIComponent(url)}`, 'tikwm.com', deadline, fetchImpl, 'atlas-tiktok');
        if (j?.code !== 0 && /limit/i.test(String(j?.msg || ''))) {
            await new Promise(r => setTimeout(r, 1600)); // حد الخدمة المجانية: طلب/ثانية
            j = await fetchJson(`https://tikwm.com/api/?url=${encodeURIComponent(url)}`, 'tikwm.com', deadline, fetchImpl, 'atlas-tiktok');
        }
        const d = j?.data;
        if (j?.code !== 0 || !d) throw new DownloadError('SOURCE_FAILED', { source: 'atlas-tiktok', detail: String(j?.msg || '') });
        if (Number(d.duration) > LIMITS.maxTikTokSeconds) throw new DownloadError('TOO_LONG', { source: 'atlas-tiktok', terminal: true });
        const title = String(d.title || '').slice(0, 200);
        if (Array.isArray(d.images) && d.images.length) {
            const items = [];
            for (const img of d.images.slice(0, LIMITS.maxItems)) items.push(await fetchMedia(img, 'tiktok', 'image', LIMITS.imageMaxBytes, deadline, fetchImpl));
            return { title, items };
        }
        if (!d.play) throw new DownloadError('SOURCE_FAILED', { source: 'atlas-tiktok' });
        const play = String(d.play).startsWith('http') ? d.play : 'https://tikwm.com' + d.play;
        return { title, items: [await fetchMedia(play, 'tiktok', 'video', LIMITS.socialVideoMaxBytes, deadline, fetchImpl)] };
    }, options);
}

async function instagram(rawUrl, options = {}) {
    const url = cleanInput(rawUrl, 'instagram');
    return run(async (deadline, fetchImpl) => {
        const j = await fetchJson(`https://api-faa.my.id/faa/igdl?url=${encodeURIComponent(url)}`,
            'api-faa.my.id', deadline, fetchImpl, 'atlas-instagram');
        const urls = Array.isArray(j?.result?.url) ? j.result.url : (j?.result?.url ? [j.result.url] : []);
        if (!j?.status || !urls.length) throw new DownloadError('SOURCE_FAILED', { source: 'atlas-instagram' });
        const isVideo = Boolean(j.result.metadata?.isVideo);
        const items = [];
        for (const u of urls.slice(0, LIMITS.maxItems)) {
            const kind = isVideo || /\.mp4(\?|$)/i.test(String(u)) ? 'video' : 'image';
            items.push(await fetchMedia(u, 'instagram', kind, kind === 'video' ? LIMITS.socialVideoMaxBytes : LIMITS.imageMaxBytes, deadline, fetchImpl));
        }
        return { title: '', items };
    }, options);
}

async function pinterest(rawUrl, options = {}) {
    const url = cleanInput(rawUrl, 'pinterest');
    return run(async (deadline, fetchImpl) => {
        const j = await fetchJson(`https://api-faa.my.id/faa/pin-down?url=${encodeURIComponent(url)}`,
            'api-faa.my.id', deadline, fetchImpl, 'atlas-pinterest');
        const medias = Array.isArray(j?.result?.medias) ? j.result.medias : [];
        if (!j?.status || !medias.length) throw new DownloadError('SOURCE_FAILED', { source: 'atlas-pinterest' });
        const chosen = medias.find(m => m.type === 'video') || medias.find(m => m.type === 'image') || medias[0];
        const kind = chosen.type === 'video' || chosen.type === 'gif' ? 'video' : 'image';
        const item = await fetchMedia(chosen.url, 'pinterest', kind,
            kind === 'video' ? LIMITS.socialVideoMaxBytes : LIMITS.imageMaxBytes, deadline, fetchImpl);
        return { title: String(j.result.title || '').slice(0, 200), items: [item] };
    }, options);
}

module.exports = { LIMITS, youtube, tiktok, instagram, pinterest, __test: { cleanInput, sniff, gate } };
