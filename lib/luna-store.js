'use strict';
/**
 * ذاكرة لونا وتحكمها (2026-12-12): ملف واحد لكل جلسة واتساب في
 * sessions/<id>/luna.json — نفس دورة حياة باقي ملفات الجلسة، فقد
 * يُمسح عند إعادة نشر الحاوية من الصفر.
 * - المحادثة لكل محادثة+شخص براهو (آخر 20 تبادلاً)، عشان لونا ما
 *   تخلط كلام الناس ببعض. الرقم وLID بيتوحدوا متى وصلا معاً في رسالة.
 * - معرّفات رسائل لونا نفسها (للرد عند اقتباسها)، بسقف وانتهاء.
 * - إيقاف عام/لكل محادثة ورد الاقتباس، للوحة تحكم المالك.
 * - إعدادات لونا المحفوظة، وسجل محدود لآخر كلام نفس المحادثة
 *   (200 رسالة/7 أيام) للسياق والأدلة الحقيقية بس، ما للاختراع.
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
const MAX_CHAT_LOG = 200;            // آخر كلام نفس المحادثة، بسقف صارم
const MAX_CHAT_LOG_TEXT = 500;

// إعدادات لونا الافتراضية (2026-12-12): رد أطول شوية، أكآب وأصرم
// شوية، قفل ذاتي 10 ثواني، وتعليق على القروب نادر فعلاً ما كل مرة.
const DEFAULT_SETTINGS = Object.freeze({
    activitiesOn: true, badSpeechOn: true, replyLength: 'medium', emojisOn: true,
    gloom: 1, toughness: 1, lockSeconds: 10, groupComment: 'rare', persona: 'original',
});
const clampInt = (v, lo, hi, fallback) => {
    const n = Number(v);
    return v != null && v !== '' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};
// دمج وتنظيف: ملف قديم أو قيمة خربانة ما بتكسر أي حاجة، وأي حقل
// برة حدودو بيرجع للحد الأقرب أو للافتراضي.
function sanitizeSettings(raw) {
    const d = raw && typeof raw === 'object' ? raw : {};
    const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);
    return {
        activitiesOn: bool(d.activitiesOn, DEFAULT_SETTINGS.activitiesOn),
        badSpeechOn: bool(d.badSpeechOn, DEFAULT_SETTINGS.badSpeechOn),
        replyLength: ['short', 'medium', 'long'].includes(d.replyLength) ? d.replyLength : DEFAULT_SETTINGS.replyLength,
        emojisOn: bool(d.emojisOn, DEFAULT_SETTINGS.emojisOn),
        gloom: clampInt(d.gloom, 0, 2, DEFAULT_SETTINGS.gloom),
        toughness: clampInt(d.toughness, 0, 2, DEFAULT_SETTINGS.toughness),
        lockSeconds: clampInt(d.lockSeconds, 5, 300, DEFAULT_SETTINGS.lockSeconds),
        groupComment: ['off', 'rare', 'normal'].includes(d.groupComment) ? d.groupComment : DEFAULT_SETTINGS.groupComment,
        persona: ['original','romantic','tough','sarcastic','shy','warm','playful','mysterious','wise','detective'].includes(d.persona) ? d.persona : DEFAULT_SETTINGS.persona,
    };
}
// إعدادات المحل منظفة في مكانها، فأي حفظ بعدها بيكتبها صحيحة.
function settingsOf(store) {
    if (!store || typeof store !== 'object') return { ...DEFAULT_SETTINGS };
    store.settings = sanitizeSettings(store.settings);
    return store.settings;
}

const normId = (jid) => {
    const s = String(jid || '').trim();
    if (!s) return '';
    const [user, server] = s.split('@');
    return server ? `${user.split(':')[0]}@${server}` : s.split(':')[0];
};
const cleanIds = (ids) => [...new Set((ids || []).map(normId).filter(Boolean))];

function storeFile(chatId) { return path.join(CONFIG.SESSIONS_DIR, String(chatId), 'luna.json'); }
function blank() {
    return { globalOn: true, quotedOn: true, autoOn: true, stoppedChats: [], people: {}, messages: {}, groups: {}, settings: { ...DEFAULT_SETTINGS }, chatLog: {} };
}
// رسالة سجل واحدة منظفة، أو لا شيء: نص فاضي/خربان ما بيتحفظ أصلاً.
function cleanChatMessage(m) {
    if (!m || typeof m !== 'object') return null;
    const text = String(m.text || '').slice(0, MAX_CHAT_LOG_TEXT);
    if (!text.trim()) return null;
    const at = Number(m.at);
    return {
        id: m.id == null ? '' : String(m.id),
        sender: normId(m.sender),
        name: String(m.name || '').replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40),
        text,
        at: Number.isFinite(at) && at > 0 ? at : Date.now(),
    };
}
function cleanChatLog(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [chat, list] of Object.entries(raw)) {
        if (!Array.isArray(list)) continue;
        const seen = new Set();
        const kept = [];
        for (const m of list.map(cleanChatMessage)) {
            if (!m || (m.id && seen.has(m.id))) continue;
            if (m.id) seen.add(m.id);
            kept.push(m);
        }
        kept.splice(0, Math.max(0, kept.length - MAX_CHAT_LOG));
        if (kept.length) out[chat] = kept;
    }
    return out;
}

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
        s.settings = sanitizeSettings(d.settings);
        s.chatLog = cleanChatLog(d.chatLog);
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

// سجل نفس المحادثة المحدود: للسياق القريب والأدلة الحقيقية بس.
// 200 رسالة للمحادثة، 7 أيام، نص 500 حرف بالكثير، وبلا تكرار معرّف.
function pruneChatLog(store, chat, now) {
    if (!store.chatLog || typeof store.chatLog !== 'object') store.chatLog = {};
    const at = now == null ? Date.now() : now;
    const list = (Array.isArray(store.chatLog[chat]) ? store.chatLog[chat] : [])
        .filter(m => m && String(m.text || '').trim() && at - (m.at || 0) <= MESSAGE_TTL_MS)
        .slice(-MAX_CHAT_LOG);
    if (list.length) store.chatLog[chat] = list; else delete store.chatLog[chat];
    return list;
}
function noteChatMessage(store, chat, message) {
    if (!store || !chat) return null;
    const entry = cleanChatMessage(message || {});
    if (!entry) return null;
    const list = pruneChatLog(store, chat, entry.at);
    const existing = entry.id ? list.find(m => m.id === entry.id) : null;
    if (existing) return existing; // نفس المعرّف: رسالة واحدة مهما وصلت كم مرة
    list.push(entry);
    store.chatLog[chat] = list.slice(-MAX_CHAT_LOG);
    return entry;
}
function chatMessages(store, chat, now) {
    if (!store || !chat) return [];
    return pruneChatLog(store, chat, now).slice();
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
    g.humanCount = (g.humanCount || 0) + 1;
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
        settings: { ...settingsOf(store) },
        chatLogChats: Object.keys(store.chatLog || {}).length,
    };
}
function clearMemory(store) { store.people = {}; store.messages = {}; store.chatLog = {}; }

module.exports = { load, save, personFor, addExchange, trackMessage, findMessage, isStopped, stats, clearMemory, groupState, noteHuman, normId, cleanIds, MAX_HISTORY, MESSAGE_TTL_MS, DEFAULT_SETTINGS, settingsOf, sanitizeSettings, noteChatMessage, chatMessages, MAX_CHAT_LOG, MAX_CHAT_LOG_TEXT };
