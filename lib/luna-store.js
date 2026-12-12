'use strict';
/**
 * ذاكرة لونا وتحكمها (2026-12-12): ملف واحد لكل جلسة واتساب في
 * sessions/<id>/luna.json — نفس دورة حياة باقي ملفات الجلسة، فقد
 * يُمسح عند إعادة نشر الحاوية من الصفر.
 * - المحادثة لكل محادثة+شخص براهو (آخر 20 تبادلاً)، عشان لونا ما
 *   تخلط كلام الناس ببعض. الرقم وLID بيتوحدوا متى وصلا معاً في رسالة.
 * - معرّفات رسائل لونا نفسها (للرد عند اقتباسها)، بسقف وانتهاء.
 * - إيقاف عام/لكل محادثة ورد الاقتباس، للوحة تحكم المالك.
 * ما في نقاط ولا عدّ رسائل هنا أصلاً.
 */
const fs = require('fs');
const path = require('path');
const { CONFIG } = require('../awaisconfig');

const MAX_HISTORY = 40;              // 20 تبادلاً للشخص في المحادثة
const MAX_PEOPLE = 500;
const MAX_MESSAGES_PER_CHAT = 50;
const MESSAGE_TTL_MS = 7 * 24 * 3600000;
const MAX_TEXT = 1000;

const normId = (jid) => {
    const s = String(jid || '').trim();
    if (!s) return '';
    const [user, server] = s.split('@');
    return server ? `${user.split(':')[0]}@${server}` : s.split(':')[0];
};
const cleanIds = (ids) => [...new Set((ids || []).map(normId).filter(Boolean))];

function storeFile(chatId) { return path.join(CONFIG.SESSIONS_DIR, String(chatId), 'luna.json'); }
function blank() { return { globalOn: true, quotedOn: true, autoOn: true, stoppedChats: [], people: {}, messages: {}, groups: {} }; }

function load(chatId) {
    if (!chatId) return blank();
    try {
        const d = JSON.parse(fs.readFileSync(storeFile(chatId), 'utf8')) || {};
        const s = blank();
        s.globalOn = d.globalOn !== false;
        s.quotedOn = d.quotedOn !== false;
        s.autoOn = d.autoOn !== false;
        s.groups = d.groups && typeof d.groups === 'object' ? d.groups : {};
        s.stoppedChats = Array.isArray(d.stoppedChats) ? d.stoppedChats.filter(x => typeof x === 'string') : [];
        s.people = d.people && typeof d.people === 'object' ? d.people : {};
        s.messages = d.messages && typeof d.messages === 'object' ? d.messages : {};
        return s;
    } catch { return blank(); }
}
function save(chatId, store) {
    if (!chatId) return false;
    try {
        const f = storeFile(chatId);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f + '.tmp', JSON.stringify(store));
        fs.renameSync(f + '.tmp', f);
        return true;
    } catch (e) { console.log('[LUNA] save fail: ' + (e && e.message)); return false; }
}

// شخص واحد في محادثة واحدة: نلقاهو بأي معرّف من معرّفاتو، ولو ظهر
// معرّف بديل جديد (رقم مع LID) بنضم السجلين بدل ما نعمل زولين.
function personFor(store, chat, ids, name, now) {
    const mine = cleanIds(ids);
    if (!chat || !mine.length) return null;
    const at = now == null ? Date.now() : now;
    const hits = Object.values(store.people).filter(p => p && p.chat === chat && (p.ids || []).some(id => mine.includes(id)));
    let person = hits[0];
    if (!person) {
        person = { chat, ids: mine, name: '', history: [], updatedAt: at };
        store.people[`${chat}|${mine[0]}`] = person;
    }
    for (const other of hits.slice(1)) {
        person.history = [...(person.history || []), ...(other.history || [])]
            .sort((a, b) => (a.at || 0) - (b.at || 0)).slice(-MAX_HISTORY);
        person.ids = cleanIds([...(person.ids || []), ...(other.ids || [])]);
        if (!person.name) person.name = other.name || '';
        for (const [k, v] of Object.entries(store.people)) if (v === other) delete store.people[k];
    }
    person.ids = cleanIds([...(person.ids || []), ...mine]);
    if (name) person.name = String(name).slice(0, 40);
    if (!Array.isArray(person.history)) person.history = [];
    person.updatedAt = at;
    const people = Object.entries(store.people);
    if (people.length > MAX_PEOPLE) {
        people.sort((a, b) => (a[1].updatedAt || 0) - (b[1].updatedAt || 0));
        for (const [k] of people.slice(0, people.length - MAX_PEOPLE)) delete store.people[k];
    }
    return person;
}
function addExchange(person, userText, reply, now) {
    if (!person) return;
    const at = now == null ? Date.now() : now;
    if (String(userText || '').trim()) person.history.push({ role: 'user', text: String(userText).slice(0, MAX_TEXT), at });
    if (String(reply || '').trim()) person.history.push({ role: 'model', text: String(reply).slice(0, MAX_TEXT), at });
    person.history = person.history.slice(-MAX_HISTORY);
    person.updatedAt = at;
}

function pruneMessages(store, chat, now) {
    const at = now == null ? Date.now() : now;
    const list = (store.messages[chat] || []).filter(m => m && m.id && at - (m.at || 0) <= MESSAGE_TTL_MS);
    store.messages[chat] = list.slice(-MAX_MESSAGES_PER_CHAT);
    if (!store.messages[chat].length) delete store.messages[chat];
    return store.messages[chat] || [];
}
function trackMessage(store, chat, id, text, now) {
    if (!chat || !id) return false;
    const at = now == null ? Date.now() : now;
    const list = pruneMessages(store, chat, at).filter(m => m.id !== String(id));
    list.push({ id: String(id), text: String(text || '').slice(0, MAX_TEXT), at });
    store.messages[chat] = list.slice(-MAX_MESSAGES_PER_CHAT);
    return true;
}
function findMessage(store, chat, id, now) {
    if (!chat || !id) return null;
    return pruneMessages(store, chat, now).find(m => m.id === String(id)) || null;
}

function isStopped(store, chat) { return !store.globalOn || store.stoppedChats.includes(chat); }

// حالة الحركات الذاتية لكل مجموعة: آخر كلام بشري، آخر إحياء، وقفل
// لونا المؤقت بنفسها (عشان تفتحو هي بس، ولو اتعاد الاتصال برضو).
function groupState(store, chat) {
    if (!store.groups || typeof store.groups !== 'object') store.groups = {};
    const g = store.groups[chat] || (store.groups[chat] = {});
    if (!Array.isArray(g.recent)) g.recent = [];
    return g;
}
function noteHuman(store, chat, jid, now) {
    const g = groupState(store, chat);
    g.lastHumanAt = now == null ? Date.now() : now;
    const id = normId(jid);
    if (id) g.recent = [id, ...g.recent.filter(x => x !== id)].slice(0, 10);
    return g;
}
function stats(store) {
    const people = Object.values(store.people || {});
    return {
        globalOn: !!store.globalOn, quotedOn: !!store.quotedOn, autoOn: store.autoOn !== false,
        stoppedChats: (store.stoppedChats || []).length,
        people: people.length,
        chats: new Set(people.map(p => p.chat)).size,
    };
}
function clearMemory(store) { store.people = {}; store.messages = {}; }

module.exports = { load, save, personFor, addExchange, trackMessage, findMessage, isStopped, stats, clearMemory, groupState, noteHuman, normId, cleanIds, MAX_HISTORY, MESSAGE_TTL_MS };
