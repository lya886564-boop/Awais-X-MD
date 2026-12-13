'use strict';

/**
 * atlas-extra.js — eight small, wire-ready features inspired by the
 * feature ideas in FantoX/Atlas-MD.
 *
 * Atlas-MD is MIT licensed: Copyright (c) 2023 - FantoX. Permission is
 * granted, free of charge, to any person obtaining a copy of that software
 * and associated documentation files, to deal in the software without
 * restriction, including without limitation the rights to use, copy,
 * modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the software, and to permit persons to whom the software is furnished to
 * do so, subject to the following conditions: the above copyright notice
 * and this permission notice shall be included in all copies or
 * substantial portions of the software. THE SOFTWARE IS PROVIDED "AS IS",
 * WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.
 *
 * This is a clean reimplementation, not copied Atlas code, and it does not
 * use any API key found in Atlas. No new dependencies: Node's built-in
 * fetch/crypto, the ffmpeg already used by lib/max-media.js and
 * lib/converter.js, and keyless public services (nekos.best, Openverse,
 * emojik) plus the Google Translate TTS endpoint the bot already uses.
 *
 * Everything user-facing (replies and error messages) is Arabic.
 * Network functions accept an injected httpGet for tests:
 *   httpGet(url, { timeoutMs, maxBytes, headers, responseType })
 *     -> Buffer | string | parsedObject
 *      | { status, data|body|buffer, headers? }
 * The default httpGet enforces a timeout, a streamed size cap, and refuses
 * a redirect that lands on a different host than the one requested.
 * ffmpeg only ever sees local files (-protocol_whitelist file), runs with
 * a hard timeout, and its temp dir is always removed.
 *
 * Failures throw AtlasExtraError (or max-media's MediaError for probing)
 * with a stable `.code` and an Arabic `.message` safe to send to the user.
 */

const fs = require('fs');
const fsp = require('fs').promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { mediaInfo, stickerToPng } = require('./max-media');

const MB = 1024 * 1024;

const LIMITS = Object.freeze({
    cropMaxInputBytes: 16 * MB,
    gifMaxInputBytes: 32 * MB,
    stickerTargetBytes: 100 * 1024,   // WhatsApp static-sticker target
    stickerMaxBytes: 500 * 1024,
    gifMaxOutputBytes: 8 * MB,
    gifDefaultSec: 10,
    gifHardMaxSec: 15,
    maxPixels: 24 * 1000 * 1000,      // same decompression-bomb guard as max-media
    httpTimeoutMs: 12000,
    jsonMaxBytes: 512 * 1024,
    reactionMaxBytes: 8 * MB,
    emojiMixMaxBytes: 2 * MB,
    ttsChunkChars: 180,               // Google TTS rejects long q values
    ttsMaxChars: 600,                 // same ceiling as the bot's sendTts
});

class AtlasExtraError extends Error {
    constructor(code, message, detail) {
        super(message);
        this.name = 'AtlasExtraError';
        this.code = code;
        if (detail) this.detail = detail;
    }
}

const err = (code, message, detail) => new AtlasExtraError(code, message, detail);

function clampNumber(value, fallback, min, max) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

// ---------------------------------------------------------------------------
// HTTP (injectable)
// ---------------------------------------------------------------------------

async function defaultHttpGet(url, { timeoutMs = LIMITS.httpTimeoutMs, maxBytes = LIMITS.jsonMaxBytes, headers = {} } = {}) {
    if (typeof fetch !== 'function') throw err('ATLAS_NO_FETCH', 'الشبكة غير متاحة في هذه النسخة من Node');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            signal: ctl.signal,
            headers: { 'User-Agent': 'AwaisXMD-Bot/2.1', ...headers },
        });
        // A redirect may stay on the service we asked for, never wander off.
        if (res.url && new URL(res.url).hostname !== new URL(url).hostname) {
            throw err('ATLAS_BAD_REDIRECT', 'الخدمة حوّلت الطلب لمكان غير متوقع، فأوقفته');
        }
        const declared = Number(res.headers.get('content-length'));
        if (Number.isFinite(declared) && declared > maxBytes) {
            throw err('ATLAS_TOO_LARGE', 'الملف القادم من الخدمة أكبر من الحد المسموح');
        }
        const chunks = [];
        let total = 0;
        if (res.body && typeof res.body.getReader === 'function') {
            const reader = res.body.getReader();
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                total += value.length;
                if (total > maxBytes) {
                    try { await reader.cancel(); } catch {}
                    throw err('ATLAS_TOO_LARGE', 'الملف القادم من الخدمة أكبر من الحد المسموح');
                }
                chunks.push(Buffer.from(value));
            }
        } else {
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.length > maxBytes) throw err('ATLAS_TOO_LARGE', 'الملف القادم من الخدمة أكبر من الحد المسموح');
            chunks.push(buf);
        }
        const out = {};
        res.headers.forEach((v, k) => { out[k.toLowerCase()] = v; });
        return { status: res.status, data: Buffer.concat(chunks), headers: out };
    } catch (e) {
        if (e instanceof AtlasExtraError) throw e;
        if (e && (e.name === 'AbortError' || e.name === 'TimeoutError')) {
            throw err('ATLAS_TIMEOUT', 'الخدمة تأخرت في الرد، جرّب تاني بعد شوية');
        }
        throw err('ATLAS_NETWORK', 'ما قدرت أوصل للخدمة هسه، جرّب تاني بعد شوية', e && e.message);
    } finally {
        clearTimeout(timer);
    }
}

// Accept the shapes documented at the top and return { status, body }.
async function httpRequest(httpGet, url, opts) {
    const get = typeof httpGet === 'function' ? httpGet : defaultHttpGet;
    let res;
    try {
        res = await get(url, opts);
    } catch (e) {
        if (e instanceof AtlasExtraError) throw e;
        throw err('ATLAS_NETWORK', 'ما قدرت أوصل للخدمة هسه، جرّب تاني بعد شوية', e && e.message);
    }
    if (Buffer.isBuffer(res) || typeof res === 'string') return { status: 200, body: res, headers: {} };
    if (res && typeof res === 'object') {
        const hasEnvelope = 'status' in res || 'data' in res || 'body' in res || 'buffer' in res;
        if (!hasEnvelope) return { status: 200, body: res, headers: {} }; // already-parsed JSON
        return {
            status: Number(res.status) || 200,
            body: res.data ?? res.body ?? res.buffer ?? null,
            headers: res.headers || {},
        };
    }
    throw err('ATLAS_BAD_RESPONSE', 'الخدمة ردّت برد غير مفهوم');
}

function ensureOk(status, whatAr) {
    if (status >= 200 && status < 300) return;
    if (status === 404) throw err('ATLAS_NOT_FOUND', `ما لقيت ${whatAr}`);
    if (status === 429) throw err('ATLAS_RATE_LIMITED', 'الخدمة مشغولة هسه (حد الطلبات)، جرّب بعد شوية');
    throw err('ATLAS_HTTP', `الخدمة ردّت بخطأ (${status})، جرّب تاني بعد شوية`);
}

async function httpJson(httpGet, url, whatAr, opts = {}) {
    const { status, body } = await httpRequest(httpGet, url, {
        timeoutMs: LIMITS.httpTimeoutMs, maxBytes: LIMITS.jsonMaxBytes,
        headers: { Accept: 'application/json' }, responseType: 'json', ...opts,
    });
    ensureOk(status, whatAr);
    if (body && typeof body === 'object' && !Buffer.isBuffer(body)) return body;
    const text = Buffer.isBuffer(body) ? body.toString('utf8') : String(body || '');
    if (Buffer.byteLength(text) > LIMITS.jsonMaxBytes) throw err('ATLAS_TOO_LARGE', 'رد الخدمة أكبر من الحد المسموح');
    try { return JSON.parse(text); } catch { throw err('ATLAS_BAD_RESPONSE', 'الخدمة ردّت برد غير مفهوم'); }
}

async function httpBuffer(httpGet, url, whatAr, maxBytes, opts = {}) {
    const { status, body, headers } = await httpRequest(httpGet, url, {
        timeoutMs: LIMITS.httpTimeoutMs, maxBytes, responseType: 'buffer', ...opts,
    });
    ensureOk(status, whatAr);
    const buf = Buffer.isBuffer(body) ? body
        : body instanceof Uint8Array ? Buffer.from(body)
        : typeof body === 'string' ? Buffer.from(body, 'binary') : null;
    if (!buf || !buf.length) throw err('ATLAS_BAD_RESPONSE', 'الخدمة ردّت بملف فارغ');
    if (buf.length > maxBytes) throw err('ATLAS_TOO_LARGE', 'الملف القادم من الخدمة أكبر من الحد المسموح');
    return { buffer: buf, headers };
}

// Only hand the caller https URLs on ordinary public hostnames: Openverse
// metadata is third-party data, and Baileys will fetch whatever we pass it.
function safeHttpsUrl(value) {
    let u;
    try { u = new URL(String(value || '')); } catch { return null; }
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    if (!host.includes('.') || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host.startsWith('[')) return null; // no IP literals
    return u.toString();
}

// (httpGet?, opts?) where either may be omitted or merged into one object.
function splitHttpArgs(httpGet, opts) {
    if (httpGet && typeof httpGet === 'object') return { httpGet: httpGet.httpGet, opts: { ...httpGet, ...(opts || {}) } };
    return { httpGet, opts: opts || {} };
}

// ---------------------------------------------------------------------------
// ffmpeg plumbing — same pattern as lib/max-media.js (its internals are not
// exported, and that file is deliberately left unmodified).
// ---------------------------------------------------------------------------

function findInPath(name) {
    for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
        if (!dir) continue;
        const candidate = path.join(dir, name);
        try { fs.accessSync(candidate, fs.constants.X_OK); return candidate; } catch {}
    }
    return null;
}

const FFMPEG = process.env.FFMPEG_PATH || findInPath('ffmpeg') || (() => {
    try { return require('ffmpeg-static'); } catch { return 'ffmpeg'; }
})();

function runFfmpeg(args, timeoutMs) {
    return new Promise((resolve, reject) => {
        let child;
        try {
            child = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args],
                { stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) {
            return reject(err('ATLAS_NO_FFMPEG', 'ffmpeg غير متاح على هذا النظام', e.message));
        }
        let stderr = '';
        let timedOut = false;
        const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
        child.stdout.on('data', () => {});
        child.stderr.on('data', d => { stderr = (stderr + d.toString('utf8')).slice(-16384); });
        child.on('error', e => {
            clearTimeout(timer);
            reject(err('ATLAS_NO_FFMPEG', 'ffmpeg غير متاح على هذا النظام', e.message));
        });
        child.on('close', code => {
            clearTimeout(timer);
            if (timedOut) return reject(err('ATLAS_TIMEOUT', 'انتهت مهلة معالجة الوسائط'));
            if (code !== 0) return reject(err('ATLAS_PROCESS_FAILED', 'فشلت معالجة الوسائط', stderr.trim().slice(-1000)));
            resolve();
        });
    });
}

async function withTempDir(fn) {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'awais-atlas-extra-'));
    try { return await fn(dir); }
    finally { await fsp.rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

function validateInput(buffer, maxBytes) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw err('ATLAS_INVALID', 'الملف فارغ أو غير صالح');
    if (buffer.length > maxBytes) {
        throw err('ATLAS_TOO_LARGE', `الملف أكبر من الحد المسموح (${Math.round(maxBytes / MB)}MB)`);
    }
    return buffer;
}

function ensureVideo(info) {
    if (!info || !info.video) throw err('ATLAS_NO_VIDEO', 'لا توجد صورة/فيديو في الملف');
    const { width, height } = info.video;
    if (width && height && width * height > LIMITS.maxPixels) {
        throw err('ATLAS_TOO_LARGE', 'أبعاد الصورة/الفيديو أكبر من الحد المسموح');
    }
    return info.video;
}

async function readOutput(file, maxBytes) {
    const stat = await fsp.stat(file).catch(() => null);
    if (!stat || stat.size === 0) throw err('ATLAS_PROCESS_FAILED', 'لم ينتج أي ملف');
    if (stat.size > maxBytes) return null; // caller retries smaller, or errors
    return fsp.readFile(file);
}

// ---------------------------------------------------------------------------
// 1) cropSticker — centre square crop -> 512x512 WebP sticker (Atlas: scrop)
// ---------------------------------------------------------------------------

/**
 * cropSticker(buffer, opts?) -> Promise<Buffer> (512x512 WebP)
 * Any image, a sticker (animated ones give their first frame, via
 * max-media), or a video (first frame). Centre square, so nothing is
 * squashed and no transparent padding is added. Quality steps down until
 * the file fits WhatsApp's static-sticker target when it can.
 * opts: timeoutMs, maxInputBytes.
 */
async function cropSticker(buffer, opts = {}) {
    const maxInput = clampNumber(opts.maxInputBytes, LIMITS.cropMaxInputBytes, 1, 32 * MB);
    validateInput(buffer, maxInput);
    const timeoutMs = clampNumber(opts.timeoutMs, 30000, 1000, 120000);
    const info = await mediaInfo(buffer, { timeoutMs, maxInputBytes: maxInput });
    ensureVideo(info);
    // ffmpeg cannot decode animated WebP; max-media rebuilds its first frame.
    const source = info.animated ? await stickerToPng(buffer, { timeoutMs, maxInputBytes: maxInput }) : buffer;

    return withTempDir(async dir => {
        const input = path.join(dir, 'input');
        await fsp.writeFile(input, source);
        let smallest = null;
        for (const q of [80, 60, 40, 25]) {
            const output = path.join(dir, `sticker-${q}.webp`);
            await runFfmpeg([
                '-protocol_whitelist', 'file', '-i', input,
                '-map', '0:v:0', '-frames:v', '1', '-an',
                '-vf', "crop='min(iw,ih)':'min(iw,ih)',scale=512:512:flags=lanczos,format=rgba",
                '-c:v', 'libwebp', '-lossless', '0', '-compression_level', '6',
                '-q:v', String(q), '-preset', 'default', '-f', 'webp', output,
            ], timeoutMs);
            const out = await readOutput(output, LIMITS.stickerMaxBytes);
            if (out && (!smallest || out.length < smallest.length)) smallest = out;
            if (out && out.length <= LIMITS.stickerTargetBytes) return out;
        }
        if (!smallest) throw err('ATLAS_OUTPUT_TOO_LARGE', 'الملصق الناتج أكبر من الحد المسموح');
        return smallest;
    });
}

// ---------------------------------------------------------------------------
// 2) toGifMp4 — short silent MP4 for Baileys gifPlayback (Atlas: togif)
// ---------------------------------------------------------------------------

/**
 * toGifMp4(buffer, opts?) -> Promise<Buffer> (H.264 MP4, no audio)
 * Send it as { video: buffer, gifPlayback: true }. Takes a video or a GIF,
 * trims to opts.maxDurationSec (default 10, hard cap 15) from
 * opts.startSec (default 0), fits it in 480x480 with even dimensions at
 * 15fps, and re-encodes smaller rather than returning an oversized file.
 * A still image and an animated WebP are refused in Arabic: neither is a
 * clip ffmpeg can honestly turn into a GIF here.
 */
async function toGifMp4(buffer, opts = {}) {
    const maxInput = clampNumber(opts.maxInputBytes, LIMITS.gifMaxInputBytes, 1, 64 * MB);
    validateInput(buffer, maxInput);
    const timeoutMs = clampNumber(opts.timeoutMs, 60000, 1000, 180000);
    const maxSec = clampNumber(opts.maxDurationSec, LIMITS.gifDefaultSec, 1, LIMITS.gifHardMaxSec);
    const startSec = clampNumber(opts.startSec, 0, 0, 3600);
    const maxOutput = clampNumber(opts.maxOutputBytes, LIMITS.gifMaxOutputBytes, 256 * 1024, 16 * MB);

    const info = await mediaInfo(buffer, { timeoutMs, maxInputBytes: maxInput });
    ensureVideo(info);
    if (info.animated) {
        throw err('ATLAS_UNSUPPORTED', 'الملصق المتحرك (WebP) ما بيتحول لـGIF هنا — ابعت فيديو أو GIF');
    }
    if (!info.durationSec || info.durationSec < 0.2) {
        throw err('ATLAS_NOT_A_CLIP', 'دي صورة ثابتة، ما في حركة تتعمل GIF — ابعت فيديو قصير');
    }
    if (startSec >= info.durationSec) throw err('ATLAS_INVALID_OPTION', 'وقت البداية بعد نهاية الفيديو');

    return withTempDir(async dir => {
        const input = path.join(dir, 'input');
        await fsp.writeFile(input, buffer);
        const tries = [
            { size: 480, fps: 15, crf: 28 },
            { size: 360, fps: 12, crf: 34 },
            { size: 270, fps: 10, crf: 40 },
        ];
        for (let i = 0; i < tries.length; i++) {
            const t = tries[i];
            const output = path.join(dir, `gif-${i}.mp4`);
            const args = ['-protocol_whitelist', 'file'];
            if (startSec > 0) args.push('-ss', String(startSec));
            args.push('-i', input, '-map', '0:v:0', '-an', '-t', String(maxSec),
                '-vf', `fps=${t.fps},scale=${t.size}:${t.size}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,format=yuv420p`,
                '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(t.crf),
                '-profile:v', 'main', '-movflags', '+faststart', '-f', 'mp4', output);
            try {
                await runFfmpeg(args, timeoutMs);
            } catch (e) {
                if (e.code === 'ATLAS_PROCESS_FAILED' && /libx264|Unknown encoder/i.test(e.detail || '')) {
                    throw err('ATLAS_UNSUPPORTED', 'ffmpeg على هذا النظام ما فيهو مرمّز H.264 (libx264)', e.detail);
                }
                throw e;
            }
            const out = await readOutput(output, maxOutput);
            if (out) return out;
        }
        throw err('ATLAS_OUTPUT_TOO_LARGE', 'الـGIF الناتج أكبر من الحد المسموح — جرّب مقطع أقصر');
    });
}

// ---------------------------------------------------------------------------
// 3) Reactions — safe nekos.best GIFs (Atlas: reactions)
// ---------------------------------------------------------------------------

// Arabic name -> nekos.best category. Only the non-violent, non-romantic
// categories are listed: Atlas also had kiss/lick/bully/kill/slap/kick/bite
// and friends, which are deliberately not carried over. Every id below was
// checked live against nekos.best (200) before being written here.
const REACTIONS_AR = Object.freeze({
    'عناق': 'hug',
    'تربيت': 'pat',
    'تلويح': 'wave',
    'رقص': 'dance',
    'سعيد': 'happy',
    'بكاء': 'cry',
    'ابتسامة': 'smile',
    'ضحك': 'laugh',
    'كف': 'highfive',
    'أحسنت': 'thumbsup',
    'نوم': 'sleep',
    'تفكير': 'think',
    'حيرة': 'shrug',
    'تحديق': 'stare',
    'أكل': 'nom',
    'وخز': 'poke',
    'خجل': 'blush',
    'غرور': 'smug',
});

const REACTION_ALIASES = Object.freeze({
    'حضن': 'عناق', 'احتضان': 'عناق', 'ربت': 'تربيت', 'سلام': 'تلويح',
    'ارقص': 'رقص', 'فرح': 'سعيد', 'سعادة': 'سعيد', 'دموع': 'بكاء',
    'ابكي': 'بكاء', 'ابتسم': 'ابتسامة', 'اضحك': 'ضحك', 'هاي_فايف': 'كف',
    'اعجاب': 'أحسنت', 'إعجاب': 'أحسنت', 'نام': 'نوم', 'فكر': 'تفكير',
    'ما_عارف': 'حيرة', 'نظر': 'تحديق', 'اكل': 'أكل', 'نكز': 'وخز',
    'كسوف': 'خجل', 'مغرور': 'غرور',
});

function normalizeAr(value) {
    return String(value || '')
        .replace(/[ً-ٰٟ]/g, '')
        .replace(/[إأآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .trim()
        .replace(/\s+/g, '_');
}

function resolveReaction(name) {
    const raw = String(name || '').trim().replace(/\s+/g, '_');
    if (!raw) return null;
    if (REACTIONS_AR[raw]) return { name: raw, id: REACTIONS_AR[raw] };
    if (REACTION_ALIASES[raw]) {
        const primary = REACTION_ALIASES[raw];
        return { name: primary, id: REACTIONS_AR[primary] };
    }
    const wanted = normalizeAr(raw);
    for (const [ar, id] of Object.entries(REACTIONS_AR)) {
        if (normalizeAr(ar) === wanted) return { name: ar, id };
    }
    for (const [alias, primary] of Object.entries(REACTION_ALIASES)) {
        if (normalizeAr(alias) === wanted) return { name: primary, id: REACTIONS_AR[primary] };
    }
    const byId = Object.entries(REACTIONS_AR).find(([, id]) => id === raw.toLowerCase());
    return byId ? { name: byId[0], id: byId[1] } : null;
}

function reactionListText(prefix = '.') {
    return `🎭 *التفاعلات*\n${Object.keys(REACTIONS_AR).map(n => `${prefix}تفاعل ${n}`).join('\n')}`;
}

/**
 * fetchReaction(name, httpGet?, opts?) ->
 *   { name, id, url, buffer, animeName, width, height, captionAr }
 * `name` is an Arabic reaction name/alias (or its nekos id). The GIF is
 * downloaded too unless opts.buffer === false, so the caller can pass it
 * straight to toGifMp4() and send gifPlayback. The media URL is only
 * accepted from nekos.best itself.
 */
async function fetchReaction(name, httpGetArg, optsArg) {
    const { httpGet, opts } = splitHttpArgs(httpGetArg, optsArg);
    const reaction = resolveReaction(name);
    if (!reaction) {
        throw err('ATLAS_UNKNOWN_REACTION',
            `ما بعرف التفاعل ده. المتاح: ${Object.keys(REACTIONS_AR).join('، ')}`);
    }
    const data = await httpJson(httpGet, `https://nekos.best/api/v2/${reaction.id}`, 'تفاعل بالاسم ده');
    const first = data && Array.isArray(data.results) ? data.results[0] : null;
    const url = safeHttpsUrl(first && first.url);
    if (!url || new URL(url).hostname !== 'nekos.best') {
        throw err('ATLAS_BAD_RESPONSE', 'خدمة التفاعلات ردّت برابط غير متوقع، فأوقفته');
    }
    const dims = (first && first.dimensions) || {};
    const out = {
        name: reaction.name,
        id: reaction.id,
        url,
        buffer: null,
        animeName: String((first && first.anime_name) || '').slice(0, 120),
        width: Number(dims.width) || null,
        height: Number(dims.height) || null,
        captionAr: `🎭 ${reaction.name}`,
    };
    if (opts.buffer !== false) {
        const { buffer } = await httpBuffer(httpGet, url, 'صورة التفاعل', LIMITS.reactionMaxBytes);
        if (!/^GIF8[79]a/.test(buffer.toString('ascii', 0, 6))) {
            throw err('ATLAS_BAD_RESPONSE', 'خدمة التفاعلات ردّت بملف ما هو GIF');
        }
        out.buffer = buffer;
    }
    return out;
}

// ---------------------------------------------------------------------------
// 4) Image search — Openverse, freely licensed (Atlas: image search)
// ---------------------------------------------------------------------------

function openverseResult(item) {
    const url = safeHttpsUrl(item && item.url);
    if (!url) return null;
    return {
        title: String(item.title || '').replace(/\s+/g, ' ').trim().slice(0, 160),
        url,
        landingUrl: safeHttpsUrl(item.foreign_landing_url),
        creator: String(item.creator || '').replace(/\s+/g, ' ').trim().slice(0, 80),
        license: String(item.license || '').toUpperCase().slice(0, 30),
        licenseVersion: String(item.license_version || '').slice(0, 10),
        width: Number(item.width) || null,
        height: Number(item.height) || null,
        source: String(item.source || '').slice(0, 40),
    };
}

async function openverseImages(httpGet, query, { pageSize = 5, page = 1 } = {}) {
    const params = new URLSearchParams({
        q: query,
        page_size: String(Math.round(clampNumber(pageSize, 5, 1, 20))),
        page: String(Math.round(clampNumber(page, 1, 1, 20))),
        license_type: 'commercial',
        mature: 'false',
    });
    const data = await httpJson(httpGet, `https://api.openverse.org/v1/images/?${params}`, 'صور للبحث ده');
    const list = data && Array.isArray(data.results) ? data.results : [];
    return list.map(openverseResult).filter(Boolean);
}

/**
 * imageSearch(query, httpGet?, opts?) -> [{ title, url, landingUrl,
 *   creator, license, licenseVersion, width, height, source }]
 * Freely licensed Openverse images only, mature results off, commercial
 * licences only. Returns [] when nothing matches (the command says so in
 * Arabic); it does not download the images. Openverse indexes mostly
 * English titles, so the caller should translate an Arabic query first,
 * the way handleWallpaper already does. opts: limit (default 5, max 10).
 */
async function imageSearch(query, httpGetArg, optsArg) {
    const { httpGet, opts } = splitHttpArgs(httpGetArg, optsArg);
    const q = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!q) throw err('ATLAS_INVALID_OPTION', 'اكتب شنو أفتش ليك عنو — مثال: .صورة قطة');
    const limit = Math.round(clampNumber(opts.limit, 5, 1, 10));
    const results = await openverseImages(httpGet, q, { pageSize: Math.min(20, limit + 5), page: opts.page });
    return results.slice(0, limit);
}

function imageCreditAr(image) {
    if (!image) return '';
    const bits = [];
    if (image.title) bits.push(image.title);
    if (image.creator) bits.push(`📷 ${image.creator}`);
    if (image.license) bits.push(`CC ${image.license}${image.licenseVersion ? ` ${image.licenseVersion}` : ''}`);
    return bits.join('\n');
}

// ---------------------------------------------------------------------------
// 5) YouTube search listing — formatting only, no network (Atlas: yts)
// ---------------------------------------------------------------------------

function cleanLine(value, max = 140) {
    return String(value || '')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
}

function formatSeconds(seconds) {
    const total = Math.round(Number(seconds));
    if (!Number.isFinite(total) || total <= 0) return '';
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = n => String(n).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * youtubeSearchText(results, opts?) -> Arabic text, ready to send.
 * No network here. Accepts exactly what lib/youtube.js search() returns —
 * ONE { url, title, thumbnail, duration, seconds, author } object, or
 * null — and also an array of those or a raw { videos: [...] } if a caller
 * ever collects several, so the listing does not have to be rewritten.
 * Only real fields are shown: nothing is invented for a missing channel,
 * duration or view count. opts: query, limit (default 5, max 10), prefix.
 */
function youtubeSearchText(results, opts = {}) {
    const list = Array.isArray(results) ? results
        : results && Array.isArray(results.videos) ? results.videos
        : results && typeof results === 'object' ? [results]
        : [];
    const limit = Math.round(clampNumber(opts.limit, 5, 1, 10));
    const prefix = typeof opts.prefix === 'string' ? opts.prefix : '.';
    const query = cleanLine(opts.query, 80);
    const usable = list.filter(v => v && (safeHttpsUrl(v.url) || cleanLine(v.title))).slice(0, limit);
    if (!usable.length) {
        return query ? `❌ ما لقيت نتائج يوتيوب لـ "${query}"، جرّب كلمات تانية`
            : '❌ ما لقيت نتائج يوتيوب، جرّب كلمات تانية';
    }
    const lines = usable.map((v, i) => {
        const title = cleanLine(v.title) || 'بدون عنوان';
        const author = cleanLine(typeof v.author === 'string' ? v.author : v.author && v.author.name, 60);
        const duration = cleanLine(v.duration || v.timestamp, 12) || formatSeconds(v.seconds);
        const url = safeHttpsUrl(v.url);
        const meta = [author && `📺 ${author}`, duration && `⏱️ ${duration}`].filter(Boolean).join('  ');
        return [`${i + 1}. *${title.replace(/\*/g, '')}*`, meta, url].filter(Boolean).join('\n');
    });
    const head = query ? `🔎 *نتائج يوتيوب: ${query}*` : '🔎 *نتائج يوتيوب*';
    return `${head}\n\n${lines.join('\n\n')}\n\n💡 للتحميل: ${prefix}اغنية <الاسم> أو ${prefix}فيديو <الاسم>`;
}

// ---------------------------------------------------------------------------
// 6) TTS languages (Atlas: say / sayjapanese / saykorean / ...)
// ---------------------------------------------------------------------------

const TTS_LANGUAGES = Object.freeze([
    { code: 'ar', nameAr: 'العربية', aliases: ['عربي', 'العربية', 'عربية', 'ar', 'arabic'] },
    { code: 'en', nameAr: 'الإنجليزية', aliases: ['انجليزي', 'إنجليزي', 'انكليزي', 'الإنجليزية', 'انجليزية', 'en', 'english'] },
    { code: 'ja', nameAr: 'اليابانية', aliases: ['ياباني', 'يابانية', 'اليابانية', 'ja', 'japanese'] },
    { code: 'ko', nameAr: 'الكورية', aliases: ['كوري', 'كورية', 'الكورية', 'ko', 'korean'] },
    { code: 'zh-TW', nameAr: 'الصينية', aliases: ['صيني', 'صينية', 'الصينية', 'zh', 'zh-tw', 'chinese'] },
    { code: 'hi', nameAr: 'الهندية', aliases: ['هندي', 'هندية', 'الهندية', 'hi', 'hindi'] },
    { code: 'id', nameAr: 'الإندونيسية', aliases: ['اندونيسي', 'إندونيسي', 'اندونيسية', 'الإندونيسية', 'id', 'indonesian', 'indo'] },
    { code: 'bn', nameAr: 'البنغالية', aliases: ['بنغالي', 'بنغالية', 'البنغالية', 'بنغلا', 'bn', 'bengali', 'bangla'] },
]);

function findTtsLanguage(token) {
    const raw = String(token || '').trim().replace(/[:：،,]+$/, '');
    if (!raw) return null;
    const wanted = normalizeAr(raw).toLowerCase();
    return TTS_LANGUAGES.find(l => l.code.toLowerCase() === raw.toLowerCase()
        || l.aliases.some(a => normalizeAr(a).toLowerCase() === wanted)) || null;
}

/**
 * parseTtsLang(q) -> { lang, code, nameAr, text, explicit }
 * A language word as the FIRST token is consumed ("ياباني مرحبا",
 * "ja: hello", "كوري 안녕"); anything else is Arabic, the bot's existing
 * .صوت default, with the text untouched. Note the honest edge: a sentence
 * that genuinely starts with the word "عربي" loses that first word.
 */
function parseTtsLang(q) {
    const text = String(q || '').trim();
    const match = text.match(/^(\S+)\s+([\s\S]+)$/) || text.match(/^([^:\s]+)[:：]\s*([\s\S]+)$/);
    if (match) {
        const language = findTtsLanguage(match[1]);
        if (language) {
            return { lang: language.code, code: language.code, nameAr: language.nameAr, text: match[2].trim(), explicit: true };
        }
    }
    return { lang: 'ar', code: 'ar', nameAr: 'العربية', text, explicit: false };
}

/**
 * ttsUrl(text, lang?) -> Google Translate TTS URL for ONE short chunk.
 * Same endpoint and client the bot's sendTts already uses. `lang` may be a
 * code ('ja') or an Arabic name ('ياباني'); unknown languages are refused
 * rather than silently spoken in Arabic.
 */
function ttsUrl(text, lang = 'ar') {
    const language = findTtsLanguage(lang);
    if (!language) {
        throw err('ATLAS_UNKNOWN_LANGUAGE',
            `اللغة دي ما مدعومة. المتاح: ${TTS_LANGUAGES.map(l => l.nameAr).join('، ')}`);
    }
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) throw err('ATLAS_INVALID_OPTION', 'اكتب النص العايزني أنطقو');
    if (clean.length > 200) throw err('ATLAS_TOO_LARGE', 'النص طويل على طلب نطق واحد — استخدم ttsUrls للتقسيم');
    return `https://translate.googleapis.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(clean)}`
        + `&tl=${encodeURIComponent(language.code)}&client=tw-ob`;
}

/**
 * ttsUrls(text, lang?, opts?) -> [url, ...] for a whole message.
 * Splits on words into <=180-character chunks like sendTts, and hard-splits
 * a spaceless run (Japanese/Chinese) so no chunk can exceed the limit.
 * Total text is capped at opts.maxChars (default 600, as in sendTts).
 */
function ttsUrls(text, lang = 'ar', opts = {}) {
    const maxChars = Math.round(clampNumber(opts.maxChars, LIMITS.ttsMaxChars, 1, 2000));
    const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, maxChars);
    if (!clean) throw err('ATLAS_INVALID_OPTION', 'اكتب النص العايزني أنطقو');
    const chunks = [];
    let current = '';
    const push = () => { if (current) { chunks.push(current); current = ''; } };
    for (const word of clean.split(' ')) {
        let rest = word;
        while (rest.length > LIMITS.ttsChunkChars) {
            push();
            chunks.push(rest.slice(0, LIMITS.ttsChunkChars));
            rest = rest.slice(LIMITS.ttsChunkChars);
        }
        if (!rest) continue;
        if (current && current.length + 1 + rest.length > LIMITS.ttsChunkChars) push();
        current = current ? `${current} ${rest}` : rest;
    }
    push();
    return chunks.map(c => ttsUrl(c, lang));
}

// ---------------------------------------------------------------------------
// 7) Emoji mix — real Google Emoji Kitchen art, keyless (Atlas: emojimix)
// ---------------------------------------------------------------------------

// emojik answers 200 with a "NoT FoUnD!" picture for a pair Google never
// drew (checked live: a flag pair and plain garbage both return it), so a
// 200 alone proves nothing. We always ask for size=512 and refuse that
// exact placeholder by hash instead of sending it as if it were a mix.
const EMOJIK_NOT_FOUND_SHA256 = '9b16072952324f015d52872b9efd6a72ac3613ea28ab7f143db66be0811fa435';

function graphemes(text) {
    const s = String(text || '');
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        return [...new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(s)].map(x => x.segment);
    }
    return [...s];
}

const EMOJI_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}#*0-9]\uFE0F?/u;

function parseEmojiPair(first, second) {
    const parts = second !== undefined && second !== null && String(second).trim() !== ''
        ? [String(first), String(second)]
        : String(first || '').split(/[+＋_\s]+/).filter(Boolean);
    const emojis = [];
    for (const part of parts) {
        for (const g of graphemes(part.trim())) {
            if (EMOJI_RE.test(g) && !/^[0-9#*]$/.test(g)) emojis.push(g);
        }
    }
    return emojis.slice(0, 2);
}

/**
 * emojiMix(first, second?, httpGet?) -> { first, second, url, buffer,
 *   mimetype: 'image/png', captionAr }
 * Accepts emojiMix('😀+🔥'), emojiMix('😀 🔥') or emojiMix('😀', '🔥').
 * Keyless: Atlas used Tenor with a key embedded in its source, which is
 * not reused here. A pair with no real Emoji Kitchen drawing throws an
 * Arabic ATLAS_NOT_FOUND instead of returning the placeholder picture.
 * The PNG is 512x512, so the caller can send it as an image or run it
 * through cropSticker() for a sticker.
 */
async function emojiMix(first, second, httpGetArg) {
    let httpGet = httpGetArg;
    let pair;
    if (typeof second === 'function' || (second && typeof second === 'object')) {
        httpGet = typeof second === 'function' ? second : second.httpGet;
        pair = parseEmojiPair(first);
    } else {
        pair = parseEmojiPair(first, second);
    }
    if (pair.length < 2) {
        throw err('ATLAS_INVALID_OPTION', 'ابعت رمزين أخلطهم ليك — مثال: .خلط_رموز 😀+🔥');
    }
    const [a, b] = pair;
    const url = `https://emojik.vercel.app/s/${encodeURIComponent(`${a}_${b}`)}?size=512`;
    const { buffer } = await httpBuffer(httpGet, url, 'خلطة للرمزين ديل', LIMITS.emojiMixMaxBytes);
    if (buffer.toString('ascii', 1, 4) !== 'PNG') {
        throw err('ATLAS_BAD_RESPONSE', 'خدمة خلط الرموز ردّت بملف ما هو صورة PNG');
    }
    if (crypto.createHash('sha256').update(buffer).digest('hex') === EMOJIK_NOT_FOUND_SHA256) {
        throw err('ATLAS_NOT_FOUND', `ما في خلطة جاهزة لـ ${a} و ${b} — جرّب رمزين تانيين`);
    }
    return { first: a, second: b, url, buffer, mimetype: 'image/png', captionAr: `${a} + ${b}` };
}

// ---------------------------------------------------------------------------
// 8) Toy cars — Openverse (Atlas: hotwheels)
// ---------------------------------------------------------------------------

/**
 * toyCarImage(httpGet?, opts?) -> one imageSearch-shaped result + captionAr.
 * Atlas called a personal hot-wheels-rugs.onrender.com API; it timed out
 * when checked live, and its pictures' licence is unknown, so this uses
 * freely licensed Openverse toy-car photos instead and says "سيارات لعبة",
 * not a brand name the picture may not show. opts: query, random (injectable
 * 0..1 function for tests), page.
 */
async function toyCarImage(httpGetArg, optsArg) {
    const { httpGet, opts } = splitHttpArgs(httpGetArg, optsArg);
    const random = typeof opts.random === 'function' ? opts.random : Math.random;
    const query = String(opts.query || 'toy car').replace(/\s+/g, ' ').trim().slice(0, 80) || 'toy car';
    const page = opts.page !== undefined ? opts.page : 1 + Math.floor(Math.min(0.999, Math.max(0, random())) * 3);
    let results = await openverseImages(httpGet, query, { pageSize: 20, page });
    if (!results.length && page !== 1) results = await openverseImages(httpGet, query, { pageSize: 20, page: 1 });
    if (!results.length) throw err('ATLAS_NOT_FOUND', 'ما لقيت صورة سيارات لعبة هسه، جرّب تاني بعد شوية');
    const index = Math.floor(Math.min(0.999, Math.max(0, random())) * results.length);
    const image = results[index];
    return { ...image, captionAr: ['🏎️ سيارات لعبة', imageCreditAr(image)].filter(Boolean).join('\n') };
}

module.exports = {
    // the eight features
    cropSticker,
    toGifMp4,
    fetchReaction,
    imageSearch,
    youtubeSearchText,
    parseTtsLang,
    ttsUrl,
    emojiMix,
    toyCarImage,
    // wiring helpers
    ttsUrls,
    reactionListText,
    resolveReaction,
    imageCreditAr,
    parseEmojiPair,
    REACTIONS_AR,
    REACTION_ALIASES,
    TTS_LANGUAGES,
    AtlasExtraError,
    LIMITS,
    __test: { safeHttpsUrl, formatSeconds, defaultHttpGet, EMOJIK_NOT_FOUND_SHA256 },
};
