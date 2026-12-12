'use strict';

/**
 * YouTube download engine (safe, bounded version).
 *
 * Public API kept compatible with the previous module:
 *   search(query)
 *   download('audio'|'video', url, log?, quality?, options?)
 *     -> { ok:true, buffer, title, source, qualityLabel, duration }
 *     -> { ok:false, error:{code,messageAr}, errors:[{code,messageAr,source}],
 *          errorMessages:[string] }
 *
 * Safety and resource rules:
 * - One active download in this process (plus a small, timed queue), even
 *   if the command layer allows more callers. This matters on a 256 MB host.
 * - One overall deadline for probe + every extractor/attempt after the
 *   caller leaves the queue; queue waiting has its own separate timeout.
 * - Metadata is probed before media bytes are requested. Private,
 *   restricted, DRM, live/upcoming, over-long and known over-size items are
 *   rejected before download. No cookies, accounts or extractor config.
 * - Formats are selected from the probe by explicit format id, capped by
 *   requested height and byte limit. qualityLabel is the actual selected
 *   height, never merely the requested label.
 * - yt-dlp is used only when already installed (YTDLP_PATH or PATH). No
 *   executable is downloaded at runtime: an official checksum could not be
 *   verified from a primary source during this fix, so installation belongs
 *   in the image/host setup. TLS certificate verification stays enabled.
 * - The old third-party download APIs and public Invidious/Piped/Cobalt
 *   instances were removed. They returned arbitrary URLs, which was an SSRF
 *   and reliability problem. The only fallback is the already-declared
 *   ytdl-core dependency, called with a normalized YouTube video URL.
 * - FFmpeg resolution is FFMPEG_PATH, then system PATH, then ffmpeg-static.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
    DownloadError,
    toStructuredError,
    createDeadline,
    ConcurrencyGate,
    SharedPromiseCache,
    resolveExecutable,
    isExecutableFile,
    runProcess,
    withDeadline,
    collectStream,
    isAllowedHttpsUrl
} = require('./download-core');

const LIMITS = Object.freeze({
    // Lower than the old 50/64 MB: the result must coexist with Node,
    // Baileys and WhatsApp encryption copies on a small host.
    audioMaxBytes: 24 * 1024 * 1024,
    videoMaxBytes: 48 * 1024 * 1024,
    videoInlineMaxBytes: 16 * 1024 * 1024,
    audioMinBytes: 5 * 1024,
    videoMinBytes: 20 * 1024,
    maxAudioSeconds: 60 * 60,
    maxVideoSeconds: 30 * 60,
    audioTotalTimeoutMs: 180 * 1000,
    videoTotalTimeoutMs: 270 * 1000,
    queueTimeoutMs: 120 * 1000,
    maxActiveDownloads: 1,
    maxQueuedDownloads: 2
});

// Kept as an export for old callers/tests. Intentionally empty: arbitrary
// third-party download providers are no longer used.
const PROVIDERS = Object.freeze([]);
const QUALITY_HEIGHTS = Object.freeze({ low: 360, medium: 1080, high: 1440 });
const LEGACY_MEDIA_HOSTS = Object.freeze(['.googlevideo.com']);

const downloadGate = new ConcurrencyGate({
    maxActive: LIMITS.maxActiveDownloads,
    maxQueued: LIMITS.maxQueuedDownloads
});
const ytdlpCheckCache = new SharedPromiseCache({ failureTtlMs: 2 * 60 * 1000 });

// Optional packages are loaded lazily so importing this file neither runs a
// version command nor pays the extractor libraries' startup cost.
const optionalDeps = new Map();
function optionalRequire(name) {
    if (!optionalDeps.has(name)) {
        try { optionalDeps.set(name, require(name)); }
        catch (e) { optionalDeps.set(name, null); }
    }
    return optionalDeps.get(name);
}

function dependency(options, key, packageName) {
    const deps = (options && options.deps) || {};
    if (Object.prototype.hasOwnProperty.call(deps, key)) return deps[key];
    return packageName ? optionalRequire(packageName) : undefined;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const asNumber = value => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
};

// ── URL helpers ────────────────────────────────────────────────
const YT_RE = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^\s]*&)?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i;

function extractVideoId(text) {
    const match = String(text || '').match(YT_RE);
    return match ? match[1] : null;
}

function normalizeUrl(text) {
    const id = extractVideoId(text);
    return id ? `https://www.youtube.com/watch?v=${id}` : null;
}

function thumbnailFor(id) {
    return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
}

// ── Search ─────────────────────────────────────────────────────
async function search(query, options = {}) {
    const yts = dependency(options, 'yts', 'yt-search');
    if (!yts || !String(query || '').trim()) return null;
    const deadline = options.deadline || createDeadline(options.totalTimeoutMs || 25000);

    for (let attempt = 0; attempt < 2 && !deadline.expired(); attempt++) {
        try {
            const result = await withDeadline(yts(String(query)), deadline, {
                timeoutMs: 15000,
                source: 'yt-search'
            });
            const list = (result && result.videos) || [];
            const video = list.find(item => item && normalizeUrl(item.url) && item.seconds > 0)
                || list.find(item => item && normalizeUrl(item.url));
            if (!video) return null;
            return {
                url: normalizeUrl(video.url),
                title: video.title || '',
                thumbnail: video.thumbnail || thumbnailFor(extractVideoId(video.url)),
                duration: video.timestamp || '',
                seconds: asNumber(video.seconds),
                author: (video.author && video.author.name) || ''
            };
        } catch (e) {
            if (attempt === 0 && deadline.remainingMs() > 2000) await sleep(500);
        }
    }
    return null;
}

// ── Legacy response parsing, now host-restricted ───────────────
// These exports remain for compatibility, but a returned media URL is only
// accepted over HTTPS from googlevideo.com or one of its subdomains.
const SKIP_KEY = /thumb|image|img|cover|poster|avatar|channel|author|icon|logo|banner/i;
const GOOD_KEY = /download|dl|link|url|file|mp3|mp4|audio|video|stream/i;

function pickDownloadUrl(data, ytUrl) {
    const found = [];
    const walk = (node, key, depth) => {
        if (node == null || depth > 7) return;
        if (typeof node === 'string') {
            const value = node.trim();
            if (SKIP_KEY.test(key) || !isAllowedHttpsUrl(value, LEGACY_MEDIA_HOSTS)) return;
            if (ytUrl && value === ytUrl) return;
            if (/\.(jpe?g|png|webp|gif|svg)(\?|#|$)/i.test(value)) return;
            let score = 0;
            if (GOOD_KEY.test(key)) score += 2;
            if (/\.(mp3|mp4|m4a|webm|opus|aac)(\?|#|$)/i.test(value)) score += 3;
            found.push({ url: value, score });
            return;
        }
        if (Array.isArray(node)) { node.forEach(item => walk(item, key, depth + 1)); return; }
        if (typeof node === 'object') {
            for (const childKey of Object.keys(node)) walk(node[childKey], childKey, depth + 1);
        }
    };
    walk(data, '', 0);
    found.sort((a, b) => b.score - a.score);
    return found.length ? found[0].url : null;
}

function pickTitle(data) {
    const queue = [[data, 0]];
    while (queue.length) {
        const [node, depth] = queue.shift();
        if (!node || typeof node !== 'object' || depth > 5) continue;
        if (!Array.isArray(node) && typeof node.title === 'string' && node.title.trim()) {
            return node.title.trim();
        }
        for (const key of Object.keys(node)) queue.push([node[key], depth + 1]);
    }
    return '';
}

function parseApiResponse(data, ytUrl) {
    if (data == null) return null;
    if (typeof data === 'string') {
        const value = data.trim();
        return isAllowedHttpsUrl(value, LEGACY_MEDIA_HOSTS) ? { dl: value, title: '' } : null;
    }
    if (data.status === false || data.success === false || data.ok === false) {
        throw new DownloadError('SOURCE_FAILED', {
            detail: String(data.message || data.error || 'status false').slice(0, 120)
        });
    }
    const dl = pickDownloadUrl(data, ytUrl);
    return dl ? { dl, title: pickTitle(data) } : null;
}

// ── Media validation ───────────────────────────────────────────
function isMedia(buffer, kind) {
    if (!Buffer.isBuffer(buffer)) return false;
    const min = kind === 'audio' ? LIMITS.audioMinBytes : LIMITS.videoMinBytes;
    if (buffer.length < min) return false;

    const ascii = (start, end) => buffer.toString('latin1', start, end);
    const isMp4Family = buffer.length > 12 && ascii(4, 8) === 'ftyp';
    const isEbml = buffer.length > 4 && buffer.readUInt32BE(0) === 0x1a45dfa3; // WebM/Matroska
    if (kind === 'video') {
        return isMp4Family || isEbml || (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'AVI ');
    }
    return isMp4Family || isEbml
        || ascii(0, 3) === 'ID3'
        || ascii(0, 4) === 'OggS'
        || ascii(0, 4) === 'fLaC'
        || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0); // MP3/ADTS frame
}

function maxBytesFor(kind) {
    return kind === 'audio' ? LIMITS.audioMaxBytes : LIMITS.videoMaxBytes;
}

function normalizeQuality(quality) {
    return QUALITY_HEIGHTS[quality] ? quality : 'low';
}

// ── Installed tools ────────────────────────────────────────────
function resolveFfmpegPath(options = {}) {
    const injected = dependency(options, 'ffmpegPath');
    if (injected !== undefined) return isExecutableFile(injected) ? injected : null;
    return resolveExecutable({
        env: options.env || process.env,
        envName: 'FFMPEG_PATH',
        name: 'ffmpeg',
        bundledPath: () => require('ffmpeg-static')
    });
}

/**
 * Return an already-installed yt-dlp path, or null. Concurrent callers share
 * one --version check. A configured but invalid YTDLP_PATH is respected as a
 * configuration error instead of silently selecting a different binary.
 */
async function ensureYtdlp(options = {}) {
    const injected = dependency(options, 'ytdlpPath');
    if (injected !== undefined) return isExecutableFile(injected) ? injected : null;

    const env = options.env || process.env;
    const cacheKey = env.YTDLP_PATH ? `configured:${env.YTDLP_PATH}` : `path:${env.PATH || ''}`;
    const deadline = options.deadline || createDeadline(30000);
    return ytdlpCheckCache.get(cacheKey, async () => {
        const binary = resolveExecutable({ env, envName: 'YTDLP_PATH', name: 'yt-dlp' });
        if (!binary) return null;
        try {
            await runProcess(binary, ['--version'], {
                deadline,
                timeoutMs: 30000,
                maxStdoutBytes: 4096,
                maxStderrBytes: 4096,
                source: 'yt-dlp',
                env
            });
            return binary;
        } catch (e) {
            return null;
        }
    });
}

// ── Probe validation and error classification ──────────────────
function validateMetadata(metadata, kind, source) {
    if (!metadata || typeof metadata !== 'object') {
        throw new DownloadError('SOURCE_FAILED', { source, terminal: true });
    }
    const availability = String(metadata.availability || '').toLowerCase();
    if (['private', 'premium_only', 'subscriber_only', 'needs_auth'].includes(availability)
        || metadata.is_private || metadata.has_drm || metadata.drm
        || asNumber(metadata.age_limit) >= 18) {
        throw new DownloadError('PRIVATE_OR_RESTRICTED', { source, terminal: true });
    }
    if (availability && !['public', 'unlisted'].includes(availability)) {
        throw new DownloadError('PRIVATE_OR_RESTRICTED', { source, terminal: true });
    }
    const liveStatus = String(metadata.live_status || '').toLowerCase();
    if (metadata.is_live || ['is_live', 'is_upcoming'].includes(liveStatus)) {
        throw new DownloadError('LIVE_NOT_SUPPORTED', { source, terminal: true });
    }
    const duration = asNumber(metadata.duration);
    if (!duration || duration <= 0) {
        throw new DownloadError('SOURCE_FAILED', {
            source,
            terminal: true,
            messageAr: 'تعذر معرفة مدة المحتوى قبل التحميل، لذلك توقف التحميل بأمان.'
        });
    }
    const maxSeconds = kind === 'audio' ? LIMITS.maxAudioSeconds : LIMITS.maxVideoSeconds;
    if (duration > maxSeconds) throw new DownloadError('TOO_LONG', { source, terminal: true });
    return {
        title: String(metadata.title || '').trim(),
        duration,
        id: String(metadata.id || '')
    };
}

function classifySourceError(error, source) {
    if (error instanceof DownloadError
        && !['PROCESS_FAILED', 'UNKNOWN'].includes(error.code)) return error;
    const detail = String((error && (error.detail || error.message)) || error || '').slice(0, 500);
    const text = detail.toLowerCase();
    const make = (code, terminal = false) => new DownloadError(code, { source, detail, terminal, cause: error });

    if (/private|sign in|login required|age.restrict|members.only|premium|subscriber|\bdrm\b|cookies/.test(text)) {
        return make('PRIVATE_OR_RESTRICTED', true);
    }
    if (/video unavailable|not available|removed|deleted|404|copyright|blocked it/.test(text)) {
        return make('NOT_FOUND_OR_UNAVAILABLE', true);
    }
    if (/is live|live event|premiere|upcoming/.test(text)) return make('LIVE_NOT_SUPPORTED', true);
    if (/larger than|max-filesize|too large|file is bigger/.test(text)) return make('TOO_LARGE');
    if (/requested format|format is not available|no video formats|no formats/.test(text)) return make('NO_FORMAT');
    if (/timed out|timeout|network|connection|dns|name resolution|502|503|504|429|econn|enotfound|socket/.test(text)) {
        return make('NETWORK');
    }
    return make('SOURCE_FAILED');
}

// ── yt-dlp format selection from probe data ────────────────────
function formatSize(format, duration, audioOnly) {
    const known = asNumber(format.filesize) || asNumber(format.filesize_approx) || asNumber(format.contentLength);
    if (known > 0) return known;
    const kbps = audioOnly
        ? (asNumber(format.abr) || asNumber(format.audioBitrate) || asNumber(format.tbr))
        : asNumber(format.tbr);
    return kbps > 0 && duration > 0 ? Math.ceil(duration * kbps * 125) : 0;
}

function hasCodec(value) {
    return Boolean(value && String(value).toLowerCase() !== 'none');
}

function usableYtdlpFormat(format) {
    if (!format || format.format_id == null || format.has_drm || format.drm) return false;
    if (/drm|storyboard/i.test(String(format.format_note || ''))) return false;
    const protocol = String(format.protocol || 'https').toLowerCase();
    return /^(https?|m3u8(?:_native)?|http_dash_segments)$/.test(protocol);
}

function audioFormats(formats, duration, maxBytes, extensions) {
    return formats
        .filter(usableYtdlpFormat)
        .filter(format => hasCodec(format.acodec) && !hasCodec(format.vcodec))
        .filter(format => extensions.includes(String(format.ext || '').toLowerCase()))
        .map(format => ({ format, bytes: formatSize(format, duration, true) }))
        .filter(item => !item.bytes || item.bytes <= maxBytes)
        .sort((a, b) => {
            const extRank = item => ['m4a', 'mp4', 'mp3', 'opus', 'webm', 'ogg'].indexOf(String(item.format.ext).toLowerCase());
            const abr = item => Math.min(192, asNumber(item.format.abr) || asNumber(item.format.tbr));
            return (extRank(a) - extRank(b)) || (abr(b) - abr(a)) || ((b.bytes || 0) - (a.bytes || 0));
        });
}

function selectYtdlpCandidates(metadata, kind, quality, options = {}) {
    const formats = Array.isArray(metadata.formats) ? metadata.formats : [];
    const duration = asNumber(metadata.duration);
    const maxBytes = maxBytesFor(kind);

    if (kind === 'audio') {
        return audioFormats(formats, duration, maxBytes, ['m4a', 'mp4', 'mp3', 'opus', 'webm', 'ogg'])
            .slice(0, 3)
            .map(item => ({
                format: String(item.format.format_id),
                qualityLabel: '',
                estimatedBytes: item.bytes,
                merged: false
            }));
    }

    const heightCap = QUALITY_HEIGHTS[normalizeQuality(quality)];
    const candidates = [];
    const videoFormats = formats
        .filter(usableYtdlpFormat)
        .filter(format => hasCodec(format.vcodec)
            && String(format.ext || '').toLowerCase() === 'mp4'
            && asNumber(format.height) > 0
            && asNumber(format.height) <= heightCap);

    for (const format of videoFormats) {
        const height = asNumber(format.height);
        const bytes = formatSize(format, duration, false);
        if (hasCodec(format.acodec)) {
            if (!bytes || bytes <= maxBytes) {
                candidates.push({
                    format: String(format.format_id),
                    height,
                    qualityLabel: `${height}p`,
                    estimatedBytes: bytes,
                    merged: false,
                    codecRank: /^avc|^h264/i.test(String(format.vcodec)) ? 0 : 1,
                    bitrate: asNumber(format.tbr)
                });
            }
            continue;
        }
        if (!options.ffmpegPath || (bytes && bytes >= maxBytes)) continue;
        const audioBudget = bytes ? maxBytes - bytes : maxBytes;
        const audio = audioFormats(formats, duration, audioBudget, ['m4a', 'mp4'])[0];
        if (!audio) continue;
        const total = bytes && audio.bytes ? bytes + audio.bytes : 0;
        if (total && total > maxBytes) continue;
        candidates.push({
            format: `${format.format_id}+${audio.format.format_id}`,
            height,
            qualityLabel: `${height}p`,
            estimatedBytes: total,
            merged: true,
            codecRank: /^avc|^h264/i.test(String(format.vcodec)) ? 0 : 1,
            bitrate: asNumber(format.tbr)
        });
    }

    candidates.sort((a, b) => (b.height - a.height)
        || (Number(a.merged) - Number(b.merged))
        || (a.codecRank - b.codecRank)
        || (b.bitrate - a.bitrate));

    // At most one first choice and two genuinely lower/simpler fallbacks.
    const selected = [];
    const seen = new Set();
    for (const candidate of candidates) {
        const key = `${candidate.height}:${candidate.merged}`;
        if (seen.has(key)) continue;
        seen.add(key);
        selected.push(candidate);
        if (selected.length === 3) break;
    }
    return selected;
}

function ytdlpCommonArgs(ffmpegPath) {
    const args = [
        '--ignore-config',
        // yt-dlp المثبّت في الصورة بيفعّل deno بس افتراضياً؛ الصورة فيها
        // node أصلاً، فنمررو صراحة عشان تحديات يوتيوب JS تشتغل.
        '--js-runtimes', 'node',
        '--no-playlist',
        '--no-warnings',
        '--no-progress',
        '--no-cache-dir',
        '--socket-timeout', '20',
        '--retries', '1',
        '--fragment-retries', '1',
        '--extractor-retries', '1'
    ];
    if (ffmpegPath) args.push('--ffmpeg-location', ffmpegPath);
    return args;
}

async function probeYtdlp(binary, url, deadline, ffmpegPath, env) {
    let result;
    try {
        result = await runProcess(binary, [
            ...ytdlpCommonArgs(ffmpegPath),
            '--skip-download',
            '--dump-single-json',
            url
        ], {
            deadline,
            timeoutMs: 60000,
            maxStdoutBytes: 8 * 1024 * 1024,
            maxStderrBytes: 32 * 1024,
            source: 'yt-dlp',
            env
        });
    } catch (e) {
        throw classifySourceError(e, 'yt-dlp');
    }
    try {
        return JSON.parse(result.stdout.toString('utf8'));
    } catch (e) {
        throw new DownloadError('SOURCE_FAILED', { source: 'yt-dlp', detail: 'invalid probe JSON' });
    }
}

function attemptBudgetMs(deadline, attemptsLeft) {
    const remaining = deadline.remainingMs();
    if (attemptsLeft <= 1 || remaining < 45000) return remaining;
    // A hanging best format must not consume the whole operation when a
    // lower candidate could still finish.
    return Math.max(30000, Math.min(remaining - 15000, Math.floor(remaining * 0.6)));
}

async function downloadYtdlpCandidate(binary, url, kind, candidate, deadline, timeoutMs, ffmpegPath, env) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'itachi-download-'));
    try {
        const args = [
            ...ytdlpCommonArgs(ffmpegPath),
            '--format', candidate.format,
            '--max-filesize', String(maxBytesFor(kind)),
            '--no-part',
            '--output', path.join(directory, 'media.%(ext)s')
        ];
        if (kind === 'video' && candidate.merged) args.push('--merge-output-format', 'mp4');
        args.push(url);

        try {
            await runProcess(binary, args, {
                deadline,
                timeoutMs,
                maxStdoutBytes: 256 * 1024,
                maxStderrBytes: 32 * 1024,
                source: 'yt-dlp',
                env
            });
        } catch (e) {
            throw classifySourceError(e, 'yt-dlp');
        }

        const files = fs.readdirSync(directory)
            .filter(name => name.startsWith('media.') && !/\.(part|ytdl|temp)$/i.test(name))
            .map(name => path.join(directory, name))
            .filter(file => {
                const stat = fs.lstatSync(file);
                return stat.isFile() && !stat.isSymbolicLink() && stat.size > 0;
            })
            .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
        if (!files.length) throw new DownloadError('INVALID_MEDIA', { source: 'yt-dlp' });
        const size = fs.statSync(files[0]).size;
        if (size > maxBytesFor(kind)) throw new DownloadError('TOO_LARGE', { source: 'yt-dlp' });
        const buffer = fs.readFileSync(files[0]);
        if (!isMedia(buffer, kind)) throw new DownloadError('INVALID_MEDIA', { source: 'yt-dlp' });
        return buffer;
    } finally {
        try { fs.rmSync(directory, { recursive: true, force: true }); } catch (e) {}
    }
}

async function viaYtdlp(kind, ytUrl, quality, options = {}) {
    const url = normalizeUrl(ytUrl);
    if (!url) throw new DownloadError('INVALID_URL', { source: 'yt-dlp', terminal: true });
    const overall = options.deadline || createDeadline(
        kind === 'audio' ? LIMITS.audioTotalTimeoutMs : LIMITS.videoTotalTimeoutMs
    );
    const reserveMs = Math.max(0, asNumber(options.reserveMs));
    const deadline = reserveMs && overall.remainingMs() > reserveMs + 15000
        ? overall.child(overall.remainingMs() - reserveMs)
        : overall;
    const env = options.env || process.env;
    const binary = await ensureYtdlp({ ...options, deadline, env });
    if (!binary) throw new DownloadError('TOOL_UNAVAILABLE', { source: 'yt-dlp' });
    deadline.assert('yt-dlp');

    const ffmpegPath = resolveFfmpegPath({ ...options, env });
    const metadata = await probeYtdlp(binary, url, deadline, ffmpegPath, env);
    const info = validateMetadata(metadata, kind, 'yt-dlp');
    const candidates = selectYtdlpCandidates(metadata, kind, quality, { ffmpegPath });
    if (!candidates.length) throw new DownloadError('NO_FORMAT', { source: 'yt-dlp' });

    let lastError = null;
    for (let i = 0; i < candidates.length; i++) {
        deadline.assert('yt-dlp');
        const candidate = candidates[i];
        try {
            const buffer = await downloadYtdlpCandidate(
                binary, url, kind, candidate, deadline,
                attemptBudgetMs(deadline, candidates.length - i), ffmpegPath, env
            );
            return {
                buffer,
                title: info.title,
                duration: info.duration,
                qualityLabel: candidate.qualityLabel,
                source: 'yt-dlp'
            };
        } catch (e) {
            lastError = e;
            if (e.terminal || deadline.expired()) throw e;
        }
    }
    throw lastError || new DownloadError('SOURCE_FAILED', { source: 'yt-dlp' });
}

// ── ytdl-core fallback (combined video only, no RAM-heavy merge) ─
function selectYtdlCandidates(info, kind, quality, duration) {
    const formats = Array.isArray(info.formats) ? info.formats : [];
    const maxBytes = maxBytesFor(kind);
    if (kind === 'audio') {
        return formats
            .filter(format => format.hasAudio && !format.hasVideo
                && ['mp4', 'webm'].includes(String(format.container || '').toLowerCase()))
            .map(format => ({ format, bytes: formatSize(format, duration, true), qualityLabel: '' }))
            .filter(item => !item.bytes || item.bytes <= maxBytes)
            .sort((a, b) => {
                const rank = item => String(item.format.container).toLowerCase() === 'mp4' ? 0 : 1;
                return (rank(a) - rank(b))
                    || (Math.min(192, asNumber(b.format.audioBitrate)) - Math.min(192, asNumber(a.format.audioBitrate)));
            })
            .slice(0, 2);
    }
    const heightCap = QUALITY_HEIGHTS[normalizeQuality(quality)];
    return formats
        .filter(format => format.hasAudio && format.hasVideo
            && String(format.container || '').toLowerCase() === 'mp4'
            && asNumber(format.height) > 0
            && asNumber(format.height) <= heightCap)
        .map(format => ({
            format,
            bytes: formatSize(format, duration, false),
            qualityLabel: `${asNumber(format.height)}p`
        }))
        .filter(item => !item.bytes || item.bytes <= maxBytes)
        .sort((a, b) => (asNumber(b.format.height) - asNumber(a.format.height))
            || (asNumber(b.format.bitrate) - asNumber(a.format.bitrate)))
        .slice(0, 2);
}

async function viaYtdl(kind, ytUrl, quality, options = {}) {
    const ytdl = dependency(options, 'ytdl', '@distube/ytdl-core');
    if (!ytdl) throw new DownloadError('TOOL_UNAVAILABLE', { source: 'ytdl-core' });
    const url = normalizeUrl(ytUrl);
    if (!url || (ytdl.validateURL && !ytdl.validateURL(url))) {
        throw new DownloadError('INVALID_URL', { source: 'ytdl-core', terminal: true });
    }
    const deadline = options.deadline || createDeadline(
        kind === 'audio' ? LIMITS.audioTotalTimeoutMs : LIMITS.videoTotalTimeoutMs
    );

    let info;
    try {
        info = await withDeadline(ytdl.getInfo(url), deadline, { timeoutMs: 30000, source: 'ytdl-core' });
    } catch (e) {
        throw classifySourceError(e, 'ytdl-core');
    }
    const details = (info && info.videoDetails) || {};
    const validated = validateMetadata({
        id: details.videoId,
        title: details.title,
        duration: details.lengthSeconds,
        availability: details.isPrivate ? 'private' : 'public',
        is_live: Boolean(details.isLiveContent),
        age_limit: details.ageRestricted ? 18 : 0
    }, kind, 'ytdl-core');
    const candidates = selectYtdlCandidates(info, kind, quality, validated.duration);
    if (!candidates.length) throw new DownloadError('NO_FORMAT', { source: 'ytdl-core' });

    let lastError = null;
    for (let i = 0; i < candidates.length; i++) {
        deadline.assert('ytdl-core');
        try {
            const stream = ytdl.downloadFromInfo(info, { format: candidates[i].format });
            const buffer = await collectStream(stream, {
                deadline,
                timeoutMs: attemptBudgetMs(deadline, candidates.length - i),
                maxBytes: maxBytesFor(kind),
                source: 'ytdl-core'
            });
            if (!isMedia(buffer, kind)) throw new DownloadError('INVALID_MEDIA', { source: 'ytdl-core' });
            return {
                buffer,
                title: validated.title,
                duration: validated.duration,
                qualityLabel: candidates[i].qualityLabel,
                source: 'ytdl-core'
            };
        } catch (e) {
            lastError = classifySourceError(e, 'ytdl-core');
            if (lastError.terminal || deadline.expired()) throw lastError;
        }
    }
    throw lastError || new DownloadError('SOURCE_FAILED', { source: 'ytdl-core' });
}

// ── Main download ──────────────────────────────────────────────
function failure(errors) {
    const list = errors.length ? errors : [new DownloadError('UNKNOWN')];
    const primary = list.find(error => error.terminal)
        || [...list].reverse().find(error => error.code !== 'TOOL_UNAVAILABLE')
        || list[list.length - 1];
    const structured = list.map(error => toStructuredError(error, error.source));
    return {
        ok: false,
        error: { code: primary.code, messageAr: primary.messageAr },
        errors: structured,
        // Convenience for old logging code that expected strings.
        errorMessages: structured.map(error => `${error.source ? `${error.source}: ` : ''}${error.code}: ${error.messageAr}`)
    };
}

/**
 * @param {'audio'|'video'} kind
 * @param {string} ytUrl YouTube URL or text containing one
 * @param {(msg:string)=>void} [log]
 * @param {'low'|'medium'|'high'} [quality] maximum height: 360/1080/1440
 * @param {object} [options] totalTimeoutMs and queueTimeoutMs overrides
 */
async function download(kind, ytUrl, log, quality, options = {}) {
    if (quality && typeof quality === 'object') { options = quality; quality = 'low'; }
    log = typeof log === 'function' ? log : (() => {});
    if (!['audio', 'video'].includes(kind)) return failure([new DownloadError('INVALID_URL')]);
    const url = normalizeUrl(ytUrl);
    if (!url) return failure([new DownloadError('INVALID_URL', { terminal: true })]);
    quality = normalizeQuality(quality);
    const gate = dependency(options, 'gate') || downloadGate;

    try {
        return await gate.run(async () => {
            // The overall clock starts when this is the one active download;
            // queue waiting above has its own bounded timeout.
            const deadline = createDeadline(options.totalTimeoutMs
                || (kind === 'audio' ? LIMITS.audioTotalTimeoutMs : LIMITS.videoTotalTimeoutMs));
            const errors = [];
            const ytdlAvailable = Boolean(dependency(options, 'ytdl', '@distube/ytdl-core'));
            const reserveMs = ytdlAvailable && deadline.remainingMs() > 90000 ? 30000 : 0;
            const methods = [
                ['yt-dlp', () => viaYtdlp(kind, url, quality, { ...options, deadline, reserveMs })],
                ['ytdl-core', () => viaYtdl(kind, url, quality, { ...options, deadline })]
            ];

            for (const [name, method] of methods) {
                if (deadline.expired()) {
                    errors.push(new DownloadError('TIMEOUT', { source: name }));
                    break;
                }
                try {
                    log(`${name}: بدء المحاولة`);
                    const result = await method();
                    if (!result || !isMedia(result.buffer, kind)) {
                        throw new DownloadError('INVALID_MEDIA', { source: name });
                    }
                    log(`${name}: نجاح (${result.buffer.length} bytes)`);
                    return {
                        ok: true,
                        buffer: result.buffer,
                        title: result.title || '',
                        duration: result.duration || 0,
                        source: result.source || name,
                        // Actual selected height. Never substitute the request.
                        qualityLabel: kind === 'video' ? (result.qualityLabel || 'غير معروفة') : ''
                    };
                } catch (e) {
                    const error = e instanceof DownloadError ? e : classifySourceError(e, name);
                    if (!error.source) error.source = name;
                    errors.push(error);
                    log(`${name}: ${error.code}${error.detail ? ` - ${String(error.detail).slice(0, 240)}` : ''}`);
                    if (error.terminal) break;
                }
            }
            return failure(errors);
        }, { queueTimeoutMs: options.queueTimeoutMs || LIMITS.queueTimeoutMs });
    } catch (e) {
        return failure([e instanceof DownloadError ? e : new DownloadError('UNKNOWN', { cause: e })]);
    }
}

module.exports = {
    LIMITS,
    PROVIDERS,
    QUALITY_HEIGHTS,
    DownloadError,
    extractVideoId,
    normalizeUrl,
    thumbnailFor,
    search,
    download,
    viaYtdlp,
    viaYtdl,
    ensureYtdlp,
    resolveFfmpegPath,
    pickDownloadUrl,
    pickTitle,
    parseApiResponse,
    isMedia,
    __test: {
        validateMetadata,
        selectYtdlpCandidates,
        selectYtdlCandidates,
        classifySourceError,
        downloadGate,
        resetCaches() { ytdlpCheckCache.clear(); }
    }
};
