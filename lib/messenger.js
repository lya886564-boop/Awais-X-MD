'use strict';

/**
 * 💬 Messenger integration for Itachi (Meta Graph API + webhook).
 *
 * The bot answers on Messenger with the SAME text commands as on WhatsApp:
 * incoming Messenger messages are routed through handleCommands with a small
 * Baileys-like shim (lib/messenger.js#createMessengerSock). Media sends
 * (audio/video/image/sticker/file) degrade to a short text in v1.
 *
 * Env vars (Hostless → Environment Variables; the user adds them himself,
 * same pattern as GEMINI_API_KEY — never commit them):
 *   MESSENGER_PAGE_ACCESS_TOKEN — Page token from the Meta app (sends as the Page)
 *   MESSENGER_VERIFY_TOKEN      — any secret string; the same value goes in the
 *                                 Meta webhook setup (Callback URL verify token)
 *   MESSENGER_OWNER_PSID       — (optional) the owner's Messenger PSID; messages
 *                                 from this PSID count as owner (fromMe), so owner
 *                                 commands (.ai تفعيل, .تنظيف_الرام, ...) work.
 *   MESSENGER_WEBHOOK_URL      — (optional) overrides the webhook URL shown by .ماسنجر
 *
 * Webhook (wired in index.js health server):
 *   GET  /webhook/messenger?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...
 *   POST /webhook/messenger   (Meta sends message events here)
 *
 * Only built-ins are required at load time (https), so index.js can load this
 * before npm dependencies are installed.
 */

const https = require('https');

const GRAPH_HOST = 'graph.facebook.com';
const MAX_TEXT = 1900;

function postGraph(path, body) {
    return new Promise((resolve, reject) => {
        const data = JSON.stringify(body);
        const req = https.request({
            hostname: GRAPH_HOST, path, method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
        }, (res) => {
            let raw = '';
            res.on('data', c => raw += c);
            res.on('end', () => {
                let j = null; try { j = JSON.parse(raw); } catch (e) {}
                if (res.statusCode >= 200 && res.statusCode < 300) return resolve(j || {});
                reject(new Error('Graph ' + res.statusCode + ': ' + ((j && j.error && j.error.message) || raw.slice(0, 120))));
            });
        });
        req.on('error', reject);
        req.setTimeout(15000, () => req.destroy(new Error('Graph timeout')));
        req.end(data);
    });
}

// Messenger caps one text message at 2000 chars — split long bot replies.
async function sendMessengerText(pageToken, recipientId, text) {
    const chunks = [];
    let t = String(text || '');
    while (t.length > MAX_TEXT) {
        let cut = t.lastIndexOf('\n', MAX_TEXT);
        if (cut < 200) cut = MAX_TEXT;
        chunks.push(t.slice(0, cut));
        t = t.slice(cut).replace(/^\n/, '');
    }
    if (t) chunks.push(t);
    for (const c of chunks) {
        await postGraph('/v18.0/me/messages?access_token=' + encodeURIComponent(pageToken),
            { recipient: { id: recipientId }, message: { text: c } });
    }
}

// Webhook verification: Meta GETs ?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...
// Returns the challenge string when the token matches, else null.
function verifyWebhook(query, verifyToken) {
    if (query && query['hub.mode'] === 'subscribe' && query['hub.verify_token']
        && verifyToken && query['hub.verify_token'] === verifyToken) {
        return query['hub.challenge'] || '';
    }
    return null;
}

// Incoming webhook body -> [{ senderId, text }] (skips echoes + delivery/read receipts).
function extractMessages(body) {
    const out = [];
    const entries = (body && body.entry) || [];
    for (const e of entries) {
        for (const m of (e.messaging || [])) {
            if (!m.message || m.message.is_echo || m.message.text == null) continue;
            const sid = m.sender && m.sender.id;
            if (!sid) continue;
            out.push({ senderId: String(sid), text: String(m.message.text || '') });
        }
    }
    return out;
}

// Minimal Baileys-like sock so the bot's text commands run unchanged on Messenger.
function createMessengerSock(pageToken, senderId) {
    const send = async (text) => {
        try { await sendMessengerText(pageToken, senderId, text); }
        catch (e) { console.log('[MSGR] send fail:', String(e.message || e).slice(0, 120)); }
    };
    return {
        user: { id: 'messenger-bot' },
        sendMessage: async (jid, content) => {
            if (!content) return {};
            if (content.react) return {}; // silent: no reactions on Messenger v1
            if (content.text) { await send(content.text); return { key: { id: 'ms_' + Date.now() } }; }
            if (content.caption) { await send(content.caption); return { key: { id: 'ms_' + Date.now() } }; }
            await send('⚠️ الميزة دي (صوت/فيديو/صورة/ملف) ما مدعومة على ماسنجر حالياً — جرّبها على واتساب.');
            return { key: { id: 'ms_' + Date.now() } };
        },
        sendPresenceUpdate: async () => {},
        readMessages: async () => {}
    };
}

// One incoming Messenger message -> the bot's normal command handling.
// sessionChatId 'messenger' keeps Messenger settings (incl. .ai تفعيل) separate
// from the WhatsApp sessions; DMs are always "active" (groupActive is true for
// non-groups), so no .تفعيل step is needed on Messenger.
async function handleMessengerMessage(pageToken, senderId, text) {
    if (!pageToken) { console.log('[MSGR] no PAGE token set, ignoring message from', senderId); return; }
    if (!text || !String(text).trim()) return;
    let handleCommands;
    try { handleCommands = require('../awaiscode.js').handleCommands; }
    catch (e) { console.log('[MSGR] cannot load commands:', String(e.message || e).slice(0, 120)); return; }
    const isOwner = !!process.env.MESSENGER_OWNER_PSID && String(senderId) === String(process.env.MESSENGER_OWNER_PSID);
    const sock = createMessengerSock(pageToken, senderId);
    const msg = {
        key: {
            remoteJid: 'messenger:' + senderId,
            fromMe: isOwner,
            participant: senderId,
            id: 'ms_' + Date.now() + '_' + Math.floor(Math.random() * 1000)
        },
        message: { conversation: String(text) }
    };
    try { await handleCommands(sock, msg, 'messenger'); }
    catch (e) {
        console.log('[MSGR] command error:', String(e.message || e).slice(0, 120));
        try { await sendMessengerText(pageToken, senderId, '❌ حصل خطأ، حاول تاني.'); } catch (err) {}
    }
}

module.exports = { sendMessengerText, verifyWebhook, extractMessages, createMessengerSock, handleMessengerMessage };
