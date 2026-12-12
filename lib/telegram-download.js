'use strict';

/**
 * تحميل منشور تلجرام عام واحد من صفحة الـembed العامة فقط.
 *
 * API
 * ---
 * parseTelegramUrl(input)
 *   يقبل فقط منشوراً عاماً بصيغة:
 *     https://t.me/<channel>/<postId>
 *     https://telegram.me/<channel>/<postId>
 *     https://t.me/s/<channel>/<postId>   (معاينة عامة، تُطبَّع للصيغة الأولى)
 *   ويقبل أيضاً نفس الرابط بدون https://، و?single أو ?embed=1 فقط.
 *   يرجع { channel, postId, url, embedUrl }، أو يرمي Error برسالة عربية
 *   وخاصية code تبدأ بـ TELEGRAM_.
 *   مرفوض: أي نطاق آخر (بما فيه النطاقات الفرعية)، بيانات دخول أو منفذ
 *   غير افتراضي، +دعوة، joinchat، /c/ الخاص، القصص، مواضيع المنتديات،
 *   رابط قناة بدون رقم منشور، وأي معاملات استعلام أخرى (?comment مثلاً).
 *
 * fetchTelegramPost(url, options?) -> Promise<{
 *   kind: 'image'|'video'|'audio'|'document'|'text',
 *   buffer?: Buffer,          // غائب في kind:'text'
 *   mimetype: string|null,    // null في النص
 *   fileName: string|null,    // اسم مولَّد آمن، وnull في النص
 *   caption: string           // نص المنشور/التعليق كما في الـembed (قد يكون '')
 * }>
 *   options:
 *     axios     عميل axios محقون (اختياري؛ الافتراضي require('axios') الموجود
 *               أصلاً في dependencies، وإن غاب فـfetch العام)
 *     fetchImpl بديل fetch محقون للاختبار: (url, {method, redirect, headers,
 *               signal}) => { status, headers, arrayBuffer()|body }.
 *               له الأسبقية على axios إن مُرِّرا معاً.
 *     maxBytes  حد الوسائط؛ الافتراضي والأقصى معاً 32MB (القيم الأكبر تُقصّ)
 *     timeout   مهلة كلية بالملّي ثانية للصفحة والملف معاً؛ الافتراضي 45000
 *               والأقصى 120000
 *
 * الحدود والأمان
 * --------------
 * - مصدر واحد: https://t.me/<channel>/<postId>?embed=1 بدون حساب أو كوكيز
 *   أو توكن، وبدون yt-dlp وبدون صفحة og: بديلة. ما لا تعرضه صفحة الـembed
 *   العامة مباشرة لا يُجلب: لا تجاوز لمنع الحفظ أو DRM أو معاينة معطّلة،
 *   ولا قنوات/مجموعات خاصة. يجب أن تحمل الصفحة data-post مطابقاً للرابط.
 * - التوجيهات يدوية (axios maxRedirects:0 / fetch redirect:'manual')،
 *   بحد أقصى 3، وكل وجهة تُتحقق: الصفحة لنفس المنشور على t.me/telegram.me
 *   فقط، والوسائط على cdn<رقم>.telesco.pe/file/ عبر https فقط. روابط
 *   الوسائط الموقّعة لا تظهر أبداً في رسائل الخطأ.
 * - الصفحة بحد 2MB ويجب أن تكون text/html؛ الوسائط بحد maxBytes مع فحص
 *   Content-Length والحجم الفعلي ونوع المحتوى مقابل نوع الوسائط المتوقع
 *   (application/octet-stream يُقبل فقط إن دلّ امتداد المسار على نوع معروف
 *   من نفس الصنف).
 * - المتاح فعلاً فقط: صورة، أو فيديو له src مباشر، أو صوت/رسالة صوتية لها
 *   src، أو مستند له رابط CDN مباشر في الـembed، أو نص. الفيديو الكبير
 *   الذي يعرضه تلجرام كصورة مصغّرة بلا src، والمستند بلا رابط مباشر،
 *   والاستطلاعات والوسائط غير المدعومة: خطأ عربي صريح، ولا تُنزَّل الصورة
 *   المصغّرة أو صورة القناة أو صورة معاينة رابط مكانها.
 * - الألبوم (عدة وسائط في منشور واحد): يُرجع أول عنصر فقط، وإن كان الأول
 *   غير متاح مباشرة يُرمى خطأ بدل تخطّيه بصمت.
 * - كل الأخطاء عربية، ولها code من: TELEGRAM_INVALID_URL،
 *   TELEGRAM_PRIVATE، TELEGRAM_NOT_FOUND، TELEGRAM_UNAVAILABLE،
 *   TELEGRAM_TOO_LARGE، TELEGRAM_BAD_TYPE، TELEGRAM_BAD_REDIRECT،
 *   TELEGRAM_TIMEOUT، TELEGRAM_NETWORK، TELEGRAM_HTTP.
 */

const MAX_BYTES = 32 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 45000;
const MAX_TIMEOUT_MS = 120000;
const HTML_MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const CAPTION_MAX = 8192;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const PAGE_HOSTS = new Set(['t.me', 'telegram.me']);
const RESERVED = new Set([
    'c', 's', 'm', 'iv', 'joinchat', 'addstickers', 'addemoji', 'share',
    'proxy', 'socks', 'invoice', 'login', 'settings', 'confirmphone',
    'setlanguage', 'giftcode', 'nft', 'auction', 'boost', 'stories'
]);

function tgError(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
}
const invalidUrl = () => tgError('TELEGRAM_INVALID_URL',
    '❌ رابط تلجرام غير صالح. أرسل رابط منشور عام بصيغة: https://t.me/اسم_القناة/رقم_المنشور');
const privateUrl = () => tgError('TELEGRAM_PRIVATE',
    '🔒 الرابط ده لقناة أو مجموعة خاصة أو رابط دعوة، وأنا بنزّل المنشورات العامة بس.');

// ── تحليل الرابط ────────────────────────────────────────────────────
function parseTelegramUrl(input) {
    let raw = String(input == null ? '' : input).trim();
    if (!raw || /\s/.test(raw) || raw.length > 512) throw invalidUrl();
    if (/^(?:t\.me|telegram\.me)\//i.test(raw)) raw = 'https://' + raw;

    let u;
    try { u = new URL(raw); } catch { throw invalidUrl(); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw invalidUrl();
    if (!PAGE_HOSTS.has(u.hostname.toLowerCase())) throw invalidUrl();
    if (u.username || u.password || u.port) throw invalidUrl();
    if (/[%\\]/.test(u.pathname)) throw invalidUrl();

    const segments = u.pathname.split('/').filter(Boolean);
    const first = String(segments[0] || '');
    if (first.startsWith('+') || first.startsWith('$') ||
        /^(?:joinchat|c)$/i.test(first)) throw privateUrl();

    // /<channel>/<id> أو /s/<channel>/<id> فقط، بشرطة أخيرة اختيارية.
    const m = u.pathname.match(/^\/(?:s\/)?([^/]+)\/([^/]+)\/?$/i);
    if (!m) throw invalidUrl();
    const channel = m[1];
    const idText = m[2];
    if (/^(?:joinchat|c)$/i.test(channel) || channel.startsWith('+')) throw privateUrl();
    if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(channel) ||
        RESERVED.has(channel.toLowerCase())) throw invalidUrl();
    if (!/^[1-9]\d{0,14}$/.test(idText)) throw invalidUrl();
    const postId = Number(idText);
    if (!Number.isSafeInteger(postId) || postId <= 0) throw invalidUrl();

    for (const [key, value] of u.searchParams) {
        if (key === 'embed' && value === '1') continue;
        if (key === 'single' && (value === '' || value === '1')) continue;
        throw invalidUrl();
    }

    const url = `https://t.me/${channel}/${postId}`;
    return { channel, postId, url, embedUrl: `${url}?embed=1` };
}

// وجهة توجيه الصفحة: نفس المنشور تماماً على نطاق تلجرام العام، وتُعاد
// كتابتها كرابط embed نظيف (لا نتبع أي معاملات أو مسارات إضافية).
function validatePageRedirect(dest, post) {
    const bad = () => tgError('TELEGRAM_BAD_REDIRECT', '❌ تلجرام وجّه الرابط لوجهة غير متوقعة، فأوقفت التحميل.');
    if (dest.protocol !== 'https:' || !PAGE_HOSTS.has(dest.hostname.toLowerCase()) ||
        dest.username || dest.password || dest.port || /[%\\]/.test(dest.pathname)) throw bad();
    const m = dest.pathname.match(/^\/(?:s\/)?([^/]+)\/([^/]+)\/?$/i);
    if (!m || m[1].toLowerCase() !== post.channel.toLowerCase() ||
        m[2] !== String(post.postId)) throw bad();
    return `https://${dest.hostname.toLowerCase()}/${m[1]}/${post.postId}?embed=1`;
}

// وسائط تلجرام المعروفة فقط: cdn1.telesco.pe ونحوها، تحت /file/ وعبر https.
function validateMediaUrl(value, base) {
    let u;
    try { u = base ? new URL(String(value), base) : new URL(String(value)); }
    catch { return null; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    if (!/^cdn\d{1,2}\.telesco\.pe$/.test(u.hostname.toLowerCase())) return null;
    if (!u.pathname.startsWith('/file/') || u.href.length > 4096) return null;
    return u.href;
}

// ── HTTP: توجيهات يدوية مُتحققة، حدود حجم ووقت ─────────────────────
function headerOf(headers, name) {
    if (!headers) return '';
    if (typeof headers.get === 'function') return String(headers.get(name) || '');
    const key = Object.keys(headers).find(k => k.toLowerCase() === name);
    const v = key ? headers[key] : '';
    return String(Array.isArray(v) ? v[0] : v || '');
}

function withTimeout(promise, ms) {
    let timer;
    const limit = new Promise((_, reject) => {
        timer = setTimeout(() => reject(tgError('TELEGRAM_TIMEOUT', '⏱️ انتهت مهلة تحميل منشور تلجرام، جرّب تاني.')), ms);
    });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

function mapNetworkError(e) {
    if (e && typeof e.code === 'string' && e.code.startsWith('TELEGRAM_')) return e;
    const msg = String((e && e.message) || '');
    if (/maxContentLength|maxBodyLength|max content length/i.test(msg)) {
        return tgError('TELEGRAM_TOO_LARGE', '❌ الملف أكبر من حد التحميل المسموح.');
    }
    if ((e && (e.code === 'ECONNABORTED' || e.code === 'ETIMEDOUT' || e.name === 'AbortError')) ||
        /timeout|timed out/i.test(msg)) {
        return tgError('TELEGRAM_TIMEOUT', '⏱️ انتهت مهلة تحميل منشور تلجرام، جرّب تاني.');
    }
    // بدون رسالة الشبكة الأصلية: قد تحمل رابط وسائط موقّعاً.
    return tgError('TELEGRAM_NETWORK', '❌ ما قدرت أوصل لتلجرام هسي، جرّب تاني بعد شوية.');
}

function pickClient(options) {
    if (typeof options.fetchImpl === 'function') return { fetchImpl: options.fetchImpl };
    if (options.axios && typeof options.axios.get === 'function') return { axios: options.axios };
    try { return { axios: require('axios') }; } catch { /* يكمل تحت */ }
    if (typeof fetch === 'function') return { fetchImpl: fetch };
    throw tgError('TELEGRAM_NETWORK', '❌ ما في عميل HTTP متاح (axios غير مثبّت).');
}

async function readFetchBody(res, maxBytes) {
    const tooLarge = () => tgError('TELEGRAM_TOO_LARGE', '❌ الملف أكبر من حد التحميل المسموح.');
    if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = [];
        let total = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.length;
            if (total > maxBytes) {
                try { await reader.cancel(); } catch { /* أوقفنا أصلاً */ }
                throw tooLarge();
            }
            chunks.push(Buffer.from(value));
        }
        return Buffer.concat(chunks);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw tooLarge();
    return buf;
}

async function requestOnce(client, url, { maxBytes, deadline, accept }) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw tgError('TELEGRAM_TIMEOUT', '⏱️ انتهت مهلة تحميل منشور تلجرام، جرّب تاني.');
    const headers = { 'User-Agent': UA, Accept: accept };
    try {
        if (client.axios) {
            const res = await withTimeout(client.axios.get(url, {
                responseType: 'arraybuffer',
                maxRedirects: 0,
                validateStatus: () => true,
                timeout: remaining,
                maxContentLength: maxBytes,
                maxBodyLength: maxBytes,
                headers
            }), remaining);
            return {
                status: res.status,
                headers: res.headers,
                read: async () => {
                    const buf = Buffer.isBuffer(res.data) ? res.data : Buffer.from(res.data || []);
                    if (buf.length > maxBytes) throw tgError('TELEGRAM_TOO_LARGE', '❌ الملف أكبر من حد التحميل المسموح.');
                    return buf;
                }
            };
        }
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), remaining) : null;
        try {
            const res = await withTimeout(client.fetchImpl(url, {
                method: 'GET',
                redirect: 'manual',
                headers,
                ...(controller ? { signal: controller.signal } : {})
            }), remaining);
            return {
                status: res.status,
                headers: res.headers,
                read: () => {
                    const left = deadline - Date.now();
                    if (left <= 0) throw tgError('TELEGRAM_TIMEOUT', '⏱️ انتهت مهلة تحميل منشور تلجرام، جرّب تاني.');
                    return withTimeout(readFetchBody(res, maxBytes), left);
                }
            };
        } finally {
            if (timer) clearTimeout(timer);
        }
    } catch (e) {
        throw mapNetworkError(e);
    }
}

async function httpGet(client, startUrl, { maxBytes, deadline, accept, what, validateRedirect, checkContentType }) {
    let url = startUrl;
    const visited = new Set();
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        if (visited.has(url)) {
            throw tgError('TELEGRAM_BAD_REDIRECT', '❌ توجيهات تلجرام دخلت في حلقة، فأوقفت التحميل.');
        }
        visited.add(url);
        const res = await requestOnce(client, url, { maxBytes, deadline, accept });

        if ([301, 302, 303, 307, 308].includes(res.status)) {
            const location = headerOf(res.headers, 'location');
            if (!location || hop === MAX_REDIRECTS) {
                throw tgError('TELEGRAM_BAD_REDIRECT', '❌ توجيهات تلجرام كترت أو ما كانت واضحة، فأوقفت التحميل.');
            }
            let dest;
            try { dest = new URL(location, url); }
            catch { throw tgError('TELEGRAM_BAD_REDIRECT', '❌ تلجرام وجّه الرابط لوجهة غير صالحة، فأوقفت التحميل.'); }
            url = validateRedirect(dest);
            continue;
        }
        if (res.status === 404 || res.status === 410) {
            throw tgError('TELEGRAM_NOT_FOUND', `❌ ${what} غير موجود أو ما عاد عاماً.`);
        }
        if (res.status === 401 || res.status === 403) {
            throw tgError('TELEGRAM_UNAVAILABLE', `🔒 تلجرام ما عارض ${what} للعامة، وما بتجاوز المنع ده.`);
        }
        if (res.status === 429) {
            throw tgError('TELEGRAM_HTTP', '⏱️ تلجرام حدّد الطلبات هسي، جرّب تاني بعد شوية.');
        }
        if (res.status !== 200) {
            throw tgError('TELEGRAM_HTTP', `❌ تلجرام رجّع خطأ (${res.status})، جرّب تاني بعد شوية.`);
        }

        const declared = Number(headerOf(res.headers, 'content-length'));
        if (Number.isFinite(declared) && declared > maxBytes) {
            throw tgError('TELEGRAM_TOO_LARGE',
                `❌ الملف أكبر من حد التحميل (${Math.round(maxBytes / 1024 / 1024)}MB).`);
        }
        const mimetype = checkContentType(headerOf(res.headers, 'content-type'), url);
        let buffer;
        try { buffer = await res.read(); } catch (e) { throw mapNetworkError(e); }
        if (!buffer.length) throw tgError('TELEGRAM_UNAVAILABLE', `❌ ${what} رجع فاضي من تلجرام.`);
        return { buffer, mimetype, finalUrl: url };
    }
    throw tgError('TELEGRAM_BAD_REDIRECT', '❌ توجيهات تلجرام كترت، فأوقفت التحميل.');
}

// ── أنواع المحتوى ───────────────────────────────────────────────────
const MIME_EXT = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
    'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/opus': 'opus',
    'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
    'application/pdf': 'pdf', 'application/zip': 'zip', 'text/plain': 'txt',
    'application/msword': 'doc', 'application/vnd.ms-excel': 'xls',
    'application/vnd.ms-powerpoint': 'ppt',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx'
};
const KIND_MIMES = {
    image: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
    video: ['video/mp4', 'video/webm', 'video/quicktime'],
    audio: ['audio/mpeg', 'audio/ogg', 'audio/opus', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav'],
    document: Object.keys(MIME_EXT)
};
const EXT_MIME = {};
for (const [mime, ext] of Object.entries(MIME_EXT)) {
    if (!EXT_MIME[ext]) EXT_MIME[ext] = mime;
}
EXT_MIME.jpeg = 'image/jpeg';
EXT_MIME.oga = 'audio/ogg';

function mediaContentType(kind) {
    return (rawType, url) => {
        const mime = String(rawType || '').split(';')[0].trim().toLowerCase();
        if (KIND_MIMES[kind].includes(mime)) return mime;
        if (!mime || mime === 'application/octet-stream') {
            const ext = (new URL(url).pathname.match(/\.([A-Za-z0-9]{2,5})$/) || [])[1];
            const guessed = ext && EXT_MIME[ext.toLowerCase()];
            if (guessed && KIND_MIMES[kind].includes(guessed)) return guessed;
        }
        throw tgError('TELEGRAM_BAD_TYPE', '❌ تلجرام رجّع نوع ملف غير متوقع، فما نزّلته.');
    };
}

// ── HTML بدون تبعيات جديدة ──────────────────────────────────────────
function decodeEntities(text) {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    return String(text || '').replace(/&(#x?[0-9A-Fa-f]+|[A-Za-z]+);/g, (whole, body) => {
        if (body[0] === '#') {
            const code = body[1] === 'x' || body[1] === 'X'
                ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
            return Number.isFinite(code) && code > 0 && code <= 0x10FFFF
                ? String.fromCodePoint(code) : whole;
        }
        return named[body.toLowerCase()] || whole;
    });
}

function attrOf(rawTag, name) {
    const m = String(rawTag || '').match(
        new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
    return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
}

const VOID_TAGS = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'source', 'track', 'wbr']);

function tokenize(html) {
    const tokens = [];
    const re = /<(\/?)([A-Za-z][\w-]*)\b[^>]*>/g;
    let m;
    while ((m = re.exec(html))) {
        tokens.push({
            name: m[2].toLowerCase(),
            closing: m[1] === '/',
            selfClosing: /\/\s*>$/.test(m[0]) || VOID_TAGS.has(m[2].toLowerCase()),
            start: m.index,
            end: m.index + m[0].length,
            raw: m[0]
        });
    }
    return tokens;
}

// عناصر تحمل صنفاً بعينه كرمز كامل (tgme_widget_message لا يطابق
// tgme_widget_message_text)، مع موازنة وسوم نفس الاسم.
function elementsByClass(html, className) {
    const tokens = tokenize(html);
    const found = [];
    tokens.forEach((tok, i) => {
        if (tok.closing) return;
        if (!attrOf(tok.raw, 'class').split(/\s+/).includes(className)) return;
        if (tok.selfClosing) {
            found.push({ ...tok, index: tok.start, inner: '', outer: tok.raw });
            return;
        }
        let depth = 1;
        for (let j = i + 1; j < tokens.length; j++) {
            const t = tokens[j];
            if (t.name !== tok.name) continue;
            if (t.closing) {
                if (--depth === 0) {
                    found.push({
                        ...tok,
                        index: tok.start,
                        inner: html.slice(tok.end, t.start),
                        outer: html.slice(tok.start, t.end)
                    });
                    return;
                }
            } else if (!t.selfClosing) depth++;
        }
    });
    return found;
}

function tagsNamed(html, name) {
    return tokenize(html)
        .filter(t => t.name === name && !t.closing)
        .map(t => ({ ...t, index: t.start }));
}

function htmlToText(html) {
    const text = String(html || '')
        .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '')
        .replace(/<br\b[^>]*>/gi, '\n')
        .replace(/<\/(?:p|div|li|blockquote|pre)\s*>/gi, '\n')
        .replace(/<[^>]+>/g, '');
    return decodeEntities(text)
        .split('\n').map(line => line.replace(/[ \t ]+/g, ' ').trim()).join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, CAPTION_MAX);
}

function backgroundUrl(style) {
    const m = String(style || '').match(/background-image\s*:\s*url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\)/i);
    return m ? decodeEntities((m[1] ?? m[2] ?? m[3] ?? '').trim()) : '';
}

function srcInside(elementHtml, names) {
    for (const name of names) {
        for (const tag of tagsNamed(elementHtml, name)) {
            const src = attrOf(tag.raw, 'src');
            if (src) return src;
        }
    }
    return '';
}

// عناصر الوسائط بترتيب ظهورها. صورة القناة ومعاينات الروابط ليست هنا
// أصلاً: لا ننظر إلا لأصناف وسائط المنشور ووسوم video/audio داخله.
function mediaCandidates(messageHtml) {
    const items = [];
    const players = [
        ...elementsByClass(messageHtml, 'tgme_widget_message_video_player'),
        ...elementsByClass(messageHtml, 'tgme_widget_message_roundvideo_player')
    ];
    for (const el of players) {
        items.push({ kind: 'video', index: el.index, src: srcInside(el.outer, ['video', 'source']) });
    }
    if (!players.length) {
        for (const tag of tagsNamed(messageHtml, 'video')) {
            items.push({ kind: 'video', index: tag.index, src: attrOf(tag.raw, 'src') });
        }
    }
    for (const tag of tagsNamed(messageHtml, 'audio')) {
        items.push({ kind: 'audio', index: tag.index, src: attrOf(tag.raw, 'src') });
    }
    for (const el of elementsByClass(messageHtml, 'tgme_widget_message_photo_wrap')) {
        items.push({
            kind: 'image',
            index: el.index,
            src: backgroundUrl(attrOf(el.raw, 'style')) || srcInside(el.outer, ['img'])
        });
    }
    for (const className of ['tgme_widget_message_sticker_wrap', 'tgme_widget_message_sticker']) {
        for (const el of elementsByClass(messageHtml, className)) {
            items.push({
                kind: 'image',
                index: el.index,
                src: backgroundUrl(attrOf(el.raw, 'style')) || srcInside(el.outer, ['img', 'source'])
            });
        }
    }
    for (const className of ['tgme_widget_message_document_wrap', 'tgme_widget_message_document']) {
        for (const el of elementsByClass(messageHtml, className)) {
            if (/<audio\b/i.test(el.outer)) continue; // صوت أصلاً، لا مستند مكرر
            const hrefs = [attrOf(el.raw, 'href'),
                ...tagsNamed(el.outer, 'a').map(t => attrOf(t.raw, 'href'))];
            items.push({
                kind: 'document',
                index: el.index,
                src: hrefs.find(h => validateMediaUrl(h)) || ''
            });
        }
    }
    // إزالة تكرار الغلاف/الداخل من نفس الموضع تقريباً مع حفظ الترتيب.
    return items
        .sort((a, b) => a.index - b.index)
        .filter((item, i, all) => !all.slice(0, i).some(
            prev => prev.kind === item.kind && Math.abs(prev.index - item.index) < 1));
}

// ── الجلب ───────────────────────────────────────────────────────────
async function fetchTelegramPost(input, options = {}) {
    const post = parseTelegramUrl(input);
    const maxBytes = Number.isFinite(options.maxBytes) && options.maxBytes > 0
        ? Math.min(Math.floor(options.maxBytes), MAX_BYTES) : MAX_BYTES;
    const timeout = Number.isFinite(options.timeout) && options.timeout > 0
        ? Math.min(Math.floor(options.timeout), MAX_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;
    const deadline = Date.now() + timeout;
    const client = pickClient(options);

    const page = await httpGet(client, post.embedUrl, {
        maxBytes: HTML_MAX_BYTES,
        deadline,
        accept: 'text/html',
        what: 'المنشور',
        validateRedirect: dest => validatePageRedirect(dest, post),
        checkContentType: rawType => {
            const mime = String(rawType || '').split(';')[0].trim().toLowerCase();
            if (mime !== 'text/html') {
                throw tgError('TELEGRAM_BAD_TYPE', '❌ صفحة تلجرام رجعت بصيغة غير متوقعة، فأوقفت التحميل.');
            }
            return mime;
        }
    });
    const html = page.buffer.toString('utf8');

    const message = elementsByClass(html, 'tgme_widget_message').find(el => {
        const m = attrOf(el.raw, 'data-post').match(/^([^/]+)\/(\d+)$/);
        return m && m[1].toLowerCase() === post.channel.toLowerCase() &&
            m[2] === String(post.postId);
    });
    if (!message) {
        throw tgError('TELEGRAM_NOT_FOUND',
            '❌ المنشور غير موجود أو ما عام، أو معاينته العامة معطّلة.');
    }

    const textEl = elementsByClass(message.outer, 'tgme_widget_message_text')[0];
    const caption = textEl ? htmlToText(textEl.inner) : '';
    const media = mediaCandidates(message.outer);

    if (!media.length) {
        if (/tgme_widget_message_(?:media_)?(?:unsupported|not_supported|poll)/.test(message.outer)) {
            throw tgError('TELEGRAM_UNAVAILABLE',
                '❌ نوع المنشور ده (استطلاع أو وسائط غير مدعومة) ما متاح في المعاينة العامة.');
        }
        if (caption) return { kind: 'text', mimetype: null, fileName: null, caption };
        throw tgError('TELEGRAM_UNAVAILABLE', '❌ ما لقيت نصاً أو وسائط عامة في المنشور ده.');
    }

    const first = media[0];
    if (!first.src) {
        const why = first.kind === 'video'
            ? 'الفيديو ده كبير أو ما معروض برابط مباشر في المعاينة العامة'
            : first.kind === 'document'
                ? 'المستند ده ما له رابط تحميل مباشر في المعاينة العامة'
                : 'الوسائط دي ما متاحة برابط مباشر في المعاينة العامة';
        throw tgError('TELEGRAM_UNAVAILABLE', `❌ ${why}، وما بنزّل الصورة المصغّرة مكانها.`);
    }
    const mediaUrl = validateMediaUrl(first.src);
    if (!mediaUrl) {
        throw tgError('TELEGRAM_BAD_REDIRECT', '❌ رابط الوسائط ما من نطاق تلجرام المعروف، فما نزّلته.');
    }

    const file = await httpGet(client, mediaUrl, {
        maxBytes,
        deadline,
        accept: '*/*',
        what: 'الملف',
        validateRedirect: dest => {
            const ok = validateMediaUrl(dest.href);
            if (!ok) throw tgError('TELEGRAM_BAD_REDIRECT', '❌ تلجرام وجّه الملف لنطاق غير معروف، فأوقفت التحميل.');
            return ok;
        },
        checkContentType: mediaContentType(first.kind)
    });

    return {
        kind: first.kind,
        buffer: file.buffer,
        mimetype: file.mimetype,
        fileName: `telegram-${post.channel}-${post.postId}.${MIME_EXT[file.mimetype] || 'bin'}`,
        caption
    };
}

module.exports = {
    parseTelegramUrl,
    fetchTelegramPost,
    MAX_BYTES,
    DEFAULT_TIMEOUT_MS
};
