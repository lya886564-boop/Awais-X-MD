'use strict';

/**
 * Shared, dependency-free safety core for media downloads.
 *
 * Deliberately contains no provider URLs and performs no network access.
 * It only supplies: structured Arabic errors, one overall operation
 * deadline, a bounded concurrency gate, shared in-flight checks, safe
 * child-process execution (no shell, output caps, process-group kill),
 * executable lookup and strict HTTPS host validation.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ERROR_MESSAGES_AR = Object.freeze({
    INVALID_URL: 'الرابط غير صحيح أو غير مدعوم.',
    BUSY: 'يوجد تحميل آخر يعمل الآن، حاول مرة أخرى بعد قليل.',
    QUEUE_FULL: 'طابور التحميل ممتلئ الآن، حاول مرة أخرى بعد قليل.',
    TIMEOUT: 'انتهت مهلة التحميل قبل اكتماله، حاول مرة أخرى أو اختر جودة أقل.',
    TOOL_UNAVAILABLE: 'أداة التحميل غير مثبتة على الخادم حالياً.',
    PRIVATE_OR_RESTRICTED: 'هذا المحتوى خاص أو مقيد ولا يمكن تحميله بدون تسجيل دخول.',
    NOT_FOUND_OR_UNAVAILABLE: 'المحتوى غير موجود أو غير متاح حالياً.',
    LIVE_NOT_SUPPORTED: 'البث المباشر أو المحتوى القادم غير مدعوم.',
    TOO_LONG: 'المحتوى أطول من الحد المسموح به.',
    TOO_LARGE: 'حجم الملف أكبر من الحد المسموح به، جرّب جودة أقل.',
    NO_FORMAT: 'لا توجد صيغة مناسبة ضمن حدود الجودة والحجم.',
    NETWORK: 'حدثت مشكلة في الاتصال بالمصدر، حاول مرة أخرى بعد قليل.',
    SOURCE_FAILED: 'رفض المصدر طلب التحميل أو فشل في تقديم الملف.',
    INVALID_MEDIA: 'وصل ملف غير صالح بدلاً من الوسائط المطلوبة.',
    PROCESS_FAILED: 'فشلت أداة التحميل أثناء العمل.',
    OUTPUT_TOO_LARGE: 'تجاوزت بيانات الأداة الحد الآمن المسموح به.',
    UNKNOWN: 'فشل التحميل لسبب غير معروف.'
});

class DownloadError extends Error {
    constructor(code, options = {}) {
        const safeCode = ERROR_MESSAGES_AR[code] ? code : 'UNKNOWN';
        const messageAr = options.messageAr || ERROR_MESSAGES_AR[safeCode];
        super(messageAr);
        this.name = 'DownloadError';
        this.code = safeCode;
        this.messageAr = messageAr;
        this.source = options.source || '';
        this.detail = options.detail ? String(options.detail).slice(0, 500) : '';
        // Terminal errors describe the requested item (private, too long,
        // etc.), so trying another extractor would only waste the budget.
        this.terminal = Boolean(options.terminal);
        if (options.cause) this.cause = options.cause;
    }
}

function toStructuredError(error, source) {
    if (error instanceof DownloadError) {
        const out = { code: error.code, messageAr: error.messageAr };
        if (source || error.source) out.source = source || error.source;
        return out;
    }
    const out = { code: 'UNKNOWN', messageAr: ERROR_MESSAGES_AR.UNKNOWN };
    if (source) out.source = source;
    return out;
}

function positiveMs(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function createDeadline(totalMs, options = {}) {
    const now = typeof options.now === 'function' ? options.now : Date.now;
    const startedAt = now();
    const expiresAt = options.expiresAt || (startedAt + positiveMs(totalMs, 180000));
    return Object.freeze({
        startedAt,
        expiresAt,
        now,
        remainingMs() { return Math.max(0, expiresAt - now()); },
        expired() { return now() >= expiresAt; },
        capMs(cap) {
            const remaining = Math.max(0, expiresAt - now());
            return cap == null ? remaining : Math.min(remaining, positiveMs(cap, remaining));
        },
        assert(source) {
            if (now() >= expiresAt) throw new DownloadError('TIMEOUT', { source });
        },
        child(capMs) {
            const childExpiry = Math.min(expiresAt, now() + positiveMs(capMs, Math.max(1, expiresAt - now())));
            return createDeadline(1, { now, expiresAt: childExpiry });
        }
    });
}

/**
 * A real concurrency gate, not just a counter in the command layer.
 * The default used by youtube.js is one active download plus at most two
 * lightweight queued callers. Queued callers do not hold media buffers.
 */
class ConcurrencyGate {
    constructor(options = {}) {
        this.maxActive = Math.max(1, Number(options.maxActive) || 1);
        this.maxQueued = Math.max(0, Number(options.maxQueued) || 0);
        this.active = 0;
        this.queue = [];
    }

    snapshot() { return { active: this.active, queued: this.queue.length }; }

    async run(fn, options = {}) {
        await this._acquire(options.queueTimeoutMs);
        try { return await fn(); }
        finally { this._release(); }
    }

    _acquire(queueTimeoutMs) {
        if (this.active < this.maxActive && this.queue.length === 0) {
            this.active++;
            return Promise.resolve();
        }
        if (this.queue.length >= this.maxQueued) {
            return Promise.reject(new DownloadError(this.maxQueued ? 'QUEUE_FULL' : 'BUSY'));
        }
        const timeoutMs = positiveMs(queueTimeoutMs, 90000);
        return new Promise((resolve, reject) => {
            const entry = { resolve, reject, timer: null };
            entry.timer = setTimeout(() => {
                const i = this.queue.indexOf(entry);
                if (i >= 0) this.queue.splice(i, 1);
                reject(new DownloadError('BUSY'));
            }, timeoutMs);
            if (entry.timer.unref) entry.timer.unref();
            this.queue.push(entry);
        });
    }

    _release() {
        this.active = Math.max(0, this.active - 1);
        while (this.active < this.maxActive && this.queue.length) {
            const entry = this.queue.shift();
            clearTimeout(entry.timer);
            this.active++;
            entry.resolve();
        }
    }
}

/**
 * Cache whose in-flight value is the promise itself. Concurrent callers
 * therefore share exactly one binary/version check instead of racing to
 * start several. Successful values can be kept; null/failures get a TTL.
 */
class SharedPromiseCache {
    constructor(options = {}) {
        this.failureTtlMs = positiveMs(options.failureTtlMs, 5 * 60 * 1000);
        this.successTtlMs = options.successTtlMs == null ? Infinity : positiveMs(options.successTtlMs, Infinity);
        this.now = typeof options.now === 'function' ? options.now : Date.now;
        this.entries = new Map();
    }

    get(key, loader) {
        const current = this.entries.get(key);
        if (current && (current.pending || current.expiresAt > this.now())) return current.promise;

        const entry = { pending: true, expiresAt: Infinity, promise: null };
        entry.promise = Promise.resolve()
            .then(loader)
            .then(value => {
                entry.pending = false;
                entry.expiresAt = value
                    ? (this.successTtlMs === Infinity ? Infinity : this.now() + this.successTtlMs)
                    : this.now() + this.failureTtlMs;
                return value;
            })
            .catch(error => {
                entry.pending = false;
                entry.expiresAt = this.now() + this.failureTtlMs;
                throw error;
            });
        this.entries.set(key, entry);
        return entry.promise;
    }

    clear() { this.entries.clear(); }
}

function isExecutableFile(candidate) {
    if (!candidate || typeof candidate !== 'string') return false;
    try {
        const stat = fs.statSync(candidate);
        if (!stat.isFile()) return false;
        fs.accessSync(candidate, fs.constants.X_OK);
        return true;
    } catch (e) { return false; }
}

function findOnPath(name, env = process.env) {
    if (!name || name.includes('/') || name.includes('\\')) return null;
    const dirs = String(env.PATH || '').split(path.delimiter).filter(Boolean);
    const extensions = process.platform === 'win32'
        ? String(env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean)
        : [''];
    for (const dir of dirs) {
        for (const ext of extensions) {
            const candidate = path.join(dir, name + ext);
            if (isExecutableFile(candidate)) return candidate;
        }
    }
    return null;
}

/**
 * Explicit configuration wins and is not silently bypassed when invalid:
 * configuredPath -> system PATH -> optional bundled/static path.
 */
function resolveExecutable(options = {}) {
    const env = options.env || process.env;
    const configured = options.configuredPath == null
        ? (options.envName ? env[options.envName] : '')
        : options.configuredPath;
    if (configured) return isExecutableFile(String(configured)) ? String(configured) : null;
    const system = findOnPath(options.name, env);
    if (system) return system;
    const bundled = typeof options.bundledPath === 'function'
        ? (() => { try { return options.bundledPath(); } catch (e) { return null; } })()
        : options.bundledPath;
    return isExecutableFile(bundled) ? bundled : null;
}

function killProcessTree(child, signal) {
    if (!child || child.exitCode !== null || child.signalCode) return;
    // runProcess starts POSIX children detached, so the negative pid is the
    // whole process group (yt-dlp plus any ffmpeg child it spawned).
    if (process.platform !== 'win32' && child.pid) {
        try { process.kill(-child.pid, signal); return; } catch (e) {}
    }
    try { child.kill(signal); } catch (e) {}
}

/**
 * Spawn without a shell. Stdout/stderr are capped while streaming, timeout
 * is clipped by the caller's overall deadline, and timeout/overflow kills
 * the entire process group first with SIGTERM and then SIGKILL.
 */
function runProcess(command, args = [], options = {}) {
    const deadline = options.deadline || createDeadline(options.timeoutMs || 60000);
    const timeoutMs = deadline.capMs(options.timeoutMs);
    if (timeoutMs <= 0) return Promise.reject(new DownloadError('TIMEOUT', { source: options.source }));

    const maxStdoutBytes = positiveMs(options.maxStdoutBytes, 1024 * 1024);
    const maxStderrBytes = positiveMs(options.maxStderrBytes, 32 * 1024);
    const spawnImpl = options.spawnImpl || spawn;

    return new Promise((resolve, reject) => {
        let child;
        try {
            child = spawnImpl(command, args.map(String), {
                shell: false,
                detached: process.platform !== 'win32',
                cwd: options.cwd,
                env: options.env || process.env,
                stdio: ['ignore', 'pipe', 'pipe'],
                windowsHide: true
            });
        } catch (e) {
            reject(new DownloadError('TOOL_UNAVAILABLE', { source: options.source, detail: e.message, cause: e }));
            return;
        }

        const stdoutChunks = [];
        let stdoutBytes = 0;
        let stderr = '';
        let settled = false;
        let failure = null;
        let killTimer = null;
        let timeoutTimer = null;

        const beginKill = error => {
            if (failure) return;
            failure = error;
            killProcessTree(child, 'SIGTERM');
            killTimer = setTimeout(() => killProcessTree(child, 'SIGKILL'), positiveMs(options.killGraceMs, 1500));
            if (killTimer.unref) killTimer.unref();
        };
        const finish = (error, value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeoutTimer);
            clearTimeout(killTimer);
            if (error) reject(error); else resolve(value);
        };

        timeoutTimer = setTimeout(() => {
            beginKill(new DownloadError('TIMEOUT', { source: options.source, detail: stderr }));
        }, timeoutMs);
        if (timeoutTimer.unref) timeoutTimer.unref();

        if (child.stdout) child.stdout.on('data', chunk => {
            if (failure) return;
            stdoutBytes += chunk.length;
            if (stdoutBytes > maxStdoutBytes) {
                stdoutChunks.length = 0;
                beginKill(new DownloadError('OUTPUT_TOO_LARGE', { source: options.source }));
                return;
            }
            stdoutChunks.push(chunk);
        });
        if (child.stderr) child.stderr.on('data', chunk => {
            if (stderr.length < maxStderrBytes) {
                stderr = (stderr + String(chunk)).slice(0, maxStderrBytes);
            }
        });
        child.on('error', error => {
            finish(failure || new DownloadError(
                error && error.code === 'ENOENT' ? 'TOOL_UNAVAILABLE' : 'PROCESS_FAILED',
                { source: options.source, detail: error && error.message, cause: error }
            ));
        });
        child.on('close', (code, signal) => {
            if (failure) {
                if (!failure.detail && stderr) failure.detail = stderr.slice(0, 500);
                finish(failure);
                return;
            }
            const stdout = Buffer.concat(stdoutChunks);
            if (code === 0) finish(null, { code, signal, stdout, stderr });
            else finish(new DownloadError('PROCESS_FAILED', {
                source: options.source,
                detail: stderr || `exit ${code == null ? signal || 'killed' : code}`
            }));
        });
    });
}

function withDeadline(promise, deadline, options = {}) {
    const timeoutMs = deadline.capMs(options.timeoutMs);
    if (timeoutMs <= 0) return Promise.reject(new DownloadError('TIMEOUT', { source: options.source }));
    let timer;
    return Promise.race([
        Promise.resolve(promise),
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(new DownloadError('TIMEOUT', { source: options.source })), timeoutMs);
            if (timer.unref) timer.unref();
        })
    ]).finally(() => clearTimeout(timer));
}

function collectStream(stream, options = {}) {
    const deadline = options.deadline || createDeadline(options.timeoutMs || 60000);
    const timeoutMs = deadline.capMs(options.timeoutMs);
    const maxBytes = positiveMs(options.maxBytes, 1024 * 1024);
    if (timeoutMs <= 0) {
        try { stream.destroy(); } catch (e) {}
        return Promise.reject(new DownloadError('TIMEOUT', { source: options.source }));
    }
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        let done = false;
        let timer = null;
        const finish = (error, value) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            if (error) {
                chunks.length = 0;
                try { stream.destroy(); } catch (e) {}
                reject(error);
            } else resolve(value);
        };
        timer = setTimeout(() => finish(new DownloadError('TIMEOUT', { source: options.source })), timeoutMs);
        if (timer.unref) timer.unref();
        stream.on('data', chunk => {
            size += chunk.length;
            if (size > maxBytes) return finish(new DownloadError('TOO_LARGE', { source: options.source }));
            chunks.push(chunk);
        });
        stream.on('end', () => finish(null, Buffer.concat(chunks)));
        stream.on('error', error => finish(error instanceof DownloadError
            ? error
            : new DownloadError('NETWORK', { source: options.source, detail: error && error.message, cause: error })));
    });
}

/**
 * Strict allowlist check for any legacy/provider-returned URL. Entries are
 * exact hosts, or ".example.com" for that host and its subdomains. HTTPS
 * only, standard port only, and no embedded credentials.
 */
function isAllowedHttpsUrl(value, allowedHosts = []) {
    let url;
    try { url = new URL(String(value || '')); } catch (e) { return false; }
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    if (url.port && url.port !== '443') return false;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    return allowedHosts.some(entry => {
        const allowed = String(entry || '').toLowerCase().replace(/\.$/, '');
        if (!allowed) return false;
        if (allowed.startsWith('.')) return host === allowed.slice(1) || host.endsWith(allowed);
        return host === allowed;
    });
}

module.exports = {
    ERROR_MESSAGES_AR,
    DownloadError,
    toStructuredError,
    createDeadline,
    ConcurrencyGate,
    SharedPromiseCache,
    isExecutableFile,
    findOnPath,
    resolveExecutable,
    runProcess,
    withDeadline,
    collectStream,
    isAllowedHttpsUrl
};
