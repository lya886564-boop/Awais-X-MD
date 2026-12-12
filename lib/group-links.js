'use strict';
// روابط المجموعات الخاش فيها البوت — للمالك بس، وفي الخاص بس.
// روابط الدعوة حساسة: ما بتتنشر في مجموعة، وما بنخترع رابط أبداً؛
// الرابط بيظهر بس لو واتساب رجّع كود دعوة حقيقي، وما بنلغي/نجدد أكواد.

const PAGE_SIZE = 10;

function toLatinDigits(t) {
    return String(t || '')
        .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660))
        .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6F0));
}

function parsePage(arg) {
    const m = toLatinDigits(arg).match(/\d+/);
    const p = m ? parseInt(m[0], 10) : 1;
    return Number.isFinite(p) && p > 0 ? p : 1;
}

// عبارة بدون بادئة للمالك بس، مطابقة كاملة عشان ما تتعارض مع محادثة
// لونا ولا الألعاب: «لونا جيبي روابط المجموعات» (+ رقم صفحة اختياري).
function parseGroupLinksPhrase(text) {
    const t = toLatinDigits(text).trim().replace(/\s+/g, ' ');
    const m = t.match(/^(?:يا\s+)?لونا\s+(?:جيبي|جيب|هاتي|هات|وريني|أريني|اريني)?\s*روابط\s+(?:المجموعات|القروبات|القروب|المجموعة)(?:\s+(\d+))?\s*[.!؟?]*$/);
    return m ? { page: parsePage(m[1] || '1') } : null;
}

// مطابقة هوية البوت مع مشارك برقم أو LID (من غير رقم الجهاز :5)
function normJid(j) {
    return String(j || '').toLowerCase().replace(/:\d+(?=@)/, '');
}
function collectIds(u) {
    if (!u) return [];
    const raw = typeof u === 'string' ? [u]
        : [u.id, u.lid, u.participant, u.participantAlt, u.phoneNumber, u.jid];
    return [...new Set(raw.filter(Boolean).map(normJid))];
}
function isBotAdmin(meta, botUser) {
    const bot = collectIds(botUser);
    if (!bot.length || !Array.isArray(meta?.participants)) return false;
    return meta.participants.some(p => p.admin && collectIds(p).some(id => bot.includes(id)));
}

async function groupLinksReply(sock, { isOwner, isGroup, isPrivate, page = 1 } = {}) {
    if (!isOwner) return '🔒 الأمر ده للمالك بس.';
    if (isGroup || !isPrivate) return '🔒 روابط المجموعات ما بنشرها في مجموعة. اطلبها مني في الخاص: .روابط_المجموعات';

    let all;
    try {
        all = await sock.groupFetchAllParticipating();
    } catch {
        return '❌ ما قدرت أجيب المجموعات هسي، جرّب تاني بعد شوية.';
    }
    const groups = Object.values(all || {})
        .filter(g => g && String(g.id || '').endsWith('@g.us'))
        .sort((a, b) => String(a.subject || '').localeCompare(String(b.subject || ''), 'ar')
            || String(a.id).localeCompare(String(b.id)));
    if (!groups.length) return '👥 البوت ما خاش في أي مجموعة هسي.';

    const pages = Math.ceil(groups.length / PAGE_SIZE);
    const p = Math.min(parsePage(page), pages);
    const shown = groups.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE);

    const lines = [`🔗 *روابط المجموعات* (${groups.length} مجموعة — صفحة ${p}/${pages})`];
    for (let i = 0; i < shown.length; i++) {
        const g = shown[i];
        const name = String(g.subject || 'بدون اسم').replace(/[\r\n*]+/g, ' ').trim() || 'بدون اسم';
        const count = Array.isArray(g.participants) ? g.participants.length : (g.size || '؟');
        let link = '';
        try {
            const code = await sock.groupInviteCode(g.id);
            if (typeof code === 'string' && /^[A-Za-z0-9_-]{6,}$/.test(code.trim())) {
                link = `https://chat.whatsapp.com/${code.trim()}`;
            }
        } catch { /* واتساب رفض/فشل: نكتب غير متاح، ما نخترع رابط */ }
        const note = link || (isBotAdmin(g, sock.user)
            ? 'الرابط غير متاح هسي'
            : 'الرابط غير متاح (البوت ليس مشرفاً)');
        lines.push(`${(p - 1) * PAGE_SIZE + i + 1}. *${name}* (${count} عضو)\n${note}`);
    }
    if (pages > 1) lines.push(`الصفحة الجاية: .روابط_المجموعات ${p < pages ? p + 1 : pages}`);
    return lines.join('\n\n');
}

module.exports = { PAGE_SIZE, parsePage, parseGroupLinksPhrase, isBotAdmin, groupLinksReply };
