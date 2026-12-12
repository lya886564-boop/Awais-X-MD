'use strict';
/**
 * متجر إيتاشي (2026-12-12): بيشتغل بنقاط البنك الموجودة أصلاً
 * (gamePoints في إعدادات الجلسة — نقاط إجابات الألعاب الصحيحة)،
 * ما عملة جديدة. كل عملية شراء/استهلاك متزامنة تماماً (بدون await
 * بين الفحص والخصم)، وNode بخيط واحد، فما في خصم مزدوج ولا رصيد سالب.
 */

const ITEMS = [
    { id: 'hint',     name: 'تلميح',        emoji: '💡', price: 30,  unique: false, desc: 'تلميح في لعبة شغالة (.تلميح)' },
    { id: 'double',   name: 'مضاعف نقاط',   emoji: '✨', price: 50,  unique: false, desc: 'إجابتك الصح الجاية نقاطها ×2' },
    { id: 'shield',   name: 'درع مسخرة',    emoji: '🛡️', price: 40,  unique: false, desc: 'بيصد .مسخرة مرة واحدة' },
    { id: 'box',      name: 'صندوق حظ',     emoji: '🎁', price: 25,  unique: false, desc: 'افتحه بـ .افتح: نقاط أو تلميح' },
    { id: 'shinobi',  name: 'لقب شينوبي',   emoji: '🥷', price: 100, unique: true,  desc: 'لقب جنب اسمك في البنك والمتصدرين' },
    { id: 'sharingan', name: 'عين الشارينغان', emoji: '👁️', price: 200, unique: true, desc: 'شارة الشارينغان جنب اسمك' },
    { id: 'hokage',   name: 'تاج الهوكاغي', emoji: '👑', price: 500, unique: true,  desc: 'أعلى لقب في المتجر' },
];

function norm(s) {
    return String(s || '').toLowerCase()
        .replace(/[ً-ٰٟ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
        .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
        .replace(/[_\s]+/g, ' ').trim();
}

function findItem(query) {
    const q = norm(query);
    if (!q) return null;
    if (/^\d+$/.test(q)) return ITEMS[parseInt(q, 10) - 1] || null;
    return ITEMS.find(i => norm(i.name) === q || i.id === q)
        || ITEMS.find(i => norm(i.name).includes(q) || q.includes(norm(i.name)))
        || null;
}

function ensureEntry(entry) {
    if (!entry || typeof entry !== 'object') entry = { points: 0 };
    entry.points = Math.max(0, Math.floor(Number(entry.points) || 0));
    if (!entry.items || typeof entry.items !== 'object') entry.items = {};
    return entry;
}
function count(entry, id) { return Math.max(0, Math.floor(Number((entry.items || {})[id]) || 0)); }

// شراء متزامن: فحص + خصم + إضافة في نفس اللحظة، بدون أي await بينهم
function buy(entry, item) {
    ensureEntry(entry);
    if (!item) return { ok: false, reason: 'unknown' };
    if (item.unique && count(entry, item.id) > 0) return { ok: false, reason: 'duplicate', balance: entry.points };
    if (entry.points < item.price) return { ok: false, reason: 'insufficient', balance: entry.points, missing: item.price - entry.points };
    entry.points -= item.price;
    entry.items[item.id] = count(entry, item.id) + 1;
    return { ok: true, balance: entry.points, owned: entry.items[item.id] };
}

function consume(entry, id) {
    ensureEntry(entry);
    if (count(entry, id) <= 0) return false;
    entry.items[id] = count(entry, id) - 1;
    if (!entry.items[id]) delete entry.items[id];
    return true;
}

// صندوق الحظ: غالباً نقاط 10–60، وأحياناً تلميح
function openBox(entry, random) {
    ensureEntry(entry);
    if (!consume(entry, 'box')) return null;
    const rnd = typeof random === 'function' ? random : Math.random;
    if (rnd() < 0.2) {
        entry.items.hint = count(entry, 'hint') + 1;
        return { type: 'hint', balance: entry.points };
    }
    const points = 10 + Math.floor(rnd() * 51);
    entry.points += points;
    return { type: 'points', points, balance: entry.points };
}

// الألقاب/الشارات البتظهر جنب الاسم
function badges(entry) {
    if (!entry) return '';
    const out = [];
    if (count(entry, 'hokage')) out.push('👑 الهوكاغي');
    if (count(entry, 'sharingan')) out.push('👁️');
    if (count(entry, 'shinobi')) out.push('🥷 شينوبي');
    return out.length ? ' ' + out.join(' ') : '';
}

function shopText(entry) {
    const lines = ITEMS.map((i, n) => `${n + 1}. ${i.emoji} *${i.name}* — ${i.price} نقطة\n    ${i.desc}${i.unique && count(entry || {}, i.id) ? ' ✅ عندك' : ''}`);
    return `🛒 *متجر إيتاشي*\n💰 رصيدك: ${(entry && entry.points) || 0} نقطة\n\n${lines.join('\n')}\n\nللشراء: .اشتري <رقم أو اسم> — مثال: .اشتري 1\nحاجاتك: .حقيبتي`;
}

function bagText(entry) {
    ensureEntry(entry);
    const owned = ITEMS.filter(i => count(entry, i.id) > 0)
        .map(i => `${i.emoji} *${i.name}*${i.unique ? '' : ` ×${count(entry, i.id)}`} — ${i.desc}`);
    return `🎒 *حقيبتك*${badges(entry)}\n💰 رصيدك: ${entry.points} نقطة\n\n${owned.length ? owned.join('\n') : 'فاضية 😅 العب واجمع نقاط واشتري من .متجر'}`;
}

module.exports = { ITEMS, findItem, ensureEntry, count, buy, consume, openBox, badges, shopText, bagText };
