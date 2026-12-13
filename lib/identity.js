'use strict';
// هوية واتساب العامة: رقم وLID وجهاز و@c.us وكل أشكال مشارك Baileys.
const normId = (jid) => {
    const s = String(jid || '').trim();
    if (!s) return '';
    const [user, server] = s.split('@');
    return server ? `${user.split(':')[0]}@${server}` : s.split(':')[0];
};
const normJid = j => {
    const raw = String(j || '').trim(); if (!raw) return '';
    const [u, srv] = raw.split('@');
    if (!srv) return /^\d{7,}$/.test(u.split(':')[0]) ? `${u.split(':')[0]}@s.whatsapp.net` : u.split(':')[0];
    return `${u.split(':')[0]}@${srv === 'c.us' ? 's.whatsapp.net' : srv}`;
};
const idsOf = p => [...new Set((!p ? [] : typeof p === 'string' ? [p]
    : [p.id, p.lid, p.phoneNumber, p.jid, p.participant, p.participantAlt, p.remoteJidAlt]).filter(Boolean).map(normJid).filter(Boolean))];
const sameIdentity = (a, b) => { const B = idsOf(b); return idsOf(a).some(x => B.includes(x)); };
const botIsAdmin = (meta, user) => !!user && (meta?.participants || []).some(p => p && p.admin && sameIdentity(p, user));
module.exports = { normId, normJid, idsOf, sameIdentity, botIsAdmin };
