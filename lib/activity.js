'use strict';
/**
 * متفاعلي المجموعات (2026-12-12): عدّ رسايل الناس في المجموعات
 * المفعلة بس، من لحظة تشغيل الميزة لقدام. التخزين في إعدادات
 * الجلسة: { [groupJid]: { users: { [jid]: {count, name} }, seen: [ids] } }
 * seen آخر 500 معرّف رسالة لكل مجموعة عشان إعادة الإرسال ما تتعد مرتين.
 */
const SEEN_CAP = 500;

function groupStore(store, group) {
    if (!store[group] || typeof store[group] !== 'object') store[group] = { users: {}, seen: [] };
    const g = store[group];
    if (!g.users || typeof g.users !== 'object') g.users = {};
    if (!Array.isArray(g.seen)) g.seen = [];
    return g;
}

// بترجع true لو الرسالة اتعدت فعلاً (جديدة)، false لو مكررة
function recordMessage(store, group, jid, name, msgId) {
    if (!store || !group || !jid) return false;
    const g = groupStore(store, group);
    if (msgId) {
        if (g.seen.includes(String(msgId))) return false;
        g.seen.push(String(msgId));
        if (g.seen.length > SEEN_CAP) g.seen.splice(0, g.seen.length - SEEN_CAP);
    }
    const u = g.users[jid] || (g.users[jid] = { count: 0, name: '' });
    u.count = (Math.floor(Number(u.count)) || 0) + 1;
    const clean = String(name || '').replace(/[\n\r@]/g, ' ').trim().slice(0, 30);
    if (clean) u.name = clean;
    return true;
}

// زول مستثنى من العدّ (المالك): عدّادو القديم بيتصفّر بكل معرّفاتو
// (رقم وLID)، واسم واتسابو بيفضل محفوظ عشان لونا تناديهو بيهو.
// النقاط ما هنا أصلاً، فالبنك والألعاب ما بيتلمسوا.
function excludeUser(store, group, jids, name) {
    if (!store || !group) return false;
    const ids = [...new Set((jids || []).filter(Boolean))];
    if (!ids.length) return false;
    const g = groupStore(store, group);
    let changed = false;
    for (const id of ids) {
        if (g.users[id] && g.users[id].count) { g.users[id].count = 0; changed = true; }
    }
    const clean = String(name || '').replace(/[\n\r@]/g, ' ').trim().slice(0, 30);
    if (clean) {
        const u = g.users[ids[0]] || (g.users[ids[0]] = { count: 0, name: '' });
        if (u.name !== clean) { u.name = clean; changed = true; }
    }
    return changed;
}

function usersOf(store, group) {
    return (store && store[group] && store[group].users) || {};
}

// شريط تفاعل 10 خانات متناسب مع الأعلى: ██████░░░░
function bar(count, top) {
    if (!(count > 0) || !(top > 0)) return '░'.repeat(10);
    const filled = Math.min(10, Math.max(1, Math.round(count / top * 10)));
    return '█'.repeat(filled) + '░'.repeat(10 - filled);
}

// ── مستوى وخبرة وإنجازات (نمط rank/XP الشائع في بوتات المجموعات،
//    مكتوب من الصفر لإيتاشي): كل رسالة 5 خبرة، والمستوى بيصعب تدريجياً.
const LEVEL_TITLES = [[1,'طالب أكاديمية'],[3,'غينين'],[5,'تشونين'],[8,'جونين'],[12,'أنبو'],[16,'سانين'],[20,'أسطورة كونوها']];
function levelInfo(messages) {
    const xp = Math.max(0, Math.floor(Number(messages) || 0)) * 5;
    const level = Math.floor(Math.sqrt(xp / 100)) + 1;
    const cur = (level - 1) ** 2 * 100, next = level ** 2 * 100;
    const title = [...LEVEL_TITLES].reverse().find(([l]) => level >= l)[1];
    return { xp, level, title, intoLevel: xp - cur, levelSpan: next - cur, toNext: next - xp };
}
const ACHIEVEMENTS = [
    { emoji:'💬', name:'أول كلام', desc:'50 رسالة', test:(e,m)=>m>=50 },
    { emoji:'🔥', name:'صوت المجموعة', desc:'200 رسالة', test:(e,m)=>m>=200 },
    { emoji:'👑', name:'أسطورة الكلام', desc:'1000 رسالة', test:(e,m)=>m>=1000 },
    { emoji:'💰', name:'بداية الثروة', desc:'100 نقطة في البنك', test:e=>(e.points||0)>=100 },
    { emoji:'🏦', name:'غني القرية', desc:'500 نقطة في البنك', test:e=>(e.points||0)>=500 },
    { emoji:'🎴', name:'جامع بطاقات', desc:'5 بطاقات أنمي', test:e=>Object.keys(e.cards||{}).length>=5 },
    { emoji:'📅', name:'المواظب', desc:'سلسلة يومي 7 أيام', test:e=>(e.dailyStreak||0)>=7 },
    { emoji:'⚡', name:'البرق', desc:'عندك جرعة تسريع أو تسريعك شغال', test:(e,m,now)=>!!(((e.items||{}).speed1||0)+((e.items||{}).speed2||0))||(e.speedUntil||0)>(now||Date.now()) },
];
function achievementsOf(entry, messages, now) {
    const e = entry || {};
    return ACHIEVEMENTS.map(a => ({ ...a, done: !!a.test(e, messages || 0, now) }));
}

// مشارك مجموعة من Baileys: مرات نص JID، ومرات كائن فيهو id/lid/
// phoneNumber (ده سبب p.split is not a function في الترحيب 2026-12-12).
// بنفضل معرّف المشارك نفسو (رقم أو LID) عشان المنشن يشتغل، ونشيل الجهاز.
function participantJid(p) {
    const raw = typeof p === 'string' ? p
        : p && (p.id || p.jid || p.participant || p.lid || p.phoneNumber || p.participantAlt);
    const m = String(raw || '').trim().match(/^([^@:\s]+)(?::\d+)?@([^\s]+)$/);
    return m ? `${m[1]}@${m[2]}` : '';
}

module.exports = { SEEN_CAP, recordMessage, excludeUser, usersOf, bar, levelInfo, ACHIEVEMENTS, achievementsOf, participantJid };
