'use strict';
/* نظام تصميم نصوص إيتاشي (2026-12-12) — نقي، بلا تبعيات.
   قاعدة واحدة صارمة: إطار علوي وسفلي فقط، والجسم بينهما حرفياً كما
   كتبه صاحبه — لا ║ في أول كل سطر، ولا لمس لروابط أو منشن أو ترقيم
   أو نصوص داخل الجسم (الإطار الجانبي كان يكسر النسخ والروابط في
   واتساب). التوقيع لا يُكتب هنا أبداً: sendText يضيفه مرة واحدة عبر
   withFooter، فيستحيل أن يظهر توقيعان. */

const TOP = '╔══ ✦ ';
const BOTTOM = '╚══ ✦ ════════════ ✦ ══╝';

// صندوق: سطر عنوان مؤطر فوق، الجسم حرفياً، سطر إغلاق تحت.
// العنوان يُنزع منه نجوم العريض القديمة ثم يُعرَّض مرة واحدة.
function box(title, body) {
    const t = String(title == null ? '' : title).replace(/\*/g, '').replace(/\s+/g, ' ').trim();
    const b = String(body == null ? '' : body);
    return `${TOP}*${t}* ✦ ══╗\n${b}\n${BOTTOM}`;
}

// شريط تقدم نصي: bar(7, 10) = ▰▰▰▰▰▰▰▱▱▱ — محصور دائماً،
// وقيم غير صالحة (NaN/سالب/أكبر من السقف) لا تكسره.
function bar(value, max, width = 10) {
    const w = Math.max(1, Math.min(30, Math.floor(Number(width)) || 10));
    const v = Number(value), m = Number(max);
    const n = (Number.isFinite(v) && Number.isFinite(m) && m > 0)
        ? Math.max(0, Math.min(w, Math.round((v / m) * w))) : 0;
    return '▰'.repeat(n) + '▱'.repeat(w - n);
}

// هل النص مؤطر أصلاً (نظامنا أو الإطارات القديمة ╔═)؟ عندها لا نلمسه —
// هذا ما يجعل styleReply ثابتة عند التكرار (idempotent).
const isFramed = text => /[╔╭]/.test(String(text || ''));

// رسائل الحالة القصيرة (خطأ/نجاح/انتظار/قفل...) تصل كما هي بلا صندوق:
// الصندوق حول «❌ أدخل نصاً» زخرفة بلا فائدة وتُبطئ القراءة.
const STATUS_RE = /^\s*(❌|✅|✔️|⛔|🚫|⚠️|❗|⏳|📥|🔒|🔓|🏓)/u;

/* تأطير محافظ لرد جاهز:
   يؤطر فقط إذا كان متعدد الأسطر، طوله ≤ 1800، وسطرُه الأول عنوانٌ
   عريض قصير (نجمتان حول أغلب السطر، بلا رابط أو منشن أو كود).
   كل ما عدا ذلك يرجع حرفياً كما هو. الجسم بعد السطر الأول لا يُمسّ. */
function styleReply(text, opts = {}) {
    if (typeof text !== 'string' || !text) return text;
    const max = Number(opts.maxLength) > 0 ? Number(opts.maxLength) : 1800;
    if (text.length > max || isFramed(text) || STATUS_RE.test(text)) return text;
    if (text.includes('```')) return text;               // كود/JSON: لا إطار
    const nl = text.indexOf('\n');
    if (nl < 0) return text;                              // سطر واحد: كما هو
    const first = text.slice(0, nl).trim();
    const body = text.slice(nl + 1);
    if (!body.trim() || first.length < 3 || first.length > 90) return text;
    if (/https?:\/\//i.test(first) || /@\d{5,}/.test(first)) return text;
    const bold = first.match(/\*([^*\n]{2,70})\*/);
    if (!bold) return text;
    // العنوان هو السطر فعلاً: ما خارج النجمتين إيموجي/زخرفة قصيرة فقط،
    // لا جملة كاملة فيها كلمة عريضة في المنتصف.
    const outside = first.replace(bold[0], '').trim();
    if (outside.length > 14 || /[\p{L}\p{N}]{4,}/u.test(outside)) return text;
    return box(first, body);
}

/* توقيع واحد بالضبط: يضيف footer إلا إذا كان النص يحمله أصلاً أو يحمل
   أي توقيع معروف آخر في also (مثل POWERED_BY داخل النصوص الدينية). */
function withFooter(text, footer, also = []) {
    const t = String(text == null ? '' : text);
    if (!footer || typeof footer !== 'string') return t;
    const core = footer.trim();
    if (!core || t.includes(core)) return t;
    if ((also || []).some(s => s && t.includes(String(s).trim()))) return t;
    return t + footer;
}

module.exports = { box, styleReply, bar, withFooter, isFramed, BOTTOM };
