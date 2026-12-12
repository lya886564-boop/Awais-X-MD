'use strict';
/**
 * هوية اقتصاد واحدة للشخص (2026-12-12).
 *
 * الخلل الحي: .زيادة_النقاط في الخاص كتبت 500 تحت رقم الهاتف
 * (249…@s.whatsapp.net)، ورسالة المجموعة وصلت بالـLID وحده كـsender،
 * فالبنك قرأ «رصيدك 0» من مفتاح الـLID الخام بينما قائمة أصحاب
 * الأموال طابقت مشارك المجموعة بكل معرّفاته (LID + رقم) ولقت الـ500،
 * والشراء اترفض. الحل هنا: سجل gamePoints واحد لكل شخص، مفتاحه
 * رقم الهاتف إن عُرف وإلا الـLID، وداخله ids = كل المعرّفات المرتبطة
 * به فعلاً، فأي صيغة لاحقة (LID براهو بعد ما اتعرف الربط) بترجع لنفس
 * السجل. الربط بيجي من واتساب نفسه بس: participantAlt/remoteJidAlt
 * في الرسالة، أو بيانات أعضاء المجموعة (id/lid/phoneNumber) — ما من
 * الاسم أبداً، فشخصان بنفس الاسم ما بيندمجوا، ولو ما في ربط معروف
 * أصلاً (LID بلا بديل ولا بيانات مجموعة) ما بنخمّن: بيبقى سجل LID
 * لحدي ما يظهر الربط الحقيقي فيندمج.
 *
 * قواعد دمج سجلين انقسموا قبل الإصلاح:
 *  - النقاط: مجموع. الحقيبة: المستهلَكات مجموع، والفريدة (لقب/شارة)
 *    واحدة على الأكثر. البطاقات: اتحاد.
 *  - اليومي: الأحدث dailyAt بيجيب سلسلته معاه (التعادل: أكبر سلسلة).
 *  - التبريدات والحماية ونهاية التسريع (*Until): الأبعد زمناً، لا مجموع
 *    (جرعتان شغالتان بالتوازي ما بيتضاعف وقتهما).
 * الدمج ثابت عند التكرار: بعد ما السجلات المنقسمة تتشال، نفس النداء
 * بيلقى سجلاً واحداً وما بيضاعف شيئاً.
 */
const shop = require('./shop');

const UNIQUE = new Set(shop.ITEMS.filter(i => i.unique).map(i => i.id));
const UNTIL = ['speedUntil', 'stealCooldownUntil', 'stealImmuneUntil', 'workUntil', 'fishUntil', 'mineUntil'];
const NOT_PERSON = /@(g\.us|newsletter|broadcast)$/;

// معرّف شخص موحّد: بلا رقم جهاز، و@c.us = @s.whatsapp.net. المجموعات
// والقنوات ما ناس. المعرّف بلا @ (ماسنجر مثلاً) بيبقى زي ما هو.
function normId(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (!s || /[\s\u0000-\u001f\u007f]/.test(s) || NOT_PERSON.test(s)) return '';
    const at = s.indexOf('@');
    if (at < 0) return ['__proto__', 'constructor', 'prototype'].includes(s) ? '' : s;
    const user = s.slice(0, at).split(':')[0];
    const srv = s.slice(at + 1);
    if (!user || !srv) return '';
    return `${user}@${srv === 'c.us' ? 's.whatsapp.net' : srv}`;
}
const isPhone = (id) => String(id).endsWith('@s.whatsapp.net');

// شخص واحد = رقم هاتف واحد على الأكثر: لو وصل رقمان (بيانات خربانة)
// بنخلي الأول وبنرمي الباقي بدل ما ندمج زولين في سجل واحد.
function sanitize(ids) {
    const out = [];
    let phone = '';
    for (const id of ids) {
        if (!id || out.includes(id)) continue;
        if (isPhone(id)) { if (phone) continue; phone = id; }
        out.push(id);
    }
    return out;
}

// كل معرّفات شخص من نصوص/مصفوفات/كائن مشارك Baileys
// (id/lid/phoneNumber/jid/participant/participantAlt).
function idsOf(...values) {
    const raw = [];
    const push = (v) => {
        if (!v) return;
        if (Array.isArray(v)) return v.forEach(push);
        if (typeof v === 'object') {
            // phoneNumber مرات أرقام براها بلا لاحقة
            const pn = v.phoneNumber && !String(v.phoneNumber).includes('@') && /^\d{7,15}$/.test(String(v.phoneNumber).trim())
                ? `${String(v.phoneNumber).trim()}@s.whatsapp.net` : v.phoneNumber;
            return [v.id, v.lid, pn, v.jid, v.participant, v.participantAlt].forEach(x => { if (x) raw.push(x); });
        }
        raw.push(v);
    };
    values.forEach(push);
    return sanitize(raw.map(normId).filter(Boolean));
}

// المفتاح القانوني: رقم الهاتف إن عُرف، وإلا أول LID، وإلا الأول.
function canonical(ids) {
    const list = idsOf(ids);
    return list.find(isPhone) || list.find(id => id.endsWith('@lid')) || list[0] || '';
}

// معرّفات مرسل رسالة: participant وبدائله، وفي الخاص remoteJid وبديله
// هم المرسل نفسه (في المجموعة remoteJid هي المجموعة، فما بتتاخد).
function messageIds(from, msg, sender) {
    if (String(from || '').startsWith('messenger:')) return idsOf(sender);
    const k = (msg && msg.key) || {};
    const raw = [sender, k.participant, k.participantAlt, k.participantPn, k.participantLid];
    if (!String(from || '').endsWith('@g.us')) raw.push(k.remoteJid, k.remoteJidAlt);
    return idsOf(raw);
}

const num = (v) => Math.max(0, Math.floor(Number(v)) || 0);

// دمج سجلات منقسمة في سجل جديد واحد (القواعد فوق). ما بيعدّل المدخلات.
function mergeEntries(entries) {
    const out = { points: 0, items: {} };
    let dailyAt = 0, dailyStreak = 0;
    for (const raw of entries) {
        if (!raw || typeof raw !== 'object') continue;
        const e = { ...raw, items: { ...(raw.items || {}) } };
        out.points += num(e.points);
        for (const [id, n] of Object.entries(e.items)) {
            const c = num(n);
            if (!c) continue;
            out.items[id] = UNIQUE.has(id) ? 1 : (out.items[id] || 0) + c;
        }
        if (e.cards && typeof e.cards === 'object') out.cards = { ...e.cards, ...(out.cards || {}) };
        for (const k of UNTIL) if (Number(e[k]) > 0) out[k] = Math.max(out[k] || 0, Number(e[k]));
        const at = Number(e.dailyAt) || 0;
        if (at > dailyAt || (at === dailyAt && num(e.dailyStreak) > dailyStreak)) {
            dailyAt = at; dailyStreak = num(e.dailyStreak);
        }
        // أي حقل مستقبلي ما بنعرفو: الأول الموجود بيبقى، ما بيضيع بصمت
        for (const [k, v] of Object.entries(e)) {
            if (!(k in out) && k !== 'dailyAt' && k !== 'dailyStreak' && k !== 'ids') out[k] = v;
        }
    }
    if (dailyAt) out.dailyAt = dailyAt;
    if (dailyStreak) out.dailyStreak = dailyStreak;
    return shop.ensureEntry(out);
}

// كل السجلات المرتبطة بالمعرّفات دي، بتوسيع متعدٍّ: سجل اتلقى بالـLID
// وجواه رقم، الرقم ده ممكن يكون عنده سجل منقسم تاني، وكده.
function collect(pts, idsInput) {
    let ids = idsOf(idsInput);
    const keys = [];
    let grew = true;
    while (grew) {
        grew = false;
        for (const [key, e] of Object.entries(pts || {})) {
            if (keys.includes(key) || !e || typeof e !== 'object') continue;
            const known = idsOf(normId(key), Array.isArray(e.ids) ? e.ids : []);
            if (!known.some(id => ids.includes(id))) continue;
            keys.push(key);
            const before = ids.length;
            ids = sanitize([...ids, ...known]);
            if (ids.length > before) grew = true;
        }
    }
    return { ids, keys };
}

// قراءة بس بلا أي تعديل (فحص التسريع، ومجموعة غير مفعلة): منظر مدموج.
function peekEntry(pts, idsInput) {
    const { ids, keys } = collect(pts, idsInput);
    if (!keys.length) return null;
    const entry = mergeEntries(keys.map(k => pts[k]));
    const key = canonical(ids);
    entry.ids = [key, ...ids.filter(id => id !== key)];
    return { key, entry, ids: entry.ids, keys };
}

// السجل القانوني الواحد: بيندمج المنقسم ويتشال، والمفتاح بيبقى الرقم
// إن عُرف. create=false: لا سجل جديد لزول ما عندو شيئاً أصلاً.
// changed = حصل دمج/نقل/ربط جديد يستاهل حفظ.
function resolveEntry(pts, idsInput, opts = {}) {
    const found = peekEntry(pts, idsInput);
    if (!found) {
        const ids = idsOf(idsInput);
        if (!ids.length || opts.create === false) return null;
        const key = canonical(ids);
        const entry = shop.ensureEntry({ points: 0 });
        entry.ids = [key, ...ids.filter(id => id !== key)];
        pts[key] = entry;
        return { key, entry, ids: entry.ids, changed: true, created: true };
    }
    const { key, entry, keys } = found;
    const old = keys.length === 1 && keys[0] === key ? pts[key] : null;
    const sameIds = old && Array.isArray(old.ids) && old.ids.length === entry.ids.length
        && entry.ids.every(id => old.ids.includes(id));
    if (old && sameIds) return { key, entry: shop.ensureEntry(old), ids: entry.ids, changed: false };
    for (const k of keys) delete pts[k];
    pts[key] = entry;
    return { key, entry, ids: entry.ids, changed: true, merged: keys.length };
}

module.exports = { normId, idsOf, canonical, messageIds, mergeEntries, peekEntry, resolveEntry, UNTIL };
