'use strict';
/**
 * أدمن لوقت معين (2026-12-12): ترقية حقيقية عبر Baileys بأمر المالك
 * وحده، وتنزيل تلقائي عند الانتهاء. الحالة في sessions/<id>/luna.json
 * داخل حالة المجموعة، فتسترجع بعد إعادة التشغيل ما دامت بيانات
 * الجلسة موجودة. مؤقّت دقيق لكل ترقية + فحص دوري في مجدول لونا؛
 * الانتهاء أثناء فصل الليل 21:00–04:00 ينتظر عودة الاتصال ولا يوقظ
 * واتساب. مشرف أصلاً لا يتحول لمؤقت أبداً، ولونا لا تطرد أحداً هنا.
 */
const crypto = require('crypto');
const lunaStore = require('./luna-store');
const { normJid, idsOf, botIsAdmin } = require('./luna-actions');
const human = require('./human-behavior');

const MIN_SECONDS = 10;
const MAX_SECONDS = 7 * 24 * 3600;
const MAX_ATTEMPTS = 5;

const norm = t => String(t || '')
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[ً-ٰٟ]/g, '').replace(/ـ/g, '')
    .replace(/[،,:.!؟?…\-—"«»()]/g, ' ')
    .replace(/\s+/g, ' ').trim().toLowerCase();

const NUMBER_WORDS = {
    'واحد': 1, 'واحده': 1, 'اثنين': 2, 'اتنين': 2, 'اثنتين': 2,
    'ثلاثه': 3, 'تلاته': 3, 'ثلاث': 3, 'اربعه': 4, 'اربع': 4,
    'خمسه': 5, 'خمس': 5, 'سته': 6, 'ست': 6, 'سبعه': 7, 'سبع': 7,
    'ثمانيه': 8, 'تمانيه': 8, 'ثمان': 8, 'تسعه': 9, 'تسع': 9,
    'عشره': 10, 'عشر': 10, 'عشرين': 20, 'ثلاثين': 30, 'تلاتين': 30,
    'اربعين': 40, 'خمسين': 50, 'ستين': 60, 'سبعين': 70,
    'ثمانين': 80, 'تسعين': 90, 'مائه': 100, 'مئه': 100, 'ميه': 100,
    'مئتين': 200, 'الف': 1000,
};
const TEENS = { 'احد': 11, 'اثنا': 12, 'ثلاثه': 13, 'اربعه': 14, 'خمسه': 15, 'سته': 16, 'سبعه': 17, 'ثمانيه': 18, 'تسعه': 19 };
const UNITS = {
    'ثانيه': 1, 'ثواني': 1, 'ثوان': 1, 'ث': 1,
    'دقيقه': 60, 'دقائق': 60, 'دقايق': 60, 'د': 60,
    'ساعه': 3600, 'ساعات': 3600, 'س': 3600,
    'يوم': 86400, 'ايام': 86400,
};
const SPECIALS = {
    'ثانيتين': 2, 'دقيقتين': 120, 'دقيقتان': 120, 'ساعتين': 7200,
    'ساعتان': 7200, 'يومين': 172800, 'يومان': 172800,
    'اسبوع': 604800, 'اسبوعين': 1209600,
};
const TEMP_WORD = /(مؤقت|موقت|موءقت)/;

// رقم ينتهي عند الكلمة i (شاملها): أرقام، كلمات، «خمسة عشر»،
// و«خمسة وعشرين». المنشن @123 ليس رقم مدة.
function numberEndingAt(words, i) {
    const w = words[i];
    if (w == null) return null;
    if (/^\d+$/.test(w)) return { value: Number(w), start: i };
    if (w === 'عشر' && TEENS[words[i - 1]] != null) return { value: TEENS[words[i - 1]], start: i - 1 };
    const bare = w.startsWith('و') && NUMBER_WORDS[w.slice(1)] >= 20 ? w.slice(1) : w;
    if (NUMBER_WORDS[bare] == null) return null;
    // خمسه وعشرين / خمسه و عشرين
    if (NUMBER_WORDS[bare] >= 20) {
        const j = w === bare && words[i - 1] === 'و' ? i - 2 : i - 1;
        if ((w !== bare || words[i - 1] === 'و') && NUMBER_WORDS[words[j]] >= 1 && NUMBER_WORDS[words[j]] <= 9) {
            return { value: NUMBER_WORDS[words[j]] + NUMBER_WORDS[bare], start: j };
        }
    }
    return { value: NUMBER_WORDS[bare], start: i };
}

/** مدة صريحة من أي مكان في النص + النص الباقي للهدف، أو null. */
function extractDuration(text) {
    let t = norm(text).replace(/(\d)(ثواني|ثانيه|دقائق|دقايق|دقيقه|ساعات|ساعه|ايام|يوم|ث|د|س)(?=$|\s)/g, '$1 $2');
    const words = t ? t.split(' ') : [];
    let found = null;
    const consider = (seconds, start, end) => { found = { seconds, start, end }; };
    for (let i = 0; i < words.length; i++) {
        if ((words[i] === 'نص' || words[i] === 'نصف') && UNITS[words[i + 1]] && words[i + 1] !== 'ثانيه') {
            consider(UNITS[words[i + 1]] / 2, i, i + 1); i++; continue;
        }
        if (words[i] === 'ربع' && UNITS[words[i + 1]] >= 60) { consider(UNITS[words[i + 1]] / 4, i, i + 1); i++; continue; }
        if (SPECIALS[words[i]] != null) { consider(SPECIALS[words[i]], i, i); continue; }
        const unit = UNITS[words[i]];
        if (!unit) continue;
        const n = numberEndingAt(words, i - 1);
        if (n) {
            let end = i;
            consider(n.value * unit, n.start, end);
        } else if (['ثانيه', 'دقيقه', 'ساعه', 'يوم'].includes(words[i])) {
            let end = i;
            if (['واحد', 'واحده'].includes(words[i + 1])) end = i + 1;
            consider(unit, i, end);
        }
    }
    if (!found) return null;
    // كلمات ربط ملاصقة للمدة لا تخص الهدف
    let { start, end } = found;
    if (['لمده', 'مده', 'لي', 'ل', 'بعد'].includes(words[start - 1])) start--;
    const rest = words.filter((_, i) => i < start || i > end).join(' ').trim();
    const seconds = Math.round(found.seconds);
    return { seconds, rest, error: !Number.isFinite(seconds) || seconds < MIN_SECONDS || seconds > MAX_SECONDS };
}
function parseDuration(text) {
    const d = extractDuration(text);
    return d && !d.error && !d.rest ? d.seconds : null;
}
function formatDuration(seconds) {
    const s = Math.max(0, Math.round(seconds));
    if (s % 86400 === 0 && s) { const d = s / 86400; return d === 1 ? 'يوم واحد' : d === 2 ? 'يومين' : `${d} أيام`; }
    if (s % 3600 === 0 && s) { const h = s / 3600; return h === 1 ? 'ساعة واحدة' : h === 2 ? 'ساعتين' : `${h} ${h <= 10 ? 'ساعات' : 'ساعة'}`; }
    if (s % 60 === 0 && s) { const m = s / 60; return m === 1 ? 'دقيقة واحدة' : m === 2 ? 'دقيقتين' : `${m} ${m >= 3 && m <= 10 ? 'دقائق' : 'دقيقة'}`; }
    if (s > 3600) return `${Math.floor(s / 3600)} ساعة و${Math.round((s % 3600) / 60)} دقيقة`;
    if (s > 60) return `${Math.floor(s / 60)} دقيقة و${s % 60} ثانية`;
    return `${s} ${s >= 3 && s <= 10 ? 'ثوانٍ' : 'ثانية'}`;
}

function makeRequest(type, text) {
    if (type === 'list') return { type, value: '' };
    if (type === 'cancel') return { type, value: norm(text) };
    const d = extractDuration(text);
    if (!d) return { type, value: norm(text), durationError: true };
    return { type, value: d.rest, durationSeconds: d.seconds, durationError: d.error };
}
function requestForCommand(command, q) {
    const type = { tempadmin: 'grant', tempadminlist: 'list', tempadmincancel: 'cancel', tempadminextend: 'extend' }[command];
    return type ? makeRequest(type, q) : null;
}
/** «لونا خلي @شخص ادمن 5 دقائق» وأخواتها؛ الترقية الدائمة القديمة
 *  بلا مدة ولا كلمة مؤقت تبقى لحركات لونا كما هي. */
function parseLunaTempAdmin(rest) {
    const t = norm(rest);
    if (!t) return null;
    if (/^(المؤقتين|الموقتين|من المؤقتين|من الموقتين|قائمه المؤقتين|قائمه الموقتين|الادمن المؤقتين|المشرفين المؤقتين)$/.test(t)) return { type: 'list', value: '' };
    const hasTemp = TEMP_WORD.test(t);
    if (/^(الغي|الغاء|شيلي|شيل|وقفي|نزلي|انهي)(?=$| )/.test(t) && (hasTemp || /^الغي الادمن(?=$| )/.test(t))) {
        return { type: 'cancel', value: t };
    }
    const admin = /(ادمن|مشرف|اشراف|مشرفه)/.test(t);
    if (/^(مددي|مدد|تمديد|زيدي|طولي)(?=$| )/.test(t) && (hasTemp || admin)) return makeRequest('extend', t);
    if (!admin) return null;
    if (!/^(خلي|اعملي|سوي|ارفعي|رقي|ضيفي|ادي|اديلو|اعطي|ادمن|مشرف|ترقيه|رفع)(?=$| )/.test(t)) return null;
    const d = extractDuration(t);
    if (!d && !hasTemp) return null;
    return d ? { type: 'grant', value: d.rest, durationSeconds: d.seconds, durationError: d.error }
        : { type: 'grant', value: t, durationError: true };
}

const tokenOf = j => '@' + normJid(j).split('@')[0];
function entriesOf(store, group) {
    const g = lunaStore.groupState(store, group);
    if (!Array.isArray(g.tempAdmins)) g.tempAdmins = [];
    g.tempAdmins = g.tempAdmins.filter(e => e && e.jid && e.id && Number.isFinite(Number(e.until)));
    return g.tempAdmins;
}
const sameEntry = (e, ids) => (e.ids || [e.jid]).some(id => ids.includes(normJid(id)));
function removeEntry(store, group, id) {
    const g = lunaStore.groupState(store, group);
    const before = (g.tempAdmins || []).length;
    g.tempAdmins = (g.tempAdmins || []).filter(e => e.id !== id);
    if (!g.tempAdmins.length) delete g.tempAdmins;
    const timer = timers.get(id);
    if (timer) { clearTimeout(timer.timer); timers.delete(id); }
    return before !== (g.tempAdmins || []).length;
}
// Baileys قد ترجع حالة لكل مشارك بدل أن ترمي: غير 200 فشل صريح.
async function participantsUpdate(sock, group, jid, action) {
    const res = await sock.groupParticipantsUpdate(group, [jid], action);
    const row = Array.isArray(res) ? (res.find(x => x && normJid(x.jid) === normJid(jid)) || res[0]) : res;
    const status = row && row.status != null ? String(row.status) : '';
    if (status && status !== '200') throw new Error(`whatsapp ${action} ${status}`);
    return res;
}

const timers = new Map(); // id الترقية -> {timer, sock}
function scheduleEntry(sock, sessionChatId, group, entry, opts) {
    opts = opts || {};
    if (opts.schedule === false || !sock || !entry) return false;
    const old = timers.get(entry.id);
    if (old && old.sock === sock) return true;
    if (old) clearTimeout(old.timer);
    const now = opts.now == null ? Date.now() : opts.now;
    const delay = Math.max(0, Math.min(entry.until - now, 2147483647));
    const timer = setTimeout(async () => {
        timers.delete(entry.id);
        try {
            if (human.isNightKhartoum()) return; // الفحص الدوري بعد 04:00 ينفذها
            const store = sessionChatId ? lunaStore.load(sessionChatId) : opts.store;
            if (!store) return;
            const current = entriesOf(store, group).find(e => e.id === entry.id);
            if (!current) return; // مؤقت قديم: الترقية اتبدلت أو اتلغت
            if (await expireOne(sock, sessionChatId, store, group, current, {})) lunaStore.save(sessionChatId, store);
        } catch (e) { console.log('[TEMP-ADMIN] timer: ' + (e && e.message)); }
    }, delay);
    if (timer.unref) timer.unref();
    timers.set(entry.id, { timer, sock });
    return true;
}

async function expireOne(sock, sessionChatId, store, group, entry, opts) {
    opts = opts || {};
    const now = opts.now == null ? Date.now() : opts.now;
    if (entry.until > now || entry.failed || (entry.nextTryAt || 0) > now) return false;
    if (opts.isNight ? opts.isNight() : human.isNightKhartoum(now)) return false;
    let dirty = false;
    const fail = async (why) => {
        entry.attempts = (entry.attempts || 0) + 1;
        entry.lastError = why;
        entry.nextTryAt = now + Math.min(30 * 60000, 60000 * (2 ** (entry.attempts - 1)));
        if (entry.attempts >= MAX_ATTEMPTS && !entry.failed) {
            entry.failed = true;
            try { await sock.sendMessage(group, { text: `⚠️ انتهى وقت ${tokenOf(entry.jid)}، لكن التنزيل فشل ${MAX_ATTEMPTS} مرات (${why}). لم أعد أحاول تلقائياً؛ نزّله يدوياً أو ألغِ المؤقت بعد إصلاح السبب.`, mentions: [entry.jid] }); } catch {}
        }
        return true;
    };
    let meta;
    try { meta = await sock.groupMetadata(group); } catch { return fail('بيانات المجموعة غير متاحة'); }
    if (!meta || !Array.isArray(meta.participants)) return fail('بيانات المجموعة غير متاحة');
    if (!botIsAdmin(meta, sock.user)) return fail('البوت ليس مشرفاً');
    const p = meta.participants.find(x => idsOf(x).some(id => (entry.ids || [entry.jid]).map(normJid).includes(id)));
    if (!p || !p.admin || p.admin === 'superadmin') return removeEntry(store, group, entry.id);
    const jid = normJid(p.id);
    try { await participantsUpdate(sock, group, jid, 'demote'); }
    catch { return fail('واتساب رفض التنزيل'); }
    dirty = removeEntry(store, group, entry.id);
    try { await sock.sendMessage(group, { text: `⏰ انتهى وقت الإشراف المؤقت، ونزّلت ${tokenOf(jid)}.`, mentions: [jid] }); } catch {}
    return dirty;
}

/** فحص دوري لجلسة متصلة: المستحق ينزل، والقادم يأخذ مؤقتاً دقيقاً
 *  (هذا ما يسترجع المؤقتات بعد إعادة التشغيل وتغيّر الاتصال). */
async function tickStore(sock, sessionChatId, store, opts) {
    opts = opts || {};
    const now = opts.now == null ? Date.now() : opts.now;
    if (opts.isNight ? opts.isNight() : human.isNightKhartoum(now)) return false;
    let dirty = false;
    for (const group of Object.keys(store.groups || {})) {
        for (const entry of [...entriesOf(store, group)]) {
            if (entry.until > now) scheduleEntry(sock, sessionChatId, group, entry, { ...opts, now, store });
            else if (await expireOne(sock, sessionChatId, store, group, entry, { ...opts, now })) dirty = true;
        }
    }
    return dirty;
}

async function handleTempAdmin(req, env) {
    const { sock, from, msg, store, sessionChatId } = env;
    const now = env.now == null ? Date.now() : env.now;
    const send = (text, mentions) => sock.sendMessage(from, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg });
    const save = () => { if (sessionChatId) lunaStore.save(sessionChatId, store); };
    if (!env.isOwner) { await send('الأدمن المؤقت حركة مالك فقط، وأنت لست المالك. انتهى.'); return true; }
    if (!env.isGroup) { await send('الأدمن المؤقت في المجموعات المفعّلة فقط.'); return true; }

    if (req.type === 'list') {
        const list = [...entriesOf(store, from)].sort((a, b) => a.until - b.until);
        if (!list.length) { await send('⏰ لا يوجد أدمن مؤقت هنا.'); return true; }
        const lines = list.map(e => `• ${tokenOf(e.jid)} — ${e.failed ? `فشل التنزيل (${e.lastError || 'غير معروف'})` : e.until > now ? `باقي ${formatDuration((e.until - now) / 1000)}` : 'انتهى، التنزيل في الفحص القادم'}`);
        await send(`⏰ *الأدمن المؤقتون*\n${lines.join('\n')}`, list.map(e => e.jid));
        return true;
    }
    if ((req.type === 'grant' || req.type === 'extend') && req.durationError) {
        await send('المدة غير واضحة أو خارج الحد. من 10 ثوانٍ إلى 7 أيام، مثال: .ادمن_مؤقت @شخص 10 دقائق');
        return true;
    }

    let meta = null;
    try { meta = await sock.groupMetadata(from); } catch {}
    if (!meta || !Array.isArray(meta.participants)) { await send('لم أستطع جلب بيانات المجموعة الطازجة، فلم أنفذ شيئاً. حاول مرة أخرى.'); return true; }
    if (!botIsAdmin(meta, sock.user || env.botUser)) { await send('أنا لست مشرفة هنا. اجعل البوت مشرفاً ثم حاول مرة أخرى.'); return true; }
    const target = env.resolveTarget ? env.resolveTarget(req.value) : null;
    if (!target) { await send('اذكر الشخص بمنشن، أو رد على رسالته.'); return true; }
    const p = meta.participants.find(x => idsOf(x).includes(normJid(target)));
    if (!p) { await send('هذا الشخص ليس في المجموعة الآن.'); return true; }
    const ids = idsOf(p), jid = normJid(p.id);
    if (ids.some(id => env.isOwnerJid && env.isOwnerJid(id)) || ids.some(id => env.isBot && env.isBot(id))) {
        await send('لا، المالك والبوت خط أحمر حتى لو طلبت 😏'); return true;
    }
    if (p.admin === 'superadmin') { await send('هذا منشئ المجموعة، لا أجعله مؤقتاً ولا أنزّله.'); return true; }
    const existing = entriesOf(store, from).find(e => sameEntry(e, ids));

    if (req.type === 'cancel') {
        if (!existing) { await send(`${tokenOf(jid)} ليس أدمن مؤقتاً عندي، فلم ألمس إشرافه.`, [jid]); return true; }
        if (p.admin) {
            try { await participantsUpdate(sock, from, jid, 'demote'); }
            catch { await send('واتساب رفض التنزيل، فالمؤقت ما زال مسجلاً كما هو.'); return true; }
        }
        removeEntry(store, from, existing.id); save();
        await send(`⬇️ ألغيت الإشراف المؤقت ونزّلت ${tokenOf(jid)} الآن.`, [jid]);
        return true;
    }
    if (req.type === 'extend' && !existing) {
        await send(`${tokenOf(jid)} ليس أدمن مؤقتاً عندي. ابدأ بـ .ادمن_مؤقت أولاً.`, [jid]); return true;
    }
    if (!existing && p.admin) {
        await send(`${tokenOf(jid)} مشرف أصلاً، فلن أحوّله لمؤقت ولن أنزّله لاحقاً.`, [jid]); return true;
    }
    const until = req.type === 'extend'
        ? Math.max(now, existing.until) + req.durationSeconds * 1000
        : now + req.durationSeconds * 1000;
    if (until - now > MAX_SECONDS * 1000) { await send('التمديد يجعل الباقي أكثر من 7 أيام، وهو الحد.'); return true; }
    if (!p.admin) {
        try { await participantsUpdate(sock, from, jid, 'promote'); }
        catch { await send('واتساب رفض الترقية، فلم أسجل نجاحاً وهمياً. حاول مرة أخرى.'); return true; }
    }
    // id جديد لكل منح/تمديد: مؤقت القديم يجد id مختلفاً ولا ينزّل الأحدث
    if (existing) removeEntry(store, from, existing.id);
    const entry = {
        id: crypto.randomUUID(), jid, ids, until, grantedAt: now,
        attempts: 0, nextTryAt: 0,
    };
    entriesOf(store, from).push(entry);
    save();
    scheduleEntry(sock, sessionChatId, from, entry, { now, store, schedule: env.schedule });
    await send(existing
        ? `⏰ ${req.type === 'extend' ? 'مدّدت' : 'بدّلت مدة'} إشراف ${tokenOf(jid)} المؤقت: باقي ${formatDuration((until - now) / 1000)}.`
        : `👑 ${tokenOf(jid)} أدمن مؤقت ${formatDuration(req.durationSeconds)}، وسأنزّله بنفسي عند الانتهاء.`, [jid]);
    return true;
}

module.exports = {
    MIN_SECONDS, MAX_SECONDS, MAX_ATTEMPTS, norm, extractDuration, parseDuration,
    formatDuration, makeRequest, requestForCommand, parseLunaTempAdmin,
    entriesOf, handleTempAdmin, expireOne, tickStore, scheduleEntry,
    __timers: timers,
};
