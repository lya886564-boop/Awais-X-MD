const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const ffmpeg = require('fluent-ffmpeg');
const crypto = require('crypto');

// Use system ffmpeg first (needed on Termux/Android), else bundled ffmpeg-static
(function pickFfmpeg() {
    if (process.env.FFMPEG_PATH) return ffmpeg.setFfmpegPath(process.env.FFMPEG_PATH);
    try {
        require('child_process').execSync('ffmpeg -version', { stdio: 'ignore' });
        return; // system ffmpeg is in PATH
    } catch {}
    try { ffmpeg.setFfmpegPath(require('ffmpeg-static')); } catch {}
})();

/**
 * Convert audio buffer to MP3
 * @param {Buffer} buffer 
 * @param {string} ext 
 * @returns {Promise<Buffer>}
 */
async function toAudio(buffer, ext) {
    const tmpDir = path.join(__dirname, '../temp');
    if (!fsSync.existsSync(tmpDir)) await fs.mkdir(tmpDir, { recursive: true });
    
    const id = crypto.randomBytes(8).toString('hex');
    const inputPath = path.join(tmpDir, `${id}_in.${ext}`);
    const outputPath = path.join(tmpDir, `${id}_out.mp3`);
    
    try {
        await fs.writeFile(inputPath, buffer);
        
        await new Promise((resolve, reject) => {
            ffmpeg(inputPath)
                .toFormat('mp3')
                .on('end', resolve)
                .on('error', reject)
                .save(outputPath);
        });
        
        const outputBuffer = await fs.readFile(outputPath);
        return outputBuffer;
    } finally {
        // Cleanup
        try {
            if (fsSync.existsSync(inputPath)) await fs.unlink(inputPath);
            if (fsSync.existsSync(outputPath)) await fs.unlink(outputPath);
        } catch (e) {
            console.error('Cleanup error:', e);
        }
    }
}

const DEFAULT_STICKER_SECONDS = 6;
const MAX_STICKER_SECONDS = 10;

// A dotted pair is a RANGE, never a decimal: 7.12 = second 7 to second 12,
// and 1.10 = second 1 to second 10. Also accepts 7-12, "7 12", 1:10-1:15,
// Arabic-Indic digits, a single start (22 or 1:22), or no argument.
function parseClipRange(input) {
    let s = String(input || '')
        .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/٫/g, '.')
        .replace(/[–—]/g, '-')
        .trim()
        .replace(/^من\s+/, '')
        .replace(/\s+(?:إلى|الى|لحد|حتى)\s+/g, '-');
    if (!s) return { start: 0, end: null, duration: DEFAULT_STICKER_SECONDS, explicit: false, isRange: false };

    const parseTime = (token, allowDecimal) => {
        token = String(token || '').trim();
        let m = token.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?(?:\.(\d{1,3}))?$/);
        if (m) {
            const frac = m[4] ? Number('0.' + m[4]) : 0;
            if (m[3] !== undefined) {
                if (Number(m[2]) >= 60 || Number(m[3]) >= 60) return null;
                return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + frac;
            }
            if (Number(m[2]) >= 60) return null;
            return Number(m[1]) * 60 + Number(m[2]) + frac;
        }
        if (!(allowDecimal ? /^\d+(?:\.\d+)?$/ : /^\d+$/).test(token)) return null;
        return Number(token);
    };

    let parts = null;
    if (/^\d+\.\d+$/.test(s)) parts = s.split('.'); // 7.12, not 7.12 seconds
    else if (s.includes('-')) parts = s.split('-');
    else if (s.includes(',')) parts = s.split(',');
    else if (/\s/.test(s)) parts = s.split(/\s+/);

    if (parts) {
        if (parts.length !== 2) return { error: 'invalid' };
        const start = parseTime(parts[0], true);
        const end = parseTime(parts[1], true);
        if (start === null || end === null) return { error: 'invalid' };
        if (end <= start) return { error: 'range', start, end };
        const duration = end - start;
        if (duration > MAX_STICKER_SECONDS + 1e-9) return { error: 'too_long', start, end, duration };
        return { start, end, duration, explicit: true, isRange: true };
    }

    const start = parseTime(s, false);
    if (start === null) return { error: 'invalid' };
    return { start, end: null, duration: DEFAULT_STICKER_SECONDS, explicit: true, isRange: false };
}

// Clamp an end past the media to the media end; a start at/past the end is an error.
function resolveClip(clip, mediaDuration) {
    const c = clip && !clip.error ? clip : parseClipRange('');
    const start = Math.max(0, Number(c.start) || 0);
    let duration = Math.min(MAX_STICKER_SECONDS, Math.max(0.1, Number(c.duration) || DEFAULT_STICKER_SECONDS));
    const dur = Number(mediaDuration);
    if (Number.isFinite(dur) && dur > 0) {
        if (start >= dur) throw new Error('START_BEYOND_DURATION:' + Math.floor(dur * 10) / 10);
        duration = Math.min(duration, dur - start);
    }
    return { ...c, start, duration, end: start + duration };
}

function probeDurationSec(filePath) {
    return new Promise(resolve => {
        ffmpeg.ffprobe(filePath, (err, data) => {
            const d = err ? null : Number(data?.format?.duration);
            resolve(Number.isFinite(d) && d > 0 ? d : null);
        });
    });
}

module.exports = {
    toAudio,
    toSticker,
    parseClipRange,
    resolveClip,
    probeDurationSec,
    DEFAULT_STICKER_SECONDS,
    MAX_STICKER_SECONDS
};

/**
 * Convert an image or video buffer to a WhatsApp sticker (WebP, max 512x512).
 * Video -> animated WebP for opts.clip (default first 6 seconds, max 10), looping. Image -> static WebP.
 * NOTE: WebP stickers carry NO audio — WhatsApp's own video stickers are silent too.
 * @param {Buffer} buffer
 * @param {boolean} isVideo
 * @returns {Promise<Buffer>} webp buffer (<= 500KB when possible)
 */
async function toSticker(buffer, isVideo, opts = {}) {
    const tmpDir = path.join(__dirname, '../temp');
    if (!fsSync.existsSync(tmpDir)) await fs.mkdir(tmpDir, { recursive: true });

    const id = crypto.randomBytes(8).toString('hex');
    const inputPath = path.join(tmpDir, `${id}_in.${isVideo ? 'mp4' : 'jpg'}`);
    const outputPath = path.join(tmpDir, `${id}_out.webp`);

    try {
        await fs.writeFile(inputPath, buffer);

        if (isVideo) {
            // Cut the exact selected segment (e.g. 7.12 = 7s..12s). If the
            // WebP is too large, lower fps/quality/size -- never shorten it.
            const clip = resolveClip(opts.clip, await probeDurationSec(inputPath));
            if (typeof opts.onClip === 'function') opts.onClip(clip);
            const tries = [
                { fps: 15, q: 70, size: 512 },
                { fps: 12, q: 55, size: 512 },
                { fps: 10, q: 45, size: 512 },
                { fps: 8, q: 35, size: 512 },
                { fps: 6, q: 28, size: 512 },
                { fps: 5, q: 20, size: 512 },
                { fps: 4, q: 15, size: 384 },
                { fps: 4, q: 10, size: 320 }
            ];
            for (const t of tries) {
                await new Promise((resolve, reject) => {
                    ffmpeg(inputPath)
                        .inputOptions(clip.start ? ['-ss', String(clip.start)] : [])
                        .outputOptions(['-t', String(clip.duration)])
                        .videoFilters([`scale=${t.size}:${t.size}:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=${t.fps},format=rgba`])
                        .outputOptions(['-c:v libwebp', '-loop 0', '-an', '-lossless 0', '-compression_level 6', `-q:v ${t.q}`, '-preset default'])
                        .toFormat('webp')
                        .on('end', resolve).on('error', reject).save(outputPath);
                });
                const out = await fs.readFile(outputPath);
                if (out.length <= 500 * 1024) return out;
            }
            return await fs.readFile(outputPath);
        }

        await new Promise((resolve, reject) => {
            ffmpeg(inputPath)
                .videoFilters(['scale=512:512:force_original_aspect_ratio=decrease:force_divisible_by=2'])
                .outputOptions(['-c:v libwebp', '-lossless 0', '-q:v 80'])
                .toFormat('webp')
                .on('end', resolve).on('error', reject).save(outputPath);
        });
        return await fs.readFile(outputPath);
    } finally {
        // Cleanup
        try {
            if (fsSync.existsSync(inputPath)) await fs.unlink(inputPath);
            if (fsSync.existsSync(outputPath)) await fs.unlink(outputPath);
        } catch (e) {
            console.error('Cleanup error:', e);
        }
    }
}
