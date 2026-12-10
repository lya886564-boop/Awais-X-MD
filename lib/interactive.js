// lib/interactive.js — رسائل تفاعلية (زر "الأقسام" اللي بيفتح قائمة الأقسام).
//
// المشكلة: Baileys 7.1.0 ما بيدعم إرسال القوائم/الأزرار من sendMessage —
// الـ sections/buttonText بتتجاهل وبتتبعت نص عادي (عشان كده زر "الأقسام" ما ظهر).
// الحل (منسوخ من طريقة baileys_helper / itsukichan): بنبني الرسالة التفاعلية
// يدوياً (interactiveMessage + nativeFlowMessage مع زر single_select) وبنبعتها
// بـ relayMessage مع الـ binary nodes اللي واتساب بيطلبها (biz / interactive /
// native_flow، و bot للمحادثات الخاصة) — نفس البنية اللي بيبعتها عميل واتساب الرسمي.
'use strict';

const {
    generateWAMessageFromContent,
    normalizeMessageContent,
    isJidGroup,
    generateMessageIDV2,
} = require('@whiskeysockets/baileys');

// الـ binary nodes المطلوبة للرسائل التفاعلية
function getInteractiveNodes(message, jid) {
    const nativeFlow = message.interactiveMessage?.nativeFlowMessage;
    let node;
    if (nativeFlow) {
        node = {
            tag: 'biz', attrs: {},
            content: [{
                tag: 'interactive', attrs: { type: 'native_flow', v: '1' },
                content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }],
            }],
        };
    } else {
        node = { tag: 'biz', attrs: {} };
    }
    const nodes = [node];
    if (!isJidGroup(jid)) nodes.push({ tag: 'bot', attrs: { biz_bot: '1' } });
    return nodes;
}

// إرسال قائمة أقسام تفاعلية: زر واحد بيفتح قائمة فيها كل قسم.
// sections: [{ title, rows: [{ id, title, description }] }]
async function sendSectionsList(sock, jid, { body, footer, buttonText, sections }) {
    const content = {
        interactiveMessage: {
            nativeFlowMessage: {
                buttons: [{
                    name: 'single_select',
                    buttonParamsJson: JSON.stringify({ title: buttonText, sections }),
                }],
            },
            body: { text: body },
            ...(footer ? { footer: { text: footer } } : {}),
        },
    };
    const userJid = sock.authState?.creds?.me?.id || sock.user?.id;
    const fullMsg = generateWAMessageFromContent(jid, content, {
        logger: sock.logger,
        userJid,
        messageId: generateMessageIDV2(userJid),
        timestamp: new Date(),
    });
    const normalized = normalizeMessageContent(fullMsg.message);
    await sock.relayMessage(jid, fullMsg.message, {
        messageId: fullMsg.key.id,
        additionalNodes: getInteractiveNodes(normalized, jid),
    });
    return fullMsg;
}

// استخراج الـ rowId لما المستخدم يضغط على خيار في القائمة التفاعلية.
// واتساب بيبعت interactiveResponseMessage → nativeFlowResponseMessage.paramsJson
// (عادةً {"id": "<rowId>"}). لو فشل التحليل بنرجع عنوان الخيار من الـ body.
function getInteractiveTapId(msg) {
    try {
        const p = msg.message?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
        if (p) {
            const o = JSON.parse(p);
            if (typeof o === 'object' && o) {
                const id = o.id || o.selectedId || o.rowId;
                if (id) return String(id);
                for (const v of Object.values(o)) if (typeof v === 'string' && v.startsWith('.')) return v;
            }
        }
    } catch {}
    return msg.message?.interactiveResponseMessage?.body?.text || null;
}

module.exports = { sendSectionsList, getInteractiveTapId };
