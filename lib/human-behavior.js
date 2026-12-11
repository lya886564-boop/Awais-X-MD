'use strict';
/**
 * سلوك بشري للردود (2026-12-11):
 *  1) تأخير عشوائي حقيقي 5–12 ثانية قبل رد البوت على غير المالك —
 *     ما ثابت أبداً (مرة 5، مرة 7.3، مرة 12...).
 *  2) "يكتب..." (composing) في الجزء الأخير من الانتظار، وتفضل ظاهرة
 *     أثناء تجهيز الرد، وبعدين paused بعد الإرسال.
 *  3) نوم الليل بتوقيت السودان (CAT = UTC+2): من 00:00 لحدي 07:00
 *     البوت ما بيرد عادي على غير المالك، وبيكتب مرة واحدة بس في
 *     المحادثة في الليلة: "أنا نايم، برد ليك الصباح".
 *
 * التوقيت محسوب من UTC + ساعتين صراحةً، فما بيتأثر بتوقيت الحاوية.
 */

const CAT_OFFSET_MS = 2 * 60 * 60 * 1000; // Africa/Khartoum = UTC+2 (بدون توقيت صيفي)
const DELAY_MIN_MS = 5000;
const DELAY_MAX_MS = 12000;
const NIGHT_START_HOUR = 0;  // 00:00
const NIGHT_END_HOUR = 7;    // لحدي 06:59:59 — الساعة 7 صباحاً البوت صاحي
const SLEEP_MESSAGE = 'أنا نايم، برد ليك الصباح';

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

// تأخير عشوائي 5000–12000 مللي ثانية شامل الطرفين، بدقة المللي ثانية
function randomReplyDelayMs(random) {
    const rnd = typeof random === 'function' ? random : Math.random;
    let v = Number(rnd());
    if (!Number.isFinite(v)) v = 0;
    v = Math.min(1, Math.max(0, v));
    return DELAY_MIN_MS + Math.min(DELAY_MAX_MS - DELAY_MIN_MS, Math.floor(v * (DELAY_MAX_MS - DELAY_MIN_MS + 1)));
}

// تاريخ/ساعة الخرطوم: بنزيح اللحظة ساعتين ونقرأ حقول UTC،
// فالنتيجة صح مهما كان TZ الحاوية.
function khartoumDate(ms) {
    return new Date((ms == null ? nowMs() : ms) + CAT_OFFSET_MS);
}

function isNightKhartoum(ms) {
    const h = khartoumDate(ms).getUTCHours();
    return h >= NIGHT_START_HOUR && h < NIGHT_END_HOUR;
}

// معرّف الليلة الحالية بتوقيت الخرطوم (النوم 00:00–07:00 كله في نفس اليوم)
function nightId(ms) {
    const d = khartoumDate(ms);
    const p = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

// رسالة النوم مرة واحدة بس لكل محادثة في الليلة (لكل جلسة براها)،
// عشان ما يبقى سبام مع كل رسالة. الحجز متزامن، فالرسايل المتوازية
// في نفس اللحظة ما بتطلع رسالتين.
const sleepNotices = new Map(); // `${session}|${chat}` -> nightId
function claimSleepNotice(sessionChatId, chatJid, ms) {
    const id = nightId(ms);
    const key = `${sessionChatId}|${chatJid}`;
    if (sleepNotices.get(key) === id) return false;
    sleepNotices.set(key, id);
    if (sleepNotices.size > 5000) { // تنظيف خفيف: امسح الليالي القديمة
        for (const [k, v] of sleepNotices) if (v !== id) sleepNotices.delete(k);
    }
    return true;
}

// حضور واتساب بأمان: غياب الدالة (ماسنجر مثلاً) أو فشلها ما بيكسر الرد أبداً
async function safePresence(sock, state, jid) {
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
 * الانتظار البشري قبل الرد: مجموع الانتظار عشوائي 5–12 ثانية.
 * الجزء الأول سكوت (زي الزول الشاف الرسالة بعد شوية)، و"يكتب..."
 * بتظهر في الجزء الأخير بس (تقريباً 1.2–3.5 ثانية) وتفضل أثناء
 * تجهيز الرد. بترجع دالة إيقاف تتنادى بعد الإرسال (paused).
 * typing=false (تفاعل بس، أو يكتب_تلقائياً مقفول): انتظار بدون حضور.
 */
async function humanWait(sock, jid, opts) {
    const typing = !opts || opts.typing !== false;
    let total;
    if (typeof testOverrides.delayMs === 'function') total = testOverrides.delayMs();
    else if (testOverrides.delayMs != null) total = testOverrides.delayMs;
    else total = randomReplyDelayMs();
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
    SLEEP_MESSAGE,
    randomReplyDelayMs,
    khartoumDate,
    isNightKhartoum,
    nightId,
    claimSleepNotice,
    safePresence,
    startTyping,
    humanWait,
    nowMs,
    __setTestOverrides,
    __sleepNotices: sleepNotices,
};
