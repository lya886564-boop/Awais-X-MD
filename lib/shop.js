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
    { id: 'stealtool', name: 'أداة سرقة نقاط', emoji: '🥷', price: 40, unique: false, desc: '.اسرق @زول — محاولة واحدة، نجاح 70%، 10–20% بحد 75' },
    { id: 'antitheft', name: 'مانع سرقة', emoji: '🔐', price: 50, unique: false, desc: 'بيصد محاولة سرقة نقاط واحدة وبيستهلك' },
    { id: 'rod',      name: 'سنارة صيد', emoji: '🎣', price: 120, unique: true,  desc: '.اصطاد كل ساعتين: سمك بـ 8–38 نقطة' },
    { id: 'pickaxe',  name: 'معول تعدين', emoji: '⛏️', price: 150, unique: true,  desc: '.تعدين كل 3 ساعات: خام بـ 10–48 نقطة' },
    { id: 'lottery',  name: 'تذكرة يانصيب', emoji: '🎟️', price: 20, unique: false, desc: '.يانصيب: جوائز 10–150 نقطة، وفاضية 55%' },
    { id: 'energy',   name: 'جرعة طاقة', emoji: '🧪', price: 35, unique: false, desc: '.اشرب: بتصفّر تبريد الشغل والصيد والتعدين' },
    { id: 'fifty',    name: 'بطاقة خمسين خمسين', emoji: '🃏', price: 35, unique: false, desc: '.نصف في مسابقة: بتخلي خيارين بس' },
    { id: 'streaksaver', name: 'حامي السلسلة', emoji: '🔥', price: 60, unique: false, desc: 'بيحفظ سلسلة .يومي لو فاتك يوم' },
    { id: 'cardpack', name: 'حزمة بطاقة أنمي', emoji: '🎴', price: 45, unique: false, desc: '.بطاقة: بطاقة للجمع، المكررة بـ 15 نقطة' },
    { id: 'vault',    name: 'خزنة بنك', emoji: '🏦', price: 180, unique: true,  desc: 'فائدة 2% مع .يومي، بحد 20 نقطة' },
    { id: 'pet',      name: 'غراب إيتاشي', emoji: '🐦‍⬛', price: 250, unique: true,  desc: 'حيوان أليف: +15 نقطة مع كل .يومي' },
    { id: 'vip',      name: 'شارة VIP', emoji: '💎', price: 300, unique: true,  desc: 'شارة VIP جنب اسمك في البنك والمتصدرين' },
    { id: 'speed1',   name: 'جرعة تسريع ساعة', emoji: '⚡', price: 60, unique: false, desc: '.تسريع 1: البوت يرد ليك في 1–3 ثواني لمدة ساعة', aliases: ['تسريع 1', 'جرعة تسريع 1'] },
    { id: 'speed2',   name: 'جرعة تسريع ساعتين', emoji: '⚡', price: 100, unique: false, desc: '.تسريع 2: البوت يرد ليك في 1–3 ثواني لمدة ساعتين', aliases: ['تسريع 2', 'جرعة تسريع 2'] },
];

// جرعة التسريع: تأخير صاحبها المقصود بيبقى 1–3 ثواني بدل 5–12،
// للمدة المشتراة. التفعيل فوق تسريع شغال بيطوّل المدة، بحد 4 ساعات
// متبقية — لو الجرعة حتعدي الحد بتترفض بدون ما تتستهلك.
const SPEED = { speed1: 3600e3, speed2: 2 * 3600e3, maxRemainingMs: 4 * 3600e3 };

// قواعد السرقة: أداة لكل محاولة، الهدف عندو 20+، نجاح 70% وسرقة 10-20%
// (5 على الأقل و75 على الأكثر). الفشل غرامته لحدي 10 نقاط للهدف.
// السارق بيبرد 6 ساعات بعد أي محاولة، والاتسرق بنجاح محمي 12 ساعة.
const STEAL = { minTarget: 20, success: 0.7, min: 5, max: 75, fine: 10, thiefCooldownMs: 6 * 3600e3, victimImmuneMs: 12 * 3600e3 };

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
    return ITEMS.find(i => norm(i.name) === q || i.id === q || (i.aliases || []).some(a => norm(a) === q))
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

// محاولة سرقة متزامنة تماماً: الفحوصات أولاً (بدون استهلاك)، وبعدها
// استهلاك الأداة ونقل النقاط والتبريد في نفس اللحظة — لا سالب ولا مزدوج.
function stealPoints(thief, target, opts = {}) {
    ensureEntry(thief); ensureEntry(target);
    const now = Number(opts.now) || Date.now();
    const rnd = typeof opts.random === 'function' ? opts.random : Math.random;
    if (!count(thief, 'stealtool')) return { ok: false, reason: 'notool' };
    if ((thief.stealCooldownUntil || 0) > now) return { ok: false, reason: 'cooldown', until: thief.stealCooldownUntil };
    if ((target.stealImmuneUntil || 0) > now) return { ok: false, reason: 'immune', until: target.stealImmuneUntil };
    if (target.points < STEAL.minTarget) return { ok: false, reason: 'poor', targetBalance: target.points };
    consume(thief, 'stealtool');
    thief.stealCooldownUntil = now + STEAL.thiefCooldownMs;
    if (consume(target, 'antitheft')) return { ok: true, outcome: 'blocked', balance: thief.points, targetBalance: target.points };
    if (rnd() >= STEAL.success) {
        const fine = Math.min(STEAL.fine, thief.points);
        thief.points -= fine; target.points += fine;
        return { ok: true, outcome: 'failed', fine, balance: thief.points, targetBalance: target.points };
    }
    const pct = 0.10 + rnd() * 0.10;
    const amount = Math.min(target.points, STEAL.max, Math.max(STEAL.min, Math.floor(target.points * pct)));
    target.points -= amount; thief.points += amount;
    target.stealImmuneUntil = now + STEAL.victimImmuneMs;
    return { ok: true, outcome: 'stolen', amount, balance: thief.points, targetBalance: target.points };
}

// ── اقتصاد على نمط بوتات الاقتصاد (يومي/شغل/صيد/تعدين/يانصيب/بطاقات) ──
const ACT = {
    work: { cd: 4 * 3600e3, min: 10, max: 30, loot: ['مهمة توصيل', 'حراسة بوابة القرية', 'تدريب غينين', 'إصلاح أسوار كونوها'] },
    fish: { cd: 2 * 3600e3, min: 8, max: 38, tool: 'rod', loot: ['سمكة صغيرة 🐟', 'سمكة نهر 🐠', 'سرطان 🦀', 'سمكة ذهبية ✨'] },
    mine: { cd: 3 * 3600e3, min: 10, max: 48, tool: 'pickaxe', loot: ['حجر عادي 🪨', 'خام حديد ⛓️', 'بلورة تشاكرا 🔷', 'جوهرة نادرة 💎'] },
};
function earnActivity(entry, kind, opts = {}) {
    ensureEntry(entry); const a = ACT[kind]; if (!a) return { ok: false, reason: 'unknown' };
    const now = Number(opts.now) || Date.now(), rnd = typeof opts.random === 'function' ? opts.random : Math.random;
    if (a.tool && !count(entry, a.tool)) return { ok: false, reason: 'notool', tool: a.tool };
    const key = kind + 'Until';
    if ((entry[key] || 0) > now) return { ok: false, reason: 'cooldown', until: entry[key] };
    const amount = a.min + Math.floor(rnd() * (a.max - a.min + 1));
    const loot = a.loot[Math.min(a.loot.length - 1, Math.floor((amount - a.min) / (a.max - a.min + 1) * a.loot.length))];
    entry[key] = now + a.cd; entry.points += amount;
    return { ok: true, amount, loot, balance: entry.points };
}
// يومي: كل 20 ساعة، سلسلة بتزيد لو رجعت قبل 48 ساعة (حامي السلسلة بيحفظها)
function claimDaily(entry, opts = {}) {
    ensureEntry(entry); const now = Number(opts.now) || Date.now();
    const last = entry.dailyAt || 0;
    if (last && now - last < 20 * 3600e3) return { ok: false, reason: 'cooldown', until: last + 20 * 3600e3 };
    let saved = false;
    if (!last) entry.dailyStreak = 1;
    else if (now - last <= 48 * 3600e3) entry.dailyStreak = (entry.dailyStreak || 0) + 1;
    else if (consume(entry, 'streaksaver')) { entry.dailyStreak = (entry.dailyStreak || 0) + 1; saved = true; }
    else entry.dailyStreak = 1;
    const base = 20 + Math.min(entry.dailyStreak - 1, 10) * 2;
    const pet = count(entry, 'pet') ? 15 : 0;
    const interest = count(entry, 'vault') ? Math.min(20, Math.floor(entry.points * 0.02)) : 0;
    entry.dailyAt = now; entry.points += base + pet + interest;
    return { ok: true, base, pet, interest, streak: entry.dailyStreak, saved, balance: entry.points };
}
function drinkEnergy(entry, opts = {}) {
    ensureEntry(entry); const now = Number(opts.now) || Date.now();
    const keys = ['workUntil', 'fishUntil', 'mineUntil'].filter(k => (entry[k] || 0) > now);
    if (!keys.length) return { ok: false, reason: 'nothing' };
    if (!consume(entry, 'energy')) return { ok: false, reason: 'none' };
    keys.forEach(k => delete entry[k]); return { ok: true, cleared: keys.length };
}
// جوائز اليانصيب (تذكرة 20): 150 بـ4%، 100 بـ2%، 75 بـ2%، 50 بـ4%،
// 40 بـ5%، 30 بـ6%، 20 بـ8%، 10 بـ14%، وفاضية 55%. متوسط الجائزة
// 18.3 نقطة، أقل من سعر التذكرة فما في تضخم نقاط.
const LOTTERY_TIERS = [[0.04, 150], [0.06, 100], [0.08, 75], [0.12, 50], [0.17, 40], [0.23, 30], [0.31, 20], [0.45, 10]];
function playLottery(entry, opts = {}) {
    ensureEntry(entry); if (!consume(entry, 'lottery')) return null;
    const rnd = typeof opts.random === 'function' ? opts.random : Math.random, x = rnd();
    const tier = LOTTERY_TIERS.find(([limit]) => x < limit);
    const prize = tier ? tier[1] : 0;
    entry.points += prize; return { prize, balance: entry.points };
}
const CARDS = [['ناروتو','عادية'],['ساسكي','عادية'],['ساكورا','عادية'],['كاكاشي','نادرة'],['غارا','نادرة'],['هيناتا','عادية'],['روك لي','عادية'],['جيرايا','نادرة'],['تسونادي','نادرة'],['إيتاشي','أسطورية'],['مادارا','أسطورية'],['ميناتو','أسطورية']];
function drawCard(entry, opts = {}) {
    ensureEntry(entry); if (!consume(entry, 'cardpack')) return null;
    const rnd = typeof opts.random === 'function' ? opts.random : Math.random, x = rnd();
    const pool = CARDS.filter(c => c[1] === (x < 0.1 ? 'أسطورية' : x < 0.4 ? 'نادرة' : 'عادية'));
    const [name, rarity] = pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
    if (!entry.cards || typeof entry.cards !== 'object') entry.cards = {};
    const dup = !!entry.cards[name];
    if (dup) entry.points += 15; else entry.cards[name] = rarity;
    return { name, rarity, dup, total: Object.keys(entry.cards).length, balance: entry.points };
}
function transfer(from, to, amount) {
    ensureEntry(from); ensureEntry(to); amount = Math.floor(Number(amount) || 0);
    if (amount <= 0) return { ok: false, reason: 'amount' };
    if (from.points < amount) return { ok: false, reason: 'insufficient', balance: from.points };
    from.points -= amount; to.points += amount;
    return { ok: true, amount, balance: from.points, targetBalance: to.points };
}

function speedRemainingMs(entry, now) {
    const until = Number(entry && entry.speedUntil) || 0;
    return Math.max(0, until - (Number(now) || Date.now()));
}
function speedRemainingText(entry, now) {
    const m = Math.ceil(speedRemainingMs(entry, now) / 60000);
    if (!m) return '';
    return m >= 60 ? `${Math.floor(m / 60)} ساعة و${m % 60} دقيقة` : `${m} دقيقة`;
}
// تفعيل جرعة تسريع متزامن: hours=1 أو 2 لجرعة بعينها، أو بدونها
// بيختار الساعة لو موجودة وإلا الساعتين. ما بتتستهلك إلا لو نجحت.
function activateSpeed(entry, hours, opts = {}) {
    ensureEntry(entry); const now = Number(opts.now) || Date.now();
    const id = hours === 1 ? 'speed1' : hours === 2 ? 'speed2'
        : count(entry, 'speed1') ? 'speed1' : count(entry, 'speed2') ? 'speed2' : null;
    if (!id || !count(entry, id)) return { ok: false, reason: 'none', until: entry.speedUntil || 0 };
    const until = Math.max(now, Number(entry.speedUntil) || 0) + SPEED[id];
    if (until - now > SPEED.maxRemainingMs) return { ok: false, reason: 'cap', until: entry.speedUntil };
    consume(entry, id); entry.speedUntil = until;
    return { ok: true, id, hours: id === 'speed1' ? 1 : 2, until, remainingMs: until - now };
}

// الألقاب/الشارات البتظهر جنب الاسم
function badges(entry) {
    if (!entry) return '';
    const out = [];
    if (count(entry, 'hokage')) out.push('👑 الهوكاغي');
    if (count(entry, 'sharingan')) out.push('👁️');
    if (count(entry, 'shinobi')) out.push('🥷 شينوبي');
    if (count(entry, 'vip')) out.push('💎 VIP');
    if (count(entry, 'pet')) out.push('🐦‍⬛');
    return out.length ? ' ' + out.join(' ') : '';
}

const PAGE_SIZE = 7;
function shopText(entry, page) {
    const pages = Math.ceil(ITEMS.length / PAGE_SIZE);
    page = Math.min(pages, Math.max(1, Math.floor(Number(page) || 1)));
    const start = (page - 1) * PAGE_SIZE;
    const lines = ITEMS.slice(start, start + PAGE_SIZE).map((i, n) => `${start + n + 1}. ${i.emoji} *${i.name}* — ${i.price} نقطة
    ${i.desc}${i.unique && count(entry || {}, i.id) ? ' ✅ عندك' : ''}`);
    return `🛒 *متجر إيتاشي* — صفحة ${page}/${pages}
💰 رصيدك: ${(entry && entry.points) || 0} نقطة

${lines.join('\n')}

للشراء: .اشتري <رقم أو اسم>${page < pages ? `
الباقي: .متجر ${page + 1}` : ''}
حاجاتك: .حقيبتي — مكاسب: .يومي .اشتغل`;
}

function bagText(entry, now) {
    ensureEntry(entry);
    const owned = ITEMS.filter(i => count(entry, i.id) > 0)
        .map(i => `${i.emoji} *${i.name}*${i.unique ? '' : ` ×${count(entry, i.id)}`} — ${i.desc}`);
    const cards = entry.cards ? Object.keys(entry.cards).length : 0;
    const speed = speedRemainingText(entry, now);
    return `🎒 *حقيبتك*${badges(entry)}\n💰 رصيدك: ${entry.points} نقطة${entry.dailyStreak ? ` — 🔥 سلسلة يومي: ${entry.dailyStreak}` : ''}${cards ? ` — 🎴 بطاقات: ${cards} (.بطاقاتي)` : ''}${speed ? `\n⚡ التسريع شغال: باقي ${speed} (ردودك في 1–3 ثواني)` : ''}\n\n${owned.length ? owned.join('\n') : 'فاضية 😅 العب واجمع نقاط واشتري من .متجر'}`;
}

module.exports = { ITEMS, STEAL, SPEED, activateSpeed, speedRemainingMs, speedRemainingText, stealPoints, ACT, CARDS, earnActivity, claimDaily, drinkEnergy, LOTTERY_TIERS, playLottery, drawCard, transfer, findItem, ensureEntry, count, buy, consume, openBox, badges, shopText, bagText };
