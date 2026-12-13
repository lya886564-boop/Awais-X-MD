'use strict';
/**
 * تحقق لونا من ادعاء عام (2026-12-12): بحث نت حقيقي بماكينة البوت
 * الموجودة (DuckDuckGo Lite، وجوجل لو مفاتيحه مضبوطة أصلاً)، وحكم
 * محافظ من نص المصادر بس. رأي/مزاح/بيانات شخصية ما بتتفتش، وما في
 * اتهام بالكذب بلا تناقض مصدر واضح أو دليل نفس القروب.
 */
const EVIDENCE_ASK = 'أرسل لي صورة ودليلك على ذلك.';
const norm = t => String(t || '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[ً-ٰٟـ]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const STOP = new Set(['هل','ان','في','من','الي','على','عن','ما','لا','هو','هي','كان','يكون','ده','دا','دي','هذا','هذه','كل','اي','عند','بعد','قبل','مع','او','و','ثم','لقد','قد','بين','غير','نفس','اكثر','اكبر']);
const keywords = t => [...new Set(norm(t).split(' ').filter(w => w.length >= 3 && !STOP.has(w)))];

function claimKind(claim) {
    const t = norm(claim);
    if (!t || t.length < 6) return 'short';
    if (/\d{7,}/.test(String(claim).replace(/[\s-]/g, ''))
        || /(رقمي|رقم هاتف|عنواني|بيتي|حسابي|راتبي|عمري|كلمه سر|باسوورد|امي|ابوي|اخوي|اختي|انا عندي|عندي في البيت|ساكن|مدرستي|شغلي)/.test(t)) return 'private';
    if (/(رايي|في رايي|احب|بحب|اكره|احلي|اجمل|افضل|احسن|اسوا|ذوق|اظن|يمكن|احتمال|مزحه|هزار|نکته|نكته|بضحك|شكلو|يبدو)/.test(t)) return 'opinion';
    if (/^(انا|احنا|نحن|قلت|حاجي|حأجي|بجي|جاي|ماشي)/.test(t) || /(الامتحان بكره|بكره عندي|عندي امتحان)/.test(t)) return 'private';
    if (/(لونا|ميتا|meta)/.test(t) && /(بطيئ|بتجلط|تجلط|ممله|ابكي|ابدلك|استبدلك|كرامه|اسطوره|سخريتك|بتتاخر|مزاج|كبرياء|مشاعر|غبيه|ذكيه)/.test(t)) return 'opinion';
    return 'factual';
}

// «لونا اتأكدي من X» / «ابحثي في النت عن X» / «هل صحيح أن X» / «ده كذب ولا صح X»
function parseFactCheckRequest(rest) {
    const raw = String(rest || '').trim();
    if (!raw) return null;
    const pats = [
        /^(?:اتاكدي|تأكدي|اتأكدي|تحققي|افحصي|راجعي)(?:\s+لي)?(?:\s+من|\s+عن)?\s*[:،]?\s+(.+)$/s,
        /^(?:ابحثي|فتشي|دوري|شوفي)(?:\s+لي)?(?:\s+في\s+(?:النت|الانترنت|الإنترنت|الويب))?(?:\s+عن|\s+من)?\s*[:،]?\s+(.+)$/s,
        /^(?:هل\s+)?(?:صحيح|صح)\s+(?:ان|أن|انو|إنه|انه)\s+(.+)$/s,
        /^(?:ده|دا|هذا|الكلام\s+ده)\s+(?:كذب\s+ولا\s+صح|صح\s+ولا\s+كذب|كذب|صحيح)\s*[:،؟?]?\s+(.+)$/s,
        /^(?:كذب\s+ولا\s+صح|صح\s+ولا\s+كذب)\s*[:،؟?]?\s+(.+)$/s,
        /^(?:اثبتي|أثبتي|جيبي\s+دليل\s+من\s+النت\s+على|دليل\s+النت\s+على)\s+(.+)$/s,
    ];
    for (const re of pats) {
        const m = raw.match(re);
        if (m) {
            const claim = m[1].replace(/[؟?]+$/, '').trim();
            if (claim.length >= 2) return { claim };
        }
    }
    return null;
}

const NEG = ['غير صحيح', 'ليس صحيحا', 'ليست صحيحه', 'لا يوجد دليل', 'خرافه', 'ادعاء كاذب', 'معلومه خاطئه', 'خاطئ', 'مفبرك', 'false', 'not true', 'myth', 'debunked', 'no evidence'];
function judgeSources(claim, results) {
    const keys = keywords(claim);
    const list = (results || []).filter(r => r && (r.title || r.snippet)).slice(0, 5);
    if (!keys.length || !list.length) return { verdict: 'inconclusive', sources: list.slice(0, 2) };
    const scored = list.map(r => {
        const text = norm(`${r.title || ''} ${r.snippet || ''}`);
        const hit = keys.filter(k => text.includes(k)).length;
        return { r, score: hit / keys.length, neg: NEG.some(n => text.includes(norm(n))) };
    }).sort((a, b) => b.score - a.score);
    const best = scored[0];
    const contra = scored.find(x => x.neg && x.score >= 0.5);
    if (contra) return { verdict: 'contradicted', sources: [contra.r, ...scored.filter(x => x !== contra).map(x => x.r)].slice(0, 2) };
    if (best.score >= 0.7 && !best.neg) return { verdict: 'supported', sources: scored.slice(0, 2).map(x => x.r) };
    return { verdict: 'inconclusive', sources: scored.slice(0, 2).map(x => x.r) };
}

const clean = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
function factCheckText(claim, outcome) {
    // outcome: {verdict, sources} أو {error:true}
    if (!outcome || outcome.error) return `بحثت، والبحث غير متاح الآن. لن أخترع حكماً.\n${EVIDENCE_ASK}`;
    const src = (outcome.sources || []).filter(r => r.url || r.title).slice(0, 2)
        .map(r => `${clean(r.title, 90) || 'مصدر'}${r.url ? `\n${r.url}` : ''}${r.snippet ? `\n${clean(r.snippet, 180)}` : ''}`).join('\n');
    if (outcome.verdict === 'supported') return `بحثت في النت. المصادر تؤيد الكلام.\n${src}`;
    if (outcome.verdict === 'contradicted') return `بحثت في النت. المصادر تناقض الكلام، فلا أقبل الادعاء.\n${src}\n${EVIDENCE_ASK}`;
    return `بحثت في النت، والنتيجة غير حاسمة. لن أتهم أحداً بلا دليل واضح.${src ? `\n${src}` : ''}\n${EVIDENCE_ASK}`;
}

// نافذة دليل محدودة: 30 دقيقة، 10 أشخاص بالكثير في المحادثة.
const EVIDENCE_WINDOW_MS = 30 * 60000;
function notePendingEvidence(state, sender, claim, now) {
    const at = now == null ? Date.now() : now;
    state.pendingEvidence = (state.pendingEvidence && typeof state.pendingEvidence === 'object') ? state.pendingEvidence : {};
    for (const [k, v] of Object.entries(state.pendingEvidence)) if (!v || at - v.at > EVIDENCE_WINDOW_MS) delete state.pendingEvidence[k];
    state.pendingEvidence[String(sender)] = { at, claim: clean(claim, 200) };
    const keys = Object.keys(state.pendingEvidence);
    if (keys.length > 10) keys.sort((a, b) => state.pendingEvidence[a].at - state.pendingEvidence[b].at)
        .slice(0, keys.length - 10).forEach(k => delete state.pendingEvidence[k]);
    return state.pendingEvidence[String(sender)];
}
function takePendingEvidence(state, sender, now) {
    const at = now == null ? Date.now() : now;
    const all = state && state.pendingEvidence;
    if (!all) return null;
    const v = all[String(sender)];
    if (!v) return null;
    delete all[String(sender)];
    return at - v.at <= EVIDENCE_WINDOW_MS ? v : null;
}

// ── بحث أي شيء (2026-12-12) ──
function parseSearchRequest(rest) {
    const raw = String(rest || '').trim();
    const m = raw.match(/^(?:ابحثي|فتشي|دوري|شوفي)(?:\s+لي)?(?:\s+في\s+(?:النت|الانترنت|الإنترنت|الويب))?(?:\s+عن|\s+على|\s+من)?\s*[:،]?\s+(.+)$/s)
        || raw.match(/^(?:بحث|ابحثي لي عن)\s+(.+)$/s);
    if (!m) return null;
    const query = m[1].replace(/[؟?]+$/, '').trim();
    return query.length >= 2 ? { query } : null;
}
function searchKind(query) {
    const t = norm(query);
    // محاولة جعلها تبحث عن إهانتها هي: مزحة تخويف، لا بحث
    if (/(تهينك|يهينك|اهنتها|اهينك|اهانتك|اهانه لونا|اهانه للونا|اشتمك|شتمك|شتائم.*(لونا|لك)|سبك|فضيحه.*(لونا|لك)|قصه.*(اهن|هينك|اشتم|تفضح|تذل)|شي.*(يهينك|يذلّك|يذلك|يفضحك)|كيف (اهين|اشتم|اذل)|اهنتي|تذليلك|احراجك|قصفك)/.test(t)) return 'hostile';
    if (/(رقم هاتف|رقم تلفون|عنوان بيت|عنوان منزل|كلمه سر|باسوورد|حساب.*كلمه|بيانات شخصيه|موقع.*الحالي|صور.*الخاصه)/.test(t) || /\d{7,}/.test(String(query).replace(/[\s-]/g,''))) return 'private';
    if (/(صنع قنبله|صناعه قنبله|متفجرات|اختراق حساب|سرقه حساب|تزوير|تصنيع مخدرات|صنع مخدرات|سلاح.*صنع|تهكير حساب)/.test(t)) return 'unsafe';
    return 'ok';
}
function searchText(query, results) {
    const list = (results || []).filter(r => r && (r.title || r.snippet)).slice(0, 3);
    if (!list.length) return `بحثت عن «${clean(query,80)}» ولم أجد نتائج. لن أخترع جواباً.`;
    return `🔍 بحثت عن «${clean(query,80)}»:\n` + list.map((r,i)=>
        `${i+1}. ${clean(r.title,90)||'مصدر'}${r.snippet?`\n${clean(r.snippet,200)}`:''}${r.url?`\n${r.url}`:''}`).join('\n');
}
module.exports = { EVIDENCE_ASK, EVIDENCE_WINDOW_MS, claimKind, parseFactCheckRequest, judgeSources, factCheckText, notePendingEvidence, takePendingEvidence, keywords, parseSearchRequest, searchKind, searchText };
