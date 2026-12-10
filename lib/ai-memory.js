'use strict';
// ── ذاكرة الذكاء الاصطناعي ─────────────────────────────────────────────────
// طلب المستخدم 2026-12-10: "خلي الذكاء الاصطناعي يحفظ الحاجات والمحادثات"
// - المحادثة: آخر 20 تبادلاً (سؤال + رد) في كل محادثة تُحفظ تلقائياً وتُرسل
//   مع كل سؤال جديد لـ Gemini، فيتذكر سياق الكلام.
// - الحقائق: يحفظها المالك بأمر .تذكر <نص>، وتُضاف لتعليمات النظام.
// - الحذف: .انسى <رقم|نص> أو .انسى الكل (مالك فقط)، والعرض بـ .ذاكرة.
// التخزين: ملف لكل محادثة sessions/<id>/ai-memory-<jid>.json — نفس دورة حياة
// باقي إعدادات الجلسة (يُمسح عند إعادة النشر من الصفر، مثل الإعدادات والنقاط).
const fs = require('fs');
const path = require('path');
const { CONFIG } = require('../awaisconfig');

const MAX_HISTORY_ENTRIES = 40; // 20 تبادلاً (سؤال + رد)
const MAX_FACTS = 50;
const MAX_TEXT_LEN = 2000;

function memoryFile(chatId, fromJid) {
    const safe = String(fromJid || '').replace(/[^a-zA-Z0-9]/g, '_');
    return path.join(CONFIG.SESSIONS_DIR, String(chatId), 'ai-memory-' + safe + '.json');
}

function loadMemory(chatId, fromJid) {
    try {
        const d = JSON.parse(fs.readFileSync(memoryFile(chatId, fromJid), 'utf8'));
        return {
            facts: Array.isArray(d.facts) ? d.facts.filter(f => f && typeof f.text === 'string') : [],
            history: Array.isArray(d.history) ? d.history.filter(h => h && (h.role === 'user' || h.role === 'model') && typeof h.text === 'string') : [],
        };
    } catch (e) { return { facts: [], history: [] }; }
}

function saveMemory(chatId, fromJid, mem) {
    try {
        const f = memoryFile(chatId, fromJid);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f + '.tmp', JSON.stringify(mem, null, 2));
        fs.renameSync(f + '.tmp', f);
        return true;
    } catch (e) { console.log('[AI-MEM] save fail: ' + (e && e.message)); return false; }
}

function addTurn(chatId, fromJid, role, text) {
    const mem = loadMemory(chatId, fromJid);
    const t = String(text || '').slice(0, MAX_TEXT_LEN);
    if (!t.trim()) return mem;
    mem.history.push({ role, text: t, at: Date.now() });
    while (mem.history.length > MAX_HISTORY_ENTRIES) mem.history.shift();
    saveMemory(chatId, fromJid, mem);
    return mem;
}

function addFact(chatId, fromJid, text) {
    const mem = loadMemory(chatId, fromJid);
    const t = String(text || '').trim().slice(0, 500);
    if (!t) return null;
    if (mem.facts.some(f => f.text === t)) return t; // موجودة أصلاً
    if (mem.facts.length >= MAX_FACTS) return null;
    mem.facts.push({ text: t, at: Date.now() });
    if (!saveMemory(chatId, fromJid, mem)) return null;
    return t;
}

// arg: رقم (1-based) أو جزء من نص الحقيقة — يرجع النص المحذوف أو null
function removeFact(chatId, fromJid, arg) {
    const mem = loadMemory(chatId, fromJid);
    const a = String(arg || '').trim();
    if (!a) return null;
    let idx = -1;
    if (/^\d+$/.test(a)) {
        const n = parseInt(a, 10) - 1;
        if (n >= 0 && n < mem.facts.length) idx = n;
    } else {
        idx = mem.facts.findIndex(f => f.text.includes(a));
    }
    if (idx < 0) return null;
    const removed = mem.facts.splice(idx, 1)[0];
    saveMemory(chatId, fromJid, mem);
    return removed.text;
}

function clearMemory(chatId, fromJid) {
    try { fs.unlinkSync(memoryFile(chatId, fromJid)); } catch (e) {}
}

// محادثة Gemini: التاريخ + السؤال الجديد، مع توحيد الأدوار المتتالية
// (الـ API يرفض دورين متتاليين من نفس النوع، ويجب أن يبدأ بـ user)
function buildContents(history, userText) {
    const turns = [];
    const push = (role, text) => {
        const t = String(text || '').trim();
        if (!t) return;
        const last = turns[turns.length - 1];
        if (last && last.role === role) last.parts[0].text += '\n' + t;
        else turns.push({ role, parts: [{ text: t }] });
    };
    for (const h of history || []) push(h.role, h.text);
    // لو آخر محادثة محفوظة سؤال بلا رد (فشل الاتصال)، لا نرسلها — السؤال الجديد يليها
    if (turns.length && turns[turns.length - 1].role === 'user') turns.pop();
    push('user', userText);
    return turns;
}

function buildSystemText(baseSystem, mem) {
    const facts = (mem && mem.facts) || [];
    if (!facts.length) return baseSystem;
    return baseSystem + '\n\nحقائق محفوظة عن هذه المحادثة — تذكّرها واستخدمها عند الحاجة، ولا تذكر أنك قرأتها من قائمة إلا إذا سُئلت عنها:\n' +
        facts.map(f => '- ' + f.text).join('\n');
}

function summarizeMemory(mem) {
    const facts = (mem && mem.facts) || [];
    const history = (mem && mem.history) || [];
    const turns = Math.floor(history.length / 2);
    let out = '🧠 *ذاكرة الذكاء الاصطناعي في هذه المحادثة*\n';
    out += `\n💬 محادثات محفوظة: ${turns} تبادلاً (آخر ${history.length} رسالة)`;
    if (!facts.length) {
        out += '\n\n📌 حقائق محفوظة: لا يوجد\n\nاحفظ حقيقة بـ: .تذكر <نص>\nمثال: .تذكر اسمي أسامة';
    } else {
        out += '\n\n📌 *حقائق محفوظة:*\n' + facts.map((f, i) => `${i + 1}. ${f.text}`).join('\n');
        out += '\n\nللحذف: .انسى <رقم> أو .انسى الكل';
    }
    return out;
}

module.exports = {
    MAX_HISTORY_ENTRIES, MAX_FACTS,
    memoryFile, loadMemory, saveMemory, addTurn, addFact, removeFact, clearMemory,
    buildContents, buildSystemText, summarizeMemory,
};
