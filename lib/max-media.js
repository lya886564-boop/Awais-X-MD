'use strict';

/**
 * max-media.js — real Buffer-based media tools for the bot.
 *
 * No new dependencies: uses the ffmpeg already used by lib/converter.js
 * (FFMPEG_PATH, then system ffmpeg, then the bundled ffmpeg-static), and
 * Jimp (already in package.json) for image effects when it is installed,
 * with an equivalent ffmpeg-filter fallback when it is not.
 *
 * Every operation:
 *   - takes and returns Buffers (mediaInfo / textFileToText return objects)
 *   - enforces input/output size limits and a hard timeout (SIGKILL)
 *   - works in a private temp dir that is always removed afterwards
 *   - never touches the network (ffmpeg input protocol is restricted to file)
 *
 * Failures throw MediaError with a stable `.code`:
 *   MEDIA_INVALID, MEDIA_TOO_LARGE, MEDIA_OUTPUT_TOO_LARGE, MEDIA_TIMEOUT,
 *   MEDIA_NO_VIDEO, MEDIA_NO_AUDIO, MEDIA_UNSUPPORTED, MEDIA_INVALID_OPTION,
 *   MEDIA_FONT_UNAVAILABLE, MEDIA_DEPENDENCY_UNAVAILABLE, MEDIA_PROCESS_FAILED
 */

const fs = require('fs');
const fsp = require('fs').promises;
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const MB = 1024 * 1024;

const LIMITS = Object.freeze({
    defaultMaxInputBytes: 32 * MB,
    hardMaxInputBytes: 64 * MB,
    defaultMaxOutputBytes: 16 * MB,
    hardMaxOutputBytes: 32 * MB,
    defaultTimeoutMs: 30000,
    hardMaxTimeoutMs: 120000,
    maxPixels: 24 * 1000 * 1000,     // decompression-bomb guard for image/video ops
    maxDurationSec: 900,             // audio extraction / effects
    maxReverseSec: 300,              // areverse buffers the whole clip in RAM
    maxTextBytes: 512 * 1024,
    hardMaxTextBytes: 2 * MB,
    maxStickerBytes: 500 * 1024,     // WhatsApp animated-sticker ceiling
});

class MediaError extends Error {
    constructor(code, message, detail) {
        super(message);
        this.name = 'MediaError';
        this.code = code;
        if (detail) this.detail = detail;
    }
}

// ---------------------------------------------------------------------------
// Binary resolution — same order as lib/converter.js:
// FFMPEG_PATH, then system ffmpeg (Termux/Docker), then ffmpeg-static.
// ffmpeg-static ships no ffprobe, so probing falls back to `ffmpeg -i`.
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
const FFPROBE = process.env.FFPROBE_PATH || findInPath('ffprobe') || null;

let jimpCache; // undefined = not tried, null = unavailable
function loadJimp() {
    if (jimpCache !== undefined) return jimpCache;
    try { jimpCache = require('jimp').Jimp || null; } catch { jimpCache = null; }
    return jimpCache;
}
function jimpInstalled() {
    try { require.resolve('jimp'); return true; } catch { return false; }
}

// ---------------------------------------------------------------------------
// Shared plumbing
// ---------------------------------------------------------------------------

function clampNumber(value, fallback, min, max) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function resolveLimits(opts = {}) {
    return {
        maxInputBytes: clampNumber(opts.maxInputBytes, LIMITS.defaultMaxInputBytes, 1, LIMITS.hardMaxInputBytes),
        maxOutputBytes: clampNumber(opts.maxOutputBytes, LIMITS.defaultMaxOutputBytes, 1, LIMITS.hardMaxOutputBytes),
        timeoutMs: clampNumber(opts.timeoutMs, LIMITS.defaultTimeoutMs, 1, LIMITS.hardMaxTimeoutMs),
    };
}

function validateBuffer(buffer, lim) {
    if (!Buffer.isBuffer(buffer)) throw new MediaError('MEDIA_INVALID', 'المدخل يجب أن يكون Buffer');
    if (buffer.length === 0) throw new MediaError('MEDIA_INVALID', 'الملف فارغ');
    if (buffer.length > lim.maxInputBytes) {
        throw new MediaError('MEDIA_TOO_LARGE', `الملف أكبر من الحد المسموح (${Math.round(lim.maxInputBytes / MB * 10) / 10}MB)`);
    }
    return buffer;
}

async function withTempDir(fn) {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'awais-max-media-'));
    try {
        return await fn(dir);
    } finally {
        await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
}

function runProcess(bin, args, { timeoutMs, allowFailure = false } = {}) {
    return new Promise((resolve, reject) => {
        let child;
        try {
            child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) {
            return reject(new MediaError('MEDIA_DEPENDENCY_UNAVAILABLE', `تعذّر تشغيل ${bin}`, e.message));
        }
        const outChunks = [];
        let outBytes = 0;
        let stderr = '';
        let timedOut = false;
        const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
        child.stdout.on('data', d => {
            outBytes += d.length;
            if (outBytes <= 2 * MB) outChunks.push(d);
        });
        child.stderr.on('data', d => { stderr = (stderr + d.toString('utf8')).slice(-32768); });
        child.on('error', e => {
            clearTimeout(timer);
            reject(new MediaError('MEDIA_DEPENDENCY_UNAVAILABLE', `تعذّر تشغيل ${bin}`, e.message));
        });
        child.on('close', code => {
            clearTimeout(timer);
            if (timedOut) return reject(new MediaError('MEDIA_TIMEOUT', 'انتهت مهلة معالجة الوسائط'));
            if (code !== 0 && !allowFailure) {
                return reject(new MediaError('MEDIA_PROCESS_FAILED', 'فشلت معالجة الوسائط', stderr.trim().slice(-1000)));
            }
            resolve({ code, stdout: Buffer.concat(outChunks), stderr });
        });
    });
}

function runFfmpeg(args, lim) {
    return runProcess(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], lim);
}

// File inputs only — a crafted playlist/container must not make ffmpeg
// fetch anything from the network.
function fileInput(file) {
    return ['-protocol_whitelist', 'file', '-i', file];
}

async function readOutput(file, lim) {
    let stat;
    try { stat = await fsp.stat(file); } catch { throw new MediaError('MEDIA_PROCESS_FAILED', 'لم ينتج أي ملف'); }
    if (stat.size === 0) throw new MediaError('MEDIA_PROCESS_FAILED', 'الناتج فارغ');
    if (stat.size > lim.maxOutputBytes) throw new MediaError('MEDIA_OUTPUT_TOO_LARGE', 'الناتج أكبر من الحد المسموح');
    return fsp.readFile(file);
}

function checkOutputBuffer(buffer, lim) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new MediaError('MEDIA_PROCESS_FAILED', 'الناتج فارغ');
    if (buffer.length > lim.maxOutputBytes) throw new MediaError('MEDIA_OUTPUT_TOO_LARGE', 'الناتج أكبر من الحد المسموح');
    return buffer;
}

function scaleDownFilter(maxSize) {
    // Shrink to fit maxSize x maxSize, never upscale.
    return `scale='min(${maxSize},iw)':'min(${maxSize},ih)':force_original_aspect_ratio=decrease`;
}

function withTimeout(promise, timeoutMs) {
    let timer;
    const guard = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new MediaError('MEDIA_TIMEOUT', 'انتهت مهلة معالجة الصورة')), timeoutMs);
    });
    return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

// ---------------------------------------------------------------------------
// Probing
// ---------------------------------------------------------------------------

function parseRational(value) {
    const [a, b] = String(value || '').split('/').map(Number);
    if (!Number.isFinite(a)) return null;
    const n = b ? a / b : a;
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function numOrNull(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : null;
}

async function probeWithFfprobe(file, lim) {
    let res;
    try {
        res = await runProcess(FFPROBE, ['-v', 'error', '-protocol_whitelist', 'file',
            '-show_format', '-show_streams', '-of', 'json', file], lim);
    } catch (e) {
        if (e.code === 'MEDIA_TIMEOUT' || e.code === 'MEDIA_DEPENDENCY_UNAVAILABLE') throw e;
        throw new MediaError('MEDIA_INVALID', 'ملف وسائط غير صالح', e.detail);
    }
    let data;
    try { data = JSON.parse(res.stdout.toString('utf8')); } catch { throw new MediaError('MEDIA_INVALID', 'ملف وسائط غير صالح'); }
    const streams = Array.isArray(data.streams) ? data.streams : [];
    if (!streams.length) throw new MediaError('MEDIA_INVALID', 'ملف وسائط غير صالح');
    const v = streams.find(s => s.codec_type === 'video');
    const a = streams.find(s => s.codec_type === 'audio');
    const format = data.format || {};
    return {
        format: format.format_name || null,
        durationSec: numOrNull(format.duration) ?? numOrNull(v && v.duration) ?? numOrNull(a && a.duration),
        bitrate: numOrNull(format.bit_rate),
        video: v ? {
            codec: v.codec_name || null,
            width: numOrNull(v.width),
            height: numOrNull(v.height),
            fps: parseRational(v.avg_frame_rate) ?? parseRational(v.r_frame_rate),
            pixelFormat: v.pix_fmt || null,
        } : null,
        audio: a ? {
            codec: a.codec_name || null,
            sampleRate: numOrNull(a.sample_rate),
            channels: numOrNull(a.channels),
            bitrate: numOrNull(a.bit_rate),
        } : null,
    };
}

// ffmpeg-static has no ffprobe: read the same facts from `ffmpeg -i`.
async function probeWithFfmpeg(file, lim) {
    const res = await runProcess(FFMPEG, ['-hide_banner', '-nostdin', '-protocol_whitelist', 'file', '-i', file],
        { ...lim, allowFailure: true });
    const text = res.stderr;
    if (!/Stream #\d+:\d+/.test(text)) throw new MediaError('MEDIA_INVALID', 'ملف وسائط غير صالح', text.trim().slice(-500));
    const formatMatch = text.match(/Input #0,\s*([^,]+(?:,[^,]+)*?),\s*from/);
    const durMatch = text.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    const bitrateMatch = text.match(/Duration:[^\n]*bitrate:\s*(\d+)\s*kb\/s/);
    const vMatch = text.match(/Stream #\d+:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: Video: ([^,\s]+)[^\n]*?,\s*(\d+)x(\d+)[^\n]*/);
    const aMatch = text.match(/Stream #\d+:\d+(?:\[[^\]]*\])?(?:\([^)]*\))?: Audio: ([^,\s]+)([^\n]*)/);
    let video = null;
    if (vMatch) {
        const line = vMatch[0];
        const fps = line.match(/([\d.]+)\s*fps/);
        const pix = line.match(/Video: [^,]+,\s*([a-z0-9]+)/i);
        video = {
            codec: vMatch[1],
            width: Number(vMatch[2]),
            height: Number(vMatch[3]),
            fps: fps ? Number(fps[1]) : null,
            pixelFormat: pix ? pix[1] : null,
        };
    }
    let audio = null;
    if (aMatch) {
        const rest = aMatch[2] || '';
        const rate = rest.match(/(\d+)\s*Hz/);
        const kbps = rest.match(/(\d+)\s*kb\/s/);
        audio = {
            codec: aMatch[1],
            sampleRate: rate ? Number(rate[1]) : null,
            channels: /stereo/.test(rest) ? 2 : /mono/.test(rest) ? 1 : (rest.match(/(\d+)\s*channels/) ? Number(rest.match(/(\d+)\s*channels/)[1]) : null),
            bitrate: kbps ? Number(kbps[1]) * 1000 : null,
        };
    }
    return {
        format: formatMatch ? formatMatch[1].trim() : null,
        durationSec: durMatch ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]) : null,
        bitrate: bitrateMatch ? Number(bitrateMatch[1]) * 1000 : null,
        video,
        audio,
    };
}

async function probeFile(file, lim, opts = {}) {
    const info = (FFPROBE && opts.probeWith !== 'ffmpeg')
        ? await probeWithFfprobe(file, lim)
        : await probeWithFfmpeg(file, lim);
    info.hasVideo = !!info.video;
    info.hasAudio = !!info.audio;
    return info;
}

function ensureVideo(info) {
    if (!info.video) throw new MediaError('MEDIA_NO_VIDEO', 'لا توجد صورة/فيديو في الملف');
    const { width, height } = info.video;
    if (width && height && width * height > LIMITS.maxPixels) {
        throw new MediaError('MEDIA_TOO_LARGE', 'أبعاد الصورة/الفيديو أكبر من الحد المسموح');
    }
    return info.video;
}

function ensureAudio(info, maxSec = LIMITS.maxDurationSec) {
    if (!info.audio) throw new MediaError('MEDIA_NO_AUDIO', 'لا يوجد صوت في الملف');
    if (info.durationSec && info.durationSec > maxSec) {
        throw new MediaError('MEDIA_TOO_LARGE', `مدة الملف أطول من الحد المسموح (${maxSec} ثانية)`);
    }
    return info.audio;
}

async function writeInput(dir, buffer) {
    const file = path.join(dir, 'input');
    await fsp.writeFile(file, buffer);
    return file;
}

// ---------------------------------------------------------------------------
// Animated WebP: ffmpeg can write it but cannot decode or even measure it
// (ffprobe reports no dimensions), and WhatsApp animated stickers are
// exactly that. Parse the RIFF chunks ourselves, and rebuild the first
// ANMF frame as an ordinary still WebP that ffmpeg can decode.
// ---------------------------------------------------------------------------

function read24le(buffer, offset) {
    return buffer[offset] | (buffer[offset + 1] << 8) | (buffer[offset + 2] << 16);
}

function webpChunks(buffer, start, end) {
    const chunks = [];
    let i = start;
    while (i + 8 <= end) {
        const type = buffer.toString('ascii', i, i + 4);
        const size = buffer.readUInt32LE(i + 4);
        if (i + 8 + size > end) break;
        chunks.push({ type, start: i, data: i + 8, size, end: i + 8 + size + (size % 2) });
        i += 8 + size + (size % 2);
    }
    return chunks;
}

function parseAnimatedWebp(buffer) {
    if (buffer.length < 21 || buffer.toString('ascii', 0, 4) !== 'RIFF'
        || buffer.toString('ascii', 8, 12) !== 'WEBP') return null;
    const chunks = webpChunks(buffer, 12, buffer.length);
    const vp8x = chunks.find(c => c.type === 'VP8X');
    const frames = chunks.filter(c => c.type === 'ANMF');
    if (!vp8x || !frames.length) return null;
    const durationMs = frames.reduce((sum, f) => sum + read24le(buffer, f.data + 12), 0);
    return {
        width: read24le(buffer, vp8x.data + 4) + 1,
        height: read24le(buffer, vp8x.data + 7) + 1,
        frames: frames.length,
        durationSec: durationMs > 0 ? durationMs / 1000 : null,
        firstFrame: frames[0],
    };
}

function riffChunk(type, payload) {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32LE(payload.length, 4);
    return Buffer.concat([head, payload, payload.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}

/** Animated WebP -> still WebP of its first frame; anything else unchanged. */
function stillImageBuffer(buffer) {
    const animated = parseAnimatedWebp(buffer);
    if (!animated) return buffer;
    const frame = animated.firstFrame;
    const width = read24le(buffer, frame.data + 6) + 1;
    const height = read24le(buffer, frame.data + 9) + 1;
    const sub = webpChunks(buffer, frame.data + 16, frame.data + frame.size);
    const raw = c => buffer.subarray(c.start, c.end);
    const alpha = sub.find(c => c.type === 'ALPH');
    const lossy = sub.find(c => c.type === 'VP8 ');
    const lossless = sub.find(c => c.type === 'VP8L');
    let parts;
    if (alpha && lossy) {
        const vp8x = Buffer.alloc(10);
        vp8x[0] = 0x10; // alpha flag
        vp8x.writeUIntLE(width - 1, 4, 3);
        vp8x.writeUIntLE(height - 1, 7, 3);
        parts = [riffChunk('VP8X', vp8x), raw(alpha), raw(lossy)];
    } else if (lossless) parts = [raw(lossless)];
    else if (lossy) parts = [raw(lossy)];
    else return buffer; // unrecognised frame: let ffmpeg fail honestly
    const body = Buffer.concat([Buffer.from('WEBP', 'ascii'), ...parts]);
    const head = Buffer.alloc(8);
    head.write('RIFF', 0, 'ascii');
    head.writeUInt32LE(body.length, 4);
    return Buffer.concat([head, body]);
}

/**
 * Inspect any media buffer.
 * @returns {Promise<{bytes:number, format:string|null, durationSec:number|null,
 *   bitrate:number|null, hasVideo:boolean, hasAudio:boolean,
 *   video:{codec,width,height,fps,pixelFormat}|null,
 *   audio:{codec,sampleRate,channels,bitrate}|null}>}
 * opts.probeWith: 'auto' (default) | 'ffmpeg' (force the no-ffprobe path)
 */
async function mediaInfo(buffer, opts = {}) {
    const lim = resolveLimits(opts);
    validateBuffer(buffer, lim);
    const animated = parseAnimatedWebp(buffer);
    if (animated) {
        return {
            bytes: buffer.length, format: 'webp', durationSec: animated.durationSec,
            bitrate: null, hasVideo: true, hasAudio: false, animated: true,
            frames: animated.frames,
            video: {
                codec: 'webp', width: animated.width, height: animated.height,
                fps: animated.durationSec ? Math.round(animated.frames / animated.durationSec * 100) / 100 : null,
                pixelFormat: null,
            },
            audio: null,
        };
    }
    return withTempDir(async dir => {
        const input = await writeInput(dir, buffer);
        const info = await probeFile(input, lim, opts);
        return { bytes: buffer.length, ...info };
    });
}

// ---------------------------------------------------------------------------
// Still images / frames
// ---------------------------------------------------------------------------

async function firstFrame(input, dir, lim, { maxSize, format = 'png', atSec = null, name = 'frame' }) {
    const isPng = format === 'png';
    const output = path.join(dir, `${name}.${isPng ? 'png' : 'jpg'}`);
    const args = [];
    if (atSec !== null && atSec > 0) args.push('-ss', String(atSec));
    args.push(...fileInput(input), '-map', '0:v:0', '-frames:v', '1',
        '-vf', `${scaleDownFilter(maxSize)},format=${isPng ? 'rgba' : 'rgb24'}`);
    if (!isPng) args.push('-q:v', '3');
    args.push(output);
    await runFfmpeg(args, lim);
    return output;
}

/**
 * WhatsApp sticker (static or animated WebP; any image works) -> PNG Buffer.
 * Animated stickers give their first frame. opts.maxSize default 1024.
 */
async function stickerToPng(buffer, opts = {}) {
    const lim = resolveLimits(opts);
    validateBuffer(buffer, lim);
    const maxSize = Math.round(clampNumber(opts.maxSize, 1024, 64, 4096));
    return withTempDir(async dir => {
        const input = await writeInput(dir, stillImageBuffer(buffer));
        ensureVideo(await probeFile(input, lim, opts));
        return readOutput(await firstFrame(input, dir, lim, { maxSize, format: 'png', name: 'sticker' }), lim);
    });
}

/**
 * One frame from a video as JPEG (default) or PNG Buffer.
 * opts: atSec (default 1, clamped inside the clip), format 'jpg'|'png',
 *       maxSize (default 1280).
 */
async function videoFrame(buffer, opts = {}) {
    const lim = resolveLimits(opts);
    validateBuffer(buffer, lim);
    const format = String(opts.format || 'jpg').toLowerCase();
    if (!['jpg', 'jpeg', 'png'].includes(format)) throw new MediaError('MEDIA_INVALID_OPTION', 'الصيغة يجب أن تكون jpg أو png');
    let atSec = Number(opts.atSec ?? opts.timeSec ?? opts.at ?? 1);
    if (!Number.isFinite(atSec) || atSec < 0) throw new MediaError('MEDIA_INVALID_OPTION', 'وقت الإطار غير صالح');
    const maxSize = Math.round(clampNumber(opts.maxSize, 1280, 64, 4096));
    return withTempDir(async dir => {
        const input = await writeInput(dir, stillImageBuffer(buffer));
        const info = await probeFile(input, lim, opts);
        ensureVideo(info);
        if (info.durationSec) atSec = Math.min(atSec, Math.max(0, info.durationSec - 0.05));
        // A seek past the last frame's timestamp yields no file at all, so
        // step backwards before giving up.
        const attempts = [...new Set([atSec, Math.max(0, atSec - 0.5), 0])];
        for (const at of attempts) {
            const file = await firstFrame(input, dir, lim, { maxSize, format: format === 'png' ? 'png' : 'jpg', atSec: at });
            const stat = await fsp.stat(file).catch(() => null);
            if (stat && stat.size > 0) return readOutput(file, lim);
        }
        throw new MediaError('MEDIA_PROCESS_FAILED', 'تعذّر استخراج أي إطار من الفيديو');
    });
}

// ---------------------------------------------------------------------------
// Image effects — Jimp when installed, identical ffmpeg filters otherwise
// ---------------------------------------------------------------------------

const IMAGE_EFFECTS = {
    gray: 'gray', grey: 'gray', grayscale: 'gray', greyscale: 'gray',
    blur: 'blur',
    invert: 'invert', negative: 'invert',
    sepia: 'sepia',
};

function ffmpegEffectFilter(effect, amount) {
    switch (effect) {
        case 'gray': // luma into every channel, alpha untouched
            return 'colorchannelmixer=.299:.587:.114:0:.299:.587:.114:0:.299:.587:.114:0:0:0:0:1';
        case 'sepia':
            return 'colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131:0:0:0:0:1';
        case 'invert':
            return 'negate';
        case 'blur':
            return `gblur=sigma=${amount}`;
        default:
            throw new MediaError('MEDIA_UNSUPPORTED', `تأثير غير مدعوم: ${effect}`);
    }
}

async function jimpEffect(pngBuffer, effect, amount) {
    const Jimp = loadJimp();
    if (!Jimp) throw new MediaError('MEDIA_DEPENDENCY_UNAVAILABLE', 'Jimp غير مثبّت');
    const img = await Jimp.read(pngBuffer);
    const call = (names, ...args) => {
        const name = names.find(n => typeof img[n] === 'function');
        if (!name) throw new MediaError('MEDIA_UNSUPPORTED', `Jimp لا يدعم ${names[0]}`);
        img[name](...args);
    };
    if (effect === 'gray') call(['greyscale', 'grayscale']);
    else if (effect === 'blur') call(['blur'], Math.max(1, Math.round(amount)));
    else if (effect === 'invert') call(['invert']);
    else if (effect === 'sepia') call(['sepia']);
    return img.getBuffer('image/png');
}

/**
 * Apply 'gray' | 'blur' | 'invert' | 'sepia' to an image (JPEG/PNG/WebP/...),
 * returns a PNG Buffer. The input is first decoded and capped by ffmpeg
 * (opts.maxSize, default 1600), then Jimp applies the effect when installed;
 * opts.engine 'auto' (default) falls back to ffmpeg filters, 'jimp' or
 * 'ffmpeg' force one engine. opts.amount = blur strength (0.5-20, default 5).
 */
async function imageEffect(buffer, effect, opts = {}) {
    const lim = resolveLimits(opts);
    validateBuffer(buffer, lim);
    const normalized = IMAGE_EFFECTS[String(effect || '').toLowerCase()];
    if (!normalized) throw new MediaError('MEDIA_UNSUPPORTED', `تأثير غير مدعوم: ${effect}`);
    const engine = String(opts.engine || 'auto').toLowerCase();
    if (!['auto', 'jimp', 'ffmpeg'].includes(engine)) throw new MediaError('MEDIA_INVALID_OPTION', 'engine يجب أن يكون auto أو jimp أو ffmpeg');
    const amount = clampNumber(opts.amount, 5, 0.5, 20);
    const maxSize = Math.round(clampNumber(opts.maxSize, 1600, 64, 4096));
    return withTempDir(async dir => {
        const input = await writeInput(dir, stillImageBuffer(buffer));
        ensureVideo(await probeFile(input, lim, opts));
        const pngFile = await firstFrame(input, dir, lim, { maxSize, format: 'png', name: 'decoded' });
        if (engine !== 'ffmpeg') {
            try {
                const out = await withTimeout(jimpEffect(await fsp.readFile(pngFile), normalized, amount), lim.timeoutMs);
                return checkOutputBuffer(out, lim);
            } catch (e) {
                if (engine === 'jimp' || e.code === 'MEDIA_TIMEOUT') throw e;
                // auto: Jimp missing or unhappy — the ffmpeg filters below
                // produce the same four effects.
            }
        }
        const output = path.join(dir, 'effect.png');
        await runFfmpeg([...fileInput(pngFile), '-vf', ffmpegEffectFilter(normalized, amount),
            '-frames:v', '1', output], lim);
        return readOutput(output, lim);
    });
}

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------

function mp3Args(input, output, opts, filter) {
    const kbps = Math.round(clampNumber(opts.bitrateKbps, 128, 64, 320));
    const args = [...fileInput(input), '-map', '0:a:0', '-vn'];
    if (filter) args.push('-af', filter);
    args.push('-c:a', 'libmp3lame', '-b:a', `${kbps}k`, output);
    return args;
}

/**
 * Extract the audio track of a video/audio file as an MP3 Buffer.
 * opts.bitrateKbps default 128. Throws MEDIA_NO_AUDIO when there is none.
 */
async function extractMp3(buffer, opts = {}) {
    const lim = resolveLimits(opts);
    validateBuffer(buffer, lim);
    return withTempDir(async dir => {
        const input = await writeInput(dir, buffer);
        ensureAudio(await probeFile(input, lim, opts));
        const output = path.join(dir, 'audio.mp3');
        await runFfmpeg(mp3Args(input, output, opts, null), lim);
        return readOutput(output, lim);
    });
}

/**
 * Audio effect -> MP3 Buffer:
 *   'speed'   opts.factor 0.5-2 (default 1.5), pitch preserved (atempo)
 *   'bass'    opts.gainDb -20..20 (default 10), low-shelf boost + limiter
 *   'reverse' whole clip reversed (max 300s, it is buffered in RAM)
 */
async function audioEffect(buffer, effect, opts = {}) {
    const lim = resolveLimits(opts);
    validateBuffer(buffer, lim);
    const name = String(effect || '').toLowerCase();
    let filter;
    let maxSec = LIMITS.maxDurationSec;
    if (name === 'speed') {
        const factor = Number(opts.factor ?? opts.rate ?? opts.speed ?? 1.5);
        if (!Number.isFinite(factor) || factor < 0.5 || factor > 2) {
            throw new MediaError('MEDIA_INVALID_OPTION', 'عامل السرعة يجب أن يكون بين 0.5 و 2');
        }
        filter = `atempo=${factor}`;
    } else if (name === 'bass') {
        const gain = Number(opts.gainDb ?? opts.gain ?? 10);
        if (!Number.isFinite(gain) || gain < -20 || gain > 20) {
            throw new MediaError('MEDIA_INVALID_OPTION', 'قوة الباس يجب أن تكون بين -20 و 20');
        }
        filter = `bass=g=${gain}:f=110:w=0.6,alimiter=limit=0.95`;
    } else if (name === 'reverse') {
        filter = 'areverse';
        maxSec = LIMITS.maxReverseSec;
    } else {
        throw new MediaError('MEDIA_UNSUPPORTED', `تأثير صوتي غير مدعوم: ${effect}`);
    }
    return withTempDir(async dir => {
        const input = await writeInput(dir, buffer);
        ensureAudio(await probeFile(input, lim, opts), maxSec);
        const output = path.join(dir, 'effect.mp3');
        await runFfmpeg(mp3Args(input, output, opts, filter), lim);
        return readOutput(output, lim);
    });
}

// ---------------------------------------------------------------------------
// Image -> PDF (hand-built, valid PDF 1.4; JPEG embedded with DCTDecode)
// ---------------------------------------------------------------------------

function parseJpeg(buffer) {
    if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
        throw new MediaError('MEDIA_PROCESS_FAILED', 'الناتج ليس JPEG صالحاً');
    }
    let i = 2;
    while (i + 4 <= buffer.length) {
        if (buffer[i] !== 0xff) { i++; continue; }
        let marker = buffer[i + 1];
        while (marker === 0xff && i + 2 < buffer.length) { i++; marker = buffer[i + 1]; }
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
        if (marker === 0xd9 || marker === 0xda) break;
        const length = buffer.readUInt16BE(i + 2);
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
            return {
                height: buffer.readUInt16BE(i + 5),
                width: buffer.readUInt16BE(i + 7),
                components: buffer[i + 9],
            };
        }
        i += 2 + length;
    }
    throw new MediaError('MEDIA_PROCESS_FAILED', 'تعذّرت قراءة أبعاد JPEG');
}

function buildPdf(jpeg, width, height, page) {
    const margin = 36;
    const availW = page.width - margin * 2;
    const availH = page.height - margin * 2;
    const scale = Math.min(availW / width, availH / height);
    const drawW = width * scale;
    const drawH = height * scale;
    const x = (page.width - drawW) / 2;
    const y = (page.height - drawH) / 2;
    const n = v => Math.round(v * 100) / 100;
    const content = Buffer.from(`q ${n(drawW)} 0 0 ${n(drawH)} ${n(x)} ${n(y)} cm /Im0 Do Q\n`, 'ascii');
    const objects = [
        Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'ascii'),
        Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>', 'ascii'),
        Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] ` +
            '/Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>', 'ascii'),
        Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`, 'ascii'),
            content, Buffer.from('endstream', 'ascii')]),
        Buffer.concat([
            Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
                `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, 'ascii'),
            jpeg,
            Buffer.from('\nendstream', 'ascii'),
        ]),
    ];
    const chunks = [Buffer.from('%PDF-1.4\n', 'ascii'), Buffer.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])];
    let offset = chunks.reduce((sum, c) => sum + c.length, 0);
    const offsets = [];
    objects.forEach((body, index) => {
        const head = Buffer.from(`${index + 1} 0 obj\n`, 'ascii');
        const tail = Buffer.from('\nendobj\n', 'ascii');
        offsets.push(offset);
        chunks.push(head, body, tail);
        offset += head.length + body.length + tail.length;
    });
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const off of offsets) xref += `${String(off).padStart(10, '0')} 00000 n \n`;
    xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`;
    chunks.push(Buffer.from(xref, 'ascii'));
    return Buffer.concat(chunks);
}

/**
 * Any image (JPEG/PNG/WebP/...) -> one-page PDF Buffer. The image is decoded,
 * flattened on white, capped (opts.maxSize, default 2000) and re-encoded as
 * JPEG by ffmpeg, then embedded losslessly into a hand-built PDF 1.4.
 * opts.pageSize: 'a4' (default) | 'letter'.
 */
async function imageToPdf(buffer, opts = {}) {
    const lim = resolveLimits(opts);
    validateBuffer(buffer, lim);
    const page = String(opts.pageSize || 'a4').toLowerCase() === 'letter'
        ? { width: 612, height: 792 } : { width: 595, height: 842 };
    const maxSize = Math.round(clampNumber(opts.maxSize, 2000, 64, 4096));
    return withTempDir(async dir => {
        const input = await writeInput(dir, stillImageBuffer(buffer));
        ensureVideo(await probeFile(input, lim, opts));
        const jpegFile = path.join(dir, 'page.jpg');
        // Flatten transparency on white instead of ffmpeg's black.
        await runFfmpeg([...fileInput(input), '-frames:v', '1',
            '-filter_complex',
            `[0:v]${scaleDownFilter(maxSize)},format=rgba,split[a][b];` +
            '[b]drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill[bg];' +
            '[bg][a]overlay=0:0,format=rgb24[out]',
            '-map', '[out]', '-q:v', '3', jpegFile], lim);
        const jpeg = await readOutput(jpegFile, lim);
        const { width, height } = parseJpeg(jpeg);
        return checkOutputBuffer(buildPdf(jpeg, width, height, page), lim);
    });
}

// ---------------------------------------------------------------------------
// Text files
// ---------------------------------------------------------------------------

const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.json', '.csv', '.tsv',
    '.log', '.srt', '.vtt', '.xml', '.yaml', '.yml', '.ini']);
const TEXT_MIMES = new Set(['application/json', 'application/xml', 'application/yaml', 'application/x-yaml']);

/**
 * Validate and decode a text file. When opts.filename and/or opts.mimeType
 * are given they must be on the whitelist (txt/md/json/csv/log/srt/vtt/xml/
 * yaml/ini, text/*); content must be strict UTF-8 (BOM stripped, no NUL or
 * binary control bytes). Limits: opts.maxBytes (default 512KB),
 * opts.maxChars (default 50000, extra text is cut and flagged).
 * @returns {Promise<{text:string, truncated:boolean, chars:number, bytes:number}>}
 */
async function textFileToText(buffer, opts = {}) {
    const maxBytes = clampNumber(opts.maxBytes ?? opts.maxInputBytes, LIMITS.maxTextBytes, 1, LIMITS.hardMaxTextBytes);
    if (!Buffer.isBuffer(buffer)) throw new MediaError('MEDIA_INVALID', 'المدخل يجب أن يكون Buffer');
    if (buffer.length === 0) throw new MediaError('MEDIA_INVALID', 'الملف فارغ');
    if (buffer.length > maxBytes) throw new MediaError('MEDIA_TOO_LARGE', 'الملف النصي أكبر من الحد المسموح');
    if (opts.filename) {
        const ext = path.extname(String(opts.filename)).toLowerCase();
        if (!TEXT_EXTENSIONS.has(ext)) throw new MediaError('MEDIA_UNSUPPORTED', `امتداد غير مسموح: ${ext || '(بدون امتداد)'}`);
    }
    if (opts.mimeType) {
        const mime = String(opts.mimeType).split(';')[0].trim().toLowerCase();
        if (!mime.startsWith('text/') && !TEXT_MIMES.has(mime)) {
            throw new MediaError('MEDIA_UNSUPPORTED', `نوع ملف غير مسموح: ${mime}`);
        }
    }
    let bytes = buffer;
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bytes = bytes.subarray(3);
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        throw new MediaError('MEDIA_INVALID', 'الملف ليس نصاً بترميز UTF-8 صالح');
    }
    if (text.includes('\0')) throw new MediaError('MEDIA_INVALID', 'الملف يحتوي بايتات ثنائية');
    const controls = (text.match(/[\x01-\x08\x0b\x0c\x0e-\x1a\x1c-\x1f\x7f]/g) || []).length;
    if (controls > Math.max(4, text.length * 0.01)) throw new MediaError('MEDIA_INVALID', 'الملف يبدو ثنائياً لا نصياً');
    text = text.replace(/\r\n?/g, '\n');
    const maxChars = Math.round(clampNumber(opts.maxChars, 50000, 1, 500000));
    const truncated = text.length > maxChars;
    return {
        text: truncated ? text.slice(0, maxChars) : text,
        truncated,
        chars: text.length,
        bytes: buffer.length,
    };
}

// ---------------------------------------------------------------------------
// Animated text sticker
// ---------------------------------------------------------------------------

const ARABIC_RE = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

const ARABIC_FONTS = [
    process.env.MAX_MEDIA_ARABIC_FONT,
    process.env.ARABIC_FONT_PATH,
    path.join(__dirname, '..', 'assets', 'fonts', 'NotoNaskhArabic-Bold.ttf'),
    path.join(__dirname, '..', 'assets', 'fonts', 'NotoSansArabic-Bold.ttf'),
    '/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf',
    '/usr/share/fonts/truetype/noto/NotoSansArabic-Bold.ttf',
    '/usr/share/fonts/truetype/noto/NotoKufiArabic-Bold.ttf',
    '/usr/share/fonts/opentype/noto/NotoNaskhArabic-Bold.ttf',
    '/usr/share/fonts/truetype/amiri/Amiri-Bold.ttf',
    '/usr/share/fonts/truetype/cairo/Cairo-Bold.ttf',
];
const LATIN_FONTS = [
    process.env.MAX_MEDIA_FONT,
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
    '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
];

function firstExisting(candidates) {
    for (const candidate of candidates) {
        if (candidate && fs.existsSync(candidate)) return candidate;
    }
    return null;
}

function escapeFilterValue(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'")
        .replace(/,/g, '\\,').replace(/\[/g, '\\[').replace(/\]/g, '\\]').replace(/;/g, '\\;');
}

function ffmpegColor(value, fallback) {
    const s = String(value || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return '0x' + s.slice(1);
    if (/^(white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|cyan|magenta)$/i.test(s)) return s.toLowerCase();
    if (s) throw new MediaError('MEDIA_INVALID_OPTION', `لون غير صالح: ${s}`);
    return fallback;
}

function wrapText(text, maxChars) {
    const lines = [];
    for (const paragraph of text.split('\n')) {
        let line = '';
        for (let word of paragraph.split(/\s+/).filter(Boolean)) {
            while (word.length > maxChars) { // one very long word: hard-split it
                if (line) { lines.push(line); line = ''; }
                lines.push(word.slice(0, maxChars));
                word = word.slice(maxChars);
            }
            if (!line) line = word;
            else if (line.length + 1 + word.length <= maxChars) line += ' ' + word;
            else { lines.push(line); line = word; }
        }
        if (line) lines.push(line);
    }
    return lines;
}

/**
 * Animated 512x512 WebP sticker with bouncing text, transparent by default.
 * Arabic is rendered only when a real Arabic font exists (opts.fontPath,
 * MAX_MEDIA_ARABIC_FONT, assets/fonts/, or a system Noto/Amiri/Cairo font);
 * ffmpeg's drawtext shaping (harfbuzz/fribidi) joins and orders the letters.
 * Without an Arabic font Arabic text throws MEDIA_FONT_UNAVAILABLE instead
 * of producing tofu boxes. opts: color ('#ffffff'), background
 * ('transparent' or a color), durationSec (1-4, default 2), fps (default 12),
 * fontPath. Text: 1-120 characters.
 */
async function animatedTextSticker(text, opts = {}) {
    const lim = resolveLimits(opts);
    const clean = String(text || '').replace(/\r\n?/g, '\n').trim();
    if (!clean) throw new MediaError('MEDIA_INVALID', 'النص فارغ');
    if (clean.length > 120) throw new MediaError('MEDIA_TOO_LARGE', 'النص أطول من 120 حرفاً');
    const isArabic = ARABIC_RE.test(clean);
    let font;
    if (opts.fontPath) {
        if (!fs.existsSync(opts.fontPath)) throw new MediaError('MEDIA_FONT_UNAVAILABLE', 'ملف الخط المحدد غير موجود');
        font = opts.fontPath;
    } else {
        font = isArabic ? firstExisting(ARABIC_FONTS)
            : (firstExisting(LATIN_FONTS) || firstExisting(ARABIC_FONTS));
        if (!font) {
            throw new MediaError('MEDIA_FONT_UNAVAILABLE',
                isArabic ? 'لا يوجد خط عربي على هذا النظام' : 'لا يوجد خط على هذا النظام');
        }
    }
    const color = ffmpegColor(opts.color, '0xffffff');
    const background = String(opts.background || 'transparent').toLowerCase() === 'transparent'
        ? 'black@0.0' : ffmpegColor(opts.background, 'black@0.0');
    const duration = clampNumber(opts.durationSec, 2, 1, 4);
    const fps = Math.round(clampNumber(opts.fps, 12, 6, 20));
    const fontSize = clean.length <= 16 ? 68 : clean.length <= 34 ? 56 : clean.length <= 70 ? 44 : 36;
    const lines = wrapText(clean, Math.max(6, Math.floor(450 / (fontSize * 0.52))));
    if (lines.length > 6) throw new MediaError('MEDIA_TOO_LARGE', 'النص طويل جداً على ملصق واحد');

    return withTempDir(async dir => {
        const textFile = path.join(dir, 'text.txt');
        await fsp.writeFile(textFile, lines.join('\n'), 'utf8');
        const drawtext = [
            `drawtext=fontfile=${escapeFilterValue(font)}`,
            `textfile=${escapeFilterValue(textFile)}`,
            'expansion=none',
            `fontsize=${fontSize}`,
            `fontcolor=${color}`,
            'borderw=5',
            'bordercolor=0x000000',
            'line_spacing=10',
            'x=(w-text_w)/2',
            'y=(h-text_h)/2+sin(2*PI*t*1.5)*22',
            'fix_bounds=1',
        ].join(':');
        const tries = [
            { q: 75, fps },
            { q: 55, fps: Math.min(fps, 10) },
            { q: 35, fps: Math.min(fps, 8) },
        ];
        let last = null;
        for (const t of tries) {
            const output = path.join(dir, 'sticker.webp');
            try {
                await runFfmpeg(['-f', 'lavfi', '-i', `color=c=${background}:s=512x512:r=${t.fps}:d=${duration}`,
                    '-vf', `format=rgba,${drawtext}`,
                    '-c:v', 'libwebp', '-loop', '0', '-an', '-lossless', '0',
                    '-compression_level', '6', '-q:v', String(t.q), '-preset', 'default',
                    '-f', 'webp', output], lim);
            } catch (e) {
                if (e.code === 'MEDIA_PROCESS_FAILED' && /drawtext|No such filter|font/i.test(e.detail || '')) {
                    throw new MediaError('MEDIA_UNSUPPORTED', 'ffmpeg على هذا النظام لا يدعم رسم النص (drawtext)', e.detail);
                }
                throw e;
            }
            last = await readOutput(output, lim);
            if (last.length <= LIMITS.maxStickerBytes) return last;
        }
        return last;
    });
}


// ---------------------------------------------------------------------------
// Local text images, inspired by the feature ideas in FantoX/Atlas-MD
// (MIT, Copyright (c) 2023 - FantoX). Clean reimplementation: no Atlas code,
// Canvas, external image API, embedded key, upload, or network access.
// ---------------------------------------------------------------------------

const LOGO_STYLES = Object.freeze({
    neon: { c0: '0x12002b', c1: '0x003b5c', text: '0x00f5ff', shadow: '0xff00cc' },
    fire: { c0: '0x1a0000', c1: '0x5c1000', text: '0xffd166', shadow: '0xff3d00' },
    ice: { c0: '0x001b33', c1: '0x005f73', text: '0xe0fbfc', shadow: '0x00b4d8' },
    gold: { c0: '0x171100', c1: '0x4a3200', text: '0xffd700', shadow: '0xb8860b' },
    violet: { c0: '0x16002b', c1: '0x3c096c', text: '0xe0aaff', shadow: '0x7b2cbf' },
});

function pickTextFont(text, opts = {}) {
    if (opts.fontPath) {
        if (!fs.existsSync(opts.fontPath)) throw new MediaError('MEDIA_FONT_UNAVAILABLE', 'ملف الخط المحدد غير موجود');
        return opts.fontPath;
    }
    const arabic = ARABIC_RE.test(text);
    const font = arabic ? firstExisting(ARABIC_FONTS) : (firstExisting(LATIN_FONTS) || firstExisting(ARABIC_FONTS));
    if (!font) throw new MediaError('MEDIA_FONT_UNAVAILABLE', arabic ? 'لا يوجد خط عربي على هذا النظام' : 'لا يوجد خط على هذا النظام');
    return font;
}

function textFilter(font, file, { size, color, x = '(w-text_w)/2', y, border = 4, shadow = null, spacing = 12 }) {
    const parts = [
        `drawtext=fontfile=${escapeFilterValue(font)}`,
        `textfile=${escapeFilterValue(file)}`,
        'expansion=none', `fontsize=${size}`, `fontcolor=${color}`,
        `borderw=${border}`, 'bordercolor=0x000000', `line_spacing=${spacing}`,
        `x=${x}`, `y=${y}`, 'fix_bounds=1', 'text_align=C',
    ];
    if (shadow) parts.push(`shadowcolor=${shadow}`, 'shadowx=4', 'shadowy=4');
    return parts.join(':');
}

function cleanImageText(value, max, label) {
    const text = String(value || '').replace(/\r\n?/g, '\n').trim();
    if (!text) throw new MediaError('MEDIA_INVALID', `${label} فارغ`);
    if (text.length > max) throw new MediaError('MEDIA_TOO_LARGE', `${label} أطول من ${max} حرفاً`);
    return text;
}

/** 1024x576 local gradient name logo. Styles: neon, fire, ice, gold, violet. */
async function logoImage(name, opts = {}) {
    const lim = resolveLimits(opts);
    const main = cleanImageText(name, 40, 'الاسم').replace(/\n+/g, ' ');
    const tagline = String(opts.tagline || '').trim().replace(/\s+/g, ' ');
    if (tagline.length > 60) throw new MediaError('MEDIA_TOO_LARGE', 'الوصف أطول من 60 حرفاً');
    const style = LOGO_STYLES[opts.style] || LOGO_STYLES.neon;
    const font = pickTextFont(main + tagline, opts);
    const size = main.length <= 10 ? 118 : main.length <= 18 ? 92 : main.length <= 28 ? 68 : 52;
    return withTempDir(async dir => {
        const mainFile = path.join(dir, 'main.txt');
        await fsp.writeFile(mainFile, main, 'utf8');
        const filters = ['drawbox=x=18:y=18:w=iw-36:h=ih-36:color=white@0.45:t=3',
            textFilter(font, mainFile, { size, color: style.text, y: tagline ? '(h-text_h)/2-45' : '(h-text_h)/2', border: 6, shadow: style.shadow })];
        if (tagline) {
            const tagFile = path.join(dir, 'tag.txt');
            await fsp.writeFile(tagFile, tagline, 'utf8');
            filters.push(textFilter(font, tagFile, { size: 40, color: '0xffffff', y: 'h/2+95', border: 3 }));
        }
        const output = path.join(dir, 'logo.png');
        await runFfmpeg(['-f', 'lavfi', '-i', `gradients=s=1024x576:c0=${style.c0}:c1=${style.c1}:x0=0:y0=0:x1=1024:y1=576:d=1:r=1`,
            '-vf', filters.join(','), '-frames:v', '1', '-f', 'image2', output], lim);
        return readOutput(output, lim);
    });
}

/** 1024x640 private, local quote card; the text is never uploaded. */
async function quoteCard(text, opts = {}) {
    const lim = resolveLimits(opts);
    const clean = cleanImageText(text, 280, 'الاقتباس');
    const author = String(opts.author || '').trim().replace(/\s+/g, ' ');
    if (author.length > 50) throw new MediaError('MEDIA_TOO_LARGE', 'اسم القائل أطول من 50 حرفاً');
    const font = pickTextFont(clean + author, opts);
    const size = clean.length <= 70 ? 58 : clean.length <= 150 ? 46 : 38;
    const lines = wrapText(clean, Math.max(12, Math.floor(850 / (size * 0.52))));
    if (lines.length > 8) throw new MediaError('MEDIA_TOO_LARGE', 'الاقتباس طويل جداً على بطاقة واحدة');
    return withTempDir(async dir => {
        const textFile = path.join(dir, 'quote.txt');
        await fsp.writeFile(textFile, lines.join('\n'), 'utf8');
        const filters = ['drawbox=x=24:y=24:w=iw-48:h=ih-48:color=0xd4af37@0.8:t=3',
            textFilter(font, textFile, { size, color: '0xffffff', y: author ? '(h-text_h)/2-35' : '(h-text_h)/2', border: 2, spacing: 16 })];
        if (author) {
            const authorFile = path.join(dir, 'author.txt');
            await fsp.writeFile(authorFile, author, 'utf8');
            filters.push(textFilter(font, authorFile, { size: 36, color: '0xd4af37', y: 'h-105', border: 2 }));
        }
        const output = path.join(dir, 'quote.png');
        await runFfmpeg(['-f', 'lavfi', '-i', 'gradients=s=1024x640:c0=0x0b1020:c1=0x24143d:x0=0:y0=0:x1=1024:y1=640:d=1:r=1',
            '-vf', filters.join(','), '-frames:v', '1', '-f', 'image2', output], lim);
        return readOutput(output, lim);
    });
}

/** Add local top/bottom meme text to one image, without uploading it. */
async function memeImage(buffer, opts = {}) {
    const lim = resolveLimits(opts);
    validateBuffer(buffer, lim);
    const top = String(opts.top || '').trim().replace(/\s+/g, ' ');
    const bottom = String(opts.bottom || '').trim().replace(/\s+/g, ' ');
    if (!top && !bottom) throw new MediaError('MEDIA_INVALID', 'النص فارغ');
    if (top.length > 80 || bottom.length > 80) throw new MediaError('MEDIA_TOO_LARGE', 'كل سطر ميم بحد أقصى 80 حرفاً');
    const font = pickTextFont(top + bottom, opts);
    return withTempDir(async dir => {
        const input = await writeInput(dir, stillImageBuffer(buffer));
        const video = ensureVideo(await probeFile(input, lim, opts));
        const w = video.width || 1024, h = video.height || 1024;
        const scale = Math.min(1024 / w, 1024 / h, 3);
        const outW = Math.max(240, Math.round(w * scale)), outH = Math.max(240, Math.round(h * scale));
        const filters = [`scale=${outW}:${outH}`];
        for (const [name, value, y] of [['top', top, '24'], ['bottom', bottom, 'h-text_h-24']]) {
            if (!value) continue;
            const file = path.join(dir, name + '.txt');
            const size = Math.max(24, Math.round(outW / (value.length <= 24 ? 18 : value.length <= 48 ? 23 : 30)));
            await fsp.writeFile(file, wrapText(value, Math.max(10, Math.floor((outW - 50) / (size * 0.52)))).join('\n'), 'utf8');
            filters.push(textFilter(font, file, { size, color: '0xffffff', y, border: Math.max(3, Math.round(size / 10)) }));
        }
        const output = path.join(dir, 'meme.png');
        await runFfmpeg([...fileInput(input), '-map', '0:v:0', '-vf', filters.join(','), '-frames:v', '1', '-f', 'image2', output], lim);
        return readOutput(output, lim);
    });
}

/** What this machine can actually do — check before offering a command. */
function mediaCapabilities() {
    return {
        ffmpeg: FFMPEG,
        ffprobe: FFPROBE,
        jimp: jimpInstalled(),
        arabicFont: firstExisting(ARABIC_FONTS),
        latinFont: firstExisting(LATIN_FONTS),
        imageEffects: ['gray', 'blur', 'invert', 'sepia'],
        audioEffects: ['speed', 'bass', 'reverse'],
    };
}

module.exports = {
    mediaInfo,
    stickerToPng,
    videoFrame,
    extractMp3,
    imageEffect,
    audioEffect,
    imageToPdf,
    textFileToText,
    animatedTextSticker,
    logoImage,
    quoteCard,
    memeImage,
    LOGO_STYLES,
    mediaCapabilities,
    MediaError,
    LIMITS,
};
