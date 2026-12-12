'use strict';
/**
 * lib/max.js — حزمة قدرات إضافية مستقلة تماماً (تنفيذ أصلي، بلا أي تبعيات).
 *
 * وحدة قابلة للربط لاحقاً من awaiscode.js دون أن تعرف شيئاً عن واتساب أو
 * Baileys: كل دالة تأخذ معرّفات نصية (جلسة/محادثة/مستخدم) وترجع نتيجة
 * منظمة { ok, text, ... } حيث text رد عربي جاهز للإرسال إن أراد الرابط.
 * لا ترسل رسائل، لا تطرد، لا تكتم بنفسها: الكتم المستقبلي حالة
 * مستحقة يستهلكها مجدول الرابط عبر dueJobs() وينفذها هو.
 * لا رسائل مجدولة هنا: .تذكير الموجود في awaiscode.js يغطيها، فلا نسخة
 * ثانية تنافسه. ولا إحصائيات جهاز: .إحصائيات موجودة؛ تشخيصنا وجود
 * متغيرات بيئة فقط. وحدود الباقي مدروسة ضد الموجود: ملاحظات شخصية لكل
 * مستخدم لا حقائق .تذكر للمالك في ذاكرة الذكاء، ميزانية مال حقيقي لا
 * نقاط البنك، رعاية حيوان (شبع/سعادة) لا شارة غراب المتجر ومكافأته،
 * RPG بصحة وقتال لا مستوى الرسائل ولا تعدين النقاط، بعثات يومية
 * بمكافأة مرة لا إنجازات دائمة ولا .يومي، وكتم لوقت قادم لا القفل
 * الفوري المؤقت.
 *
 * التخزين: ملف JSON واحد لكل جلسة (max.json داخل مجلد الجلسة)، كتابة
 * ذرية (ملف مؤقت + fsync + rename)، حدود حجم وعدد على كل شيء، وعزل
 * صارم بين الجلسات والمحادثات والمستخدمين. ملف خربان يُحجر جانباً
 * (max.json.corrupt-<ts>) ويُبدأ من جديد بدل كسر البوت.
 *
 * الصلاحيات: دوال الإدارة (حظر/تعطيل أوامر/sudo/بادئة/كلمات مفتاحية)
 * تشترط { isOwner: true } صراحة، والكتم المجدول يشترط مالكاً أو مشرفاً.
 * الرابط هو من يتحقق من هوية المالك الحقيقية ويمرر العلم.
 *
 * الوقت والعشوائية قابلان للحقن ({ now, rng }) فكل شيء حتمي في الاختبار.
 */
const fs = require('fs');
const path = require('path');

const LIMITS = Object.freeze({
    fileBytes: 4 * 1024 * 1024, // سقف قراءة الملف؛ الأكبر يُحجر
    users: 2000, chats: 500,
    banned: 500, sudo: 50, disabled: 200, afk: 1000,
    keywordsPerChat: 50, keywordChars: 60, replyChars: 1000,
    jobs: 200, jobsPerChat: 50,
    jobHorizonMs: 30 * 24 * 3600000, muteMaxMs: 7 * 24 * 3600000,
    notes: 50, noteChars: 1000, tasks: 100, taskChars: 300,
    budgetEntries: 500, budgetLabelChars: 120, budgetAmountMax: 1e12,
    reasonChars: 200, nameChars: 40, idChars: 128, textToolChars: 20000,
});

// بعثات يومية حقيقية: لا تتقدم إلا بأفعال يسجلها الرابط فعلاً عبر
// recordAction() عند حدوثها، والمكافأة تُطالب مرة واحدة في اليوم.
// النقاط نفسها ملك نظام البنك عند الرابط؛ هنا نرجع مقدار المكافأة فقط.
const MISSIONS = Object.freeze([
    { id: 'messages', action: 'message', target: 20, reward: 30, label: 'أرسل 20 رسالة' },
    { id: 'games', action: 'game', target: 3, reward: 25, label: 'العب 3 ألعاب' },
    { id: 'quiz', action: 'quiz', target: 5, reward: 25, label: 'أجب عن 5 أسئلة مسابقة' },
    { id: 'pet', action: 'pet', target: 1, reward: 10, label: 'اعتنِ بحيوانك الأليف مرة' },
    { id: 'rpg', action: 'rpg', target: 3, reward: 20, label: 'قم بـ3 مغامرات RPG' },
]);
const MISSION_ACTIONS = new Set(MISSIONS.map((m) => m.action));

// كلمات المشنقة: قائمة أصلية قصيرة مع تلميح لكل كلمة.
const HANGMAN_WORDS = Object.freeze([
    { word: 'مدرسة', hint: 'مكان التعلم' }, { word: 'قهوة', hint: 'مشروب الصباح' },
    { word: 'صحراء', hint: 'رمال واسعة' }, { word: 'نيل', hint: 'نهر طويل' },
    { word: 'قمر', hint: 'يضيء الليل' }, { word: 'شمس', hint: 'نجم النهار' },
    { word: 'كتاب', hint: 'صفحات ومعرفة' }, { word: 'بحر', hint: 'ماء مالح واسع' },
    { word: 'جبل', hint: 'مرتفع صخري' }, { word: 'مطر', hint: 'ماء من السماء' },
    { word: 'نخلة', hint: 'شجرة التمر' }, { word: 'سفينة', hint: 'تمشي على الماء' },
    { word: 'طائرة', hint: 'تطير بالناس' }, { word: 'حديقة', hint: 'خضرة وأزهار' },
    { word: 'مكتبة', hint: 'بيت الكتب' }, { word: 'نجمة', hint: 'تلمع ليلاً' },
    { word: 'صقر', hint: 'طائر جارح سريع' }, { word: 'أسد', hint: 'ملك الغابة' },
    { word: 'ذهب', hint: 'معدن أصفر ثمين' }, { word: 'فضة', hint: 'معدن أبيض ثمين' },
    { word: 'موسيقى', hint: 'ألحان وإيقاع' }, { word: 'رسم', hint: 'ألوان ولوحات' },
    { word: 'شطرنج', hint: 'لعبة ملوك وبيادق' }, { word: 'فانوس', hint: 'نور رمضان' },
]);

const RPG_ENEMIES = Object.freeze(['ذئب الرمال', 'لص الطريق', 'عقرب الصخر', 'حارس الكهف', 'غراب الظل', 'وحش الوادي']);
const RPG_RESOURCES = Object.freeze([
    { id: 'wood', label: 'خشب' }, { id: 'stone', label: 'حجر' }, { id: 'herb', label: 'عشبة علاج' },
]);

/* ---------------- أدوات صغيرة ---------------- */

const ok = (extra) => Object.assign({ ok: true }, extra);
const fail = (error, text, extra) => Object.assign({ ok: false, error, text }, extra || {});
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// معرّف معتم نظيف: يزيل رقم الجهاز من JID (123:4@s.whatsapp.net ←
// 123@s.whatsapp.net) ولا يقبل فراغات/تحكم/مفاتيح خطرة. يرجع null عند الرفض.
function normId(v, max = LIMITS.idChars) {
    if (v == null) return null;
    let s = String(v).trim();
    if (!s || s.length > max || /[\s\u0000-\u001f\u007f]/.test(s)) return null;
    const at = s.indexOf('@');
    if (at > 0) s = s.slice(0, at).split(':')[0] + '@' + s.slice(at + 1).toLowerCase();
    return FORBIDDEN_KEYS.has(s) ? null : s;
}

// نص مستخدم نظيف: قصّ أطراف، حذف محارف تحكم (عدا سطر جديد)، سقف طول
// يُرفض عنده النص كله بدل قصّه بصمت.
function cleanText(v, max) {
    if (v == null) return null;
    const s = String(v).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
    return s && s.length <= max ? s : null;
}

// تطبيع عربي للمطابقة فقط (لا يُعرض): تشكيل وتطويل محذوفان، همزات
// الألف موحدة، ى←ي، ة←ه، ؤ←و، ئ←ي، فراغات مضغوطة.
function normalizeArabic(v) {
    return String(v == null ? '' : v)
        .replace(/[\u064b-\u0652\u0670\u0640]/g, '')
        .replace(/[إأآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
        .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
        .toLowerCase().replace(/\s+/g, ' ').trim();
}

// بادئة آمنة: 1-2 محرف من قائمة ترقيم صريحة فقط. لا حروف ولا أرقام ولا
// فراغات ولا أقواس/اقتباس/شرطة مائلة عكسية، فلا تكسر تحليل الأوامر.
const PREFIX_CHARS = new Set([...'.!#$%&*+-/:;=?@^_~،؟']);
function validatePrefix(v) {
    if (typeof v !== 'string') return null;
    const chars = [...v.trim()];
    if (chars.length < 1 || chars.length > 2) return null;
    return chars.every((c) => PREFIX_CHARS.has(c)) ? chars.join('') : null;
}

// مدة بشرية ← مللي ثانية: "30 ثانية"، "10د"، "10 دقائق"، "2 ساعة"،
// "1 يوم"، "30s"، "5m"، "2h"، "1d". يرجع null عند عدم الفهم.
const DELAY_UNITS = [
    [/^(?:ث|ثانية|ثواني|ثوان|s|sec|seconds?)$/i, 1000],
    [/^(?:د|دقيقة|دقائق|دقايق|m|min|minutes?)$/i, 60000],
    [/^(?:ساعة|ساعات|h|hr|hours?)$/i, 3600000],
    [/^(?:يوم|أيام|ايام|d|days?)$/i, 86400000],
];
function parseDelayMs(v) {
    const m = String(v == null ? '' : v).trim().match(/^(\d+(?:\.\d+)?)\s*(\S+)$/);
    if (!m) return null;
    const n = Number(m[1]);
    if (!Number.isFinite(n) || n <= 0) return null;
    for (const [re, ms] of DELAY_UNITS) if (re.test(m[2])) return Math.round(n * ms);
    return null;
}

function fmtDuration(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    if (s < 60) return `${s} ثانية`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} دقيقة`;
    const h = Math.floor(m / 60);
    if (h < 24) return m % 60 ? `${h} ساعة و${m % 60} دقيقة` : `${h} ساعة`;
    const d = Math.floor(h / 24);
    return h % 24 ? `${d} يوم و${h % 24} ساعة` : `${d} يوم`;
}
const fmtNum = (n) => {
    const r = Math.round(n * 1e6) / 1e6;
    return Number.isInteger(r) ? String(r) : String(r);
};

/* ---------------- أدوات نص وحساب (نقية، بلا حالة) ---------------- */

const UNIT_DEFS = {
    // [فئة, معامل نحو الأساس, اسم عربي]
    mm: ['length', 0.001, 'مم'], cm: ['length', 0.01, 'سم'], m: ['length', 1, 'متر'],
    km: ['length', 1000, 'كم'], in: ['length', 0.0254, 'بوصة'], ft: ['length', 0.3048, 'قدم'],
    yd: ['length', 0.9144, 'ياردة'], mi: ['length', 1609.344, 'ميل'],
    g: ['mass', 0.001, 'غرام'], kg: ['mass', 1, 'كغ'], ton: ['mass', 1000, 'طن'],
    lb: ['mass', 0.45359237, 'رطل'], oz: ['mass', 0.028349523125, 'أونصة'],
    ml: ['volume', 0.001, 'مل'], l: ['volume', 1, 'لتر'],
    cup: ['volume', 0.2365882365, 'كوب'], gal: ['volume', 3.785411784, 'غالون'],
    s: ['time', 1, 'ثانية'], min: ['time', 60, 'دقيقة'], h: ['time', 3600, 'ساعة'],
    day: ['time', 86400, 'يوم'], week: ['time', 604800, 'أسبوع'],
    b: ['data', 1, 'بايت'], kb: ['data', 1024, 'كيلوبايت'], mb: ['data', 1024 ** 2, 'ميغابايت'],
    gb: ['data', 1024 ** 3, 'غيغابايت'], tb: ['data', 1024 ** 4, 'تيرابايت'],
    c: ['temp', null, '°م'], f: ['temp', null, '°ف'], k: ['temp', null, 'كلفن'],
};
const UNIT_ALIASES = {
    'مم': 'mm', 'ملم': 'mm', 'مليمتر': 'mm', 'سم': 'cm', 'سنتيمتر': 'cm', 'م': 'm', 'متر': 'm', 'أمتار': 'm', 'امتار': 'm',
    'كم': 'km', 'كيلومتر': 'km', 'كيلو_متر': 'km', 'بوصة': 'in', 'انش': 'in', 'إنش': 'in', 'قدم': 'ft', 'ياردة': 'yd',
    'ميل': 'mi', 'أميال': 'mi', 'اميال': 'mi', 'mile': 'mi', 'miles': 'mi', 'meter': 'm', 'meters': 'm', 'metre': 'm',
    'غرام': 'g', 'جرام': 'g', 'كغ': 'kg', 'كيلو': 'kg', 'كيلوغرام': 'kg', 'كيلوجرام': 'kg', 'طن': 'ton',
    'رطل': 'lb', 'باوند': 'lb', 'أونصة': 'oz', 'اونصة': 'oz',
    'مل': 'ml', 'لتر': 'l', 'ليتر': 'l', 'كوب': 'cup', 'غالون': 'gal', 'جالون': 'gal',
    'ثانية': 's', 'ثواني': 's', 'ث': 's', 'sec': 's', 'دقيقة': 'min', 'دقائق': 'min', 'د': 'min',
    'ساعة': 'h', 'ساعات': 'h', 'يوم': 'day', 'أيام': 'day', 'ايام': 'day', 'أسبوع': 'week', 'اسبوع': 'week',
    'بايت': 'b', 'كيلوبايت': 'kb', 'ميغابايت': 'mb', 'ميجا': 'mb', 'غيغابايت': 'gb', 'جيجا': 'gb', 'تيرابايت': 'tb',
    'مئوية': 'c', 'سيليزيوس': 'c', 'فهرنهايت': 'f', 'كلفن': 'k', 'celsius': 'c', 'fahrenheit': 'f', 'kelvin': 'k',
};
function resolveUnit(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase().replace(/^°/, '');
    if (UNIT_DEFS[s]) return s;
    return UNIT_ALIASES[s] || UNIT_ALIASES[String(v || '').trim()] || null;
}
function convertUnits(value, from, to) {
    const n = Number(value);
    const a = resolveUnit(from); const b = resolveUnit(to);
    if (!Number.isFinite(n)) return fail('bad_value', 'القيمة ليست رقماً.');
    if (!a || !b) return fail('unknown_unit', `وحدة غير معروفة: ${!a ? from : to}`);
    if (UNIT_DEFS[a][0] !== UNIT_DEFS[b][0]) return fail('unit_mismatch', 'الوحدتان من نوعين مختلفين، لا تحويل بينهما.');
    let out;
    if (UNIT_DEFS[a][0] === 'temp') {
        const c = a === 'c' ? n : a === 'f' ? (n - 32) * 5 / 9 : n - 273.15;
        out = b === 'c' ? c : b === 'f' ? c * 9 / 5 + 32 : c + 273.15;
    } else out = n * UNIT_DEFS[a][1] / UNIT_DEFS[b][1];
    const rounded = Math.round(out * 1e6) / 1e6;
    return ok({ value: rounded, from: a, to: b, text: `${fmtNum(n)} ${UNIT_DEFS[a][2]} = ${fmtNum(rounded)} ${UNIT_DEFS[b][2]}` });
}
// "10 كم إلى ميل" / "100 فهرنهايت الى مئوية" / "5 kg to lb"
function convertUnitsText(v) {
    const m = String(v == null ? '' : v).trim()
        .match(/^(-?\d+(?:\.\d+)?)\s*(\S+)\s+(?:إلى|الى|لـ|ل|to|in|=)\s*(\S+)$/i);
    if (!m) return fail('bad_format', 'الصيغة: 10 كم إلى ميل');
    return convertUnits(Number(m[1]), m[2], m[3]);
}

// تاريخ فقط، مُتحقق منه فعلاً (31 فبراير مرفوض): YYYY-MM-DD أو
// YYYY/MM/DD أو DD/MM/YYYY. يرجع {y,m,d,utc} أو null.
function parseDateOnly(v) {
    const s = String(v == null ? '' : v).trim();
    let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    let y; let mo; let d;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else {
        m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (!m) return null;
        d = +m[1]; mo = +m[2]; y = +m[3];
    }
    const utc = Date.UTC(y, mo - 1, d);
    const dt = new Date(utc);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return { y, m: mo, d, utc };
}
const dateOnlyOfMs = (ms) => {
    const d = new Date(ms);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), utc: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) };
};

function age(birth, at) {
    const b = typeof birth === 'number' ? dateOnlyOfMs(birth) : parseDateOnly(birth);
    const a = at == null ? dateOnlyOfMs(Date.now()) : typeof at === 'number' ? dateOnlyOfMs(at) : parseDateOnly(at);
    if (!b || !a) return fail('bad_date', 'تاريخ غير صحيح. الصيغة: 2000-05-17');
    if (a.utc < b.utc) return fail('future_date', 'التاريخ في المستقبل.');
    let years = a.y - b.y; let months = a.m - b.m; let days = a.d - b.d;
    if (days < 0) { months -= 1; days += new Date(Date.UTC(a.y, a.m - 1, 0)).getUTCDate(); }
    if (months < 0) { years -= 1; months += 12; }
    const totalDays = Math.round((a.utc - b.utc) / 86400000);
    return ok({
        years, months, days, totalDays,
        text: `العمر: ${years} سنة و${months} شهر و${days} يوم (المجموع ${totalDays} يوم).`,
    });
}
function dateDiff(from, to) {
    const a = typeof from === 'number' ? dateOnlyOfMs(from) : parseDateOnly(from);
    const b = typeof to === 'number' ? dateOnlyOfMs(to) : parseDateOnly(to);
    if (!a || !b) return fail('bad_date', 'تاريخ غير صحيح. الصيغة: 2026-01-01');
    const days = Math.round((b.utc - a.utc) / 86400000);
    const abs = Math.abs(days);
    return ok({
        days, weeks: Math.floor(abs / 7), restDays: abs % 7,
        text: `الفرق: ${abs} يوم (${Math.floor(abs / 7)} أسبوع و${abs % 7} يوم)${days < 0 ? ' — الثاني قبل الأول' : ''}.`,
    });
}
function percentOf(part, total) {
    const p = Number(part); const t = Number(total);
    if (!Number.isFinite(p) || !Number.isFinite(t)) return fail('bad_value', 'أرقام فقط.');
    if (t === 0) return fail('zero_total', 'المجموع صفر، لا نسبة.');
    const v = Math.round(p / t * 100 * 100) / 100;
    return ok({ value: v, text: `${fmtNum(p)} من ${fmtNum(t)} = ${fmtNum(v)}٪` });
}
function percentValue(percent, total) {
    const p = Number(percent); const t = Number(total);
    if (!Number.isFinite(p) || !Number.isFinite(t)) return fail('bad_value', 'أرقام فقط.');
    const v = Math.round(p / 100 * t * 1e6) / 1e6;
    return ok({ value: v, text: `${fmtNum(p)}٪ من ${fmtNum(t)} = ${fmtNum(v)}` });
}
function percentChange(oldValue, newValue) {
    const o = Number(oldValue); const n = Number(newValue);
    if (!Number.isFinite(o) || !Number.isFinite(n)) return fail('bad_value', 'أرقام فقط.');
    if (o === 0) return fail('zero_base', 'القيمة الأصلية صفر، لا نسبة تغير.');
    const v = Math.round((n - o) / Math.abs(o) * 100 * 100) / 100;
    return ok({ value: v, text: `التغير من ${fmtNum(o)} إلى ${fmtNum(n)}: ${v > 0 ? '+' : ''}${fmtNum(v)}٪` });
}
function toolText(v) {
    const s = String(v == null ? '' : v);
    return s.length <= LIMITS.textToolChars ? s : null;
}
function countWords(v) {
    const s = toolText(v);
    if (s == null) return fail('too_long', 'النص طويل جداً.');
    const words = (s.match(/\S+/g) || []).length;
    const chars = [...s].length;
    const charsNoSpaces = [...s.replace(/\s/g, '')].length;
    const lines = s ? s.split(/\r\n|\r|\n/).length : 0;
    const sentences = s.split(/[.!؟?…]+/).filter((x) => x.trim()).length;
    return ok({
        words, chars, charsNoSpaces, lines, sentences,
        text: `كلمات: ${words} | محارف: ${chars} (بلا فراغات ${charsNoSpaces}) | أسطر: ${lines} | جمل: ${sentences}`,
    });
}
function extractLinks(v) {
    const s = toolText(v);
    if (s == null) return fail('too_long', 'النص طويل جداً.');
    const raw = s.match(/(?:https?:\/\/|www\.)[^\s<>"'«»]+/gi) || [];
    const links = [];
    for (let u of raw) {
        u = u.replace(/[.,;:!?؟،؛)\]}]+$/, '');
        if (u && !links.includes(u)) links.push(u);
        if (links.length >= 100) break;
    }
    return ok({ links, text: links.length ? links.map((u, i) => `${i + 1}. ${u}`).join('\n') : 'لا روابط في النص.' });
}
function removeDuplicates(v, opts = {}) {
    const s = toolText(v);
    if (s == null) return fail('too_long', 'النص طويل جداً.');
    const mode = opts.mode === 'words' ? 'words' : 'lines';
    const parts = mode === 'words' ? (s.match(/\S+/g) || []) : s.split(/\r\n|\r|\n/);
    const seen = new Set(); const kept = []; let removed = 0;
    for (const p of parts) {
        const key = opts.ignoreCase ? p.trim().toLowerCase() : p.trim();
        if (mode === 'lines' && key === '') { kept.push(p); continue; }
        if (seen.has(key)) { removed += 1; continue; }
        seen.add(key); kept.push(p);
    }
    const out = kept.join(mode === 'words' ? ' ' : '\n');
    return ok({ value: out, removed, text: out });
}

/* ---------------- الوحدة ---------------- */

/**
 * createMax({
 *   dirFor: (sessionId)=>dir | baseDirString,   // أو:
 *   sessionDir: dirString | (sessionId)=>dir,   // مجلد ثابت لجلسة واحدة
 *   now: ()=>ms, rng: ()=>[0,1), timeZone: 'Africa/Khartoum',
 *   ownerIds: [id...], protectedCommands: [name...],
 *   rpgCooldownMs: 30000, limits: { ...LIMITS جزئياً },
 * })
 */
function createMax(options = {}) {
    const { dirFor, sessionDir } = options;
    if (!dirFor && !sessionDir) throw new TypeError('createMax: يلزم dirFor أو sessionDir');
    const now = typeof options.now === 'function' ? options.now : () => Date.now();
    const rawRng = typeof options.rng === 'function' ? options.rng : Math.random;
    const rng = () => {
        const r = Number(rawRng());
        return Number.isFinite(r) ? Math.min(0.999999999, Math.max(0, r)) : 0;
    };
    const L = Object.assign({}, LIMITS, isObj(options.limits) ? options.limits : {});
    const timeZone = options.timeZone || 'Africa/Khartoum';
    const rpgCooldownMs = Number.isFinite(options.rpgCooldownMs) ? Math.max(0, options.rpgCooldownMs) : 30000;
    const ownerIds = new Set((options.ownerIds || []).map((x) => normId(x)).filter(Boolean));
    const protectedCommands = new Set((options.protectedCommands || []).map((x) => normCommand(x)).filter(Boolean));

    function normCommand(v) {
        const s = String(v == null ? '' : v).trim().replace(/^[.!#]+/, '').toLowerCase();
        return s && s.length <= 60 && !/\s/.test(s) && !FORBIDDEN_KEYS.has(s) ? s : null;
    }
    function dirOf(sessionId) {
        const id = String(sessionId == null ? 'default' : sessionId);
        if (typeof dirFor === 'function') return dirFor(id);
        if (typeof sessionDir === 'function') return sessionDir(id);
        if (typeof sessionDir === 'string') return sessionDir;
        const safe = id.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+$/, '_') || 'default';
        return path.join(String(dirFor), safe);
    }

    const cache = new Map(); // dir -> data
    let writeSeq = 0;
    const fresh = () => ({
        version: 1, seq: 0, prefix: null,
        bans: {}, sudo: {}, disabled: {}, afk: {},
        keywords: {}, jobs: [], users: {}, games: {},
    });
    function sanitize(raw) {
        const d = fresh();
        if (!isObj(raw)) return d;
        d.seq = Number.isFinite(raw.seq) ? Math.max(0, Math.floor(raw.seq)) : 0;
        d.prefix = validatePrefix(raw.prefix) || null;
        for (const k of ['bans', 'sudo', 'disabled', 'afk', 'keywords', 'users', 'games']) {
            if (isObj(raw[k])) {
                for (const key of Object.keys(raw[k])) if (!FORBIDDEN_KEYS.has(key)) d[k][key] = raw[k][key];
            }
        }
        d.jobs = Array.isArray(raw.jobs) ? raw.jobs.filter(isObj) : [];
        return d;
    }
    function load(sessionId) {
        const dir = dirOf(sessionId);
        if (!dir) throw new TypeError('createMax: dirFor لم يرجع مجلداً');
        if (cache.has(dir)) return { dir, data: cache.get(dir) };
        const file = path.join(dir, 'max.json');
        let data = fresh();
        try {
            const st = fs.statSync(file);
            if (st.size > L.fileBytes) throw new Error('too big');
            data = sanitize(JSON.parse(fs.readFileSync(file, 'utf8')));
        } catch (e) {
            if (e.code !== 'ENOENT') {
                try { fs.renameSync(file, `${file}.corrupt-${now()}`); } catch { /* لا ملف أصلاً */ }
            }
        }
        cache.set(dir, data);
        return { dir, data };
    }
    function save(dir, data) {
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, 'max.json');
        const tmp = `${file}.tmp-${process.pid}-${++writeSeq}`;
        try {
            const fd = fs.openSync(tmp, 'w');
            try { fs.writeFileSync(fd, JSON.stringify(data)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
            fs.renameSync(tmp, file);
        } catch (e) {
            try { fs.unlinkSync(tmp); } catch { /* تجاهل */ }
            throw e;
        }
    }
    // كل عملية: حمّل، نفّذ، واحفظ فقط إن طلبت الدالة ذلك (mutated).
    function withState(sessionId, fn) {
        const { dir, data } = load(sessionId);
        const r = fn(data);
        if (r && r.__mutated) { delete r.__mutated; save(dir, data); }
        return r;
    }
    const mutated = (r) => Object.assign(r, { __mutated: true });
    const nextId = (data, p) => `${p}${++data.seq}`;

    const needOwner = (opts) => (opts && opts.isOwner === true ? null
        : fail('owner_only', 'هذا للمالك فقط.'));

    function userOf(data, id, create) {
        let u = data.users[id];
        if (!isObj(u)) {
            if (!create) return null;
            if (Object.keys(data.users).length >= L.users) return null;
            u = { notes: [], tasks: [], budget: { balance: 0, entries: [] }, pet: null, rpg: null, missions: null };
            data.users[id] = u;
        }
        if (!Array.isArray(u.notes)) u.notes = [];
        if (!Array.isArray(u.tasks)) u.tasks = [];
        if (!isObj(u.budget)) u.budget = { balance: 0, entries: [] };
        if (!Array.isArray(u.budget.entries)) u.budget.entries = [];
        if (!Number.isFinite(u.budget.balance)) u.budget.balance = 0;
        return u;
    }
    const userCapFail = () => fail('users_full', 'بلغت الجلسة سقف المستخدمين المحفوظين.');

    /* ---- إدارة: حظر / تعطيل / sudo / بادئة ---- */

    function banUser(sessionId, userId, opts = {}) {
        const g = needOwner(opts); if (g) return g;
        const id = normId(userId, L.idChars);
        if (!id) return fail('bad_id', 'معرّف مستخدم غير صحيح.');
        if (ownerIds.has(id)) return fail('is_owner', 'لا يُحظر المالك.');
        return withState(sessionId, (d) => {
            if (d.bans[id]) return fail('already_banned', 'محظور أصلاً من البوت.');
            if (Object.keys(d.bans).length >= L.banned) return fail('full', 'قائمة الحظر ممتلئة.');
            d.bans[id] = { at: now(), by: normId(opts.by) || null, reason: cleanText(opts.reason, L.reasonChars) || null };
            return mutated(ok({ userId: id, text: `🚫 حُظر ${id} من استخدام البوت.${d.bans[id].reason ? ` السبب: ${d.bans[id].reason}` : ''}` }));
        });
    }
    function unbanUser(sessionId, userId, opts = {}) {
        const g = needOwner(opts); if (g) return g;
        const id = normId(userId, L.idChars);
        if (!id) return fail('bad_id', 'معرّف مستخدم غير صحيح.');
        return withState(sessionId, (d) => {
            if (!d.bans[id]) return fail('not_banned', 'ليس محظوراً.');
            delete d.bans[id];
            return mutated(ok({ userId: id, text: `✅ فُك حظر ${id}.` }));
        });
    }
    const isBanned = (sessionId, userId) => {
        const id = normId(userId, L.idChars);
        return !!id && !ownerIds.has(id) && !!load(sessionId).data.bans[id];
    };
    function listBanned(sessionId) {
        const bans = load(sessionId).data.bans;
        const items = Object.entries(bans).map(([userId, v]) => ({ userId, at: v.at, reason: v.reason || null }));
        return ok({
            items,
            text: items.length ? items.map((x, i) => `${i + 1}. ${x.userId}${x.reason ? ` — ${x.reason}` : ''}`).join('\n') : 'لا محظورين.',
        });
    }
    function disableCommand(sessionId, command, opts = {}) {
        const g = needOwner(opts); if (g) return g;
        const c = normCommand(command);
        if (!c) return fail('bad_command', 'اسم أمر غير صحيح (كلمة واحدة بلا فراغات).');
        if (protectedCommands.has(c)) return fail('protected', 'هذا أمر محمي لا يُعطَّل.');
        return withState(sessionId, (d) => {
            if (d.disabled[c]) return fail('already_disabled', 'الأمر معطَّل أصلاً.');
            if (Object.keys(d.disabled).length >= L.disabled) return fail('full', 'قائمة الأوامر المعطلة ممتلئة.');
            d.disabled[c] = { at: now(), by: normId(opts.by) || null };
            return mutated(ok({ command: c, text: `⛔ عُطِّل الأمر: ${c}` }));
        });
    }
    function enableCommand(sessionId, command, opts = {}) {
        const g = needOwner(opts); if (g) return g;
        const c = normCommand(command);
        if (!c) return fail('bad_command', 'اسم أمر غير صحيح.');
        return withState(sessionId, (d) => {
            if (!d.disabled[c]) return fail('not_disabled', 'الأمر غير معطَّل.');
            delete d.disabled[c];
            return mutated(ok({ command: c, text: `✅ فُعِّل الأمر: ${c}` }));
        });
    }
    const isCommandDisabled = (sessionId, command) => {
        const c = normCommand(command);
        return !!c && !!load(sessionId).data.disabled[c];
    };
    function listDisabled(sessionId) {
        const items = Object.keys(load(sessionId).data.disabled);
        return ok({ items, text: items.length ? items.map((c, i) => `${i + 1}. ${c}`).join('\n') : 'لا أوامر معطلة.' });
    }
    function addSudo(sessionId, userId, opts = {}) {
        const g = needOwner(opts); if (g) return g;
        const id = normId(userId, L.idChars);
        if (!id) return fail('bad_id', 'معرّف مستخدم غير صحيح.');
        return withState(sessionId, (d) => {
            if (d.sudo[id]) return fail('already_sudo', 'موثوق أصلاً.');
            if (Object.keys(d.sudo).length >= L.sudo) return fail('full', 'قائمة الموثوقين ممتلئة.');
            d.sudo[id] = { at: now(), by: normId(opts.by) || null };
            return mutated(ok({ userId: id, text: `🛡️ صار ${id} من الموثوقين (sudo).` }));
        });
    }
    function removeSudo(sessionId, userId, opts = {}) {
        const g = needOwner(opts); if (g) return g;
        const id = normId(userId, L.idChars);
        if (!id) return fail('bad_id', 'معرّف مستخدم غير صحيح.');
        return withState(sessionId, (d) => {
            if (!d.sudo[id]) return fail('not_sudo', 'ليس من الموثوقين.');
            delete d.sudo[id];
            return mutated(ok({ userId: id, text: `أُزيل ${id} من الموثوقين.` }));
        });
    }
    const isSudo = (sessionId, userId) => {
        const id = normId(userId, L.idChars);
        return !!id && (ownerIds.has(id) || !!load(sessionId).data.sudo[id]);
    };
    function listSudo(sessionId) {
        const items = Object.keys(load(sessionId).data.sudo);
        return ok({ items, text: items.length ? items.map((x, i) => `${i + 1}. ${x}`).join('\n') : 'لا موثوقين.' });
    }
    function setPrefix(sessionId, prefix, opts = {}) {
        const g = needOwner(opts); if (g) return g;
        if (prefix == null || prefix === '') {
            return withState(sessionId, (d) => {
                d.prefix = null;
                return mutated(ok({ prefix: null, text: 'رجعت البادئة للافتراضية.' }));
            });
        }
        const p = validatePrefix(prefix);
        if (!p) return fail('bad_prefix', 'البادئة 1-2 محرف ترقيم فقط، مثل . أو ! أو !! — لا حروف ولا فراغات.');
        return withState(sessionId, (d) => {
            d.prefix = p;
            return mutated(ok({ prefix: p, text: `بادئة الأوامر الآن: ${p}` }));
        });
    }
    const getPrefix = (sessionId, fallback = '.') => load(sessionId).data.prefix || fallback;

    // بوابة واحدة للرابط قبل تنفيذ أي أمر: المالك يمر دائماً، المحظور
    // يُرفض، والأمر المعطَّل يُرفض لغير المالك (الموثوق لا يتجاوز التعطيل).
    function checkAccess(sessionId, { userId, command, isOwner } = {}) {
        const id = normId(userId, L.idChars);
        if (isOwner === true || (id && ownerIds.has(id))) return ok({ allowed: true, role: 'owner' });
        const d = load(sessionId).data;
        if (id && d.bans[id]) return { ok: true, allowed: false, reason: 'banned', text: 'أنت محظور من استخدام البوت.' };
        const c = command == null ? null : normCommand(command);
        if (c && d.disabled[c]) return { ok: true, allowed: false, reason: 'disabled', command: c, text: 'هذا الأمر معطَّل حالياً.' };
        return ok({ allowed: true, role: id && d.sudo[id] ? 'sudo' : 'user' });
    }

    /* ---- AFK ---- */

    function setAfk(sessionId, userId, reason) {
        const id = normId(userId, L.idChars);
        if (!id) return fail('bad_id', 'معرّف غير صحيح.');
        return withState(sessionId, (d) => {
            if (!d.afk[id] && Object.keys(d.afk).length >= L.afk) return fail('full', 'سجل الغياب ممتلئ.');
            d.afk[id] = { since: now(), reason: cleanText(reason, L.reasonChars) || null, mentions: 0 };
            return mutated(ok({ since: d.afk[id].since, text: `💤 سُجِّلت غائباً${d.afk[id].reason ? `: ${d.afk[id].reason}` : ''}.` }));
        });
    }
    function clearAfk(sessionId, userId) {
        const id = normId(userId, L.idChars);
        if (!id) return fail('bad_id', 'معرّف غير صحيح.');
        return withState(sessionId, (d) => {
            const a = d.afk[id];
            if (!a) return fail('not_afk', 'لم تكن مسجلاً غائباً.');
            delete d.afk[id];
            const awayMs = Math.max(0, now() - a.since);
            return mutated(ok({
                awayMs, mentions: a.mentions || 0, reason: a.reason || null,
                text: `👋 أهلاً بعودتك! غبت ${fmtDuration(awayMs)}${a.mentions ? ` وذُكرت ${a.mentions} مرة` : ''}.`,
            }));
        });
    }
    function getAfk(sessionId, userId) {
        const id = normId(userId, L.idChars);
        const a = id ? load(sessionId).data.afk[id] : null;
        return a ? { since: a.since, reason: a.reason || null, mentions: a.mentions || 0, awayMs: Math.max(0, now() - a.since) } : null;
    }
    // عند ذكر غائب: يعدّ الذكر ويرجع تنبيهاً جاهزاً، أو null إن لم يكن غائباً.
    function afkNotice(sessionId, userId) {
        const id = normId(userId, L.idChars);
        if (!id) return null;
        return withState(sessionId, (d) => {
            const a = d.afk[id];
            if (!a) return null;
            a.mentions = (a.mentions || 0) + 1;
            return mutated(ok({
                since: a.since, reason: a.reason || null, mentions: a.mentions, awayMs: Math.max(0, now() - a.since),
                text: `💤 هذا الشخص غائب منذ ${fmtDuration(now() - a.since)}${a.reason ? ` — ${a.reason}` : ''}.`,
            }));
        });
    }

    /* ---- ردود الكلمات المفتاحية (لكل محادثة، المالك يضبط) ---- */

    function setKeyword(sessionId, chatId, keyword, reply, opts = {}) {
        const g = needOwner(opts); if (g) return g;
        const chat = normId(chatId, L.idChars);
        const kw = cleanText(keyword, L.keywordChars);
        const rep = cleanText(reply, L.replyChars);
        if (!chat) return fail('bad_id', 'معرّف محادثة غير صحيح.');
        if (!kw) return fail('bad_keyword', `الكلمة المفتاحية فارغة أو أطول من ${L.keywordChars} محرفاً.`);
        if (!rep) return fail('bad_reply', `الرد فارغ أو أطول من ${L.replyChars} محرفاً.`);
        const key = normalizeArabic(kw);
        if (!key || FORBIDDEN_KEYS.has(key)) return fail('bad_keyword', 'كلمة مفتاحية غير صالحة.');
        return withState(sessionId, (d) => {
            if (!isObj(d.keywords[chat])) {
                if (Object.keys(d.keywords).length >= L.chats) return fail('full', 'سقف المحادثات ممتلئ.');
                d.keywords[chat] = {};
            }
            const map = d.keywords[chat];
            if (!map[key] && Object.keys(map).length >= L.keywordsPerChat) return fail('full', 'كلمات هذه المحادثة ممتلئة.');
            map[key] = { keyword: kw, reply: rep, match: opts.match === 'contains' ? 'contains' : 'exact', at: now(), by: normId(opts.by) || null };
            return mutated(ok({ keyword: kw, match: map[key].match, text: `🔑 «${kw}» ← سيرد البوت: ${rep}` }));
        });
    }
    function removeKeyword(sessionId, chatId, keyword, opts = {}) {
        const g = needOwner(opts); if (g) return g;
        const chat = normId(chatId, L.idChars);
        const key = normalizeArabic(keyword);
        if (!chat || !key) return fail('bad_keyword', 'كلمة غير صالحة.');
        return withState(sessionId, (d) => {
            const map = d.keywords[chat];
            if (!isObj(map) || !map[key]) return fail('not_found', 'لا رد محفوظ لهذه الكلمة هنا.');
            delete map[key];
            if (!Object.keys(map).length) delete d.keywords[chat];
            return mutated(ok({ text: 'حُذف الرد المحفوظ.' }));
        });
    }
    function listKeywords(sessionId, chatId) {
        const chat = normId(chatId, L.idChars);
        const map = chat ? load(sessionId).data.keywords[chat] : null;
        const items = isObj(map) ? Object.values(map).map((v) => ({ keyword: v.keyword, reply: v.reply, match: v.match })) : [];
        return ok({ items, text: items.length ? items.map((x, i) => `${i + 1}. «${x.keyword}» ← ${x.reply}`).join('\n') : 'لا ردود محفوظة في هذه المحادثة.' });
    }
    // التطابق التام أولاً، ثم أطول كلمة "تحتوي" موجودة في الرسالة.
    function matchKeyword(sessionId, chatId, text) {
        const chat = normId(chatId, L.idChars);
        const map = chat ? load(sessionId).data.keywords[chat] : null;
        if (!isObj(map)) return null;
        const norm = normalizeArabic(String(text == null ? '' : text).slice(0, 2000));
        if (!norm) return null;
        if (map[norm]) return { keyword: map[norm].keyword, reply: map[norm].reply, match: map[norm].match };
        let best = null;
        for (const [key, v] of Object.entries(map)) {
            if (v.match === 'contains' && norm.includes(key) && (!best || key.length > best.key.length)) best = { key, v };
        }
        return best ? { keyword: best.v.keyword, reply: best.v.reply, match: 'contains' } : null;
    }

    /* ---- مجدول كتم مستقبلي كحالة مستحقة ----
       الرسائل المجدولة محذوفة عمداً: .تذكير في awaiscode.js موجود أصلاً.
       الموجود أيضاً كتم/قفل فوري مؤقت؛ الجديد هنا جدولة كتم لوقت قادم. */

    function addJob(d, job) {
        if (d.jobs.length >= L.jobs) return fail('full', 'قائمة المجدول ممتلئة.');
        if (d.jobs.filter((j) => j.chatId === job.chatId).length >= L.jobsPerChat) return fail('chat_full', 'مجدول هذه المحادثة ممتلئ.');
        d.jobs.push(job);
        return null;
    }
    function validRunAt(runAt) {
        const t = runAt instanceof Date ? runAt.getTime() : Number(runAt);
        if (!Number.isFinite(t)) return { error: fail('bad_time', 'وقت غير صحيح.') };
        if (t <= now()) return { error: fail('past_time', 'الوقت مضى أصلاً.') };
        if (t - now() > L.jobHorizonMs) return { error: fail('too_far', 'أبعد من 30 يوماً لا يُجدول.') };
        return { t: Math.round(t) };
    }
    // كتم مجدول: مالك أو مشرف. durationMs اختيارية؛ إن وُجدت وُلِّدت مهمة
    // فك كتم (unmute) تلقائياً عند استهلاك مهمة الكتم.
    function scheduleMute(sessionId, chatId, runAt, opts = {}) {
        if (opts.isOwner !== true && opts.isAdmin !== true) return fail('admin_only', 'الكتم المجدول للمالك أو المشرفين.');
        const chat = normId(chatId, L.idChars);
        if (!chat) return fail('bad_id', 'معرّف محادثة غير صحيح.');
        const v = validRunAt(runAt); if (v.error) return v.error;
        let durationMs = null;
        if (opts.durationMs != null) {
            durationMs = Math.round(Number(opts.durationMs));
            if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > L.muteMaxMs) {
                return fail('bad_duration', 'مدة الكتم من ثانية إلى 7 أيام.');
            }
        }
        return withState(sessionId, (d) => {
            const job = { id: nextId(d, 'j'), type: 'mute', chatId: chat, runAt: v.t, durationMs, createdAt: now(), by: normId(opts.by) || null };
            const e = addJob(d, job); if (e) return e;
            return mutated(ok({ job, text: `🔇 سيُكتم بعد ${fmtDuration(v.t - now())}${durationMs ? ` لمدة ${fmtDuration(durationMs)}` : ''} (رقمها ${job.id}).` }));
        });
    }
    function listJobs(sessionId, chatId) {
        const chat = chatId == null ? null : normId(chatId, L.idChars);
        const items = load(sessionId).data.jobs
            .filter((j) => !chat || j.chatId === chat)
            .slice().sort((a, b) => a.runAt - b.runAt)
            .map((j) => ({ ...j }));
        const label = { mute: 'كتم', unmute: 'فك كتم' };
        return ok({
            items,
            text: items.length ? items.map((j) => `${j.id}. ${label[j.type] || j.type} بعد ${fmtDuration(j.runAt - now())}`).join('\n') : 'لا شيء مجدول.',
        });
    }
    function cancelJob(sessionId, jobId, opts = {}) {
        return withState(sessionId, (d) => {
            const i = d.jobs.findIndex((j) => j.id === String(jobId));
            if (i < 0) return fail('not_found', 'لا مهمة بهذا الرقم.');
            const job = d.jobs[i];
            const by = normId(opts.by);
            if (opts.isOwner !== true && job.by && by !== job.by) return fail('not_yours', 'هذه المهمة ليست لك.');
            d.jobs.splice(i, 1);
            return mutated(ok({ job, text: 'أُلغيت المهمة المجدولة.' }));
        });
    }
    // يستهلك كل المستحق حتى at (مرتباً بالوقت) ويرجعه للرابط لينفذه.
    // مهمة كتم بمدة تولّد فكَّها؛ وإن كان الفك مستحقاً أيضاً (مجدول
    // تأخر) خرج في نفس الدفعة بعد كتمه.
    function dueJobs(sessionId, at) {
        const t = at == null ? now() : Number(at);
        return withState(sessionId, (d) => {
            const out = [];
            let changed = false;
            for (;;) {
                const due = d.jobs.filter((j) => j.runAt <= t).sort((a, b) => a.runAt - b.runAt);
                if (!due.length) break;
                const job = due[0];
                d.jobs.splice(d.jobs.indexOf(job), 1);
                changed = true;
                out.push({ ...job });
                if (job.type === 'mute' && job.durationMs) {
                    d.jobs.push({
                        id: nextId(d, 'j'), type: 'unmute', chatId: job.chatId,
                        runAt: job.runAt + job.durationMs, createdAt: t, by: job.by || null, ofJob: job.id,
                    });
                }
            }
            const r = ok({ jobs: out });
            return changed ? mutated(r) : r;
        }).jobs;
    }
    const nextJobAt = (sessionId) => {
        const jobs = load(sessionId).data.jobs;
        return jobs.length ? Math.min(...jobs.map((j) => j.runAt)) : null;
    };

    /* ---- ملاحظات ومهام وميزانية (شخصية لكل مستخدم) ---- */

    // هوية واحدة للشخص (2026-12-12): الرابط بيمرر كل معرّفات واتساب
    // المرتبطة فعلاً (رقم + LID من participantAlt أو بيانات المجموعة)،
    // فالسجل الشخصي المنقسم بين الخاص والمجموعة بيندمج تحت الرقم إن
    // عُرف، وids جواه بتخلي LID براهو بعدين يرجع لنفس السجل. لا دمج
    // بالاسم، ورقم هاتف واحد على الأكثر. القواعد: ملاحظات/مهام/حركات
    // اتحاد بلا تكرار، رصيد الميزانية مجموع، بعثات أحدث يوم (نفس اليوم:
    // الأفعال مجموع والمأخوذ اتحاد فلا مكافأة مرتين)، حيوان الأعلى خبرة
    // بخبرة مجموع، وRPG ذهب/مخزون/فوز/خسارة/خبرة كلية مجموع.
    // الحظر وsudo والغياب ما هنا: دي إدارة، ما اقتصاد شخص.
    const econNorm = (v) => {
        const s = normId(v, L.idChars);
        return s ? s.toLowerCase().replace(/@c\.us$/, '@s.whatsapp.net') : null;
    };
    function linkUsers(sessionId, idsInput) {
        let ids = [];
        for (const v of (Array.isArray(idsInput) ? idsInput : [idsInput])) {
            const id = econNorm(v);
            if (!id || ids.includes(id) || /@(g\.us|newsletter|broadcast)$/.test(id)) continue;
            if (id.endsWith('@s.whatsapp.net') && ids.some((x) => x.endsWith('@s.whatsapp.net'))) continue;
            ids.push(id);
        }
        if (!ids.length) return fail('bad_id', 'معرّف غير صحيح.');
        return withState(sessionId, (d) => {
            const keys = [];
            let grew = true;
            while (grew) {
                grew = false;
                for (const [k, u] of Object.entries(d.users)) {
                    if (keys.includes(k) || !isObj(u)) continue;
                    const known = [econNorm(k), ...(Array.isArray(u.ids) ? u.ids.map(econNorm) : [])].filter(Boolean);
                    if (!known.some((id) => ids.includes(id))) continue;
                    keys.push(k);
                    for (const id of known) {
                        if (ids.includes(id)) continue;
                        if (id.endsWith('@s.whatsapp.net') && ids.some((x) => x.endsWith('@s.whatsapp.net'))) continue;
                        ids.push(id); grew = true;
                    }
                }
            }
            const key = ids.find((x) => x.endsWith('@s.whatsapp.net')) || ids.find((x) => x.endsWith('@lid')) || ids[0];
            ids = [key, ...ids.filter((x) => x !== key)];
            if (!keys.length) return ok({ key, ids, merged: 0 });
            if (keys.length === 1 && keys[0] === key && Array.isArray(d.users[key].ids)
                && d.users[key].ids.length === ids.length && ids.every((id) => d.users[key].ids.includes(id))) {
                return ok({ key, ids, merged: 0 });
            }
            const users = keys.map((k) => userOf(d, k, false)).filter(Boolean);
            const byId = (lists) => {
                const seen = new Set(), out = [];
                for (const x of lists.flat()) {
                    const id = isObj(x) && x.id ? String(x.id) : JSON.stringify(x);
                    if (!seen.has(id)) { seen.add(id); out.push(x); }
                }
                return out.sort((a, b) => (Number(a && a.at) || 0) - (Number(b && b.at) || 0));
            };
            const u = {
                notes: byId(users.map((x) => x.notes)),
                tasks: byId(users.map((x) => x.tasks)),
                budget: {
                    balance: Math.round(users.reduce((s, x) => s + (Number(x.budget.balance) || 0), 0) * 100) / 100,
                    entries: byId(users.map((x) => x.budget.entries)).slice(-L.budgetEntries),
                },
                pet: null, rpg: null, missions: null, ids,
            };
            const pets = users.map((x) => x.pet).filter(isObj);
            if (pets.length) {
                u.pet = { ...pets.reduce((a, b) => ((Number(b.xp) || 0) > (Number(a.xp) || 0) ? b : a)) };
                u.pet.xp = pets.reduce((s, p) => s + Math.max(0, Number(p.xp) || 0), 0);
            }
            const days = users.map((x) => x.missions).filter(isObj);
            if (days.length) {
                const day = days.map((m) => String(m.day || '')).sort().pop();
                u.missions = { day, actions: {}, claimed: {} };
                for (const m of days.filter((x) => String(x.day || '') === day)) {
                    for (const [a, n] of Object.entries(isObj(m.actions) ? m.actions : {})) {
                        u.missions.actions[a] = (u.missions.actions[a] || 0) + Math.max(0, Math.floor(Number(n)) || 0);
                    }
                    for (const [a, at] of Object.entries(isObj(m.claimed) ? m.claimed : {})) {
                        if (!u.missions.claimed[a]) u.missions.claimed[a] = at;
                    }
                }
            }
            const rpgs = users.map((x) => x.rpg).filter(isObj);
            if (rpgs.length) {
                const totalXp = (r) => { const l = Math.max(1, Math.floor(Number(r.level)) || 1); return 100 * l * (l - 1) / 2 + Math.max(0, Number(r.xp) || 0); };
                let xp = rpgs.reduce((s, r) => s + totalXp(r), 0), level = 1;
                while (xp >= level * 100) { xp -= level * 100; level += 1; }
                const sum = (f) => rpgs.reduce((s, r) => s + Math.max(0, Number(f(r)) || 0), 0);
                u.rpg = {
                    level, xp,
                    health: Math.min(100 + (level - 1) * 20, Math.max(...rpgs.map((r) => Number(r.health) || 0))),
                    gold: sum((r) => r.gold),
                    inventory: { wood: sum((r) => r.inventory && r.inventory.wood), stone: sum((r) => r.inventory && r.inventory.stone), herb: sum((r) => r.inventory && r.inventory.herb) },
                    last: {}, updatedAt: Math.max(...rpgs.map((r) => Number(r.updatedAt) || 0), now()),
                    wins: sum((r) => r.wins), losses: sum((r) => r.losses),
                };
                for (const r of rpgs) for (const [k, at] of Object.entries(isObj(r.last) ? r.last : {})) {
                    u.rpg.last[k] = Math.max(u.rpg.last[k] || 0, Number(at) || 0);
                }
            }
            for (const k of keys) delete d.users[k];
            d.users[key] = u;
            return mutated(ok({ key, ids, merged: keys.length }));
        });
    }

    function personal(sessionId, userId, fn, create = true) {
        const id = normId(userId, L.idChars);
        if (!id) return fail('bad_id', 'معرّف غير صحيح.');
        return withState(sessionId, (d) => {
            const u = userOf(d, id, create);
            if (!u) return create ? userCapFail() : fn(d, null, id);
            return fn(d, u, id);
        });
    }
    function addNote(sessionId, userId, text) {
        const body = cleanText(text, L.noteChars);
        if (!body) return fail('bad_text', 'الملاحظة فارغة أو طويلة جداً.');
        return personal(sessionId, userId, (d, u) => {
            if (u.notes.length >= L.notes) return fail('full', `عندك ${L.notes} ملاحظة، احذف قبل أن تضيف.`);
            const note = { id: nextId(d, 'n'), text: body, at: now() };
            u.notes.push(note);
            return mutated(ok({ note, index: u.notes.length, text: `📝 حُفظت الملاحظة رقم ${u.notes.length}.` }));
        });
    }
    function listNotes(sessionId, userId) {
        return personal(sessionId, userId, (d, u) => {
            const items = u ? u.notes.map((n, i) => ({ index: i + 1, ...n })) : [];
            return ok({ items, text: items.length ? items.map((n) => `${n.index}. ${n.text}`).join('\n') : 'لا ملاحظات.' });
        }, false);
    }
    function deleteNote(sessionId, userId, ref) {
        return personal(sessionId, userId, (d, u) => {
            if (!u) return fail('not_found', 'لا ملاحظات.');
            const i = Number.isInteger(Number(ref)) && String(ref).trim() !== '' && /^\d+$/.test(String(ref).trim())
                ? Number(ref) - 1 : u.notes.findIndex((n) => n.id === String(ref));
            if (i < 0 || i >= u.notes.length) return fail('not_found', 'لا ملاحظة بهذا الرقم.');
            const [note] = u.notes.splice(i, 1);
            return mutated(ok({ note, text: 'حُذفت الملاحظة.' }));
        }, false);
    }
    function addTask(sessionId, userId, text) {
        const body = cleanText(text, L.taskChars);
        if (!body) return fail('bad_text', 'المهمة فارغة أو طويلة جداً.');
        return personal(sessionId, userId, (d, u) => {
            if (u.tasks.length >= L.tasks) return fail('full', 'قائمة مهامك ممتلئة.');
            const task = { id: nextId(d, 't'), text: body, at: now(), done: false, doneAt: null };
            u.tasks.push(task);
            return mutated(ok({ task, index: u.tasks.length, text: `➕ مهمة رقم ${u.tasks.length}: ${body}` }));
        });
    }
    function listTasks(sessionId, userId) {
        return personal(sessionId, userId, (d, u) => {
            const items = u ? u.tasks.map((t, i) => ({ index: i + 1, ...t })) : [];
            return ok({
                items, open: items.filter((t) => !t.done).length,
                text: items.length ? items.map((t) => `${t.index}. ${t.done ? '✅' : '⬜'} ${t.text}`).join('\n') : 'لا مهام.',
            });
        }, false);
    }
    function taskAt(u, ref) {
        if (!u) return -1;
        return /^\d+$/.test(String(ref).trim()) ? Number(ref) - 1 : u.tasks.findIndex((t) => t.id === String(ref));
    }
    function doneTask(sessionId, userId, ref) {
        return personal(sessionId, userId, (d, u) => {
            const i = taskAt(u, ref);
            if (i < 0 || i >= u.tasks.length) return fail('not_found', 'لا مهمة بهذا الرقم.');
            if (u.tasks[i].done) return fail('already_done', 'منجزة أصلاً.');
            u.tasks[i].done = true; u.tasks[i].doneAt = now();
            return mutated(ok({ task: { ...u.tasks[i] }, text: `✅ أُنجزت: ${u.tasks[i].text}` }));
        }, false);
    }
    function deleteTask(sessionId, userId, ref) {
        return personal(sessionId, userId, (d, u) => {
            const i = taskAt(u, ref);
            if (i < 0 || i >= u.tasks.length) return fail('not_found', 'لا مهمة بهذا الرقم.');
            const [task] = u.tasks.splice(i, 1);
            return mutated(ok({ task, text: 'حُذفت المهمة.' }));
        }, false);
    }
    function clearDoneTasks(sessionId, userId) {
        return personal(sessionId, userId, (d, u) => {
            if (!u) return ok({ removed: 0, text: 'لا مهام.' });
            const before = u.tasks.length;
            u.tasks = u.tasks.filter((t) => !t.done);
            const removed = before - u.tasks.length;
            const r = ok({ removed, text: removed ? `مُسحت ${removed} مهمة منجزة.` : 'لا مهام منجزة لمسحها.' });
            return removed ? mutated(r) : r;
        }, false);
    }
    // ميزانية شخصية: الرصيد محفوظ وحده فلا يختل عند تدوير سجل الحركات.
    function budgetAdd(sessionId, userId, type, amount, label) {
        if (type !== 'income' && type !== 'expense') return fail('bad_type', 'النوع دخل أو صرف.');
        const n = Math.round(Number(amount) * 100) / 100;
        if (!Number.isFinite(n) || n <= 0 || n > L.budgetAmountMax) return fail('bad_amount', 'مبلغ موجب معقول فقط.');
        return personal(sessionId, userId, (d, u) => {
            const entry = { id: nextId(d, 'b'), type, amount: n, label: cleanText(label, L.budgetLabelChars) || null, at: now() };
            u.budget.balance = Math.round((u.budget.balance + (type === 'income' ? n : -n)) * 100) / 100;
            u.budget.entries.push(entry);
            if (u.budget.entries.length > L.budgetEntries) u.budget.entries.splice(0, u.budget.entries.length - L.budgetEntries);
            return mutated(ok({
                entry, balance: u.budget.balance,
                text: `${type === 'income' ? '💵 دخل' : '🧾 صرف'} ${fmtNum(n)}${entry.label ? ` — ${entry.label}` : ''}. الرصيد: ${fmtNum(u.budget.balance)}`,
            }));
        });
    }
    function budgetSummary(sessionId, userId, opts = {}) {
        return personal(sessionId, userId, (d, u) => {
            const b = u ? u.budget : { balance: 0, entries: [] };
            const since = Number.isFinite(opts.sinceMs) ? now() - opts.sinceMs : 0;
            const inWindow = b.entries.filter((e) => e.at >= since);
            const sum = (t) => Math.round(inWindow.filter((e) => e.type === t).reduce((s, e) => s + e.amount, 0) * 100) / 100;
            const recent = b.entries.slice(-Math.min(20, Math.max(0, opts.recent == null ? 5 : opts.recent))).reverse();
            return ok({
                balance: b.balance, income: sum('income'), expense: sum('expense'), recent,
                text: `💰 الرصيد: ${fmtNum(b.balance)}\nدخل${since ? ' في المدة' : ''}: ${fmtNum(sum('income'))} | صرف: ${fmtNum(sum('expense'))}`
                    + (recent.length ? `\n${recent.map((e) => `${e.type === 'income' ? '➕' : '➖'} ${fmtNum(e.amount)}${e.label ? ` ${e.label}` : ''}`).join('\n')}` : ''),
            });
        }, false);
    }

    /* ---- إكس-أو ---- */

    const TTT_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
    const tttWinner = (b) => {
        for (const [a, c, e] of TTT_LINES) if (b[a] && b[a] === b[c] && b[a] === b[e]) return b[a];
        return b.every(Boolean) ? 'draw' : null;
    };
    const TTT_CELLS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
    const tttText = (g) => [0, 3, 6].map((r) => [0, 1, 2].map((c) => {
        const v = g.board[r + c];
        return v === 'X' ? '❌' : v === 'O' ? '⭕' : TTT_CELLS[r + c];
    }).join('')).join('\n');
    // بوت بسيط وصادق: يفوز إن قدر، يصدّ إن لزم، ثم وسط، ثم ركن، ثم أول فارغ.
    function tttBotCell(board) {
        const tryWin = (mark) => {
            for (let i = 0; i < 9; i++) if (!board[i]) {
                board[i] = mark;
                const w = tttWinner(board) === mark;
                board[i] = null;
                if (w) return i;
            }
            return -1;
        };
        const win = tryWin('O'); if (win >= 0) return win;
        const block = tryWin('X'); if (block >= 0) return block;
        if (!board[4]) return 4;
        for (const i of [0, 2, 6, 8]) if (!board[i]) return i;
        return board.findIndex((v) => !v);
    }
    function gamesOf(d, chat, create) {
        if (!isObj(d.games[chat])) {
            if (!create) return null;
            if (Object.keys(d.games).length >= L.chats) return null;
            d.games[chat] = {};
        }
        return d.games[chat];
    }
    function startTicTacToe(sessionId, chatId, { playerX, playerO, vsBot } = {}) {
        const chat = normId(chatId, L.idChars);
        const x = normId(playerX, L.idChars);
        const o = vsBot ? 'bot' : normId(playerO, L.idChars);
        if (!chat || !x) return fail('bad_id', 'معرّف غير صحيح.');
        if (!o) return fail('need_opponent', 'يلزم خصم، أو العب ضد البوت.');
        if (x === o) return fail('same_player', 'لا تلعب ضد نفسك.');
        return withState(sessionId, (d) => {
            const g = gamesOf(d, chat, true);
            if (!g) return fail('full', 'سقف المحادثات ممتلئ.');
            if (g.tictactoe) return fail('game_running', 'في لعبة إكس-أو شغالة هنا أصلاً.');
            g.tictactoe = { board: Array(9).fill(null), x, o, turn: 'X', vsBot: !!vsBot, at: now() };
            return mutated(ok({
                game: { ...g.tictactoe, board: g.tictactoe.board.slice() },
                text: `❌⭕ بدأت إكس-أو${vsBot ? ' ضد البوت' : ''}. دور ❌ — اختر رقماً 1-9.\n${tttText(g.tictactoe)}`,
            }));
        });
    }
    function moveTicTacToe(sessionId, chatId, userId, cell) {
        const chat = normId(chatId, L.idChars);
        const id = normId(userId, L.idChars);
        const n = Number(cell);
        if (!chat || !id) return fail('bad_id', 'معرّف غير صحيح.');
        if (!Number.isInteger(n) || n < 1 || n > 9) return fail('bad_cell', 'اختر رقماً من 1 إلى 9.');
        return withState(sessionId, (d) => {
            const games = gamesOf(d, chat, false);
            const g = games && games.tictactoe;
            if (!g) return fail('no_game', 'لا لعبة إكس-أو هنا.');
            const mark = id === g.x ? 'X' : id === g.o ? 'O' : null;
            if (!mark) return fail('not_player', 'لست من لاعبي هذه اللعبة.');
            if (g.turn !== mark) return fail('not_your_turn', 'ليس دورك.');
            if (g.board[n - 1]) return fail('occupied', 'الخانة مشغولة.');
            g.board[n - 1] = mark;
            let result = tttWinner(g.board);
            let botCell = null;
            if (!result && g.vsBot) {
                botCell = tttBotCell(g.board);
                g.board[botCell] = 'O';
                result = tttWinner(g.board);
            }
            if (!result) g.turn = g.vsBot ? 'X' : (mark === 'X' ? 'O' : 'X');
            const board = g.board.slice();
            const snapshot = { ...g, board };
            if (result) delete games.tictactoe;
            const winnerId = result === 'X' ? g.x : result === 'O' ? g.o : null;
            const head = result === 'draw' ? '🤝 تعادل!'
                : result ? `🏆 فاز ${result === 'X' ? '❌' : '⭕'}${winnerId === 'bot' ? ' (البوت)' : ''}!`
                : `دور ${g.turn === 'X' ? '❌' : '⭕'}.`;
            return mutated(ok({
                board, result, winner: result === 'draw' ? null : winnerId, draw: result === 'draw',
                botCell: botCell == null ? null : botCell + 1, game: result ? null : snapshot,
                text: `${head}\n${tttText(snapshot)}`,
            }));
        });
    }
    function getTicTacToe(sessionId, chatId) {
        const chat = normId(chatId, L.idChars);
        const g = chat ? (load(sessionId).data.games[chat] || {}).tictactoe : null;
        return g ? { ...g, board: g.board.slice(), text: tttText(g) } : null;
    }
    function cancelTicTacToe(sessionId, chatId, opts = {}) {
        const chat = normId(chatId, L.idChars);
        if (!chat) return fail('bad_id', 'معرّف غير صحيح.');
        return withState(sessionId, (d) => {
            const games = gamesOf(d, chat, false);
            if (!games || !games.tictactoe) return fail('no_game', 'لا لعبة إكس-أو هنا.');
            const id = normId(opts.by);
            if (opts.isOwner !== true && id !== games.tictactoe.x && id !== games.tictactoe.o) return fail('not_player', 'اللاعبون أو المالك فقط يلغونها.');
            delete games.tictactoe;
            return mutated(ok({ text: 'أُلغيت لعبة إكس-أو.' }));
        });
    }

    /* ---- المشنقة العربية ---- */

    const hangmanView = (g) => [...g.word].map((ch) => (ch === ' ' ? ' ' : g.guessed.includes(normalizeArabic(ch)) ? ch : '▢')).join(' ');
    function startHangman(sessionId, chatId, opts = {}) {
        const chat = normId(chatId, L.idChars);
        if (!chat) return fail('bad_id', 'معرّف غير صحيح.');
        let word = cleanText(opts.word, 30);
        let hint = cleanText(opts.hint, 120) || null;
        if (opts.word != null && (!word || !/^[\u0621-\u064a ]+$/.test(word))) return fail('bad_word', 'الكلمة حروف عربية فقط.');
        if (!word) {
            const pick = HANGMAN_WORDS[Math.floor(rng() * HANGMAN_WORDS.length)];
            word = pick.word; hint = hint || pick.hint;
        }
        const lives = Math.min(10, Math.max(3, Number.isInteger(opts.lives) ? opts.lives : 6));
        return withState(sessionId, (d) => {
            const games = gamesOf(d, chat, true);
            if (!games) return fail('full', 'سقف المحادثات ممتلئ.');
            if (games.hangman) return fail('game_running', 'في مشنقة شغالة هنا أصلاً.');
            games.hangman = { word, hint, lives, guessed: [], wrong: [], at: now(), by: normId(opts.by) || null };
            const g = games.hangman;
            return mutated(ok({
                hint, lives, length: [...word.replace(/ /g, '')].length, view: hangmanView(g),
                text: `🪢 المشنقة: ${hangmanView(g)}\n${hint ? `تلميح: ${hint}\n` : ''}المحاولات: ${lives}. خمّن حرفاً أو الكلمة كلها.`,
            }));
        });
    }
    function guessHangman(sessionId, chatId, userId, guess) {
        const chat = normId(chatId, L.idChars);
        const id = normId(userId, L.idChars);
        const raw = cleanText(guess, 30);
        if (!chat || !id) return fail('bad_id', 'معرّف غير صحيح.');
        if (!raw) return fail('bad_guess', 'تخمين فارغ.');
        return withState(sessionId, (d) => {
            const games = gamesOf(d, chat, false);
            const g = games && games.hangman;
            if (!g) return fail('no_game', 'لا مشنقة هنا.');
            const normWord = normalizeArabic(g.word);
            const norm = normalizeArabic(raw);
            let correct;
            if ([...norm].length > 1) {
                correct = norm === normWord;
                if (correct) {
                    for (const ch of normWord) if (ch !== ' ' && !g.guessed.includes(ch)) g.guessed.push(ch);
                } else if (!g.wrong.includes(norm)) g.wrong.push(norm);
                else return fail('repeated', 'جُرِّبت هذه الكلمة أصلاً.');
            } else {
                if (g.guessed.includes(norm) || g.wrong.includes(norm)) return fail('repeated', 'الحرف مجرَّب أصلاً.');
                correct = normWord.includes(norm);
                (correct ? g.guessed : g.wrong).push(norm);
            }
            if (!correct) g.lives -= 1;
            const won = [...normWord].every((ch) => ch === ' ' || g.guessed.includes(ch));
            const lost = !won && g.lives <= 0;
            const view = hangmanView(g);
            const out = {
                correct, won, lost, lives: Math.max(0, g.lives), view,
                wrong: g.wrong.slice(), word: won || lost ? g.word : undefined, winner: won ? id : null,
                text: won ? `🎉 صح! الكلمة: ${g.word}`
                    : lost ? `💀 انتهت المحاولات. الكلمة كانت: ${g.word}`
                    : `${correct ? '✅ حرف صحيح.' : '❌ لا.'} ${view}\nباقي ${g.lives} محاولة${g.wrong.length ? ` | خطأ: ${g.wrong.join('، ')}` : ''}`,
            };
            if (won || lost) delete games.hangman;
            return mutated(ok(out));
        });
    }
    function getHangman(sessionId, chatId) {
        const chat = normId(chatId, L.idChars);
        const g = chat ? (load(sessionId).data.games[chat] || {}).hangman : null;
        // لا نسرّب الكلمة أثناء اللعب.
        return g ? { hint: g.hint, lives: g.lives, view: hangmanView(g), wrong: g.wrong.slice(), at: g.at } : null;
    }
    function cancelHangman(sessionId, chatId, opts = {}) {
        const chat = normId(chatId, L.idChars);
        if (!chat) return fail('bad_id', 'معرّف غير صحيح.');
        return withState(sessionId, (d) => {
            const games = gamesOf(d, chat, false);
            if (!games || !games.hangman) return fail('no_game', 'لا مشنقة هنا.');
            const word = games.hangman.word;
            delete games.hangman;
            return mutated(ok({ word: opts.reveal ? word : undefined, text: `أُلغيت المشنقة.${opts.reveal ? ` الكلمة كانت: ${word}` : ''}` }));
        });
    }

    /* ---- بعثات يومية ---- */

    function dayKey(at = now()) {
        try {
            return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
        } catch { return new Date(at).toISOString().slice(0, 10); }
    }
    function missionsOf(u) {
        const day = dayKey();
        if (!isObj(u.missions) || u.missions.day !== day) {
            u.missions = { day, actions: {}, claimed: {} };
            return { m: u.missions, reset: true };
        }
        if (!isObj(u.missions.actions)) u.missions.actions = {};
        if (!isObj(u.missions.claimed)) u.missions.claimed = {};
        return { m: u.missions, reset: false };
    }
    const missionRows = (m) => MISSIONS.map((def) => {
        const progress = Math.min(def.target, m.actions[def.action] || 0);
        return {
            id: def.id, label: def.label, action: def.action, target: def.target, reward: def.reward,
            progress, done: progress >= def.target, claimed: !!m.claimed[def.id],
        };
    });
    // يسجل فعلاً حقيقياً حدث عند الرابط. يرجع البعثات التي اكتملت الآن
    // بالضبط، ليعلنها الرابط إن شاء. فعل غير معروف مرفوض لا مخترع.
    function recordAction(sessionId, userId, action, count = 1) {
        if (!MISSION_ACTIONS.has(action)) return fail('unknown_action', `فعل غير معروف: ${action}`);
        const n = Math.min(100, Math.max(1, Math.floor(Number(count)) || 1));
        return personal(sessionId, userId, (d, u) => {
            const { m } = missionsOf(u);
            const before = missionRows(m).filter((r) => r.done).map((r) => r.id);
            m.actions[action] = (m.actions[action] || 0) + n;
            const rows = missionRows(m);
            const newlyDone = rows.filter((r) => r.done && !before.includes(r.id));
            return mutated(ok({ day: m.day, action, count: m.actions[action], missions: rows, newlyDone }));
        });
    }
    function missionsStatus(sessionId, userId) {
        return personal(sessionId, userId, (d, u) => {
            if (!u) {
                const rows = missionRows({ actions: {}, claimed: {} });
                return ok({ day: dayKey(), missions: rows, text: missionsText(rows) });
            }
            const { m, reset } = missionsOf(u);
            const rows = missionRows(m);
            const r = ok({ day: m.day, missions: rows, text: missionsText(rows) });
            return reset ? mutated(r) : r;
        }, false);
    }
    const missionsText = (rows) => `🎯 بعثات اليوم:\n${rows.map((r) => `${r.claimed ? '💰' : r.done ? '✅' : '⬜'} ${r.label} (${r.progress}/${r.target}) — ${r.reward} نقطة`).join('\n')}`;
    function claimMission(sessionId, userId, missionId) {
        const def = MISSIONS.find((x) => x.id === missionId);
        if (!def) return fail('unknown_mission', 'بعثة غير معروفة.');
        return personal(sessionId, userId, (d, u) => {
            if (!u) return fail('not_done', 'البعثة لم تكتمل.');
            const { m } = missionsOf(u);
            if (m.claimed[def.id]) return fail('already_claimed', 'أخذت مكافأتها اليوم أصلاً.');
            if ((m.actions[def.action] || 0) < def.target) return fail('not_done', 'البعثة لم تكتمل بعد.');
            m.claimed[def.id] = now();
            return mutated(ok({ mission: def.id, reward: def.reward, text: `💰 مكافأة «${def.label}»: ${def.reward} نقطة.` }));
        }, false);
    }
    // يطالب بكل المكتمل غير المأخوذ دفعة واحدة؛ الرابط يضيف total لبنكه.
    function claimReadyMissions(sessionId, userId) {
        return personal(sessionId, userId, (d, u) => {
            if (!u) return ok({ claimed: [], total: 0, text: 'لا مكافآت جاهزة.' });
            const { m } = missionsOf(u);
            const ready = missionRows(m).filter((r) => r.done && !r.claimed);
            for (const r of ready) m.claimed[r.id] = now();
            const total = ready.reduce((s, r) => s + r.reward, 0);
            const r = ok({
                claimed: ready.map((x) => ({ id: x.id, reward: x.reward })), total,
                text: total ? `💰 أخذت ${total} نقطة من ${ready.length} بعثة.` : 'لا مكافآت جاهزة.',
            });
            return ready.length ? mutated(r) : r;
        }, false);
    }

    /* ---- حيوان أليف (شبع وسعادة ينقصان بالزمن الحقيقي) ---- */

    const PET_SATIETY_PER_HOUR = 5;   // شبع كامل يدوم 20 ساعة
    const PET_HAPPINESS_PER_HOUR = 3;
    function petDecay(pet) {
        const t = now();
        const hours = Math.max(0, t - pet.updatedAt) / 3600000;
        if (hours > 0) {
            pet.satiety = Math.max(0, pet.satiety - hours * PET_SATIETY_PER_HOUR);
            pet.happiness = Math.max(0, pet.happiness - hours * PET_HAPPINESS_PER_HOUR
                - (pet.satiety === 0 ? hours * 2 : 0)); // الجوع يزعجه أكثر
            pet.updatedAt = t;
        }
        return pet;
    }
    const petView = (p) => ({
        name: p.name, species: p.species, satiety: Math.round(p.satiety), happiness: Math.round(p.happiness),
        xp: p.xp, level: 1 + Math.floor(p.xp / 100), adoptedAt: p.adoptedAt,
        ageMs: Math.max(0, now() - p.adoptedAt),
    });
    const petText = (v) => `🐾 ${v.name} (${v.species}) — مستوى ${v.level}\nالشبع: ${v.satiety}/100 | السعادة: ${v.happiness}/100\nمعك منذ ${fmtDuration(v.ageMs)}`
        + (v.satiety <= 20 ? '\n🍽️ جائع، أطعمه.' : v.happiness <= 20 ? '\n🥺 زهقان، العب معه.' : '');
    function adoptPet(sessionId, userId, name, species) {
        const nm = cleanText(name, L.nameChars);
        const sp = cleanText(species, 20) || 'قطة';
        if (!nm) return fail('bad_name', 'سمِّ حيوانك أولاً.');
        return personal(sessionId, userId, (d, u) => {
            if (isObj(u.pet)) return fail('has_pet', `عندك ${u.pet.name} أصلاً.`);
            u.pet = { name: nm, species: sp, satiety: 80, happiness: 80, xp: 0, adoptedAt: now(), updatedAt: now() };
            const v = petView(u.pet);
            return mutated(ok({ pet: v, text: `🎉 تبنّيت ${nm} (${sp})!\n${petText(v)}` }));
        });
    }
    function petStatus(sessionId, userId) {
        return personal(sessionId, userId, (d, u) => {
            if (!u || !isObj(u.pet)) return fail('no_pet', 'لا حيوان عندك بعد.');
            const v = petView(petDecay(u.pet));
            return mutated(ok({ pet: v, text: petText(v) }));
        }, false);
    }
    function feedPet(sessionId, userId) {
        return personal(sessionId, userId, (d, u) => {
            if (!u || !isObj(u.pet)) return fail('no_pet', 'لا حيوان عندك بعد.');
            const p = petDecay(u.pet);
            if (p.satiety >= 95) return mutated(fail('full', `${p.name} شبعان تماماً.`));
            p.satiety = Math.min(100, p.satiety + 35);
            p.happiness = Math.min(100, p.happiness + 5);
            p.xp += 5;
            const v = petView(p);
            return mutated(ok({ pet: v, text: `🍽️ أطعمت ${p.name}.\n${petText(v)}` }));
        }, false);
    }
    function playPet(sessionId, userId) {
        return personal(sessionId, userId, (d, u) => {
            if (!u || !isObj(u.pet)) return fail('no_pet', 'لا حيوان عندك بعد.');
            const p = petDecay(u.pet);
            if (p.satiety < 10) return mutated(fail('too_hungry', `${p.name} جائع جداً للعب. أطعمه أولاً.`));
            p.happiness = Math.min(100, p.happiness + 25);
            p.satiety = Math.max(0, p.satiety - 8);
            p.xp += 8;
            const v = petView(p);
            return mutated(ok({ pet: v, text: `🎾 لعبت مع ${p.name}.\n${petText(v)}` }));
        }, false);
    }

    /* ---- RPG حتمي بـRNG محقون ---- */

    const rpgMaxHealth = (level) => 100 + (level - 1) * 20;
    function rpgOf(u) {
        if (!isObj(u.rpg)) {
            u.rpg = { level: 1, xp: 0, health: 100, gold: 0, inventory: { wood: 0, stone: 0, herb: 0 }, last: {}, updatedAt: now(), wins: 0, losses: 0 };
            return { r: u.rpg, created: true };
        }
        const r = u.rpg;
        if (!isObj(r.inventory)) r.inventory = { wood: 0, stone: 0, herb: 0 };
        if (!isObj(r.last)) r.last = {};
        // شفاء بالزمن: نقطة كل 6 دقائق (10/ساعة)، والباقي لا يضيع.
        const gain = Math.floor(Math.max(0, now() - r.updatedAt) / 360000);
        if (gain > 0) {
            r.health = Math.min(rpgMaxHealth(r.level), r.health + gain);
            r.updatedAt = r.health >= rpgMaxHealth(r.level) ? now() : r.updatedAt + gain * 360000;
        }
        return { r, created: false };
    }
    const rpgView = (r) => ({
        level: r.level, xp: r.xp, xpNext: r.level * 100, health: r.health,
        maxHealth: rpgMaxHealth(r.level), gold: r.gold, inventory: { ...r.inventory },
        wins: r.wins || 0, losses: r.losses || 0,
    });
    const rpgText = (v) => `⚔️ مستوى ${v.level} | خبرة ${v.xp}/${v.xpNext}\n❤️ ${v.health}/${v.maxHealth} | 🪙 ${v.gold}\n🪵 ${v.inventory.wood || 0} 🪨 ${v.inventory.stone || 0} 🌿 ${v.inventory.herb || 0} | فوز ${v.wins} خسارة ${v.losses}`;
    function gainXp(r, amount) {
        r.xp += amount;
        let levels = 0;
        while (r.xp >= r.level * 100) { r.xp -= r.level * 100; r.level += 1; levels += 1; }
        if (levels) r.health = rpgMaxHealth(r.level); // ترقية = شفاء كامل
        return levels;
    }
    function rpgAction(sessionId, userId, key, fn) {
        return personal(sessionId, userId, (d, u) => {
            const { r } = rpgOf(u);
            const wait = (r.last[key] || 0) + rpgCooldownMs - now();
            if (key && wait > 0) return mutated(fail('cooldown', `استرح ${fmtDuration(wait)} قبل أن تعيدها.`, { waitMs: wait }));
            const out = fn(r);
            if (out.ok && key) r.last[key] = now();
            return mutated(out);
        });
    }
    const roll = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
    function rpgProfile(sessionId, userId) {
        return personal(sessionId, userId, (d, u) => {
            const { r } = rpgOf(u);
            const v = rpgView(r);
            return mutated(ok({ rpg: v, text: rpgText(v) }));
        });
    }
    function rpgExplore(sessionId, userId) {
        return rpgAction(sessionId, userId, 'explore', (r) => {
            const t = rng();
            let event; let msg;
            if (t < 0.35) {
                const gold = roll(5, 20); r.gold += gold;
                event = { type: 'gold', gold }; msg = `🪙 وجدت كيساً فيه ${gold} ذهباً.`;
            } else if (t < 0.6) {
                const xp = roll(10, 25); event = { type: 'xp', xp };
                msg = `📜 أثر قديم علّمك الكثير (+${xp} خبرة).`;
                event.levels = gainXp(r, xp);
            } else if (t < 0.8) {
                r.inventory.herb = (r.inventory.herb || 0) + 1;
                event = { type: 'herb' }; msg = '🌿 وجدت عشبة علاج.';
            } else if (t < 0.9) {
                const healed = Math.min(rpgMaxHealth(r.level) - r.health, 25);
                r.health += healed;
                event = { type: 'spring', healed }; msg = `💧 نبع صافٍ شفاك ${healed}.`;
            } else {
                event = { type: 'nothing', xp: 3 }; msg = '🌵 لا شيء إلا الرمل (+3 خبرة).';
                event.levels = gainXp(r, 3);
            }
            if (event.type === 'gold' || event.type === 'herb' || event.type === 'spring') event.levels = gainXp(r, 5);
            const v = rpgView(r);
            return ok({ event, rpg: v, text: `${msg}${event.levels ? `\n⬆️ صرت مستوى ${r.level}!` : ''}\n${rpgText(v)}` });
        });
    }
    function rpgFight(sessionId, userId) {
        return rpgAction(sessionId, userId, 'fight', (r) => {
            if (r.health < 15) return fail('too_weak', 'صحتك أقل من أن تقاتل. تعالج أو استرح أولاً.');
            const enemy = RPG_ENEMIES[Math.floor(rng() * RPG_ENEMIES.length)];
            const mine = 10 + r.level * 3 + rng() * 10;
            const theirs = 8 + r.level * 2.5 + rng() * 12;
            const won = mine >= theirs;
            const damage = won ? roll(3, 12) : roll(10, 25);
            r.health -= damage;
            let gold = 0; let xp = 0; let fainted = false; let levels = 0;
            if (r.health <= 0) {
                fainted = true;
                r.health = Math.max(1, Math.round(rpgMaxHealth(r.level) * 0.25));
                r.losses = (r.losses || 0) + 1;
            } else if (won) {
                gold = roll(8, 30); xp = roll(15, 30);
                r.gold += gold; r.wins = (r.wins || 0) + 1;
                levels = gainXp(r, xp);
            } else {
                xp = 5; r.losses = (r.losses || 0) + 1;
                levels = gainXp(r, xp);
            }
            const v = rpgView(r);
            const head = fainted ? `💫 غلبك ${enemy} وأُغمي عليك. صحوت ببعض صحتك، بلا غنيمة.`
                : won ? `⚔️ هزمت ${enemy}! أخذت ${damage} ضرراً وغنمت ${gold} ذهباً و${xp} خبرة.`
                : `🛡️ ${enemy} كان أقوى. تراجعت بـ${damage} ضرراً (+${xp} خبرة).`;
            return ok({
                enemy, won: won && !fainted, fainted, damage, gold, xp, levels, rpg: v,
                text: `${head}${levels ? `\n⬆️ صرت مستوى ${r.level}!` : ''}\n${rpgText(v)}`,
            });
        });
    }
    function rpgGather(sessionId, userId) {
        return rpgAction(sessionId, userId, 'gather', (r) => {
            const res = RPG_RESOURCES[Math.floor(rng() * RPG_RESOURCES.length)];
            const amount = roll(1, 4);
            r.inventory[res.id] = (r.inventory[res.id] || 0) + amount;
            const levels = gainXp(r, 4);
            const v = rpgView(r);
            return ok({
                resource: res.id, amount, levels, rpg: v,
                text: `⛏️ جمعت ${amount} ${res.label}.${levels ? `\n⬆️ صرت مستوى ${r.level}!` : ''}\n${rpgText(v)}`,
            });
        });
    }
    function rpgHeal(sessionId, userId) {
        return rpgAction(sessionId, userId, null, (r) => {
            if (r.health >= rpgMaxHealth(r.level)) return fail('full_health', 'صحتك كاملة أصلاً.');
            if (!(r.inventory.herb > 0)) return fail('no_herb', 'لا عشبة علاج عندك. اجمع أو استكشف، أو انتظر: الصحة ترجع 10 كل ساعة.');
            r.inventory.herb -= 1;
            const healed = Math.min(rpgMaxHealth(r.level) - r.health, 30);
            r.health += healed;
            const v = rpgView(r);
            return ok({ healed, rpg: v, text: `🌿 تعالجت بعشبة (+${healed}).\n${rpgText(v)}` });
        });
    }

    /* ---- تشخيص آمن ---- */

    const DEFAULT_ENV_NAMES = ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_CX', 'MESSENGER_PAGE_ACCESS_TOKEN', 'MESSENGER_VERIFY_TOKEN'];
    // وجود المتغيرات فقط (true/false) — لا قيمة ولا طول ولا أول حروف أبداً.
    // لا Node ولا منصة ولا رام ولا عدّادات: .إحصائيات الموجودة تعرضها أصلاً.
    function diagnostics(opts = {}) {
        const o = isObj(opts) ? opts : {};
        const env = isObj(o.env) ? o.env : process.env;
        const names = (Array.isArray(o.names) ? o.names : DEFAULT_ENV_NAMES)
            .filter((n) => typeof n === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(n)).slice(0, 30);
        const envPresent = {};
        for (const n of names) envPresent[n] = typeof env[n] === 'string' && env[n].length > 0;
        return ok({ envPresent, text: names.map((n) => `${envPresent[n] ? '✅' : '❌'} ${n}`).join('\n') });
    }

    return {
        // إدارة
        banUser, unbanUser, isBanned, listBanned,
        disableCommand, enableCommand, isCommandDisabled, listDisabled,
        addSudo, removeSudo, isSudo, listSudo,
        setPrefix, getPrefix, checkAccess,
        // غياب وكلمات ومجدول
        setAfk, clearAfk, getAfk, afkNotice,
        setKeyword, removeKeyword, listKeywords, matchKeyword,
        scheduleMute, listJobs, cancelJob, dueJobs, nextJobAt,
        // شخصي
        linkUsers,
        addNote, listNotes, deleteNote,
        addTask, listTasks, doneTask, deleteTask, clearDoneTasks,
        budgetAdd, budgetSummary,
        // ألعاب
        startTicTacToe, moveTicTacToe, getTicTacToe, cancelTicTacToe,
        startHangman, guessHangman, getHangman, cancelHangman,
        // بعثات وحيوان وRPG
        recordAction, missionsStatus, claimMission, claimReadyMissions,
        adoptPet, petStatus, feedPet, playPet,
        rpgProfile, rpgExplore, rpgFight, rpgGather, rpgHeal,
        // أدوات وتشخيص
        diagnostics, dayKey,
        convertUnits, convertUnitsText, age: (b, at) => age(b, at == null ? now() : at),
        dateDiff, percentOf, percentValue, percentChange,
        countWords, extractLinks, removeDuplicates, parseDelayMs,
        // للاختبار/الرابط: إسقاط الكاش فيُقرأ الملف من القرص
        reload: (sessionId) => { cache.delete(dirOf(sessionId)); },
        limits: L,
    };
}

module.exports = {
    createMax, LIMITS, MISSIONS, HANGMAN_WORDS,
    normalizeArabic, validatePrefix, parseDelayMs, parseDateOnly,
    convertUnits, convertUnitsText, age, dateDiff,
    percentOf, percentValue, percentChange,
    countWords, extractLinks, removeDuplicates,
};
