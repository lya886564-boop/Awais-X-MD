'use strict';
/* هوية المالك من روابط واتساب الحقيقية بس (2026-12-13): رقم الهاتف
   في sender/participant/participantAlt/remoteJidAlt، أو مشارك مجموعة
   بياناته الطازجة تربط LID بالرقم. LID وحده غير مرتبط لا يُخمن أبداً.
   الغلطة القديمة: خاص LID رقمه في remoteJidAlt ولم يكن يُفحص، فأوامر
   .لونا كوني الأصلية من 249120591509 كانت تُرفض. */
const normJid = (jid) => {
    const s = String(jid || '').trim();
    if (!s) return '';
    const [user, server] = s.split('@');
    return server ? `${user.split(':')[0]}@${server}` : s.split(':')[0];
};
function isOwnerJid(jid, ownerNumber) {
    const owner = String(ownerNumber || '').replace(/\D/g, '');
    if (!owner) return false;
    const n = normJid(jid);
    if (!n.endsWith('@s.whatsapp.net')) return false;
    const d = n.split('@')[0];
    return d === owner || d === '0' + owner.slice(3);
}
function messageOwner(msg, sender, ownerNumber) {
    const k = (msg && msg.key) || {};
    if (k.fromMe) return true;
    return [sender, k.participant, k.participantAlt, k.remoteJidAlt,
        // في الخاص فقط remoteJid هو الطرف نفسه؛ في المجموعة هو المجموعة
        String(k.remoteJid || '').endsWith('@g.us') ? null : k.remoteJid]
        .some(j => isOwnerJid(j, ownerNumber));
}
module.exports = { normJid, isOwnerJid, messageOwner };
