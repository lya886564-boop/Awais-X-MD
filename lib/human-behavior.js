'use strict';
/**
 * سلوك بشري للردود (2026-12-11):
 *  1) تأخير عشوائي حقيقي 5–12 ثانية قبل رد البوت على الكل حتى المالك
 *     (2026-12-12: "انا زاتي يتاخر معاي" — ما في استثناء للمالك) —
 *     ما ثابت أبداً (مرة 5، مرة 7.3، مرة 12...).
 *  2) "يكتب..." (composing) في الجزء الأخير من الانتظار، وتفضل ظاهرة
 *     أثناء تجهيز الرد، وبعدين paused بعد الإرسال.
 *  3) نوم حقيقي بتوقيت السودان (CAT = UTC+2): اتصال واتساب نفسه
 *     بيتفصل 21:00 ويرجع 04:00 (في awaismain.js)، حتى للمالك،
 *     بدون رسالة نوم وبدون تسجيل خروج أو حذف الجلسة.
 *
 * التوقيت محسوب من UTC + ساعتين صراحةً، فما بيتأثر بتوقيت الحاوية.
 */

const CAT_OFFSET_MS = 2 * 60 * 60 * 1000; // Africa/Khartoum = UTC+2 (بدون توقيت صيفي)
const DELAY_MIN_MS = 5000;
const DELAY_MAX_MS = 12000;
const FAST_DELAY_MIN_MS = 1000; // جرعة التسريع: 1–3 ثواني لصاحبها بس
const FAST_DELAY_MAX_MS = 3000;
const NIGHT_START_HOUR = 21; // 21:00 CAT: فصل واتساب
const NIGHT_END_HOUR = 4;    // 04:00 CAT: إعادة الاتصال (03:59:59 لسه نايم)
// استثناء المالك لليلة واحدة بس (طلبه 2026-12-13: "انشر صحيها الليلة بس"):
// صاحية من 2026-12-12 21:00 CAT لحدي 2026-12-13 04:00 CAT، وبعدها الجدول
// الطبيعي زي ما هو تماماً — تنام تاني 2026-12-13 21:00 CAT. ما إلغاء للنوم.
const ONE_NIGHT_WAKE_START_MS = Date.UTC(2026, 11, 12, NIGHT_START_HOUR) - CAT_OFFSET_MS;
const ONE_NIGHT_WAKE_END_MS = Date.UTC(2026, 11, 13, NIGHT_END_HOUR) - CAT_OFFSET_MS;
const STALE_MESSAGE_MS = 15 * 60 * 1000; // رسائل أقدم من كده عند الوصول ما بتتنفذ

// للاختبارات بس: تثبيت الساعة/التأخير بدون انتظار ثواني حقيقية
let testOverrides = {};
function __setTestOverrides(o) { testOverrides = o || {}; }

function nowMs() {
    return typeof testOverrides.now === 'function' ? testOverrides.now() : Date.now();
}

function sleepMs(ms) {
    if (!(ms > 0)) return Promise.resolve();
    if (typeof testOverrides.sleep === 'function') return testOverrides.sleep(ms);
    return new Promise(r => setTimeout(r, ms));
}

// تأخير عشوائي 5000–12000 مللي ثانية شامل الطرفين، بدقة المللي ثانية.
// fast=true (جرعة تسريع شغالة لصاحب الرسالة): 1000–3000 بدلاً عنها —
// ده تأخير البوت المقصود بس؛ وقت تجهيز التنزيل/الذكاء ممكن يزيد فوقه.
function randomReplyDelayMs(random, fast) {
    const rnd = typeof random === 'function' ? random : Math.random;
    let v = Number(rnd());
    if (!Number.isFinite(v)) v = 0;
    v = Math.min(1, Math.max(0, v));
    const lo = fast ? FAST_DELAY_MIN_MS : DELAY_MIN_MS;
    const hi = fast ? FAST_DELAY_MAX_MS : DELAY_MAX_MS;
    return lo + Math.min(hi - lo, Math.floor(v * (hi - lo + 1)));
}

// تاريخ/ساعة الخرطوم: بنزيح اللحظة ساعتين ونقرأ حقول UTC،
// فالنتيجة صح مهما كان TZ الحاوية.
function khartoumDate(ms) {
    return new Date((ms == null ? nowMs() : ms) + CAT_OFFSET_MS);
}

function isOneNightWake(ms) {
    const at = ms == null ? nowMs() : ms;
    return at >= ONE_NIGHT_WAKE_START_MS && at < ONE_NIGHT_WAKE_END_MS;
}

function isNightKhartoum(ms) {
    if (isOneNightWake(ms)) return false;
    const h = khartoumDate(ms).getUTCHours();
    if (NIGHT_START_HOUR === NIGHT_END_HOUR) return false;
    return NIGHT_START_HOUR < NIGHT_END_HOUR
        ? (h >= NIGHT_START_HOUR && h < NIGHT_END_HOUR)
        : (h >= NIGHT_START_HOUR || h < NIGHT_END_HOUR);
}

// لحظة ساعة كاملة بتوقيت الخرطوم حول يوم اللحظة المعطاة، كـ epoch ms.
function khartoumHourMs(ms, dayOffset, hour) {
    const d = khartoumDate(ms);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + dayOffset, hour) - CAT_OFFSET_MS;
}

// أول حد جاي بعد اللحظة دي بيغيّر الحالة فعلاً: 21:00 (نوم) أو 04:00
// (صحيان). حدّا ليلة الاستثناء (21:00 يوم 12 و04:00 يوم 13) ما بيغيّروا
// الحالة، فبيتخطوا: لا فصل بالليل ولا صحيان مكرر/socket تاني عند 04:00.
function nextNightBoundary(ms) {
    const at = ms == null ? nowMs() : ms;
    const candidates = [];
    for (let day = -1; day <= 3; day++) {
        candidates.push({ atMs: khartoumHourMs(at, day, NIGHT_START_HOUR), action: 'sleep' });
        candidates.push({ atMs: khartoumHourMs(at, day, NIGHT_END_HOUR), action: 'wake' });
    }
    return candidates
        .filter(c => c.atMs > at && isNightKhartoum(c.atMs) !== isNightKhartoum(c.atMs - 1))
        .sort((a, b) => a.atMs - b.atMs)[0];
}

// بداية فترة الصحيان الحالية (آخر 04:00 فاتت)، أو null أثناء النوم.
function awakeWindowStartMs(ms) {
    const at = ms == null ? nowMs() : ms;
    if (isNightKhartoum(at)) return null;
    const starts = [];
    for (let day = -2; day <= 0; day++) starts.push(khartoumHourMs(at, day, NIGHT_END_HOUR));
    // صحيان حقيقي بس (نوم -> صحيان): 04:00 يوم 13 ما بداية جديدة، لأن
    // ليلة الاستثناء كانت صاحية أصلاً، فالفترة متصلة من 04:00 يوم 12.
    return Math.max(...starts.filter(t => t <= at && isNightKhartoum(t - 1) && !isNightKhartoum(t)));
}

// messageTimestamp في Baileys ممكن يكون ثواني، نص، أو Long {low, high}.
function messageTimestampMs(ts) {
    if (ts == null) return null;
    let n;
    if (typeof ts === 'object') {
        if (typeof ts.toNumber === 'function') n = ts.toNumber();
        else if (ts.low != null || ts.high != null) n = (Number(ts.high) || 0) * 4294967296 + (Number(ts.low) >>> 0);
    } else n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return null;
    return n < 100000000000 ? n * 1000 : n; // ثواني -> مللي ثانية
}

/**
 * حماية من دفعة الرسايل القديمة بعد الصحيان/إعادة الاتصال:
 * أي رسالة اتبعتت قبل 04:00 (أثناء الفصل) أو أقدم من 15 دقيقة
 * لحظة وصولها ما بتتنفذ. الرسايل الحية العادية بتوصل في ثواني،
 * فهامش الـ15 دقيقة ما بيضيّعها. بدون طابع زمني صالح: ما بنحذفها.
 */
function isStaleWhatsAppMessage(ts, ms) {
    const at = ms == null ? nowMs() : ms;
    const t = messageTimestampMs(ts);
    if (t == null) return false;
    if (isNightKhartoum(at)) return true;
    const cutoff = Math.max(awakeWindowStartMs(at) || 0, at - STALE_MESSAGE_MS);
    return t < cutoff;
}

/**
 * مؤقّت واحد بس لكل جلسة للحد الجاي (21:00/04:00). إعادة التسليح
 * بتمسح القديم دايماً، فإعادة الاتصال والأخطاء ما بتعمل مؤقّتات
 * مكررة. لو المؤقّت صحى بدري ملي ثانية بيتسلح تاني بدل ما ينفذ بدري.
 */
function createNightSchedule(callbacks) {
    const cb = callbacks || {};
    let timer = null;
    let boundary = null;
    function stop() {
        if (timer != null) (testOverrides.clearTimer || clearTimeout)(timer);
        timer = null;
        boundary = null;
    }
    function arm() {
        stop();
        const at = nowMs();
        boundary = nextNightBoundary(at);
        const target = boundary;
        timer = (testOverrides.setTimer || setTimeout)(() => {
            timer = null;
            if (nowMs() < target.atMs) { arm(); return; }
            const night = isNightKhartoum();
            arm(); // الحد البعده جاهز قبل أي كود ممكن يغلط
            if (night) { if (cb.onSleep) cb.onSleep(); }
            else if (cb.onWake) cb.onWake();
        }, Math.max(0, target.atMs - at));
        return boundary;
    }
    return { arm, stop, get boundary() { return boundary; }, get timer() { return timer; } };
}

// حضور واتساب بأمان: غياب الدالة (ماسنجر مثلاً) أو فشلها ما بيكسر الرد أبداً
async function safePresence(sock, state, jid) {
    if (isNightKhartoum()) return; // واتساب مفصول بالليل: ما في حضور أبداً
    try {
        if (sock && typeof sock.sendPresenceUpdate === 'function') {
            await sock.sendPresenceUpdate(state, jid);
        }
    } catch { /* الحضور تجميلي — الرد أهم */ }
}

// إظهار "يكتب..." والإبقاء عليها (واتساب بيطفيها بعد ثواني، فبنجددها)
// لحدي ما تتنادى دالة الإيقاف الراجعة — وهي بتبعت paused مرة واحدة.
async function startTyping(sock, jid) {
    await safePresence(sock, 'composing', jid);
    const timer = setInterval(() => { safePresence(sock, 'composing', jid); }, 8000);
    if (timer.unref) timer.unref();
    let stopped = false;
    return async () => {
        if (stopped) return;
        stopped = true;
        clearInterval(timer);
        await safePresence(sock, 'paused', jid);
    };
}

/**
 * الانتظار البشري قبل الرد: مجموع الانتظار عشوائي 5–12 ثانية
 * (أو 1–3 لو opts.fast — جرعة تسريع صاحب الرسالة شغالة).
 * الجزء الأول سكوت (زي الزول الشاف الرسالة بعد شوية)، و"يكتب..."
 * بتظهر في الجزء الأخير بس (تقريباً 1.2–3.5 ثانية) وتفضل أثناء
 * تجهيز الرد. بترجع دالة إيقاف تتنادى بعد الإرسال (paused).
 * typing=false (تفاعل بس، أو يكتب_تلقائياً مقفول): انتظار بدون حضور.
 */
async function humanWait(sock, jid, opts) {
    const typing = !opts || opts.typing !== false;
    let total;
    if (typeof testOverrides.delayMs === 'function') total = testOverrides.delayMs(opts);
    else if (testOverrides.delayMs != null) total = testOverrides.delayMs;
    else total = randomReplyDelayMs(undefined, !!(opts && opts.fast));
    total = Math.max(0, Number(total) || 0);
    if (!typing) {
        await sleepMs(total);
        return async () => {};
    }
    const typingMs = Math.min(total, Math.min(3500, Math.max(1200, Math.round(total * 0.35))));
    await sleepMs(total - typingMs);
    const stop = await startTyping(sock, jid);
    await sleepMs(typingMs);
    return stop;
}

module.exports = {
    DELAY_MIN_MS,
    DELAY_MAX_MS,
    FAST_DELAY_MIN_MS,
    FAST_DELAY_MAX_MS,
    NIGHT_START_HOUR,
    NIGHT_END_HOUR,
    ONE_NIGHT_WAKE_START_MS,
    ONE_NIGHT_WAKE_END_MS,
    STALE_MESSAGE_MS,
    randomReplyDelayMs,
    khartoumDate,
    isOneNightWake,
    isNightKhartoum,
    nextNightBoundary,
    awakeWindowStartMs,
    messageTimestampMs,
    isStaleWhatsAppMessage,
    createNightSchedule,
    safePresence,
    startTyping,
    humanWait,
    nowMs,
    __setTestOverrides,
};
