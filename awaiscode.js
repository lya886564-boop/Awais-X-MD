/**
 * 𝐀𝐰𝐚𝐢𝐬 𝐌𝐃 BOT - All Commands
 * Har command apne session ke saath kaam karta hai
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const axios = require('axios');
const {
    CONFIG, loadConfig, saveConfig, getBotImg, getMenuSong,
    JOKES, QUOTES, REACT_EMOJIS, QURAN_SURAHS, AX, hasGali, isEmojiOnly
} = require('./awaisconfig');

// Optional yt
let yts = null;
try { yts = require('yt-search'); } catch {}
let ytdl = null;
try { ytdl = require('@distube/ytdl-core'); } catch {}
let playdl = null;
try { playdl = require('play-dl'); } catch {}
let Jimp = null;
try { Jimp = require('jimp').Jimp; } catch {}

const yt = require('./lib/youtube');
const ramadan = require('./lib/ramadan');
const aiMemory = require('./lib/ai-memory');
const human = require('./lib/human-behavior');
const shop = require('./lib/shop');
const economy = require('./lib/economy-identity');
const activity = require('./lib/activity');
const itachiCall = require('./lib/itachi-call');
const groupLinks = require('./lib/group-links');
const lunaStore = require('./lib/luna-store');
const lunaActions = require('./lib/luna-actions');
const lunaGames = require('./lib/luna-games');
const lunaFact = require('./lib/luna-factcheck');
const lunaSpelling = require('./lib/luna-spelling');
const lunaPlus = require('./lib/luna-plus');
const tempAdmin = require('./lib/temp-admin');
const ownerIdentity = require('./lib/owner-identity');
const atlasExtra = require('./lib/atlas-extra');
const atlasDl = require('./lib/atlas-download');
const lunaPresenceReserved = new Map(); // حجز حضور داخل العملية: سباق حفظ الملف ما بيمسحو
const design = require('./lib/design');
const { createFootballDetail } = require('./lib/football-detail');
const { createMax } = require('./lib/max');
const maxMedia = require('./lib/max-media');
const telegramDl = require('./lib/telegram-download');
const gameArabize = require('./lib/game-arabize');
const LUNA_MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
// الفصل الليلي لواتساب بس (21:00–04:00 CAT، الاتصال نفسه في awaismain.js)؛
// ماسنجر محادثاته بادئة messenger: وما بتتأثر.
const isWhatsAppNight = (jid) => !String(jid || '').startsWith('messenger:') && human.isNightKhartoum();
const { sendSectionsList, getInteractiveTapId } = require('./lib/interactive');
const { toAudio, toSticker, parseClipRange } = require('./lib/converter');
const { buildSoundSticker, audioBufferToOpus, sendSoundSticker, injectWhatsAppExif, buildWhatsAppStickerMeta } = require('./lib/sound-sticker');

// صوت محفوظ مؤقتاً لستيكر صوتي: chatJid -> { ogg, seconds, timer } (ينتهي بعد 5 دقائق)
const pendingStickerVoice = new Map();

// ── تفاعل بالستيكر (.س / .س1 / .مسح) ──
// الملصق المستخدم + سجل الملصقات المرفقة محفوظان لكل جلسة في sessions/<id>/sticker-react.json.
// الملصق الافتراضي هو نفس ملصق الإضافة الأصلية (بدون أي حقوق أو اسم مطوّر).
const DEFAULT_REACT_STICKER = {
    url: "https://mmg.whatsapp.net/o1/v/t24/f2/m239/AQMZAIJaoK7mY5ThptxpHwSVoKEzz-A6HATXianf4uBhCNji_avtoDjwwdqypdsL27QIJ9pwrZC4T7TXprgHL8sYxbbD2l5_sxEJa8bLZw?ccb=9-4&oh=01_Q5Aa6AEUkm97Kne-vC3Pqg9DShfnIHa7HPfug8_ruym38-7QqA&oe=6B240182&_nc_sid=e6ed6c&mms3=true",
    fileSha256: "dAy0SYFJX6KALNu31o39ln2gDn+TjuYTRurAOsLgZgs=",
    fileEncSha256: "jx6LJf0Aa7PYWgeMPEXRQd5gwk/vxbYPxIgm5MTwfKc=",
    mediaKey: "HUVsSYaTHswy3oUSb4whMt494T+EyF7iA2zW0TLqlkI=",
    mimetype: "image/webp",
    height: 512,
    width: 512,
    directPath: "/o1/v/t24/f2/m239/AQMZAIJaoK7mY5ThptxpHwSVoKEzz-A6HATXianf4uBhCNji_avtoDjwwdqypdsL27QIJ9pwrZC4T7TXprgHL8sYxbbD2l5_sxEJa8bLZw?ccb=9-4&oh=01_Q5Aa6AEUkm97Kne-vC3Pqg9DShfnIHa7HPfug8_ruym38-7QqA&oe=6B240182&_nc_sid=e6ed6c",
    fileLength: 11186,
    mediaKeyTimestamp: 1794941272,
    isAnimated: false,
    stickerSentTs: 0,
    isAvatar: false,
    isAiSticker: false,
    isLottie: false,
    contextInfo: { mentionedJid: [] }
};

function stickerReactFile(chatId) {
    return path.join(CONFIG.SESSIONS_DIR, String(chatId), 'sticker-react.json');
}

function loadStickerReact(chatId) {
    try {
        const d = JSON.parse(fs.readFileSync(stickerReactFile(chatId), 'utf-8'));
        if (d && d.sticker) return { sticker: d.sticker, history: Array.isArray(d.history) ? d.history : [] };
    } catch {}
    return { sticker: DEFAULT_REACT_STICKER, history: [] };
}

function saveStickerReact(chatId, data) {
    try {
        fs.mkdirSync(path.dirname(stickerReactFile(chatId)), { recursive: true });
        fs.writeFileSync(stickerReactFile(chatId), JSON.stringify(data));
    } catch {}
}

// Per session settings store.
// Every WhatsApp number has its OWN settings file: sessions/<id>/settings.json (so one user can never change
// another user's bot, and settings survive a restart). config.json only holds the shared DEFAULTS.
const sessionSettings = {}; // chatId -> settings object

function settingsFile(chatId) {
    return path.join(CONFIG.SESSIONS_DIR, String(chatId), 'settings.json');
}

function getSessionSettings(chatId) {
    if (!sessionSettings[chatId]) {
        const cfg = loadConfig();
        const kick = CONFIG.DEFAULT_ANTI_KICK === true;
        const base = {
            autoreacts: cfg.autoreacts !== false,
            autotyping: cfg.autotyping !== false,
            autorecording: cfg.autorecording === true,
            statusSeen: true,
            statusReact: true,
            antidelete: cfg.antidelete !== false,
            antiedit: cfg.antiedit !== false,
            antigali: kick,
            antilink: kick,
            antiemoji: kick,
            welcome: cfg.welcome !== false,
            goodbye: cfg.goodbye !== false,
            welcomeMsg: cfg.welcomeMsg || '',
            goodbyeMsg: cfg.goodbyeMsg || '',
            botImg: '',
            activeGroups: [],
            aiChats: [],
            ramadanMode: false,
            ramadanCity: 'بورتسودان',
            ramadanCountry: 'السودان',
            ramadanReminders: true,
            gamePoints: {}
        };
        let own = {};
        try { own = JSON.parse(fs.readFileSync(settingsFile(chatId), 'utf8')) || {}; } catch { /* first start: defaults */ }
        sessionSettings[chatId] = Object.assign(base, own);
    }
    return sessionSettings[chatId];
}

function setSessionSetting(chatId, key, val) {
    const s = getSessionSettings(chatId);
    s[key] = val;
    const f = settingsFile(chatId);
    try {
        if (fs.existsSync(path.dirname(f))) {          // the session folder is gone after a logout: do not re-create it
            fs.writeFileSync(f + '.tmp', JSON.stringify(s, null, 2));
            fs.renameSync(f + '.tmp', f);
        }
    } catch (e) { console.log('[' + chatId + '] Could not save the setting "' + key + '": ' + e.message); }
}

// Forget everything about a session that was logged out / removed (settings + message cache)
function clearSessionSettings(chatId) {
    delete sessionSettings[chatId];
    sessionCaches.delete(String(chatId));
}

// ── Message cache for anti-delete / anti-edit: one small cache PER session ──
// (a shared cache let busy sessions push out the messages of all others, and mixed up private chats)
const CACHE_LIMIT = 1000;
const sessionCaches = new Map(); // chatId -> Map(`${jid}_${id}` -> msg)
const msgCache = new Map();      // kept only for old imports; not used any more

function cacheKey(jid, id) { return jid + '_' + id; }

function cacheMessage(chatId, msg) {
    if (!msg || !msg.key || !msg.key.id || !msg.message) return;
    if (msg.key.remoteJid === 'status@broadcast') return;
    if (msg.message.protocolMessage || msg.message.reactionMessage || msg.message.senderKeyDistributionMessage && Object.keys(msg.message).length === 1) return;
    const k = String(chatId);
    let m = sessionCaches.get(k);
    if (!m) { m = new Map(); sessionCaches.set(k, m); }
    m.set(cacheKey(msg.key.remoteJid, msg.key.id), msg);   // keep the original object (Buffers/Longs stay valid for media recovery)
    if (m.size > CACHE_LIMIT) m.delete(m.keys().next().value);
}

function getCachedMessage(chatId, jid, id) {
    const m = sessionCaches.get(String(chatId));
    return m ? m.get(cacheKey(jid, id)) : undefined;
}

function updateCachedMessage(chatId, jid, id, message) {
    const old = getCachedMessage(chatId, jid, id);
    if (old) old.message = message;
}

// ── Helpers ───────────────────────────────────────
const safeFileName = (t, fb) => (String(t || '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().slice(0, 60)) || fb;

async function react(sock, msg, emoji) {
    try { await sock.sendMessage(msg.key.remoteJid, { react: { text: emoji, key: msg.key } }); } catch {}
}

// الإرسال النصي الموحّد: styleReply محافظ (lib/design.js) — عنوان عريض
// قصير متعدد الأسطر ≤1800 يؤطر فوق/تحت والجسم حرفياً، الحالة (❌/✅...)
// وكل ما عدا ذلك كما هو — وتوقيع واحد بالضبط (لو النص فيه POWERED_BY
// أو التوقيع أصلاً ما بنضيف تاني).
// opts.raw: بلا تأطير أبداً (سور/ديني حساس/base64/WHOIS/استخراج/كلمات طويلة).
// opts.mentions: منشن حقيقي. opts.footer: false بلا توقيع، أو توقيع مخصص.
async function sendText(sock, from, text, msg, opts = {}) {
    const o = opts || {};
    const styled = o.raw ? String(text) : design.styleReply(String(text));
    const footer = o.footer === false ? '' : (typeof o.footer === 'string' ? o.footer : CONFIG.BOT_FOOTER);
    const content = { text: design.withFooter(styled, footer, [CONFIG.POWERED_BY]) };
    if (Array.isArray(o.mentions) && o.mentions.length) content.mentions = o.mentions;
    return sock.sendMessage(from, content, msg ? { quoted: msg } : undefined);
}

async function sendWithTyping(sock, from, text, msg, chatId) {
    const settings = getSessionSettings(chatId);
    if (settings.autotyping) {
        await human.safePresence(sock, 'composing', from);
        await new Promise(r => setTimeout(r, 800));
    }
    return sendText(sock, from, text, msg);
}

// ── MENU ──────────────────────────────────────────
// Put your banner image link here (or use .setimage)
const DEFAULT_MENU_IMG = 'https://yt3.googleusercontent.com/rK8uHyVa2Dwk47MhwFalSuaKcqD-4yghWe3bI0dIYciSoBLbWPpqk6X9JAxR9MvHRNOBxl9uQQ=s900-c-k-c0x00ffffff-no-rj';

// ── MENU (premium boxed design) ───────────────────
const SMALLCAPS = {
    a:'ᴀ', b:'ʙ', c:'ᴄ', d:'ᴅ', e:'ᴇ', f:'ғ', g:'ɢ', h:'ʜ', i:'ɪ', j:'ᴊ', k:'ᴋ', l:'ʟ', m:'ᴍ',
    n:'ɴ', o:'ᴏ', p:'ᴘ', q:'ǫ', r:'ʀ', s:'s', t:'ᴛ', u:'ᴜ', v:'ᴠ', w:'ᴡ', x:'x', y:'ʏ', z:'ᴢ'
};
function smallCaps(t) {
    return String(t).toLowerCase().replace(/[a-z]/g, c => SMALLCAPS[c]);
}

// Menu sections: [title, [commands...]] — yahan se menu automatically banta hai
const MENU_SECTIONS = [
    ["عام", ["القائمة","مساعدة","معلومات","عن_البوت","القوانين","نكتة","اقتباس","الوقت","التاريخ","تغيير_الصورة","المالك","السكربت","الدعم"]],
    ["يوتيوب", ["تحميل_صوت","أغنية","كلمات","فيديو","تحميل_فيديو"]],
    ["التنزيلات", ["انستغرام","تيك_توك","فيسبوك","تويتر","ميديافاير","بنترست"]],
    ["أدوات_الدراسة", ["فتح_pdf","قفل_pdf","فتح_zip","قفل_zip","نص_إلى_ملف","ملف_إلى_نص","دمج_pdf","صورة_إلى_pdf","pdf_إلى_صورة","ضغط","حاسبة","ترجمة","قاموس","ويكيبيديا"]],
    ["أدوات_المطور", ["تصفح","جوجل","استخراج_موقع","لقطة_موقع","معلومات_نطاق","فحص_ip","فحص_رقم","فحص_الاتصال","مدة_التشغيل","تنظيف_الرام","إحصائيات","تذكير","ترميز","فك_الترميز","بصمة","معرف","كلمة_مرور","رمز_qr","رابط_مختصر","غيت_هب"]],
    ["إسلاميات", ["القرآن","سورة","آية","قائمة_السور","يس","الملك","الرحمن","الكهف","الواقعة","الإخلاص","الفاتحة","الناس","الفلق","صوت_القرآن","حديث","دعاء","تسبيح","مواقيت","رمضان","مسابقة_دينية","أذكار","قصص_الانبياء","قصة","السيرة"]],
    ["أدوات_ايتاشي", ["ردود_تلقائية","يكتب_تلقائياً","تسجيل_تلقائي","مشاهدة_الحالة","تفاعل_الحالة","الصورة_الشخصية","معرف_المحادثة","فتح_مرة","ملصق","ستيكر_فيديو","ستيكر_صوت","سرقة_ملصق"]],
    ["الحماية", ["منع_الحذف","منع_التعديل","منع_الشتائم","منع_الروابط","منع_الرموز"]],
    ["المجموعات", ["إشارة_للجميع","إخفاء_الإشارة","طرد","ترقية","تنزيل_مشرف","تحذير","إلغاء_تحذير","كتم","إلغاء_الكتم","قفل_المجموعة","فتح_المجموعة","معلومات_المجموعة","رابط_المجموعة","روابط_المجموعات","إلغاء_الرابط","اسم_المجموعة","وصف_المجموعة","المشرفون","ادمن_مؤقت","المؤقتين","ترحيب","وداع","استفتاء","إعلان"]],
    ["مهام", ["تصويت","متابعة"]],
    ["ترفيه", ["ميم","معلومة","نصيحة","إعجاب","مزحة","مدح","عملة","نرد","توافق","مقياس_الحب","صراحة","تحدي","خلط_رموز","صوت","اختر"]],
    ["ألعاب_أنمي", ["تخمين","تخمين 1","تخمين 2","تخمين 3","تخمين_انمي","مسابقة","اسئلة_انمي","انمي","شخصية","اقتباس_انمي"]],
    ["ألعاب", ["لغز","رقم","حجر","بنك","متجر","اشتري","حقيبتي","تلميح","افتح","اسرق","أداة سرقة نقاط","تسريع","يومي","اشتغل","اصطاد","تعدين","هدية","المتفاعلين","بروفايل","إنجازات","رسايلي","عشوائي","المتصدرين","مسخرة"]],
    ["فعاليات", ["فعاليات","فعاليات ايموجي","فعاليات سباق كتابة","فعاليات شفرة","فعاليات ذاكرة"]],
    ["رياضة", ["مباريات","مباراة","قون","اهداف","تشكيلة","تبديلات","كروت","احصائيات_المباراة","ترتيب_الدوري","جدول","شعار"]],
    ["صور", ["صورة_شاب","صورة_فتاة","صورة_ثنائية","صورة_أنمي","صورة_عشوائية","خلفية","قطة","كلب","شعار_نصي","بطاقة_اقتباس","نص_على_صورة","صورة","تفاعل","سيارات_لعبة","قص_ملصق","جيف","بحث_يوتيوب"]],
    ["الذكاء_الاصطناعي", ["جيمناي","ذكاء","اسأل","تخيل","تذكر","ذاكرة","طقس","طقس_3","الصلاة_التالية","أخبار","عملات_رقمية","تحويل_عملات","دولار","تعريب","تعريب_لعبة"]],
    ["ماكس", ["غياب","رجعت","ملاحظة","ملاحظاتي","مهمة","مهامي","تمت","دخل","صرف","ميزانيتي","بعثات","مكافأة_البعثات","تبني","حيواني","اطعم","rpg","اكس_او","حركة","مشنقة","حرف","وحدات","عمر","نسبة","عد_كلمات"]],
    ["وسائط_ماكس", ["ملصق_لصورة","لقطة_فيديو","استخراج_صوت","معلومات_وسائط","تأثير_صورة","تأثير_صوت","ملصق_نص","تلجرام","رد_محفوظ","الردود_المحفوظة","كتم_مجدول","المجدول"]],
    ["إدارة_ماكس", ["اضافة_عضو","صورة_المجموعة","مختفية","حظر_بوت","فك_حظر","المحظورين","تعطيل_امر","تفعيل_امر","موثوق","بادئة","حظر_جهة","خصوصية","صورة_البوت","تشخيص_البيئة"]]
];

function menuRuntime() {
    const up = process.uptime();
    const h = Math.floor(up / 3600), m = Math.floor((up % 3600) / 60), s = Math.floor(up % 60);
    return `${h} ساعة و${m} دقيقة و${s} ثانية`;
}

function getFullMenu() {
    let version = '2.0.0';
    try { version = require('./package.json').version || version; } catch {}
    const total = new Set(MENU_SECTIONS.flatMap(s => s[1])).size;

    const parts = [design.box('👑 بوت ايتاشي متعدد الأجهزة', [
        `🚀 *المالك:* ايتاشي (249120591509)`,
        `📂 *عدد الأوامر:* ${total}`,
        `⏱️ *مدة التشغيل:* ${menuRuntime()}`,
        `⚡ *بادئة الأوامر:* [ ${CONFIG.PREFIX} ]`,
        `🔐 *الوضع:* عام`,
        `📌 *الإصدار:* ${version}`,
    ].join('\n'))];
    for (const [title, cmds] of MENU_SECTIONS) {
        parts.push(design.box(`⚡ ${smallCaps(title)}`, cmds.map(c => `◈ \`${smallCaps(c)}\``).join('\n')));
    }
    const out = parts.join('\n\n');
    return out.trim();
}

// ── نظام الأقسام (زي باقي البوتات): .القائمة <اسم القسم> بتعرض قسم واحد بس ──
// مثلاً: .القائمة تحميل — .القائمة يوتيوب — .القائمة اسلاميات — .القائمة العاب
const SECTION_ALIASES = {
    'تحميل': 'التنزيلات', 'تنزيل': 'التنزيلات', 'تنزيلات': 'التنزيلات',
    'يوتيوب': 'يوتيوب', 'اغاني': 'يوتيوب', 'اغنيه': 'يوتيوب',
    'ذكاء': 'الذكاء_الاصطناعي', 'ذكاءاصطناعي': 'الذكاء_الاصطناعي',
    'اسلامي': 'إسلاميات', 'اسلاميات': 'إسلاميات', 'اسلامية': 'إسلاميات',
    'انمي': 'ألعاب_أنمي', 'العاب': 'ألعاب', 'العاب_انمي': 'ألعاب_أنمي',
    'ماكس': 'ماكس', 'وسائط': 'وسائط_ماكس', 'اداره': 'إدارة_ماكس', 'إداره': 'إدارة_ماكس',
    'رياضه': 'رياضة', 'رياضة': 'رياضة', 'مباريات': 'رياضة',
    'مجموعه': 'المجموعات', 'مجموعات': 'المجموعات', 'قروب': 'المجموعات',
    'حمايه': 'الحماية', 'حماية': 'الحماية',
    'صور': 'صور', 'صوره': 'صور',
    'ترفيه': 'ترفيه', 'مهام': 'مهام',
    'فعاليات': 'فعاليات', 'ايموجي': 'فعاليات', 'عام': 'عام', 'دراسه': 'أدوات_الدراسة', 'مطور': 'أدوات_المطور',
};
function getSectionMenu(query) {
    const q = String(query || '').trim();
    if (!q) return null;
    const norm = s => String(s || '').replace(/[_\s]+/g, '').toLowerCase();
    const nq = norm(q);
    const title = SECTION_ALIASES[nq] || null;
    const hit = MENU_SECTIONS.find(([t]) => (title && norm(t) === norm(title)) || norm(t) === nq || norm(t).includes(nq) || nq.includes(norm(t)));
    if (!hit) return null;
    const [t, cmds] = hit;
    return design.box(t, cmds.map(c => `◈ \`${smallCaps(c)}\``).join('\n'))
        + '\n\nاكتب .القائمة عشان تشوف كل الأقسام';
}

// نص الرسالة المقتبسة (لو المستخدم رد على رسالة) — لأي شكل (نص/صورة/تفاعلية)
function getContextInfo(m) {
    const x = m.message || {};
    return x.extendedTextMessage?.contextInfo || x.imageMessage?.contextInfo || x.videoMessage?.contextInfo
        || x.audioMessage?.contextInfo || x.documentMessage?.contextInfo || x.stickerMessage?.contextInfo || null;
}
function getQuotedText(m) {
    const qm = getContextInfo(m)?.quotedMessage;
    if (!qm) return '';
    return qm.conversation || qm.extendedTextMessage?.text || qm.interactiveMessage?.body?.text
        || qm.imageMessage?.caption || qm.listMessage?.description || '';
}

// ── تزيين الرسايل ──
// نظام التصميم الواحد (lib/design.js): إطار علوي/سفلي فقط والجسم حرفياً،
// عشان أي اختبار بيدور على كلمات معينة يفضل شغال.
const decoBox = design.box;

// ── YOUTUBE HELPERS (from original) ───────────────
let ytActive = 0;

async function ytResolve(sock, from, msg, query, mode, kind) {
    const q = (query || '').trim();
    const reply = text => sock.sendMessage(from, { text: text + CONFIG.BOT_FOOTER }, { quoted: msg });

    if (!q) {
        await reply(kind === 'audio'
            ? (mode === 'link' ? '❌ أرسل *رابط* يوتيوب!\n*مثال:* .ytmp3 https://youtu.be/xxx' : '❌ اكتب *اسم الأغنية*!\n*مثال:* .play Tum Hi Ho')
            : (mode === 'link' ? '❌ أرسل *رابط* يوتيوب!\n*مثال:* .ytmp4 https://youtu.be/xxx' : '❌ اكتب *اسم الفيديو*!\n*مثال:* .video Faded'));
        return null;
    }

    const direct = yt.normalizeUrl(q);
    if (direct) {
        const id = yt.extractVideoId(direct);
        return { url: direct, title: '', thumb: yt.thumbnailFor(id), duration: '', seconds: 0 };
    }
    if (mode === 'link') { await reply('❌ هذا ليس رابط يوتيوب صحيحاً!'); return null; }

    const found = await yt.search(q);
    if (!found) {
        await reply(`❌ ${kind === 'audio' ? 'لم يتم العثور على الأغنية' : 'لم يتم العثور على الفيديو'}!`);
        return null;
    }
    return { url: found.url, title: found.title, thumb: found.thumbnail, duration: found.duration, seconds: found.seconds };
}

const ytLog = m => console.log('[YT]', m);

// Audio buffer ki asli format pehchano (API mp3 deti hai, ytdl-core webm/m4a deta hai)
function sniffAudio(b) {
    if (b.length > 3 && b.toString('latin1', 0, 3) === 'ID3') return { mp3: true };
    if (b.length > 2 && b[0] === 0xFF && (b[1] & 0xE0) === 0xE0) return { mp3: true };
    if (b.length > 4 && b.readUInt32BE(0) === 0x1A45DFA3) return { mp3: false, ext: 'webm', mime: 'audio/webm' };
    if (b.length > 8 && b.toString('latin1', 4, 8) === 'ftyp') return { mp3: false, ext: 'm4a', mime: 'audio/mp4' };
    if (b.length > 4 && b.toString('latin1', 0, 4) === 'OggS') return { mp3: false, ext: 'ogg', mime: 'audio/ogg' };
    return { mp3: false, ext: 'bin', mime: 'audio/mpeg' };
}

const fmtMin = s => Math.round(s / 60);

// احتياطي Atlas (lib/atlas-download.js): بعد فشل المسار الحالي بس، ومو
// للمحتوى الخاص/المباشر/الطويل/غير الموجود. الفشل هنا يرجع null بهدوء.
async function atlasYtFallback(kind, url, res) {
    const code = res && res.error && res.error.code;
    if (['PRIVATE_OR_RESTRICTED','TOO_LONG','LIVE_NOT_SUPPORTED','INVALID_URL','NOT_FOUND_OR_UNAVAILABLE','TOO_LARGE'].includes(code)) return null;
    try { ytLog('atlas fallback: بدء'); return await atlasDl.youtube(kind, url); }
    catch (e) { ytLog('atlas fallback fail: ' + (e.code || e.message)); return null; }
}
async function sendAtlasItems(sock, from, msg, result, label) {
    for (const item of result.items) {
        const caption = `✅ ${label}${result.title ? `\n${result.title}` : ''}\n${CONFIG.POWERED_BY}`;
        await sock.sendMessage(from, item.kind === 'video'
            ? { video: item.buffer, mimetype: item.mimetype, caption }
            : { image: item.buffer, caption }, { quoted: msg });
    }
}

async function songDownload(sock, from, msg, query, mode) {
    if (ytActive >= CONFIG.YT_MAX_ACTIVE) {
        await sendText(sock, from, '⏳ البوت مشغول حالياً، حاول مرة أخرى بعد قليل.', msg);
        return;
    }
    ytActive++;
    try {
        await react(sock, msg, '🎵');
        const info = await ytResolve(sock, from, msg, query, mode, 'audio');
        if (!info) return;

        if (info.seconds && info.seconds > yt.LIMITS.maxAudioSeconds) {
            await sendText(sock, from, `❌ هذا الصوت طويل جداً (الحد الأقصى ${fmtMin(yt.LIMITS.maxAudioSeconds)} دقيقة).`, msg);
            return;
        }

        await sendText(sock, from, `📥 جارٍ التحميل...\n*${info.title || 'صوت'}*`, msg);
        let res = await yt.download('audio', info.url, ytLog);
        if (!res || !res.ok || !res.buffer) res = (await atlasYtFallback('audio', info.url, res)) || res;
        if (!res || !res.ok || !res.buffer) {
            console.log('[YT] audio fail:', ((res && res.errorMessages) || []).join(' | '));
            await sendText(sock, from, (res && res.error && res.error.messageAr) || '❌ فشل التحميل، حاول مرة أخرى بعد قليل.', msg);
            return;
        }

        // Hamesha asli MP3 bhejo (ytdl-core/play-dl webm ya m4a dete hain)
        let audio = res.buffer, mime = 'audio/mpeg', ext = 'mp3';
        const kind = sniffAudio(audio);
        if (!kind.mp3) {
            try {
                audio = await toAudio(audio, kind.ext);
            } catch (e) {
                console.log('[YT] mp3 convert fail:', e.message);
                audio = res.buffer; mime = kind.mime; ext = kind.ext === 'bin' ? 'mp3' : kind.ext;
            }
        }

        const title = res.title || info.title || 'audio';
        await sock.sendMessage(from, {
            audio,
            mimetype: mime,
            fileName: `${safeFileName(title, 'song')}.${ext}`,
            ptt: false
        }, { quoted: msg });
        await sendText(sock, from, `✅ *${title}*\n${CONFIG.POWERED_BY}`, msg);
    } catch (e) {
        console.log('Song error:', e.message);
        await sendText(sock, from, `❌ خطأ: ${e.message}`, msg);
    } finally {
        ytActive--;
    }
}

const VIDEO_QUALITY_WORDS = {
    low: ['منخفضة', 'منخفض', 'low', '360', '240', '360p', '240p'],
    medium: ['متوسطة', 'متوسط', 'medium', '1080', '1080p', '720', '720p'],
    high: ['عالية', 'عالي', 'high', '2k', '1440', '1440p', '2160', '2160p', '4k']
};
const VIDEO_QUALITY_LABEL = { low: '360p', medium: '1080p', high: '1440p (2K)' };

// Last word of the query may be a quality: .فيديو <بحث/رابط> <منخفضة|1080|2k>
function parseVideoQuality(q) {
    const parts = String(q || '').trim().split(/\s+/).filter(Boolean);
    const last = (parts[parts.length - 1] || '').toLowerCase();
    for (const [key, words] of Object.entries(VIDEO_QUALITY_WORDS)) {
        if (words.includes(last)) return { query: parts.slice(0, -1).join(' ').trim(), quality: key };
    }
    return { query: String(q || '').trim(), quality: 'low' };
}

async function ytVideoDownload(sock, from, msg, query, mode) {
    if (ytActive >= CONFIG.YT_MAX_ACTIVE) {
        await sendText(sock, from, '⏳ البوت مشغول حالياً، حاول مرة أخرى بعد قليل.', msg);
        return;
    }
    ytActive++;
    try {
        await react(sock, msg, '🎬');
        const { query: cleanQ, quality } = parseVideoQuality(query);
        const info = await ytResolve(sock, from, msg, cleanQ, mode, 'video');
        if (!info) return;

        if (info.seconds && info.seconds > yt.LIMITS.maxVideoSeconds) {
            await sendText(sock, from, `❌ هذا الفيديو طويل جداً (الحد الأقصى ${fmtMin(yt.LIMITS.maxVideoSeconds)} دقيقة).`, msg);
            return;
        }

        await sendText(sock, from, `📥 جارٍ تحميل الفيديو (لحدي ${VIDEO_QUALITY_LABEL[quality]}، الفعلية بتظهر مع الملف)...\n*${info.title || 'فيديو'}*`, msg);
        let res = await yt.download('video', info.url, ytLog, quality);
        if (!res || !res.ok || !res.buffer) res = (await atlasYtFallback('video', info.url, res)) || res;
        if (!res || !res.ok || !res.buffer) {
            console.log('[YT] video fail:', ((res && res.errorMessages) || []).join(' | '));
            await sendText(sock, from, (res && res.error && res.error.messageAr) || '❌ فشل التحميل، حاول مرة أخرى بعد قليل.', msg);
            return;
        }

        const title = res.title || info.title || 'video';
        const cap = `✅ *${title}*${res.qualityLabel ? `\n🎬 الجودة الفعلية: ${res.qualityLabel}` : ''}\n${CONFIG.POWERED_BY}`;
        const fileName = `${safeFileName(title, 'video')}.mp4`;
        if (res.buffer.length > yt.LIMITS.videoInlineMaxBytes) {
            // Badi video inline fail ho jati hai -> document bana ke bhejo
            await sock.sendMessage(from, { document: res.buffer, mimetype: 'video/mp4', fileName, caption: cap }, { quoted: msg });
        } else {
            await sock.sendMessage(from, { video: res.buffer, mimetype: 'video/mp4', fileName, caption: cap }, { quoted: msg });
        }
    } catch (e) {
        console.log('Video error:', e.message);
        await sendText(sock, from, `❌ خطأ: ${e.message}`, msg);
    } finally {
        ytActive--;
    }
}

// Instagram
async function instaDownload(sock, from, msg, url) {
    if (!url || !url.includes('instagram.com')) {
        await sendText(sock, from, '❌ أرسل رابط إنستغرام!\n*مثال:* .insta https://instagram.com/reel/xxx', msg);
        return;
    }
    for (const e of ['📥', '⏳', '📸']) await react(sock, msg, e);
    await sendText(sock, from, '📥 جارٍ التحميل من إنستغرام...', msg);

    const instaApis = [
        async () => {
            const r = await axios.get(`https://api.vreden.my.id/api/igdownload?url=${encodeURIComponent(url)}`, AX);
            if (r?.data?.status && r?.data?.result?.length) return r.data.result;
            throw new Error('fail');
        },
        async () => {
            const r = await axios.get(`https://okatsu-rolezapiiz.vercel.app/downloader/instagram?url=${encodeURIComponent(url)}`, AX);
            if (r?.data?.result?.length) return r.data.result;
            throw new Error('fail');
        }
    ];

    let mediaList = null;
    for (const api of instaApis) {
        try { mediaList = await api(); if (mediaList?.length) break; } catch {}
    }

    if (!mediaList?.length) {
        try { await sendAtlasItems(sock, from, msg, await atlasDl.instagram(url), 'إنستغرام'); return; }
        catch (e) { console.log('[ATLAS-DL] instagram', e.code || e.message); }
        await sendText(sock, from, '❌ فشل التحميل! استخدم رابط منشور عام.', msg);
        return;
    }

    for (const item of mediaList.slice(0, 5)) {
        const mUrl = item.url || item.download_url || item.src;
        const isVid = item.type === 'video' || /\.(mp4|mov)/i.test(mUrl || '');
        try {
            await sock.sendMessage(from, isVid
                ? { video: { url: mUrl }, caption: `✅ فيديو إنستغرام\n${CONFIG.POWERED_BY}` }
                : { image: { url: mUrl }, caption: `✅ صورة إنستغرام\n${CONFIG.POWERED_BY}` }
            , { quoted: msg });
        } catch {}
    }
}

// ── STUDENT LAB ───────────────────────────────────
async function handlePdfUnlock(sock, from, msg) {
    // Reply to a PDF message
    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (!quoted?.documentMessage) {
        await sendText(sock, from, '❌ ردّ على ملف PDF بالأمر .pdfunlock\n(لملف PDF محمي بكلمة مرور أضف كلمة المرور: .pdfunlock mypass)', msg);
        return;
    }
    await sendText(sock, from, '🔓 ميزة فتح PDF في الوضع الأساسي حالياً.\nاستخدم أداة عبر الإنترنت أو افتح الملف بكلمة المرور وأرسل PDF جديداً.', msg);
    // Full unlock needs pdf-lib + password which is complex without lib; placeholder for now
}

async function handlePdfLock(sock, from, msg, pass) {
    if (!pass) {
        await sendText(sock, from, '❌ أدخل كلمة المرور!\n*مثال:* .pdflock mysecret123 (مع الرد على ملف PDF)', msg);
        return;
    }
    await sendText(sock, from, '🔒 قفل PDF: ردّ على ملف PDF + كلمة المرور. (الدعم الكامل يحتاج إضافة مكتبة pdf-lib)', msg);
}

async function handleZipUnlock(sock, from, msg) {
    await sendText(sock, from, '📂 فتح ZIP: ردّ على ملف ZIP بالأمر .zipunlock\n(للمحمي بكلمة مرور: .zipunlock password)', msg);
}

async function handleZipLock(sock, from, msg, pass) {
    await sendText(sock, from, '📦 قفل ZIP: ردّ على الملفات + كلمة المرور مع الأمر .ziplock', msg);
}

async function handleTxtToFile(sock, from, msg, text) {
    if (!text) {
        await sendText(sock, from, '❌ أدخل نصاً!\n*مثال:* .txttofile مرحبا بالعالم', msg);
        return;
    }
    const buf = Buffer.from(text, 'utf8');
    await sock.sendMessage(from, {
        document: buf,
        mimetype: 'text/plain',
        fileName: 'awais_txt.txt',
        caption: `✅ ملف TXT جاهز!\n${CONFIG.POWERED_BY}`
    }, { quoted: msg });
}

async function handleFileToTxt(sock, from, msg) { return handleMaxFileToTxt(sock, from, msg); }

// Extra student tools
async function handleImg2Pdf(sock, from, msg) { return handleMaxImg2Pdf(sock, from, msg); }

async function handlePdf2Img(sock, from, msg) {
    await sendText(sock, from, '📑 ردّ على ملف PDF بالأمر .pdf2img', msg);
}

async function handleCompress(sock, from, msg) {
    await sendText(sock, from, '🗜️ ردّ على وسائط بالأمر .compress', msg);
}

// ── DEVELOPER TOOLS ───────────────────────────────
async function handleExtractWeb(sock, from, msg, url) {
    if (!url || !url.startsWith('http')) {
        await sendText(sock, from, '❌ أدخل رابطاً صحيحاً!\n*مثال:* .extractweb https://example.com', msg);
        return;
    }
    try {
        await react(sock, msg, '🌐');
        const r = await axios.get(url, { ...AX, timeout: 15000, maxContentLength: 2 * 1024 * 1024 });
        const text = (r.data || '').toString().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 3500);
        await sendText(sock, from, `🌐 *تم الاستخراج من:* ${url}\n\n${text || 'لم يتم العثور على نص'}`, msg, { raw: true });   // نص مستخرج: بلا إطار
    } catch (e) {
        await sendText(sock, from, `❌ فشل الاستخراج: ${e.message}`, msg);
    }
}

async function handleWebSS(sock, from, msg, url) {
    if (!url) {
        await sendText(sock, from, '❌ أدخل الرابط!\n*مثال:* .webss https://google.com', msg);
        return;
    }
    // لقطة شاشة مجانية بدون مفتاح (thum.io) — مفتاح apiflash التجريبي (demo)
    // مات، والبوت كان بيفشل بـ "Failed to fetch stream" (2026-12-10).
    // بنجيب الصورة كـ buffer أولاً ونتأكد إنها فعلاً صورة قبل ما نرسلها.
    try {
        await react(sock, msg, '📸');
        const ssUrl = `https://image.thum.io/get/width/1200/${url}`;
        const r = await axios.get(ssUrl, { ...AX, responseType: 'arraybuffer', timeout: 60000 });
        const buf = Buffer.from(r.data);
        const isImg = buf.length > 1000 && ((buf[0] === 0xFF && buf[1] === 0xD8) || (buf[0] === 0x89 && buf[1] === 0x50));
        if (!isImg) throw new Error('خدمة اللقطات ما رجعت صورة');
        await sock.sendMessage(from, {
            image: buf,
            caption: `📸 لقطة شاشة للموقع ${url}\n${CONFIG.POWERED_BY}`
        }, { quoted: msg });
    } catch (e) {
        await sendText(sock, from, `❌ فشلت اللقطة: ${e.message}`, msg);
    }
}

async function handleWhois(sock, from, msg, domain) {
    if (!domain) {
        await sendText(sock, from, '❌ أدخل اسم النطاق!\n*مثال:* .whois google.com', msg);
        return;
    }
    try {
        const r = await axios.get(`https://api.whois.vu/?q=${encodeURIComponent(domain)}`, AX);
        await sendText(sock, from, `🔍 *معلومات النطاق (WHOIS):* ${domain}\n\n\`\`\`${JSON.stringify(r.data, null, 2).slice(0, 3000)}\`\`\``, msg, { raw: true });   // WHOIS JSON: بلا إطار
    } catch (e) {
        await sendText(sock, from, `❌ فشل فحص النطاق: ${e.message}`, msg);
    }
}

async function handleIp(sock, from, msg, q) {
    if (!q) {
        await sendText(sock, from, '❌ أدخل عنوان IP أو نطاقاً!\n*مثال:* .ip 8.8.8.8', msg);
        return;
    }
    try {
        const r = await axios.get(`http://ip-api.com/json/${encodeURIComponent(q)}`, AX);
        const d = r.data;
        await sendText(sock, from, `🌍 *معلومات IP*\nIP: ${d.query}\nالدولة: ${d.country}\nالمدينة: ${d.city}\nمزود الخدمة: ${d.isp}\nالمنظمة: ${d.org}`, msg);
    } catch (e) {
        await sendText(sock, from, `❌ فشل: ${e.message}`, msg);
    }
}

// ── فحص رقم هاتف: الدولة + الشركة (للسودان) + الصلاحية — بدون مفتاح API ──
// الاسم والجنس ما بيتعرفوا من الرقم نفسه: الاسم محتاج Truecaller (حساب/مفتاح) والجنس ما في خدمة بتطلعه من رقم.
const PHONE_COUNTRIES = [
    ['249', 'السودان'], ['211', 'جنوب السودان'], ['20', 'مصر'], ['966', 'السعودية'], ['971', 'الإمارات'], ['974', 'قطر'], ['965', 'الكويت'], ['973', 'البحرين'], ['968', 'عُمان'], ['962', 'الأردن'], ['961', 'لبنان'], ['963', 'سوريا'], ['964', 'العراق'], ['967', 'اليمن'], ['218', 'ليبيا'], ['216', 'تونس'], ['213', 'الجزائر'], ['212', 'المغرب'], ['222', 'موريتانيا'], ['253', 'جيبوتي'], ['252', 'الصومال'], ['251', 'إثيوبيا'], ['254', 'كينيا'], ['255', 'تنزانيا'], ['256', 'أوغندا'], ['234', 'نيجيريا'], ['27', 'جنوب أفريقيا'], ['91', 'الهند'], ['92', 'باكستان'], ['880', 'بنغلاديش'], ['90', 'تركيا'], ['98', 'إيران'], ['7', 'روسيا'], ['380', 'أوكرانيا'], ['44', 'بريطانيا'], ['33', 'فرنسا'], ['49', 'ألمانيا'], ['39', 'إيطاليا'], ['34', 'إسبانيا'], ['31', 'هولندا'], ['46', 'السويد'], ['47', 'النرويج'], ['45', 'الدنمارك'], ['41', 'سويسرا'], ['43', 'النمسا'], ['30', 'اليونان'], ['351', 'البرتغال'], ['1', 'أمريكا / كندا'], ['52', 'المكسيك'], ['55', 'البرازيل'], ['54', 'الأرجنتين'], ['57', 'كولومبيا'], ['51', 'بيرو'], ['56', 'تشيلي'], ['81', 'اليابان'], ['82', 'كوريا الجنوبية'], ['86', 'الصين'], ['62', 'إندونيسيا'], ['60', 'ماليزيا'], ['65', 'سنغافورة'], ['61', 'أستراليا'], ['64', 'نيوزيلندا'],
];
// شركات السودان حسب البادئة بعد كود الدولة (أو بعد الصفر في الصيغة المحلية)
function sudanCarrier(prefix2) {
    if (prefix2 === '90' || prefix2 === '91') return 'زين';
    if (prefix2 === '93' || prefix2 === '99') return 'MTN';
    if (prefix2 === '10' || prefix2 === '11' || prefix2 === '12' || prefix2 === '15') return 'سوداني';
    if (prefix2 === '92') return 'زين / MTN (البادئة مشتركة)';
    return null;
}
async function handlePhoneLookup(sock, from, msg, q) {
    if (!q) {
        await sendText(sock, from, '❌ اكتب رقم الهاتف!\n*مثال:* .فحص_رقم 249912345678\nأو: .فحص_رقم 0912345678', msg);
        return;
    }
    let raw = String(q).trim().split(/\s+/)[0];
    raw = raw.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    let digits = raw.replace(/[^\d]/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    // صيغة محلية سودانية: 0 + 9 أرقام (مثال 0912345678)
    let country = null, cc = null, national = digits;
    if (digits.length === 10 && digits.startsWith('0')) {
        country = 'السودان'; cc = '249'; national = digits.slice(1);
    } else {
        let best = null;
        for (const [code, name] of PHONE_COUNTRIES) {
            if (digits.startsWith(code) && (!best || code.length > best[0].length)) best = [code, name];
        }
        if (best) { cc = best[0]; country = best[1]; national = digits.slice(cc.length); }
    }
    const valid = /^\d{7,15}$/.test(digits) && !!country && national.length >= 7 && national.length <= 12;
    let carrier = null, type = null;
    if (country === 'السودان') {
        carrier = sudanCarrier(national.slice(0, 2));
        if (carrier) type = 'موبايل';
    }
    const intl = cc ? `+${cc} ${national}` : `+${digits}`;
    let out = `📱 *معلومات الرقم*\nالرقم: ${intl}\nالدولة: ${country || 'غير معروفة (كود الدولة مش في القائمة)'}\n`;
    if (cc) out += `كود الدولة: +${cc}\n`;
    if (carrier) out += `الشركة: ${carrier}\n`;
    if (type) out += `النوع: ${type}\n`;
    out += `الصلاحية: ${valid ? '✅ صيغة صحيحة' : '❌ الصيغة غير صحيحة أو ناقصة'}\n`;
    // ── واتساب: هل الرقم مسجل؟ + الحالة (About) + الصورة ──
    if (valid && cc) {
        const jid = cc + national + '@s.whatsapp.net';
        try {
            const res = await sock.onWhatsApp(jid);
            const exists = res && res[0] && res[0].exists;
            out += `\n💬 *واتساب:* ${exists ? '✅ الرقم مسجل في واتساب' : '❌ الرقم غير مسجل في واتساب'}\n`;
            if (exists) {
                try {
                    const st = await sock.fetchStatus(jid);
                    if (st && st.status) out += `📝 الحالة: ${String(st.status).slice(0, 200)}\n`;
                } catch {}
                try {
                    const pp = await sock.profilePictureUrl(jid, 'image');
                    if (pp) out += `🖼️ الصورة: ${pp}\n`;
                } catch {}
            }
        } catch {}
    }
    // ── بحث في النت عن الرقم (تقارير إزعاج/احتيال أو صفحات مرتبطة) ──
    try {
        const r = await axios.get(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent('"' + intl + '"')}`, { ...AX, timeout: 10000 });
        const htmlText = String(r.data || '');
        const links = [...htmlText.matchAll(/href="([^"]+)" class='result-link'>([^<]+)<\/a>/g)];
        const hits = [];
        for (let i = 0; i < links.length && hits.length < 3; i++) {
            const title = links[i][2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim();
            if (/more info/i.test(title) || /duckduckgo-help/i.test(links[i][1])) continue;
            let href = links[i][1];
            const m2 = href.match(/uddg=([^&]+)/);
            if (m2) { try { href = decodeURIComponent(m2[1]); } catch {} }
            if (href.startsWith('//')) href = 'https:' + href;
            hits.push(`• ${title}\n  ${href}`);
        }
        if (hits.length) out += `\n🔍 *من النت:*\n${hits.join('\n')}\n`;
        else out += `\n🔍 *من النت:* ما لقيت أي صفحة مرتبطة بالرقم.\n`;
    } catch {}
    out += `\nℹ️ الاسم الحقيقي ما بيظهر إلا لو كان في الحالة/الصورة، أو عبر Truecaller (حساب/مفتاح). الجنس ما في خدمة بتطلعه من رقم. فيسبوك وتيليجرام وإنستغرام ما بيسمحوا بالبحث برقم الهاتف بدون تسجيل دخول.`;
    await sendText(sock, from, out, msg);
}

// ── مباريات كرة القدم (ESPN — مجاني بدون مفتاح) ──
const MATCH_LEAGUES = {
    'انجليزي': ['eng.1', 'الدوري الإنجليزي'], 'اسباني': ['esp.1', 'الدوري الإسباني'],
    'ايطالي': ['ita.1', 'الدوري الإيطالي'], 'الماني': ['ger.1', 'الدوري الألماني'],
    'فرنسي': ['fra.1', 'الدوري الفرنسي'], 'ابطال': ['uefa.champions', 'دوري أبطال أوروبا'],
    'اوروبي': ['uefa.europa', 'الدوري الأوروبي'],
    'هولندي': ['ned.1', 'الدوري الهولندي'],
    'برتغالي': ['por.1', 'الدوري البرتغالي'], 'تركي': ['tur.1', 'الدوري التركي'],
};
function findLeague(q) {
    let t = normalizeArabicName(q || '');
    const tries = [t, t.replace(/^الدوري\s+/, ''), t.replace(/^ال/, ''), t.replace(/^الدوري\s+/, '').replace(/^ال/, ''), t.replace(/^دوري\s+/, '').replace(/^ال/, '')];
    for (const k of tries) { if (MATCH_LEAGUES[k]) return MATCH_LEAGUES[k]; }
    return null;
}
const AR_TEAMS = {
    'Real Madrid': 'ريال مدريد', 'Barcelona': 'برشلونة', 'Atlético Madrid': 'أتلتيكو مدريد', 'Athletic Club': 'أتلتيك بلباو', 'Real Sociedad': 'ريال سوسيداد', 'Sevilla': 'إشبيلية', 'Real Betis': 'ريال بيتيس', 'Valencia': 'فالنسيا', 'Villarreal': 'فياريال', 'Getafe': 'خيتافي', 'Celta Vigo': 'سيلتا فيغو', 'Espanyol': 'إسبانيول', 'Osasuna': 'أوساسونا', 'Mallorca': 'مايوركا',
    'Arsenal': 'أرسنال', 'Manchester City': 'مانشستر سيتي', 'Manchester United': 'مانشستر يونايتد', 'Liverpool': 'ليفربول', 'Chelsea': 'تشيلسي', 'Tottenham Hotspur': 'توتنهام', 'Newcastle United': 'نيوكاسل', 'Aston Villa': 'أستون فيلا', 'Brighton & Hove Albion': 'برايتون', 'Brentford': 'برينتفورد', 'Fulham': 'فولهام', 'West Ham United': 'وست هام', 'Everton': 'إيفرتون', 'Crystal Palace': 'كريستال بالاس', 'Nottingham Forest': 'نوتنغهام فورست', 'Wolverhampton Wanderers': 'ولفرهامبتون', 'Leeds United': 'ليدز', 'Ipswich Town': 'إيبسويتش', 'Leicester City': 'ليستر', 'Sunderland': 'سندرلاند', 'Burnley': 'بيرنلي',
    'Bayern Munich': 'بايرن ميونخ', 'Borussia Dortmund': 'بوروسيا دورتموند', 'RB Leipzig': 'لايبزيغ', 'Bayer Leverkusen': 'باير ليفركوزن', 'Eintracht Frankfurt': 'آينتراخت فرانكفورت',
    'Inter': 'إنتر', 'AC Milan': 'ميلان', 'Juventus': 'يوفنتوس', 'Napoli': 'نابولي', 'Roma': 'روما', 'Atalanta': 'أتالانتا', 'Lazio': 'لاتسيو', 'Fiorentina': 'فيورنتينا',
    'Paris Saint-Germain': 'باريس سان جيرمان', 'Marseille': 'مارسيليا', 'Monaco': 'موناكو', 'Lille': 'ليل', 'Lyon': 'ليون',
    'Ajax': 'أياكس', 'PSV Eindhoven': 'آيندهوفن', 'Feyenoord': 'فاينورد',
    'Porto': 'بورتو', 'Benfica': 'بنفيكا', 'Sporting CP': 'سبورتينغ',
    'Celtic': 'سيلتيك', 'Rangers': 'رينجرز',
    'Galatasaray': 'غلطة سراي', 'Fenerbahçe': 'فنربخشة', 'Beşiktaş': 'بشكتاش',
    'Al Hilal': 'الهلال', 'Al Nassr': 'النصر', 'Al Ittihad': 'الاتحاد', 'Al Ahli': 'الأهلي', 'Al Ettifaq': 'الاتفاق', 'Al Shabab': 'الشباب',
    'Al Ahly': 'الأهلي', 'Zamalek': 'الزمالك', 'Pyramids FC': 'بيراميدز',
    'Wydad AC': 'الوداد', 'Raja Casablanca': 'الرجاء', 'Espérance de Tunis': 'الترجي',
    'Bournemouth': 'بورنموث', 'AFC Bournemouth': 'بورنموث', 'Hull': 'هال سيتي', 'Hull City': 'هال سيتي', 'Southampton': 'ساوثهامبتون', 'Sheffield United': 'شيفيلد يونايتد', 'Norwich City': 'نورويتش', 'Watford': 'واتفورد', 'Middlesbrough': 'ميدلزبره', 'West Bromwich Albion': 'وست بروميتش', 'Coventry City': 'كوفنتري', 'Bristol City': 'بريستول سيتي',
    'Real Valladolid': 'بلد الوليد', 'Las Palmas': 'لاس بالماس', 'Alavés': 'ألافيس', 'Deportivo Alavés': 'ألافيس', 'Rayo Vallecano': 'رايو فايكانو', 'Girona': 'جيرونا', 'Real Oviedo': 'ريال أوفييدو', 'Elche': 'إلتشي', 'Levante': 'ليفانتي', 'Leganés': 'ليغانيس',
    'Bologna': 'بولونيا', 'Torino': 'تورينو', 'Udinese': 'أودينيزي', 'Genoa': 'جنوى', 'Verona': 'فيرونا', 'Hellas Verona': 'فيرونا', 'Como': 'كومو', 'Parma': 'بارما', 'Lecce': 'ليتشي', 'Sassuolo': 'ساسولو', 'Cagliari': 'كالياري', 'Pisa': 'بيزا', 'Empoli': 'إمبولي', 'Venezia': 'فينيزيا', 'Monza': 'مونزا',
    'VfL Wolfsburg': 'فولفسبورغ', 'Wolfsburg': 'فولفسبورغ', 'VfB Stuttgart': 'شتوتغارت', 'Stuttgart': 'شتوتغارت', 'TSG Hoffenheim': 'هوفنهايم', 'Hoffenheim': 'هوفنهايم', 'Werder Bremen': 'فيردر بريمن', 'FC Augsburg': 'أوغسبورغ', 'Augsburg': 'أوغسبورغ', 'SC Freiburg': 'فرايبورغ', 'Freiburg': 'فرايبورغ', 'Mainz 05': 'ماينز', 'Mainz': 'ماينز', 'Borussia Mönchengladbach': 'بوروسيا مونشنغلادباخ', "Borussia M'gladbach": 'بوروسيا مونشنغلادباخ', 'Union Berlin': 'يونيون برلين', 'FC St. Pauli': 'سانت باولي', 'St. Pauli': 'سانت باولي', 'FC Heidenheim': 'هايدنهايم', 'Heidenheim': 'هايدنهايم', 'Hamburger SV': 'هامبورغ', 'Hamburg': 'هامبورغ', '1. FC Köln': 'كولن', 'Köln': 'كولن', 'Cologne': 'كولن',
    'RC Lens': 'لانس', 'Lens': 'لانس', 'OGC Nice': 'نيس', 'Nice': 'نيس', 'Stade Rennais': 'رين', 'Rennes': 'رين', 'Strasbourg': 'ستراسبورغ', 'RC Strasbourg': 'ستراسبورغ', 'Toulouse': 'تولوز', 'FC Nantes': 'نانت', 'Nantes': 'نانت', 'Stade Brestois': 'بريست', 'Brest': 'بريست', 'Auxerre': 'أوكسير', 'Angers': 'أنجيه', 'Le Havre': 'لوهافر', 'Metz': 'ميتز', 'Paris FC': 'باريس إف سي', 'Saint-Étienne': 'سانت إتيان',
    'AZ Alkmaar': 'ألكمار', 'AZ': 'ألكمار', 'FC Utrecht': 'أوتريخت', 'Utrecht': 'أوتريخت', 'FC Twente': 'تفينتي', 'Twente': 'تفينتي', 'Sparta Rotterdam': 'سبارتا روتردام', 'SC Heerenveen': 'هيرنفين', 'Heerenveen': 'هيرنفين', 'NEC Nijmegen': 'نيميخن', 'Go Ahead Eagles': 'غو أهيد إيغلز', 'FC Groningen': 'غرونينغن', 'Groningen': 'غرونينغن', 'PEC Zwolle': 'زفوله', 'Fortuna Sittard': 'فورتونا سيتارد',
    'SC Braga': 'براغا', 'Braga': 'براغا', 'Vitória Guimarães': 'فيتوريا غيماريش', 'Vitória SC': 'فيتوريا غيماريش', 'Boavista': 'بوافيستا', 'FC Famalicão': 'فاماليكاو', 'Famalicão': 'فاماليكاو', 'Estoril Praia': 'إستوريل', 'Estoril': 'إستوريل', 'Gil Vicente': 'جيل فيسنتي', 'Moreirense': 'موريرينسي', 'Santa Clara': 'سانتا كلارا', 'Nacional': 'ناسيونال', 'FC Arouca': 'أروكا', 'Arouca': 'أروكا', 'Rio Ave': 'ريو آفي',
    'Trabzonspor': 'طرابزون سبور', 'Başakşehir': 'باشاك شهير', 'İstanbul Başakşehir': 'باشاك شهير', 'Samsunspor': 'سامسون سبور', 'Antalyaspor': 'أنطاليا سبور', 'Konyaspor': 'قونيا سبور', 'Sivasspor': 'سيفاس سبور', 'Çaykur Rizespor': 'ريزا سبور', 'Rizespor': 'ريزا سبور', 'Gaziantep FK': 'غازي عنتاب', 'Gaziantep': 'غازي عنتاب', 'Kayserispor': 'قيصري سبور', 'Alanyaspor': 'ألانيا سبور',
    'Inter Milan': 'إنتر ميلان', 'Internazionale': 'إنتر ميلان', 'LASK Linz': 'لاسك لينز', 'LASK': 'لاسك لينز', 'Fenerbahce': 'فنربخشة', 'Bodo/Glimt': 'بودو غليمت', 'FC Porto': 'بورتو',
    'Shakhtar Donetsk': 'شاختار', 'Dinamo Zagreb': 'دينامو زغرب', 'Red Star Belgrade': 'النجم الأحمر', 'Crvena Zvezda': 'النجم الأحمر', 'Young Boys': 'يونغ بويز', 'BSC Young Boys': 'يونغ بويز', 'Club Brugge': 'كلوب بروج', 'Slovan Bratislava': 'سلوفان براتيسلافا', 'Sparta Prague': 'سبارتا براغ', 'Sturm Graz': 'شتورم غراتس', 'Salzburg': 'سالزبورغ', 'RB Salzburg': 'سالزبورغ', 'Qarabag': 'قره باغ', 'Qarabağ': 'قره باغ', 'Bodø/Glimt': 'بودو غليمت', 'Union Saint-Gilloise': 'يونيون سانت جيلواز',
    'PAOK': 'باوك', 'Olympiacos': 'أولمبياكوس', 'Panathinaikos': 'باناثينايكوس', 'FCSB': 'ستيوا بوخارست', 'Ferencváros': 'فرينتسفاروش', 'Ludogorets': 'لودوغوريتس', 'Midtjylland': 'ميتييلاند',
    // صاعدو 2026-27 وأسماء ESPN الحالية وشائعة غائبة (2026-12-12) — فرق درجة أولى فعلاً، لا تُفلتر
    'SC Paderborn 07': 'بادربورن', 'Paderborn': 'بادربورن', 'SV Elversberg': 'إلفرسبيرغ', 'Elversberg': 'إلفرسبيرغ', 'Málaga': 'ملقة', 'Malaga': 'ملقة', 'Racing Santander': 'راسينغ سانتاندير', 'Troyes': 'تروا', 'Schalke 04': 'شالكه', 'Schalke': 'شالكه', 'Frosinone': 'فروسينوني', 'Le Mans': 'لو مان',
    'FC Cologne': 'كولن', '1. FC Union Berlin': 'يونيون برلين', 'Hamburg SV': 'هامبورغ', 'AS Roma': 'روما', 'Deportivo': 'ديبورتيفو لاكورونيا', 'Deportivo La Coruña': 'ديبورتيفو لاكورونيا', 'Lorient': 'لوريان', 'FC Lorient': 'لوريان', 'Le Havre AC': 'لوهافر', 'AJ Auxerre': 'أوكسير', 'AS Monaco': 'موناكو', 'Ajax Amsterdam': 'أياكس', 'Feyenoord Rotterdam': 'فاينورد',
    'Man City': 'مانشستر سيتي', 'Man Utd': 'مانشستر يونايتد', 'Spurs': 'توتنهام', 'Nottm Forest': 'نوتنغهام فورست', 'C Palace': 'كريستال بالاس', 'Betis': 'ريال بيتيس', 'Rayo': 'رايو فايكانو', 'Athletic': 'أتلتيك بلباو', 'Atlético': 'أتلتيكو مدريد', 'Dortmund': 'بوروسيا دورتموند', 'Bayern': 'بايرن ميونخ', 'Leverkusen': 'باير ليفركوزن', 'Frankfurt': 'آينتراخت فرانكفورت', 'Bremen': 'فيردر بريمن', 'Gladbach': 'بوروسيا مونشنغلادباخ', 'PSG': 'باريس سان جيرمان', 'PSV': 'آيندهوفن', 'NEC': 'نيميخن', 'Sporting': 'سبورتينغ',
    'Blackburn Rovers': 'بلاكبيرن', 'Stoke City': 'ستوك سيتي', 'Swansea City': 'سوانزي', 'Queens Park Rangers': 'كوينز بارك رينجرز', 'Preston North End': 'بريستون', 'Millwall': 'ميلوول', 'Derby County': 'ديربي كاونتي', 'Portsmouth': 'بورتسموث', 'Charlton Athletic': 'تشارلتون', 'Wrexham': 'ريكسهام', 'Birmingham City': 'برمنغهام', 'Oxford United': 'أكسفورد يونايتد', 'Sheffield Wednesday': 'شيفيلد وينزداي',
    'Cádiz': 'قادش', 'Cadiz': 'قادش', 'Almería': 'ألميريا', 'Almeria': 'ألميريا', 'Granada': 'غرناطة', 'SD Eibar': 'إيبار', 'Eibar': 'إيبار', 'Real Zaragoza': 'سرقسطة', 'Sporting Gijón': 'سبورتينغ خيخون', 'SD Huesca': 'هويسكا', 'Burgos': 'بورغوس', 'Córdoba': 'قرطبة', 'Albacete': 'ألباسيتي', 'Castellón': 'كاستيون', 'Mirandés': 'ميرانديس', 'FC Andorra': 'أندورا', 'AD Ceuta': 'سبتة',
    'Cremonese': 'كريمونيزي', 'Spezia': 'سبيتسيا', 'Palermo': 'باليرمو', 'Sampdoria': 'سامبدوريا', 'Bari': 'باري', 'Modena': 'مودينا', 'Cesena': 'تشيزينا', 'Catanzaro': 'كاتانزارو', 'Reggiana': 'ريجيانا', 'Mantova': 'مانتوفا', 'Südtirol': 'سودتيرول', 'Carrarese': 'كاراريزي', 'Juve Stabia': 'يوفه ستابيا', 'Avellino': 'أفيلينو', 'Padova': 'بادوفا', 'Pescara': 'بيسكارا', 'Entella': 'إنتيلا', 'Salernitana': 'ساليرنيتانا',
    'SV Darmstadt 98': 'دارمشتات', 'Darmstadt': 'دارمشتات', 'Hannover 96': 'هانوفر', 'Hertha Berlin': 'هيرتا برلين', '1. FC Kaiserslautern': 'كايزرسلاوترن', 'Karlsruher SC': 'كارلسروه', 'Fortuna Düsseldorf': 'فورتونا دوسلدورف', '1. FC Nürnberg': 'نورنبيرغ', 'VfL Bochum': 'بوخوم', 'Bochum': 'بوخوم', 'Holstein Kiel': 'هولشتاين كيل', 'Arminia Bielefeld': 'أرمينيا بيليفيلد', 'Dynamo Dresden': 'دينامو دريسدن', '1. FC Magdeburg': 'ماغديبورغ', 'Eintracht Braunschweig': 'براونشفايغ', 'SpVgg Greuther Fürth': 'غرويتر فورت',
    'Stade de Reims': 'ريمس', 'Reims': 'ريمس', 'Montpellier': 'مونبلييه', 'Guingamp': 'غانغان', 'Bastia': 'باستيا', 'Amiens': 'أميان', 'Grenoble': 'غرونوبل', 'Laval': 'لافال', 'Pau FC': 'بو', 'Rodez': 'روديز', 'Dunkerque': 'دونكيرك', 'Red Star': 'ريد ستار', 'Annecy': 'آنسي', 'Nancy': 'نانسي', 'Clermont': 'كليرمون',
    'Excelsior': 'إكسلسيور', 'Telstar': 'تلستار', 'ADO Den Haag': 'أدو دن هاغ', 'Willem II': 'فيليم الثاني', 'SC Cambuur': 'كامبور', 'Cambuur': 'كامبور', 'Almere City': 'ألميري سيتي', 'RKC Waalwijk': 'فالفيك', 'Heracles Almelo': 'هيراكليس', 'NAC Breda': 'بريدا',
    'Académico de Viseu': 'أكاديميكو فيزيو', 'Alverca': 'ألفيركا', 'FC Famalicao': 'فاماليكاو', 'Estrela': 'إستريلا', 'Estrela Amadora': 'إستريلا أمادورا', 'C.D. Nacional': 'ناسيونال', 'Vitória de Guimaraes': 'فيتوريا غيماريش', 'Casa Pia': 'كازا بيا', 'Maritimo': 'ماريتيمو', 'Marítimo': 'ماريتيمو', 'Portimonense': 'بورتيمنينسي', 'Vizela': 'فيزيلا', 'Farense': 'فارينسي',
    'Besiktas': 'بشكتاش', 'Istanbul Basaksehir': 'باشاك شهير', 'Kasimpasa': 'قاسم باشا', 'Kasımpaşa': 'قاسم باشا', 'Kocaelispor': 'قوجالي سبور', 'Caykur Rizespor': 'ريزا سبور', 'Goztepe': 'غوزتيبي', 'Göztepe': 'غوزتيبي', 'Genclerbirligi': 'غنتشلربيرليغي', 'Erzurum BB': 'أرضروم سبور', 'Eyupspor': 'أيوب سبور', 'Eyüpspor': 'أيوب سبور', 'Amed SFK': 'آمد سبور', 'Çorum FK': 'تشوروم', 'Hatayspor': 'هاتاي سبور', 'Adana Demirspor': 'أضنة دمير سبور',
    'FC Copenhagen': 'كوبنهاغن', 'Copenhagen': 'كوبنهاغن', 'Slavia Prague': 'سلافيا براغ', 'Pafos': 'بافوس', 'Kairat': 'كايرات', 'Maccabi Tel Aviv': 'مكابي تل أبيب', 'Dynamo Kyiv': 'دينامو كييف', 'Legia Warsaw': 'ليغيا وارسو', 'Lech Poznan': 'ليخ بوزنان', 'AEK Athens': 'أيك أثينا', 'Viktoria Plzen': 'فيكتوريا بلزن', 'Malmö FF': 'مالمو', 'Brann': 'بران', 'Go Ahead': 'غو أهيد إيغلز',
};
function arTeam(name, shortName) {
    return AR_TEAMS[name] || AR_TEAMS[shortName] || shortName || name;
}
function fmtTimeCAT(iso) {
    try { return new Date(iso).toLocaleTimeString('ar-EG', { timeZone: 'Africa/Khartoum', hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}
function dayCAT(iso) {
    try { return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Africa/Khartoum' }); } catch { return ''; }
}
function dateStrCAT(iso) {
    try { return new Date(iso).toLocaleDateString('ar-EG', { timeZone: 'Africa/Khartoum', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch { return ''; }
}
// ── يوم المباريات: الخرطوم دائماً ──
// السبب المؤكد لخلل «أبطال 9 ديسمبر في مباريات اليوم» (2026-12-12):
// مسار اليوم كان يطلب ESPN بلا dates، وESPN عندها يعيد آخر يوم لُعبت
// فيه مباريات في تلك البطولة، لا اليوم. الإصلاح: اليوم المستهدف يُحسب
// دائماً بتوقيت Africa/Khartoum، ونطلب dates للمستهدف والسابق في طلبين
// منفصلين (طلب المدى dates=YYYYMMDD-YYYYMMDD يعيد 400 من ESPN، ويوم
// ESPN أمريكي فمباريات أول الخرطوم تقع في يومه السابق)، ثم نزيل التكرار
// بـ ev.id ونفلتر dayCAT(ev.date) === المستهدف. لا فلترة فرق أبداً:
// صاعدو 2026-27 (بادربورن/ملقة/تروا...) فرق درجة أولى فعلاً.
const LEAGUE_META = {
    'eng.1': { flag: '🏴󐁧󐁢󐁥󐁮󐁧󐁿', short: 'الإنجليزي', cmd: 'انجليزي' },
    'esp.1': { flag: '🇪🇸', short: 'الإسباني', cmd: 'اسباني' },
    'ita.1': { flag: '🇮🇹', short: 'الإيطالي', cmd: 'ايطالي' },
    'ger.1': { flag: '🇩🇪', short: 'الألماني', cmd: 'الماني' },
    'fra.1': { flag: '🇫🇷', short: 'الفرنسي', cmd: 'فرنسي' },
    'uefa.champions': { flag: '⭐', short: 'أبطال أوروبا', cmd: 'ابطال' },
    'uefa.europa': { flag: '🟠', short: 'الدوري الأوروبي', cmd: 'اوروبي' },
    'ned.1': { flag: '🇳🇱', short: 'الهولندي', cmd: 'هولندي' },
    'por.1': { flag: '🇵🇹', short: 'البرتغالي', cmd: 'برتغالي' },
    'tur.1': { flag: '🇹🇷', short: 'التركي', cmd: 'تركي' },
};
const leagueMeta = code => LEAGUE_META[code] || { flag: '⚽', short: code, cmd: '' };

// إزاحة يوم على نص YYYY-MM-DD نفسه (ظهر UTC: لا حدود توقيت تكسره)
function shiftDay(day, delta) {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
}
function targetDayCAT(isYesterday, now = new Date()) {
    const today = dayCAT(now.toISOString());
    return isYesterday ? shiftDay(today, -1) : today;
}
const dateStrForDay = day => dateStrCAT(`${day}T12:00:00Z`);

// نقية: قوائم أحداث ESPN + يوم مستهدف ← أحداث ذلك اليوم فقط في
// الخرطوم، بلا تكرار (ev.id)، مرتبة زمنياً.
function selectDayEvents(lists, target) {
    const seen = new Set(), out = [];
    for (const list of lists || []) {
        for (const ev of list || []) {
            if (!ev || !ev.date) continue;
            const key = ev.id != null ? String(ev.id) : `${ev.date}|${ev.name || ''}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (dayCAT(ev.date) === target) out.push(ev);
        }
    }
    return out.sort((a, b) => (new Date(a.date) - new Date(b.date)) || String(a.id || '').localeCompare(String(b.id || '')));
}

// حالة المباراة من ESPN: مباشر/استراحة/قادمة/انتهت/مؤجلة
function matchState(ev) {
    const t = (ev && ev.status && ev.status.type) || {};
    const name = String(t.name || '').toUpperCase();
    const detail = String(t.shortDetail || t.detail || '');
    if (/POSTPONED|CANCELED|CANCELLED|ABANDONED/.test(name) || /postponed|cancel/i.test(detail)) return 'postponed';
    if (/HALFTIME/.test(name) || detail === 'HT') return 'halftime';
    if (t.state === 'in') return 'live';
    if (t.state === 'post') return 'finished';
    return 'upcoming';
}
function matchCounters(events) {
    const c = { total: (events || []).length, live: 0, halftime: 0, upcoming: 0, finished: 0, postponed: 0 };
    for (const ev of events || []) c[matchState(ev)]++;
    return c;
}
function countersLine(c) {
    const parts = [`⚽ ${c.total} مباراة`, `🔴 مباشر ${c.live}`];
    if (c.halftime) parts.push(`⏸️ استراحة ${c.halftime}`);
    parts.push(`🕐 قادمة ${c.upcoming}`, `✅ انتهت ${c.finished}`);
    if (c.postponed) parts.push(`🟠 مؤجلة ${c.postponed}`);
    return parts.join(' • ');
}

// سطر واحد مضغوط لمباراة، بلا فاصل بعد كل مباراة (الفواصل كانت تضاعف
// طول الرسالة). ⟨ABBR⟩ شارة الفريق من ESPN.
// 🔴 71' │ ⟨FUL⟩ فولهام 0 - 2 ⟨BRE⟩ برينتفورد
// 🕐 ٠٧:٣٠ م │ ⟨MNC⟩ مانشستر سيتي × ⟨CHE⟩ تشيلسي
function teamBadge(team) {
    const a = team?.abbreviation;
    return a ? `⟨${a}⟩ ` : '';
}
function fmtMatch(ev) {
    const comp = (ev.competitions && ev.competitions[0]) || {};
    const home = (comp.competitors || []).find(c => c.homeAway === 'home');
    const away = (comp.competitors || []).find(c => c.homeAway === 'away');
    if (!home || !away) return null;
    const hn = teamBadge(home.team) + arTeam(home.team?.displayName, home.team?.shortDisplayName);
    const an = teamBadge(away.team) + arTeam(away.team?.displayName, away.team?.shortDisplayName);
    const score = `${hn} ${home.score ?? 0} - ${away.score ?? 0} ${an}`;
    const clock = ev.status?.displayClock || ev.status?.type?.shortDetail || '';
    switch (matchState(ev)) {
        case 'live': return `🔴 ${clock} │ ${score}`;
        case 'halftime': return `⏸️ استراحة │ ${score}`;
        case 'finished': return `✅ ${score}`;
        case 'postponed': return `🟠 مؤجلة │ ${hn} × ${an}`;
        default: return `🕐 ${fmtTimeCAT(ev.date)} │ ${hn} × ${an}`;
    }
}

// نقية: مجموعات دوريات ← رسالة فاخرة مضغوطة (رأس، تاريخ، عدّادات
// حقيقية من الأحداث كلها، علم كل دوري، حدّ قصير لكل دوري وتنبيه للمزيد)
function renderMatches({ title, target, groups, perLeague = 5, footer = [] }) {
    const shown = (groups || []).map(g => { const evs = (g.events || []).filter(ev => fmtMatch(ev)); return { ...g, events: evs, lines: evs.map(fmtMatch) }; })
        .filter(g => g.lines.length);
    const all = shown.flatMap(g => g.events);
    const body = [`📅 ${dateStrForDay(target)} • بتوقيت الخرطوم`, countersLine(matchCounters(all))];
    if (!shown.length) body.push('', 'ما في مباريات في اليوم ده في الدوريات دي.');
    for (const g of shown) {
        const meta = leagueMeta(g.code);
        body.push('');
        if (!g.noHeader) body.push(`${meta.flag} *${g.name || meta.short}* (${g.lines.length})`);
        body.push(...g.lines.slice(0, perLeague));
        const more = g.lines.length - perLeague;
        if (more > 0) body.push(`↳ و${more} أخرى: .مباريات ${meta.cmd}`);
    }
    if (footer.length) body.push('', ...footer);
    return design.box(title, body.join('\n'));
}

// نقية: ترتيب بنفس النظام — ميداليات للثلاثة الأوائل وشريط نقاط معقول
// (نسبته لنقاط المتصدر، 8 خانات) تحت كل فريق
function renderStandings(code, leagueName, entries, limit = 10) {
    const meta = leagueMeta(code);
    const rows = (entries || []).slice(0, limit).map((e, i) => {
        const stats = {};
        for (const s of e.stats || []) stats[s.name] = s.displayValue;
        return { e, i, stats, points: Number(stats.points) || 0 };
    });
    const leader = Math.max(1, ...rows.map(r => r.points));
    const medals = ['🥇', '🥈', '🥉'];
    const lines = rows.map(({ e, i, stats, points }) => {
        const name = teamBadge(e.team) + arTeam(e.team?.displayName, e.team?.shortDisplayName);
        const wdl = (stats.wins !== undefined && stats.ties !== undefined && stats.losses !== undefined)
            ? ` • ف${stats.wins} ت${stats.ties} خ${stats.losses}` : '';
        return `${medals[i] || `${i + 1}.`} *${name}* — ${points} نقطة\n   ${design.bar(points, leader, 8)}${wdl} (${stats.gamesPlayed || 0} مباراة)`;
    });
    return design.box(`${meta.flag} ترتيب ${leagueName}`,
        `📊 أول ${rows.length} من ${(entries || []).length} فريق\n\n${lines.join('\n')}`);
}

async function espnScoreboard(leagueCode, dates) {
    try {
        const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${leagueCode}/scoreboard?dates=${dates}`;
        const r = await axios.get(url, { ...AX, timeout: 12000 });
        return r.data || null;
    } catch { return null; }
}
// طلبان منفصلان دائماً: المستهدف والسابق (المدى يعيد 400). null فقط
// لو فشل الطلبان؛ [] تعني فعلاً ما في مباريات في ذلك اليوم.
async function espnDayEvents(leagueCode, target, fetcher = espnScoreboard) {
    const days = [target, shiftDay(target, -1)];
    const data = await Promise.all(days.map(d => fetcher(leagueCode, d.replace(/-/g, ''))));
    if (data.every(d => !d)) return null;
    return selectDayEvents(data.map(d => (d && d.events) || []), target);
}

async function handleMatches(sock, from, msg, q) {
    // .مباريات / .مباريات امس / .مباريات انجليزي [امس] — اليوم دائماً
    // بتوقيت الخرطوم وبـ dates صريحة في المسارين المفرد والمجمّع.
    const qNorm = normalizeArabicName(q || '');
    const isYesterday = /(^|\s)(امس|امبارح|البارحه)(\s|$)/.test(qNorm);
    const target = targetDayCAT(isYesterday);
    const leagueQ = (q || '').trim().replace(/(^|\s)(امس|أمس|امبارح|البارحة|البارحه)(\s|$)/g, ' ').trim();
    if (leagueQ) {
        const lg = findLeague(leagueQ);
        if (!lg) {
            await sendText(sock, from, '❌ الدوري ده مش في القائمة.\nالدوريات: انجليزي، اسباني، ايطالي، الماني، فرنسي، ابطال، هولندي، برتغالي، تركي، اوروبي\n*مثال:* .مباريات انجليزي', msg);
            return;
        }
        const events = await espnDayEvents(lg[0], target);
        if (!events) { await sendText(sock, from, '❌ ما قدرت أجيب المباريات هسه، جرب تاني بعد شوية', msg); return; }
        if (!events.length) {
            await sendText(sock, from, `❌ ما في مباريات ${isYesterday ? 'أمس' : 'اليوم'} في ${lg[1]} (${dateStrForDay(target)}).\nكل المباريات: .مباريات${isYesterday ? ' امس' : ''}`, msg);
            return;
        }
        await sendText(sock, from, renderMatches({
            title: `${leagueMeta(lg[0]).flag} ${lg[1]}${isYesterday ? ' — أمس' : ''}`,
            target, perLeague: 12,
            groups: [{ code: lg[0], noHeader: true, events }],
            footer: [`✦ الترتيب: .ترتيب_الدوري ${leagueMeta(lg[0]).cmd} • كل الدوريات: .مباريات${isYesterday ? ' امس' : ''}`, '✦ تفاصيل مباراة بالفريق: .قون برشلونة • .تشكيلة برشلونة'],
        }), msg);
        return;
    }
    // المجمّع: الدوريات الكبيرة، زمنياً داخل كل دوري، 5 لكل دوري كحد أقصى
    const codes = ['eng.1', 'esp.1', 'ita.1', 'ger.1', 'fra.1', 'uefa.champions', 'ned.1'];
    const results = await Promise.all(codes.map(c => espnDayEvents(c, target)));
    if (results.every(r => !r)) { await sendText(sock, from, '❌ ما قدرت أجيب المباريات هسه، جرب تاني بعد شوية', msg); return; }
    await sendText(sock, from, renderMatches({
        title: isYesterday ? '⚽ نتائج أمس' : '⚽ مباريات اليوم',
        target, perLeague: 5,
        groups: codes.map((code, i) => ({ code, events: results[i] || [] })),
        footer: [
            `✦ لدوري معين: .مباريات انجليزي • ${isYesterday ? 'لليوم: .مباريات' : 'لأمس: .مباريات امس'}`,
            '✦ الترتيب: .ترتيب_الدوري انجليزي',
            '✦ تفاصيل مباراة بالفريق: .قون برشلونة • .تشكيلة برشلونة',
        ],
    }), msg);
}
async function handleStandings(sock, from, msg, q) {
    const lg = findLeague((q || '').trim());
    if (!lg) {
        await sendText(sock, from, '❌ اكتب اسم الدوري.\nالدوريات: انجليزي، اسباني، ايطالي، الماني، فرنسي، ابطال، هولندي، برتغالي، تركي، اوروبي\n*مثال:* .ترتيب_الدوري انجليزي', msg);
        return;
    }
    try {
        const r = await axios.get(`https://site.web.api.espn.com/apis/v2/sports/soccer/${lg[0]}/standings`, { ...AX, timeout: 12000 });
        const ch = (r.data && r.data.children) || [];
        const entries = (ch[0] && ch[0].standings && ch[0].standings.entries) || [];
        if (!entries.length) throw new Error('empty');
        await sendText(sock, from, renderStandings(lg[0], lg[1], entries), msg);
    } catch {
        await sendText(sock, from, '❌ ما قدرت أجيب الترتيب هسه، جرب تاني بعد شوية', msg);
    }
}

// ── شعار فريق (.شعار <فريق>) ──
// بيجيب شعار الفريق (صورته الرسمية) من ESPN — الترتيب بتاع كل دوري فيه رابط
// الشعار (logos[0].href). البحث بالاسم العربي (عبر خريطة AR_TEAMS) أو الإنجليزي
// أو الاختصار (LIV).
function findTeamEnByAr(arName) {
    const nn = normalizeArabicName(arName);
    for (const [en, ar] of Object.entries(AR_TEAMS)) {
        if (normalizeArabicName(ar) === nn) return en;
    }
    return null;
}
async function handleTeamLogo(sock, from, msg, q) {
    const name = (q || '').trim();
    if (!name) { await sendText(sock, from, '🛡️ *شعار فريق*\n\nاكتب اسم الفريق.\n*مثال:* .شعار ليفربول', msg); return; }
    const norm = normalizeArabicName(name);
    const enName = findTeamEnByAr(name);
    const codes = [...new Set(Object.values(MATCH_LEAGUES).map(v => v[0]))];
    const results = await Promise.allSettled(codes.map(c => axios.get(`https://site.web.api.espn.com/apis/v2/sports/soccer/${c}/standings`, { ...AX, timeout: 12000 })));
    let found = null;
    for (const r of results) {
        if (r.status !== 'fulfilled' || !r.value?.data) continue;
        for (const ch of (r.value.data.children || [])) {
            for (const e of (ch.standings?.entries || [])) {
                const t = e.team || {};
                const dn = normalizeArabicName(t.displayName || '');
                const sn = normalizeArabicName(t.shortDisplayName || '');
                const ab = String(t.abbreviation || '').toLowerCase();
                if ((enName && (t.displayName === enName || t.shortDisplayName === enName))
                    || dn === norm || sn === norm || ab === norm) { found = t; break; }
            }
            if (found) break;
        }
        if (found) break;
    }
    if (!found || !found.logos?.[0]?.href) { await sendText(sock, from, '❌ ما لقيت الفريق ده.\nجرب اسم تاني — مثال: .شعار ليفربول', msg); return; }
    const arName = arTeam(found.displayName, found.shortDisplayName);
    try {
        await sock.sendMessage(from, { image: { url: found.logos[0].href }, caption: `🛡️ *شعار ${arName}* (${found.abbreviation || ''})` }, { quoted: msg });
    } catch {
        await sendText(sock, from, '❌ ما قدرت أجيب الشعار هسه، جرب تاني بعد شوية', msg);
    }
}

// ── تفاصيل مباراة بالفريق (.مباراة/.قون/.اهداف/.تشكيلة/.تبديلات/.كروت/
// .احصائيات_المباراة <فريق> [امس]) ──
// الربط: مباريات اليوم بتوقيت الخرطوم في دورياتنا العشرة (نفس
// espnDayEvents بـ dates الصريحة)، ولو الفريق ما لعب اليوم بنشوف أمس؛
// «امس» الصريحة بتقصر البحث على أمس. بعدها ESPN summary للمباراة
// الحقيقية دي بس. أوامر عند الطلب — ما في تنبيهات تلقائية جديدة،
// والتأخير 5-12 ثانية والنوم الليلي وتفعيل المجموعات زي ما هي (بوابة
// الأوامر العامة). العرض النقي في lib/football-detail.js.
const footballDetail = createFootballDetail({ arTeam });
const FOOTBALL_DETAIL_USAGE = '⚽ *تفاصيل مباراة*\n\nاكتب اسم الفريق (مباراة اليوم، أو أمس لو ما لعب اليوم):\n.قون برشلونة — آخر قون بالصناعة والتعليق والتوقع\n.اهداف برشلونة — كل الأهداف\n.تشكيلة برشلونة • .تبديلات برشلونة\n.كروت برشلونة • .احصائيات_المباراة برشلونة\n.مباراة برشلونة امس — مباراة أمس بالذات';
async function handleFootballDetail(sock, from, msg, q, kind, deps = {}) {
    const dayEvents = deps.dayEvents || espnDayEvents;
    const fetchSummary = deps.fetchSummary || (async (code, id) => {
        const r = await axios.get(`https://site.api.espn.com/apis/site/v2/sports/soccer/${code}/summary?event=${id}`, { ...AX, timeout: 12000 });
        return r.data || null;
    });
    const isYesterday = /(^|\s)(امس|امبارح|البارحه)(\s|$)/.test(normalizeArabicName(q || ''));
    const teamQ = (q || '').trim().replace(/(^|\s)(امس|أمس|امبارح|البارحة|البارحه)(\s|$)/g, ' ').trim();
    if (!teamQ) { await sendText(sock, from, FOOTBALL_DETAIL_USAGE, msg); return; }
    const codes = [...new Set(Object.values(MATCH_LEAGUES).map(v => v[0]))];
    const today = targetDayCAT(false);
    const days = isYesterday ? [shiftDay(today, -1)] : [today, shiftDay(today, -1)];
    let found = null, anyData = false;
    for (const day of days) {
        const results = await Promise.all(codes.map(c => dayEvents(c, day)));
        if (results.some(r => r)) anyData = true;
        const entries = codes.flatMap((code, i) => (results[i] || []).map(event => ({ code, event })));
        const hit = footballDetail.findMatch(entries, teamQ);
        if (hit.status === 'ambiguous') {
            const names = hit.candidates.map(h => arTeam(h.team?.displayName, h.team?.shortDisplayName));
            await sendText(sock, from, `❌ الاسم ده بيطابق أكتر من فريق لعب ${day === today ? 'اليوم' : 'أمس'}: ${names.join('، ')}\nاكتب الاسم كامل — مثال: .قون ${names[0]}`, msg);
            return;
        }
        if (hit.status === 'ok') { found = { ...hit, day }; break; }
    }
    if (!found) {
        await sendText(sock, from, anyData
            ? `❌ ما لقيت مباراة لـ«${teamQ}» ${isYesterday ? 'أمس' : 'اليوم ولا أمس'} في الدوريات دي.\nشوف المباريات: .مباريات`
            : '❌ ما قدرت أجيب المباريات هسه، جرب تاني بعد شوية', msg);
        return;
    }
    let summary = null;
    try { summary = await fetchSummary(found.code, found.event.id); } catch {}
    const d = summary && footballDetail.parseSummary(summary);
    if (!d) { await sendText(sock, from, '❌ لقيت المباراة لكن ما قدرت أجيب تفاصيلها من المصدر هسه، جرب تاني بعد شوية', msg); return; }
    const queryTeam = arTeam(found.team?.displayName, found.team?.shortDisplayName);
    const render = {
        goal: () => footballDetail.renderLastGoal(d),
        goals: () => footballDetail.renderGoals(d),
        lineup: () => footballDetail.renderLineup(d, found.side),
        subs: () => footballDetail.renderSubs(d),
        cards: () => footballDetail.renderCards(d),
        stats: () => footballDetail.renderStats(d),
        match: () => footballDetail.renderMatch(d, queryTeam),
    }[kind] || (() => footballDetail.renderMatch(d, queryTeam));
    await sendText(sock, from, render(), msg);
}

// ── كلمات أغنية مترجمة (.كلمات <أغنية>) ──
// بيجيب كلمات الأغنية (lrclib مجاني بدون مفتاح، وبديله lyrics.ovh)
// وبترجمها عربي كاملة — الترجمة بتتقسم مقاطع صغيرة (≤380 حرف على حدود
// الأسطر) لأن MyMemory بيحد 500 حرف للطلب، وtranslateToAr بيجرب جوجل
// (clients5) لو MyMemory فشل. السطر اللي ما اترجم بيفضل إنجليزي.
async function handleSongLyrics(sock, from, msg, q) {
    const query = (q || '').trim();
    if (!query) { await sendText(sock, from, '🎵 *كلمات أغنية (ترجمة عربية)*\n\nاكتب اسم الأغنية والفنان.\n*مثال:* .كلمات Shape of You - Ed Sheeran', msg); return; }
    await react(sock, msg, '🎵');
    let track = null, artist = null, lyrics = '';
    try {
        const r = await axios.get(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`, { ...AX, timeout: 15000 });
        const hit = (r.data || []).find(h => (h.plainLyrics || '').trim());
        if (hit) { track = hit.trackName; artist = hit.artistName; lyrics = hit.plainLyrics.trim(); if (artist && track.toLowerCase().startsWith(artist.toLowerCase() + ' - ')) track = track.slice(artist.length + 3); }
    } catch {}
    if (!lyrics && query.includes(' - ')) {
        const [a, t] = query.split(' - ').map(s => s.trim());
        try {
            const r = await axios.get(`https://api.lyrics.ovh/v1/${encodeURIComponent(a)}/${encodeURIComponent(t)}`, { ...AX, timeout: 15000 });
            if ((r.data?.lyrics || '').trim()) { track = t; artist = a; lyrics = r.data.lyrics.trim(); }
        } catch {}
    }
    if (!lyrics) { await sendText(sock, from, '❌ ما لقيت كلمات الأغنية دي.\nجرب تكتب اسم الأغنية والفنان — مثال: .كلمات Shape of You - Ed Sheeran', msg); return; }
    let ar = lyrics;
    if (!/[\u0600-\u06FF]/.test(lyrics)) {
        const lines = lyrics.split('\n');
        const chunks = [];
        let cur = '';
        for (const ln of lines) {
            if ((cur + '\n' + ln).trim().length > 380 && cur.trim()) { chunks.push(cur.trim()); cur = ln; }
            else cur = cur ? cur + '\n' + ln : ln;
        }
        if (cur.trim()) chunks.push(cur.trim());
        const out = [];
        for (const c of chunks) out.push(await translateToAr(c));
        ar = out.join('\n');
    }
    const title = `🎵 *كلمات: ${track || query}${artist ? ` — ${artist}` : ''}*\n(ترجمة عربية)\n\n`;
    let body = ar.trim();
    if (body.length > 3800) body = body.slice(0, 3800).trim() + '\n… (الكلمات طويلة — دي أولها)';
    await sendText(sock, from, title + body, msg, { raw: true });   // كلمات أغنية (قد تطول): بلا إطار
}

// ── بحث جوجل (.جوجل <نص>، .بحث، .google) ──
// صفحة بحث جوجل العادية (google.com/search) ما بتدي نتائج بدون جافاسكريبت،
// فالطريقة الرسمية الوحيدة من السيرفر هي Custom Search JSON API — بتحتاج
// مفتاح (GOOGLE_API_KEY) ومعرّف محرك بحث (GOOGLE_CX) في متغيرات Hostless.
// بدونهم الأمر بيوري خطوات الإعداد. الحصة المجانية: 100 بحث/يوم.
async function handleGoogleSearch(sock, from, msg, q, isOwner, isAdmin, httpGet) {
    if (!(isOwner || isAdmin)) { await sendText(sock, from, '🔒 الأمر ده للمالك والمشرفين بس', msg); return; }
    if (!q) { await sendText(sock, from, '❌ مثال: .جوجل ليفربول', msg); return; }
    const gKey = process.env.GOOGLE_API_KEY, gCx = process.env.GOOGLE_CX;
    if (!gKey || !gCx) {
        await sendText(sock, from, `🔍 *بحث جوجل محتاج إعداد مرة واحدة:*\n\n1. افتح: programmablesearchengine.google.com\n   • اعمل محرك بحث جديد (أي اسم، وخلّي "Search the entire web" شغال)\n   • انسخ الـ Search engine ID — ده الـ CX\n2. افتح: console.cloud.google.com\n   • فعّل Custom Search API\n   • اعمل API key وانسخه\n3. في Hostless → التطبيق → Environment Variables:\n   GOOGLE_API_KEY = المفتاح\n   GOOGLE_CX = الـ Search engine ID\n   وبعدها Restart\n\nلحد ما يتظبط، استخدم .تصفح (بحث DuckDuckGo شغال طوالي).`, msg);
        return;
    }
    await react(sock, msg, '🔍');
    try {
        const get = httpGet || axios.get;
        const r = await get('https://www.googleapis.com/customsearch/v1', { params: { key: gKey, cx: gCx, q, hl: 'ar', num: 5 }, timeout: 15000 });
        const items = r.data?.items || [];
        if (!items.length) { await sendText(sock, from, `🔍 ما لقيت نتائج عن: ${q}`, msg); return; }
        const out = items.slice(0, 5).map((it, i) => `${i + 1}. *${(it.title || '').trim()}*\n${it.link || ''}${it.snippet ? `\n${String(it.snippet).replace(/\s+/g, ' ').trim().slice(0, 200)}` : ''}`);
        await sendText(sock, from, `🔍 *نتائج جوجل عن: ${q}*\n\n${out.join('\n\n')}`, msg);
    } catch (e) {
        const st = e?.response?.status;
        await sendText(sock, from, st === 403 ? '❌ مفتاح جوجل أو الـ CX ما صح — راجع المتغيرات في Hostless' : '❌ ما قدرت أجيب نتائج جوجل هسه، جرب تاني بعد شوية', msg);
    }
}

// ── تنظيف الرام (.تنظيف_الرام) — للمالك بس ──
// مستويان:
//  - soft (العادي): بيمسح الرسائل القديمة من كاش منع الحذف/التعديل (أكبر مستهلك
//    للرام: لحد 1000 رسالة لكل جلسة، وبعضها فيه وسائط) ويخلي أحدث 200 رسالة بس،
//    ويمسح الأصوات المنتهية (>5 دقائق) والألعاب البايظة (>10 دقائق).
//  - hard (الحالة الصعبة): فوق ده بيمسح الكاش كله + كل الألعاب النشطة + كل
//    الأصوات المحفوظة. الإعدادات والنقاط ما بتتمسح أبداً (محفوظة في ملفات).
// التنظيف الدوري: كل 60 ثانية بيتفحص الرام؛ لو وصلت حد RAM_SOFT_MB (افتراضي
// 200 من 256MB) بينظف soft، ولو وصلت RAM_HARD_MB (افتراضي 230) بينظف hard.
// لو نود شغال بـ --expose-gc بيفرض جمع القمامة عشان رقم الذاكرة بعد التنظيف يكون حقيقي.
const RAM_SOFT_MB = Number(process.env.RAM_SOFT_MB || 200);
const RAM_HARD_MB = Number(process.env.RAM_HARD_MB || 230);
const RAM_CACHE_KEEP = 200;
function fmtMB(b) { return (b / 1048576).toFixed(1); }
function cleanRamCaches(level) {
    let droppedMsgs = 0, droppedGames = 0, droppedVoices = 0;
    const now = Date.now();
    for (const m of sessionCaches.values()) {
        if (level === 'hard') { droppedMsgs += m.size; m.clear(); }
        else if (m.size > RAM_CACHE_KEEP) {
            const drop = m.size - RAM_CACHE_KEEP;
            for (const key of [...m.keys()].slice(0, drop)) m.delete(key);
            droppedMsgs += drop;
        }
    }
    msgCache.clear();
    for (const [k, v] of pendingStickerVoice) {
        if (level === 'hard' || (v && v.savedAt && now - v.savedAt > 5 * 60 * 1000)) { pendingStickerVoice.delete(k); droppedVoices++; }
    }
    for (const [k, g] of activeGames) {
        if (level === 'hard' || (g && g.startedAt && now - g.startedAt > 10 * 60 * 1000)) {
            try { if (g.timer) clearTimeout(g.timer); } catch {}
            activeGames.delete(k); droppedGames++;
        }
    }
    if (typeof global.gc === 'function') { try { global.gc(); } catch {} }
    return { droppedMsgs, droppedGames, droppedVoices };
}
function autoCleanRam() {
    const rssMB = process.memoryUsage().rss / 1048576;
    if (rssMB < RAM_SOFT_MB) return;
    const level = rssMB >= RAM_HARD_MB ? 'hard' : 'soft';
    const before = process.memoryUsage();
    const r = cleanRamCaches(level);
    const after = process.memoryUsage();
    console.log(`[RAM-AUTO] ${level} clean at RSS ${fmtMB(before.rss)}MB: dropped ${r.droppedMsgs} msgs, ${r.droppedGames} games, ${r.droppedVoices} voices → RSS ${fmtMB(after.rss)}MB, heap ${fmtMB(after.heapUsed)}MB`);
    if (after.rss / 1048576 >= RAM_HARD_MB) console.log(`[RAM-AUTO] WARNING: RSS still >= ${RAM_HARD_MB}MB after hard clean — restart may be needed`);
}
// المراقبة الدورية: مرة واحدة لكل عملية، كل 60 ثانية (unref عشان ما تمنع إيقاف العملية).
if (!global.__awaisRamWatch) {
    global.__awaisRamWatch = setInterval(() => { try { autoCleanRam(); } catch {} }, 60 * 1000);
    if (global.__awaisRamWatch.unref) global.__awaisRamWatch.unref();
}
// ── مواصفات حقيقية (.إحصائيات / .تنظيف_الرام) ──
// حد الرام الفعلي للحاوية من cgroup (Hostless بيدي 256MB) — مش رقم ثابت
function getContainerMemLimitMB() {
    try {
        const v2 = fs.readFileSync('/sys/fs/cgroup/memory.max', 'utf8').trim();
        if (v2 && v2 !== 'max') { const n = Number(v2); if (n > 0) return n / 1048576; }
    } catch {}
    try {
        const v1 = fs.readFileSync('/sys/fs/cgroup/memory/memory.limit_in_bytes', 'utf8').trim();
        const n = Number(v1);
        if (n > 0 && n < 1e15) return n / 1048576;
    } catch {}
    return null;
}
function fmtUptimeSec(s) {
    s = Math.floor(s);
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return d ? `${d} يوم و${h} ساعة` : h ? `${h} ساعة و${m} دقيقة` : `${m} دقيقة`;
}
// استدعاء جامع القمامة (GC) الحقيقي — بيرجع true لو اشتغل
function forceGC() {
    try {
        if (typeof global.gc === 'function') { global.gc(); return true; }
    } catch {}
    try {
        // لو البوت ما اتشغل بـ --expose-gc: فعّلها من v8 وشغلها في سياق جديد
        const v8 = require('v8'), vm = require('vm');
        v8.setFlagsFromString('--expose-gc');
        const gc = vm.runInNewContext('gc');
        if (typeof gc === 'function') { gc(); return true; }
    } catch {}
    return false;
}

async function handleCleanRam(sock, from, msg, isOwner) {
    if (!isOwner) { await sendText(sock, from, '🔒 الأمر ده للمالك بس', msg); return; }
    const before = process.memoryUsage();
    const r = cleanRamCaches('soft');
    const gcRan = forceGC();
    await new Promise(res => setTimeout(res, 300)); // مهلة لـ V8 يرجع الذاكرة للنظام
    const after = process.memoryUsage();
    const freedRSS = (before.rss - after.rss) / 1048576;
    const freedHeap = (before.heapUsed - after.heapUsed) / 1048576;
    let out = `🧹 *تنظيف الرام*\n\n`;
    out += `🗑️ رسائل قديمة اتمسحت: ${r.droppedMsgs} (خليت أحدث ${RAM_CACHE_KEEP} لكل جلسة)\n`;
    out += `🎮 ألعاب بايظة اتمسحت: ${r.droppedGames} • 🎙️ أصوات منتهية: ${r.droppedVoices}\n`;
    out += `🎮 ألعاب نشطة: ${activeGames.size} (ما اتمسحت) • 🎙️ أصوات محفوظة: ${pendingStickerVoice.size}\n`;
    out += `🧹 جامع القمامة (GC): ${gcRan ? 'اشتغل ✅' : 'غير مفعّل ❌ (شغّل البوت بـ --expose-gc)'}\n\n`;
    out += `💾 قبل: RSS ${fmtMB(before.rss)} MB (Heap: ${fmtMB(before.heapUsed)} MB)\n`;
    out += `💾 بعد: RSS ${fmtMB(after.rss)} MB (Heap: ${fmtMB(after.heapUsed)} MB)\n`;
    if (freedRSS > 0.5) out += `✅ اتوفرت ${freedRSS.toFixed(1)} MB من الرام\n`;
    else if (freedHeap > 0.5) out += `✅ اتوفرت ${freedHeap.toFixed(1)} MB من الـ Heap (الرام الكلية هتتحرر لما يحتاجها النظام)\n`;
    else out += `ℹ️ ما في ذاكرة زيادة تتحرر هسه — الرام أصلاً نظيفة\n`;
    out += `\n⚙️ التنظيف التلقائي شغال: بينظف لما الرام توصل ${RAM_SOFT_MB}MB، وتنظيف قوي عند ${RAM_HARD_MB}MB`;
    await sendText(sock, from, out, msg);
}

// ── إحصائيات البوت (.إحصائيات) ──
const BOT_STATS = { startedAt: Date.now(), messages: 0, commands: 0 };
async function handleStats(sock, from, msg, sessionChatId) {
    const mem = process.memoryUsage();
    const cpus = os.cpus();
    const cpu = cpus[0] || {};
    const limitMB = getContainerMemLimitMB() || 256;
    const rssMB = mem.rss / 1048576;
    const settings = getSessionSettings(sessionChatId);
    const activeGroups = Array.isArray(settings.activeGroups) ? settings.activeGroups.length : 0;
    let cachedMsgs = 0;
    for (const m of sessionCaches.values()) cachedMsgs += m.size;
    let pendRem = 0;
    for (const l of reminders.values()) pendRem += l.length;
    const out = decoBox('📊 إحصائيات البوت',
        `🖥️ المعالج: ${cpu.model || 'غير معروف'}\n` +
        `⚙️ الأنوية: ${cpus.length} • السرعة: ${cpu.speed ? cpu.speed + ' MHz' : '—'} • الحمل: ${os.loadavg().map(x => x.toFixed(2)).join(' / ')}\n` +
        `💻 النظام: ${os.platform()} ${os.arch()} • Node ${process.version}\n` +
        `💾 رام الجهاز: ${fmtMB(os.totalmem() - os.freemem())} / ${fmtMB(os.totalmem())} MB (فاضي: ${fmtMB(os.freemem())} MB)\n` +
        `🤖 رام البوت: ${fmtMB(mem.rss)} / ${limitMB.toFixed(0)} MB (${Math.round(rssMB / limitMB * 100)}%) — Heap: ${fmtMB(mem.heapUsed)} / ${fmtMB(mem.heapTotal)} MB\n` +
        `⏱️ مدة التشغيل: ${menuRuntime()} (النظام: ${fmtUptimeSec(os.uptime())})\n` +
        `💬 رسائل مستلمة: ${BOT_STATS.messages}\n⌨️ أوامر: ${BOT_STATS.commands}\n👥 مجموعات مفعلة: ${activeGroups}\n🎮 ألعاب نشطة: ${activeGames.size}\n🗂️ رسائل محفوظة (منع الحذف): ${cachedMsgs}\n⏰ تذكيرات معلقة: ${pendRem}\n🧹 التنظيف التلقائي: عند ${RAM_SOFT_MB}MB (قوي عند ${RAM_HARD_MB}MB)`);
    await sendText(sock, from, out, msg);
}

// ── التذكير (.تذكير) ──
// .تذكير 10د اشرب موية | .تذكير 1ساعة الاجتماع | .تذكير 30ث اختبار
// .تذكير (بدون شي) يعرض المعلقة؛ .تذكير إلغاء يلغي كل التذكيرات في المحادثة.
// أقصى مدة 24 ساعة، وأقصى 10 تذكيرات معلقة لكل محادثة. التذكيرات في الذاكرة
// بس — بتضيع لو البوت اتعاد تشغيله.
const reminders = new Map(); // chatJid -> [{ timer, text, at }]
function parseRemindTime(s) {
    const m = String(s || '').trim().match(/^(\d+(?:\.\d+)?)\s*(ث|ثانية|ثواني|د|دقيقة|دقائق|س|ساعة|ساعات)?$/);
    if (!m) return null;
    const n = parseFloat(m[1]);
    const u = m[2] || 'د';
    const mult = u.startsWith('ث') ? 1000 : u.startsWith('د') ? 60000 : 3600000;
    return Math.round(n * mult);
}
// مدة بالعربي مع الجمع الصحيح (3-10: ثواني/دقائق/ساعات، غيرها: ثانية/دقيقة/ساعة)
function fmtDurationAr(ms) {
    if (ms < 60000) { const s = Math.round(ms / 1000); return (s >= 3 && s <= 10) ? `${s} ثواني` : `${s} ثانية`; }
    const mins = ms / 60000;
    if (mins < 60) { const m = Math.round(mins); return (m >= 3 && m <= 10) ? `${m} دقائق` : `${m} دقيقة`; }
    const h = Math.round((mins / 60) * 10) / 10;
    return (h >= 3 && h <= 10) ? `${h} ساعات` : `${h} ساعة`;
}
// نطق نص عربي رسالة صوتية (Google TTS) — .صوت ولونا قولي بصوتك
async function sendTts(sock, from, msg, q) {
    try {
        const ttsParsed = atlasExtra.parseTtsLang(q);
        const text = (ttsParsed.text || q).slice(0, 600);
        const words = text.split(/\s+/);
        const chunks = [];
        let cur = '';
        for (const w of words) {
            if ((cur + ' ' + w).trim().length > 180) { if (cur) chunks.push(cur); cur = w; }
            else cur = (cur + ' ' + w).trim();
        }
        if (cur) chunks.push(cur);
        const bufs = [];
        for (const c of chunks) {
            const r = await axios.get(atlasExtra.ttsUrl(c, ttsParsed.code || 'ar'), { ...AX, responseType: 'arraybuffer', timeout: 15000 });
            const b = Buffer.from(r.data);
            if (b.length > 1000) bufs.push(b);
        }
        if (!bufs.length) throw new Error('no audio');
        await sock.sendMessage(from, { audio: Buffer.concat(bufs), mimetype: 'audio/mpeg', ptt: true }, { quoted: msg });
    } catch { await sendText(sock, from, '❌ ما قدرت أنطق النص هسه، جرب تاني بعد شوية', msg); }
}

async function handleRemind(sock, from, msg, q) {
    const args = (q || '').trim().split(/\s+/).filter(Boolean);
    const list = reminders.get(from) || [];
    if (!args.length) {
        if (!list.length) {
            await sendText(sock, from, '⏰ *تذكير*\n\nما في تذكيرات معلقة هسه.\n*الاستعمال:* .تذكير 10د اشرب موية\nالوحدات: ث (ثواني)، د (دقائق)، س (ساعات) — أقصى مدة 24 ساعة\nملحوظة: التذكيرات بتضيع لو البوت اتعاد تشغيله', msg);
            return;
        }
        const lines = list.map((r, i) => `${i + 1}. بعد ${Math.max(1, Math.round((r.at - Date.now()) / 60000))} دقيقة — ${r.text}`);
        await sendText(sock, from, `⏰ *تذكيرات معلقة*\n\n${lines.join('\n')}\n\nللإلغاء: .تذكير إلغاء`, msg);
        return;
    }
    if (args[0] === 'الغاء' || args[0] === 'إلغاء') {
        for (const r of list) { try { clearTimeout(r.timer); } catch {} }
        reminders.delete(from);
        await sendText(sock, from, '✅ اتلغت كل التذكيرات في المحادثة دي', msg);
        return;
    }
    const ms = parseRemindTime(args[0]);
    const text = args.slice(1).join(' ').trim();
    if (!ms || ms < 5000 || ms > 24 * 3600 * 1000 || !text) {
        await sendText(sock, from, '❌ صيغة غلط.\n*مثال:* .تذكير 10د اشرب موية\nالوحدات: ث، د، س — أقصى مدة 24 ساعة', msg);
        return;
    }
    if (list.length >= 10) { await sendText(sock, from, '❌ عندك 10 تذكيرات معلقة — الغيها أول (.تذكير إلغاء)', msg); return; }
    const when = fmtDurationAr(ms);
    const timer = setTimeout(async () => {
        const l = reminders.get(from) || [];
        const idx = l.findIndex(r => r.timer === timer);
        if (idx >= 0) l.splice(idx, 1);
        if (isWhatsAppNight(from)) return; // تذكير وقته بالليل: بيتلغي بصمت، ما بيصحي واتساب ولا بيتراكم للصباح
        try { await sock.sendMessage(from, { text: `⏰ *تذكير!*\n\n${text}` }); } catch {}
    }, ms);
    list.push({ timer, text, at: Date.now() + ms });
    reminders.set(from, list);
    await sendText(sock, from, `✅ تمام، حأذكرك بعد ${when}: ${text}`, msg);
}

// ── ISLAMIC ───────────────────────────────────────
// Normalize an Arabic name for comparison: strip tashkeel/diacritics, unify alef forms, ى→ي, ة→ه
function normalizeArabicName(s) {
    return (s || '')
        .replace(/[ً-ٰٟۖ-ۭ]/g, '')
        .replace(/ـ/g, '')
        .replace(/[إأآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

// Find a surah by its Arabic name exactly as typed (with or without the leading ال, e.g. الأنفال or انفال).
// Returns the surah entry only when exactly one surah matches, otherwise null.
function findSurahByArabicName(typed) {
    const t = normalizeArabicName(typed);
    if (!t) return null;
    const tNoAl = t.startsWith('ال') ? t.slice(2) : t;
    const hits = QURAN_SURAHS.filter(s => {
        const n = normalizeArabicName(s.ar);
        const nNoAl = n.startsWith('ال') ? n.slice(2) : n;
        return t === n || tNoAl === nNoAl;
    });
    return hits.length === 1 ? hits[0] : null;
}

async function handleSurah(sock, from, msg, query) {
    if (!query) {
        await sendText(sock, from, '❌ اكتب رقم السورة أو اسمها!\n*مثال:* .سورة 1 أو .سورة الفاتحة\nلعرض كل السور اكتب: .قائمة_السور', msg);
        return;
    }
    let surah = null;
    const num = parseInt(query);
    if (!isNaN(num) && num >= 1 && num <= 114) {
        surah = QURAN_SURAHS.find(s => s.num === num);
    } else {
        const q = query.toLowerCase().replace(/[^a-z0-9]/g, '');
        surah = QURAN_SURAHS.find(s => s.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(q) || s.ar.includes(query));
    }
    if (!surah) {
        await sendText(sock, from, '❌ لم يتم العثور على السورة. اكتب .قائمة_السور لعرض سور القرآن كلها', msg);
        return;
    }

    try {
        await react(sock, msg, '🫀');
        // Arabic text only — no translation
        const arRes = await axios.get(`https://api.alquran.cloud/v1/surah/${surah.num}`, AX);
        const arData = arRes.data?.data;
        if (!arData) throw new Error('API fail');

        let text = `🫀 *سورة ${surah.ar}*\n📖 رقم السورة: ${surah.num} | عدد الآيات: ${arData.numberOfAyahs}\n\n`;

        // Send first ayahs or summary if long
        const maxAyah = Math.min(arData.ayahs.length, 8);
        for (let i = 0; i < maxAyah; i++) {
            const a = arData.ayahs[i];
            text += `*${a.numberInSurah}.* ${a.text}\n\n`;
        }
        if (arData.ayahs.length > maxAyah) {
            text += `\n... +${arData.ayahs.length - maxAyah} آية أخرى\nلعرض آية معينة اكتب: .آية ${surah.num}:1`;
        }
        text += `\n${CONFIG.POWERED_BY}`;

        // Split if too long
        if (text.length > 4000) {
            await sock.sendMessage(from, { text: text.slice(0, 4000) }, { quoted: msg });
            await sock.sendMessage(from, { text: text.slice(4000) + CONFIG.BOT_FOOTER }, { quoted: msg });
        } else {
            await sock.sendMessage(from, { text }, { quoted: msg });
        }
    } catch (e) {
        await sendText(sock, from, '❌ حدث خطأ أثناء جلب السورة، حاول مرة أخرى لاحقاً', msg);
    }
}

async function handleSurahList(sock, from, msg, query) {
    const PER_PAGE = 30;
    const totalPages = Math.ceil(QURAN_SURAHS.length / PER_PAGE);
    const raw = (query || '').trim();
    let page = 1;
    if (raw) {
        if (!/^\d+$/.test(raw) || parseInt(raw) < 1 || parseInt(raw) > totalPages) {
            await sendText(sock, from, `❌ رقم صفحة غير صحيح — الصفحات من 1 إلى ${totalPages}\n*مثال:* .سور 2`, msg);
            return;
        }
        page = parseInt(raw);
    }
    const slice = QURAN_SURAHS.slice((page - 1) * PER_PAGE, page * PER_PAGE);
    let text = `🫀 *سور القرآن الكريم — صفحة ${page} من ${totalPages}*\n`;
    for (let i = 0; i < slice.length; i += 3) {
        text += slice.slice(i, i + 3).map(s => `${s.num}. ${s.ar}`).join(' • ') + '\n';
    }
    text += `لعرض سورة اكتب: .سورة <الاسم أو الرقم>`;
    text += page < totalPages
        ? `\nاكتب .سور ${page + 1} لعرض الباقي (${page} من ${totalPages})`
        : `\n(${page} من ${totalPages}) — آخر صفحة`;
    text += `\n\n${CONFIG.POWERED_BY}`;
    await sendText(sock, from, text, msg, { raw: true });   // ديني: بلا إطار
}

async function handleAyat(sock, from, msg, query) {
    // format 2:255 or 36:1
    const m = (query || '').match(/(\d+)[:\s]+(\d+)/);
    if (!m) {
        await sendText(sock, from, '❌ الصيغة: .آية <رقم السورة>:<رقم الآية>\n*مثال:* .آية 2:255', msg);
        return;
    }
    const sn = parseInt(m[1]), an = parseInt(m[2]);
    try {
        const r = await axios.get(`https://api.alquran.cloud/v1/ayah/${sn}:${an}/editions/quran-uthmani`, AX);
        const data = r.data?.data;
        const ar = Array.isArray(data) ? data[0] : data;
        if (!ar?.text) throw new Error('Not found');
        const surahAr = (QURAN_SURAHS.find(s => s.num === sn) || {}).ar || '';
        const text = `🫀 *سورة ${surahAr} — الآية ${an}*\n\n${ar.text}\n\n${CONFIG.POWERED_BY}`;
        await sock.sendMessage(from, { text }, { quoted: msg });
    } catch (e) {
        await sendText(sock, from, '❌ لم يتم العثور على الآية، تأكد من رقم السورة والآية', msg);
    }
}

async function handleQuranAudio(sock, from, msg, num) {
    const n = parseInt(num);
    if (!n || n < 1 || n > 114) {
        await sendText(sock, from, '❌ اكتب رقم السورة من 1 إلى 114\n*مثال:* .صوت_القرآن 36', msg);
        return;
    }
    // Use everyayah or similar free source
    const audioUrl = `https://cdn.islamic.network/quran/audio/128/ar.alafasy/${n}.mp3`; // may not be exact, adjust
    try {
        await react(sock, msg, '🎧');
        await sock.sendMessage(from, {
            audio: { url: audioUrl },
            mimetype: 'audio/mpeg',
            ptt: false,
            caption: `🎧 تلاوة سورة ${(QURAN_SURAHS.find(s => s.num === n) || {}).ar || n}\n${CONFIG.POWERED_BY}`
        }, { quoted: msg });
    } catch (e) {
        await sendText(sock, from, `❌ تعذّر إرسال التلاوة، حاول لاحقاً`, msg);
    }
}

// ── قصص الأنبياء والسيرة النبوية ──────────────────
// ملخصات عربية موثوقة: قصص الأنبياء من القرآن الكريم مع ذكر مصادرها،
// وأحداث السيرة من كتب السيرة النبوية (ليست نصوصاً قرآنية) مع الإشارة لما ارتبط بها في القرآن.
function normAr(s) {
    return String(s || '')
        .replace(/[ً-ٰٟ]/g, '')
        .replace(/[إأآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/ؤ/g, 'و')
        .replace(/ئ/g, 'ي')
        .replace(/[^ء-يٮ-ۓa-z0-9 ]/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function findStoryEntry(list, query) {
    const nq = normAr(query).replace(/^قصه /, '').trim();
    if (!nq) return null;
    for (const e of list) {
        const keys = [e.name, ...(e.aliases || [])].map(normAr);
        if (keys.includes(nq)) return e;
    }
    for (const e of list) {
        const keys = [e.name, ...(e.aliases || [])].map(normAr);
        if (keys.some(k => k.length >= 3 && (nq.includes(k) || k.includes(nq)))) return e;
    }
    return null;
}

const PROPHET_STORIES = [
    { name: 'آدم', aliases: ['ادم', 'أبو البشر'],
      body: `خلق الله آدم من طين ونفخ فيه من روحه، وعلّمه الأسماء كلها، ثم عرضهم على الملائكة فعجزوا عنها، فأسجد الله الملائكة لآدم فسجدوا إلا إبليس أبى واستكبر وكان من الكافرين.
أسكن الله آدم وزوجته الجنة وأباح لهما كل شيء إلا شجرة واحدة نهاهما أن يقرباها، فوسوس لهما الشيطان حتى أكلا منها فبدت لهما سوآتهما وطفقا يخصفان عليهما من ورق الجنة.
فتلقى آدم من ربه كلمات فتاب عليه إنه هو التواب الرحيم، ثم أهبطهما إلى الأرض وجعل آدم خليفة فيها، ووعده أن من اتبع هداه فلا خوف عليهم ولا هم يحزنون.`,
      src: 'البقرة 30-39، الأعراف 11-25، الحجر 26-44، طه 115-124، ص 71-85' },
    { name: 'نوح', aliases: ['نوح'],
      body: `دعا نوح قومه إلى عبادة الله وحده ولبث فيهم ألف سنة إلا خمسين عاماً، يدعوهم ليلاً ونهاراً وسراً وجهاراً، فلم يزدهم دعاؤه إلا فراراً وكذّبوه واتهموه بالضلال.
أوحى الله إليه أن اصنع الفلك بأعيننا ووحينا، ولا يخاطب ربه في الذين ظلموا إنهم مغرقون، وأمره أن يحمل فيها من كل زوجين اثنين وأهله ومن آمن معه.
فار التنور وجاء الطوفان، فنجّى الله نوحاً ومن معه في الفلك المشحون، وأغرق الذين كذبوا بآياته، وكان فيهم ابن نوح الذي قال سآوي إلى جبل يعصمني من الماء، فقال لا عاصم اليوم من أمر الله إلا من رحم، وحال بينهما الموج فكان من المغرقين.
واستوت السفينة على الجودي، وقيل بعداً للقوم الظالمين، وجعل الله ذرية نوح هم الباقين.`,
      src: 'هود 25-49، سورة نوح كاملة، المؤمنون 23-30، العنكبوت 14، القمر 9-16' },
    { name: 'هود', aliases: ['هود'],
      body: `أرسل الله هوداً إلى عاد، قومٍ زادهم الله بسطة في الخلق، كانوا يبنون بكل ريع آية يعبثون ويتخذون مصانع لعلهم يخلدون، وإذا بطشوا بطشوا جبارين.
دعاهم هود أن يعبدوا الله ويتقوه ويتركوا الاستكبار، فقالوا سواء علينا أوعظت أم لم تكن من الواعظين، واتهموه بالسفه والكذب.
فأنجى الله هوداً والذين آمنوا معه برحمة منه، وقطع دابر الذين كذبوا بآياته، وأهلك عاداً بريح صرصر عاتية سخرها عليهم سبع ليال وثمانية أيام حسوماً فترى القوم فيها صرعى كأنهم أعجاز نخل خاوية.`,
      src: 'الأعراف 65-72، هود 50-60، الشعراء 123-140، الأحقاف 21-26، الحاقة 6-8' },
    { name: 'صالح', aliases: ['صالح'],
      body: `أرسل الله صالحاً إلى ثمود، الذين كانوا ينحتون من الجبال بيوتاً فارهين ويتخذون من سهولها قصوراً.
آتاهم الله الناقة آية مبصرة، وقال لهم صالح هذه ناقة الله لكم آية فذروها تأكل في أرض الله ولا تمسوها بسوء فيأخذكم عذاب أليم، ولها شرب يوم ولهم شرب يوم معلوم.
فاستكبر الملأ من قومه وعقروا الناقة وعتوا عن أمر ربهم وقالوا يا صالح ائتنا بما تعدنا إن كنت من المرسلين.
فأخذتهم الرجفة فأصبحوا في دارهم جاثمين، ونجّى الله صالحاً والذين آمنوا معه برحمة منه، وتولى عنهم وقال يا قوم لقد أبلغتكم رسالة ربي ونصحت لكم ولكن لا تحبون الناصحين.`,
      src: 'الأعراف 73-79، هود 61-68، الشعراء 141-159، النمل 45-53، الشمس 11-15' },
    { name: 'إبراهيم', aliases: ['ابراهيم', 'الخليل', 'خليل الله'],
      body: `نظر إبراهيم في ملكوت السماوات والأرض، فرأى كوكباً ثم القمر ثم الشمس فعلم أن الآفل لا يستحق العبادة، وتبرأ مما يعبد قومه ووجّه وجهه للذي فطر السماوات والأرض حنيفاً وما كان من المشركين.
حاجّ قومه في أصنامهم وحطّمها إلا كبيراً لهم لعلهم إليه يرجعون، فلما علموا ألقوه في النار، فقال الله يا نار كوني برداً وسلاماً على إبراهيم، وأرادوا به كيداً فجعلهم الله الأخسرين.
وهاجر إبراهيم إلى ربه، وترك من ذريته بوادٍ غير ذي زرع عند البيت المحرم، ورفع مع ابنه إسماعيل القواعد من البيت وهما يقولان ربنا تقبل منا إنك أنت السميع العليم.
ورأى إبراهيم في المنام أنه يذبح ابنه، فقال يا بني إني أرى في المنام أني أذبحك فانظر ماذا ترى، قال يا أبت افعل ما تؤمر ستجدني إن شاء الله من الصابرين، فلما أسلما وتله للجبين ناداه ربه أن يا إبراهيم قد صدقت الرؤيا، وفداه بذبح عظيم.
وبشّرته الملائكة وهو قائم يصلي في المحراب بإسحاق ومن وراء إسحاق يعقوب.`,
      src: 'الأنعام 74-90، الأنبياء 51-73، الصافات 83-113، البقرة 124-141، هود 69-76، مريم 41-50' },
    { name: 'لوط', aliases: ['لوط'],
      body: `أرسل الله لوطاً إلى قوم يعملون الخبائث، يأتون الفاحشة ما سبقهم بها من أحد من العالمين، ويقطعون السبيل ويأتون في ناديهم المنكر.
دعاهم لوط إلى تقوى الله وترك الفاحشة، فما كان جواب قومه إلا أن قالوا أخرجوا آل لوط من قريتكم إنهم أناس يتطهرون، وهددوه لئن لم ينته ليكونن من المخرجين.
وجاءت الملائكة لوطاً في صورة ضيوف حسان فسيء بهم وضاق بهم ذرعاً وجاءه قومه يهرعون إليه، فكشفت له الملائكة حقيقتها وأمرته أن يسري بأهله بقطع من الليل ولا يلتفت منهم أحد إلا امرأته.
فلما جاء أمر الله جعل عالي قريتهم سافلها وأمطر عليهم حجارة من سجيل منضود، ونجّى الله لوطاً وأهله أجمعين إلا امرأته كانت من الغابرين.`,
      src: 'الأعراف 80-84، هود 77-83، الحجر 57-77، الشعراء 160-175، العنكبوت 28-35، القمر 33-40' },
    { name: 'إسماعيل', aliases: ['اسماعيل', 'إسماعيل'],
      body: `إسماعيل هو ابن إبراهيم عليهما السلام، دعا أبوه ربه أن يهب له من الصالحين فبشّره الله بغلام حليم.
نشأ إسماعيل في مكة، ولما بلغ مع أبيه السعي شاركه في رفع قواعد البيت الحرام وهما يقولان ربنا تقبل منا إنك أنت السميع العليم، ودعوا الله أن يجعلهما مسلمين له وأن يبعث في ذريتهما رسولاً منهم.
واذكر في الكتاب إسماعيل إنه كان صادق الوعد وكان رسولاً نبياً، وكان يأمر أهله بالصلاة والزكاة وكان عند ربه مرضياً.
تنبيه: لم يُسمِّ القرآن الغلام الذي رأى إبراهيم في المنام أنه يذبحه، وقد ذهب كثير من المفسرين إلى أنه إسماعيل عليه السلام.`,
      src: 'الصافات 100-113، البقرة 125-129، مريم 54-55، الأنبياء 85-86' },
    { name: 'إسحاق', aliases: ['اسحاق', 'إسحاق'],
      body: `جاءت رسل الله من الملائكة إبراهيم بالبشرى، فبشّروه بغلام عليم هو إسحاق، وامرأته سارة قائمة فضحكت تعجباً.
قالت يا ويلتى أألد وأنا عجوز وهذا بعلي شيخاً إن هذا لشيء عجيب، قالوا أتعجبين من أمر الله رحمة الله وبركاته عليكم أهل البيت إنه حميد مجيد.
وبشّر الله إبراهيم بإسحاق ومن وراء إسحاق يعقوب، ووهب له إسحاق ويعقوب نافلة وكلاً جعل صالحين، وجعلهما أئمة يهدون بأمره.
وبارك الله على إسحاق ووصفه بأنه نبي من الصالحين، ومن ذريته جاء يعقوب وأنبياء بني إسرائيل.`,
      src: 'هود 71-73، الذاريات 24-30، الصافات 112-113، الأنبياء 72، ص 45-47' },
    { name: 'يعقوب', aliases: ['يعقوب', 'إسرائيل', 'اسرائيل'],
      body: `يعقوب عليه السلام هو إسرائيل، ابن إسحاق وحفيد إبراهيم، ومن ذريته جاء أنبياء بني إسرائيل عليهم السلام.
ابتُلي يعقوب بفراق أحب أبنائه إليه يوسف، فصبر صبراً جميلاً وابيضّت عيناه من الحزن فهو كظيم، وقال إنما أشكو بثي وحزني إلى الله وأعلم من الله ما لا تعلمون.
ونهى أبناءه أن ييأسوا من روح الله، فلما جاءه البشير وألقى قميص يوسف على وجهه ارتد بصيراً وقال ألم أقل لكم إني أعلم من الله ما لا تعلمون.
ثم اجتمع الشمل في مصر ودخل عليه أبواه فخرّوا له سجداً تحققاً لرؤيا يوسف، وأوصى يعقوب بنيه عند موته فقالوا نعبد إلهك وإله آبائك إبراهيم وإسماعيل وإسحاق إلهاً واحداً ونحن له مسلمون.`,
      src: 'سورة يوسف 4 و84-100، البقرة 132-133، الأنبياء 72-73، ص 45-47' },
    { name: 'يوسف', aliases: ['يوسف'],
      body: `رأى يوسف وهو غلام أحد عشر كوكباً والشمس والقمر له ساجدين، فقال له أبوه يا بني لا تقصص رؤياك على إخوتك فيكيدوا لك كيداً.
حسده إخوته فألقوه في غيابة الجب، فالتقطه بعض السيارة وباعوه بثمن بخس دراهم معدودة، فاشتراه عزيز مصر ونشأ في بيته.
راودته امرأة العزيز عن نفسه فقال معاذ الله إنه ربي أحسن مثواي، واستبقا الباب وقدّت قميصه من دبر، واختار يوسف السجن على ما يدعونه إليه فدخله بريئاً، ودعا فيه صاحبيه إلى توحيد الله وعبّر لهما رؤياهما.
ثم عبّر يوسف رؤيا الملك في سبع بقرات سمان يأكلهن سبع عجاف، فأخرجه الملك وبرّأه وطلب أن يجعله على خزائن الأرض إنه حفيظ عليم.
وجاءه إخوته يطلبون الطعام فعرفهم وهم له منكرون، ثم عرّفهم بنفسه وقال لا تثريب عليكم اليوم يغفر الله لكم وهو أرحم الراحمين، وأرسل قميصه فألقي على وجه أبيه فارتد بصيراً.
واجتمع الشمل في مصر وخروا له سجداً وقال يا أبت هذا تأويل رؤياي من قبل قد جعلها ربي حقاً.`,
      src: 'سورة يوسف كاملة، خاصة الآيات 4-101، والأنعام 84' },
    { name: 'أيوب', aliases: ['ايوب', 'أيوب'],
      body: `نبي الله أيوب عليه السلام ابتُلي ابتلاءً شديداً في ماله وأهله وبدنه، فلبث في بلائه سنين وهو صابر محتسب لا يزداد على طول البلاء إلا رضاً وتسليماً.
ونادى ربه أني مسني الضر وأنت أرحم الراحمين، ومسني الشيطان بنصب وعذاب، فاستجاب الله دعاءه وكشف ما به من ضر.
وقال له اركض برجلك هذا مغتسل بارد وشراب، فاغتسل وشرب فذهب عنه ضره، وآتاه الله أهله ومثلهم معهم رحمة منه وذكرى لأولي الألباب.
وقال الله فيه: إنا وجدناه صابراً نعم العبد إنه أواب، فصار أيوب مضرب المثل في الصبر على البلاء.`,
      src: 'الأنبياء 83-84، ص 41-44' },
    { name: 'شعيب', aliases: ['شعيب'],
      body: `أرسل الله شعيباً إلى أهل مدين، فقال يا قوم اعبدوا الله ما لكم من إله غيره، وأوفوا الكيل والميزان بالقسط ولا تبخسوا الناس أشياءهم ولا تعثوا في الأرض مفسدين، وبقية الله خير لكم إن كنتم مؤمنين.
قال قومه يا شعيب ما نفقه كثيراً مما تقول وإنا لنراك فينا ضعيفاً ولولا رهطك لرجمناك، وخيّروه بين أن يخرج من قريتهم هو والذين آمنوا معه أو أن يعودوا في ملتهم.
قال قد افترينا على الله كذباً إن عدنا في ملتكم بعد إذ نجانا الله منها، وتوكل على الله وطلب أن يفتح الله بينه وبين قومه بالحق وهو خير الفاتحين.
فأخذت الذين ظلموا الصيحة فأصبحوا في دارهم جاثمين، ونجّى الله شعيباً والذين آمنوا معه برحمة منه.`,
      src: 'الأعراف 85-93، هود 84-95، الشعراء 176-191، العنكبوت 36-37' },
    { name: 'موسى', aliases: ['موسى', 'كليم الله'],
      body: `وُلد موسى في زمن يذبّح فيه فرعون أبناء بني إسرائيل ويستحيي نساءهم، فأوحى الله إلى أمه أن أرضعيه فإذا خفت عليه فألقيه في اليم ولا تخافي ولا تحزني، فالتقطه آل فرعون وحرّم الله عليه المراضع حتى ردّه إلى أمه كي تقر عينها.
نشأ موسى في قصر فرعون، ثم خرج إلى مدين فسقى لابنتي الرجل الصالح وتزوج إحداهما على أن يأجره ثماني حجج.
فلما قضى الأجل وسار بأهله آنس من جانب الطور ناراً، فناداه الله إني أنا الله رب العالمين وكلّمه تكليماً، وأعطاه آيتي العصا واليد البيضاء، وأرسله إلى فرعون إنه طغى.
دعا موسى فرعون وقومه وأراهم الآيات فاستكبروا وكانوا قوماً مجرمين، فأغرق الله فرعون وجنوده في اليم أجمعين ونجّى موسى ومن معه وأورث بني إسرائيل الأرض.
وواعد الله موسى ثلاثين ليلة وأتمها بعشر فتم ميقات ربه أربعين ليلة، وتلقى الألواح فيها موعظة وتفصيلاً لكل شيء، وغضب لما وجد قومه يعبدون العجل من بعده، فألقى الألواح ثم تاب الله على من تاب منهم.`,
      src: 'القصص 3-46، طه 9-98، الأعراف 103-162، الشعراء 10-68، يونس 75-92، البقرة 49-73' },
    { name: 'هارون', aliases: ['هارون'],
      body: `هارون عليه السلام هو الأخ الأكبر لموسى، وكان أفصح منه لساناً وألين قولاً.
سأل موسى ربه حين كُلّف بالذهاب إلى فرعون: واجعل لي وزيراً من أهلي هارون أخي اشدد به أزري وأشركه في أمري، فقال الله قد أوتيت سؤلك يا موسى، ووهبه الله لأخيه من رحمته وجعله نبياً.
وحين ذهب موسى لميقات ربه استخلف هارون على بني إسرائيل، فلما عبدوا العجل قال لهم يا قوم إنما فتنتم به وإن ربكم الرحمن فاتبعوني وأطيعوا أمري، قالوا لن نبرح عليه عاكفين حتى يرجع إلينا موسى.
فلما رجع موسى عاتب أخاه فقال يا ابن أم لا تأخذ بلحيتي ولا برأسي إني خشيت أن تقول فرّقت بين بني إسرائيل، ودعا موسى: رب اغفر لي ولأخي وأدخلنا في رحمتك وأنت أرحم الراحمين.`,
      src: 'طه 29-36 و90-94، الأعراف 142 و150-151، مريم 53، القصص 34-35، الفرقان 35' },
    { name: 'داود', aliases: ['داود'],
      body: `خرج داود وهو فتى في جيش طالوت لمقاتلة جالوت وجنوده، فقتل داود جالوت وآتاه الله الملك والحكمة وعلّمه مما يشاء.
سخّر الله لداود الجبال يسبحن معه بالعشي والإشراق والطير محشورة كل له أواب، وآتاه الزبور، وألان له الحديد وعلّمه صنعة لبوس الدروع ليحصّن الناس من بأسهم.
وكان داود خليفة في الأرض يحكم بين الناس بالحق، ودخل عليه الخصمان فتسوروا المحراب فحكم بينهما، ثم علم أنما فتنه الله فاستغفر ربه وخرّ راكعاً وأناب، فغفر الله له ذلك وإن له عنده لزلفى وحسن مآب.
ووصفه الله بذي الأيد إنه أواب، وجعل الله في ذريته النبوة والكتاب.`,
      src: 'البقرة 251، ص 17-26، سبأ 10-11، الأنبياء 78-80، النمل 15-16' },
    { name: 'سليمان', aliases: ['سليمان'],
      body: `ورث سليمان أباه داود في الملك والنبوة، وقال يا أيها الناس عُلّمنا منطق الطير وأوتينا من كل شيء إن هذا لهو الفضل المبين، وحُشر له جنوده من الجن والإنس والطير فهم يوزعون.
سخّر الله له الريح تجري بأمره رخاء حيث أصاب، والشياطين كل بناء وغواص، وأسال له عين القطر، فعملت الجن بين يديه ما يشاء من محاريب وتماثيل وجفان كالجواب.
وتفقّد الطير فغاب الهدهد، ثم جاءه من سبأ بنبأ يقين عن ملكة تعبد الشمس وقومها، فأرسل إليها كتاباً أن ألا تعلوا عليّ وائتوني مسلمين، فجاءت الملكة وآمنت وأسلمت مع سليمان لله رب العالمين.
وسأل سليمان ربه: رب اغفر لي وهب لي ملكاً لا ينبغي لأحد من بعدي إنك أنت الوهاب، فأعطاه الله ما سأل، وكان عبداً شكوراً أواباً.`,
      src: 'النمل 15-44، سبأ 12-14، ص 30-40، الأنبياء 81-82' },
    { name: 'إلياس', aliases: ['الياس', 'إلياس'],
      body: `إلياس عليه السلام من المرسلين، أرسله الله إلى قوم يعبدون صنماً يسمونه بعلاً.
إذ قال لقومه ألا تتقون، أتدعون بعلاً وتذرون أحسن الخالقين، الله ربكم ورب آبائكم الأولين، فكذبوه فإنهم لمحضرون إلا عباد الله المخلصين.
فترك الله عليه في الآخرين ذكراً حسناً وقال: سلام على إل ياسين، إنا كذلك نجزي المحسنين، إنه من عبادنا المؤمنين.
وذكره الله في عداد الأنبياء الذين فضّلهم وهداهم واجتباهم وهداهم إلى صراط مستقيم.`,
      src: 'الصافات 123-132، الأنعام 85' },
    { name: 'يونس', aliases: ['يونس', 'ذو النون'],
      body: `يونس عليه السلام، وهو ذو النون، أرسله الله إلى أهل نينوى فدعاهم إلى عبادة الله فأبطأوا في الاستجابة، فذهب مغاضباً قبل أن يؤذن له بالخروج.
ركب السفينة المشحونة فاضطربت بأهلها، فساهم فوقعت القرعة عليه فكان من المدحضين، فألقي في البحر فالتقمه الحوت وهو مليم.
فنادى في الظلمات أن لا إله إلا أنت سبحانك إني كنت من الظالمين، فاستجاب الله له ونجّاه من الغم وكذلك ينجي المؤمنين، ونبذه الحوت بالعراء وهو سقيم وأنبت الله عليه شجرة من يقطين.
ثم أرسله الله إلى مائة ألف أو يزيدون فآمنوا فمتعهم الله إلى حين، وكانت أمة يونس هي الأمة التي كشف الله عنها عذاب الخزي في الحياة الدنيا لما آمنت.`,
      src: 'الأنبياء 87-88، الصافات 139-148، يونس 98، القلم 48-50' },
    { name: 'زكريا', aliases: ['زكريا'],
      body: `زكريا عليه السلام نبي من أنبياء بني إسرائيل، وكفّل مريم ابنة عمران وجعلها في المحراب، فكلما دخل عليها زكريا المحراب وجد عندها رزقاً قال يا مريم أنى لك هذا قالت هو من عند الله إن الله يرزق من يشاء بغير حساب.
هنالك دعا زكريا ربه دعاء خفياً، وقد وهن العظم منه واشتعل رأسه شيباً وكانت امرأته عاقراً، فقال رب هب لي من لدنك ذرية طيبة إنك سميع الدعاء.
فنادته الملائكة وهو قائم يصلي في المحراب أن الله يبشرك بيحيى، فقال رب أنى يكون لي غلام وقد بلغني الكبر وامرأتي عاقر قال كذلك الله يفعل ما يشاء.
وسأل ربه آية فقال آيتك ألا تكلم الناس ثلاث ليال سوياً، فخرج على قومه من المحراب فأوحى إليهم أن سبحوا بكرة وعشياً.`,
      src: 'آل عمران 37-41، مريم 2-15، الأنبياء 89-90' },
    { name: 'يحيى', aliases: ['يحيى'],
      body: `بشّر الله زكريا بابنه يحيى، وسمّاه الله بهذا الاسم الذي لم يجعل له من قبل سمياً.
وناداه الله: يا يحيى خذ الكتاب بقوة، وآتاه الحكم صبياً، وحناناً من لدنه وزكاة وكان تقياً.
كان يحيى مصدقاً بكلمة من الله وهو عيسى ابن مريم، وسيداً وحصوراً ونبياً من الصالحين.
وكان براً بوالديه ولم يكن جباراً عصياً، وسلام عليه يوم ولد ويوم يموت ويوم يبعث حياً.`,
      src: 'مريم 7-15، آل عمران 38-39، الأنعام 85، الأنبياء 90' },
    { name: 'عيسى', aliases: ['عيسى', 'المسيح', 'عيسى بن مريم', 'ابن مريم'],
      body: `عيسى ابن مريم عليه السلام، بشّرت الملائكة أمه مريم به فقالت إن الله يبشرك بكلمة منه اسمه المسيح عيسى ابن مريم وجيهاً في الدنيا والآخرة ومن المقربين.
حملت به بقدرة الله وولدته تحت جذع النخلة، فجاءت به قومها تحمله فقالوا يا مريم لقد جئت شيئاً فرياً، فأشارت إليه فتكلم في المهد قال إني عبد الله آتاني الكتاب وجعلني نبياً وجعلني مباركاً أين ما كنت.
أيّده الله بروح القدس وعلّمه الكتاب والحكمة والتوراة والإنجيل، وكان يخلق من الطين كهيئة الطير فينفخ فيه فيكون طيراً بإذن الله، ويبرئ الأكمه والأبرص ويحيي الموتى بإذن الله وينبئ الناس بما يأكلون وما يدخرون في بيوتهم.
فلما أحس عيسى من بني إسرائيل الكفر قال من أنصاري إلى الله قال الحواريون نحن أنصار الله، وتآمر المكذبون عليه ليقتلوه فنجّاه الله وقال إني متوفيك ورافعك إلي ومطهرك من الذين كفروا، وما قتلوه وما صلبوه ولكن شُبّه لهم.
وهو عبد الله ورسوله وكلمته ألقاها إلى مريم وروح منه، ومبشّر برسول يأتي من بعده اسمه أحمد.`,
      src: 'آل عمران 42-63، مريم 16-36، المائدة 110-120، النساء 156-159، الصف 6' }
];

const SEERAH_STORIES = [
    { name: 'المولد وعام الفيل', aliases: ['المولد', 'عام الفيل', 'مولد النبي', 'ولادة النبي'],
      body: `وُلد النبي محمد ﷺ في مكة المكرمة في عام الفيل، وهو العام الذي قصد فيه أبرهة الأشرم مكة بجيش عظيم فيه الفيلة لهدم الكعبة، فأهلك الله جيشه وحمى بيته الحرام، وقصّ الله خبر أصحاب الفيل في سورة الفيل.
وُلد ﷺ يتيم الأب؛ فقد توفي والده عبد الله بن عبد المطلب وهو جنين في بطن أمه آمنة بنت وهب.
أرضعته حليمة السعدية في ديار بني سعد فظهرت بركته في بيتها، ثم توفيت أمه وهو صغير، فكفله جده عبد المطلب، وبعد وفاة جده كفله عمه أبو طالب فأحاطه برعايته وحمايته حتى كبر.`,
      quran: 'سورة الفيل (105) في حادثة أصحاب الفيل' },
    { name: 'البعثة ونزول الوحي', aliases: ['البعثة', 'نزول الوحي', 'الوحي', 'بدء الوحي', 'غار حراء'],
      body: `كان النبي ﷺ قبل البعثة يخلو في غار حراء في جبل النور يتعبد ويتفكر في خلق الله.
حتى جاءه الحق وهو في الغار في شهر رمضان، فجاءه جبريل عليه السلام فقال اقرأ، قال ما أنا بقارئ، فغطّه ثم أرسله فقال اقرأ باسم ربك الذي خلق، وهي أول آيات نزلت من القرآن من سورة العلق.
رجع ﷺ بها ترجف بوادره حتى دخل على خديجة رضي الله عنها فقال زملوني زملوني، فطمأنته وقالت كلا والله ما يخزيك الله أبداً، وذهبت به إلى ورقة بن نوفل فبشّره أنه النبي الذي يأتيه الناموس الذي نزل على موسى.
ثم فتر الوحي فترة، ثم نزلت سورة المدثر فأُمر أن يقوم فينذر ويدعو الناس إلى عبادة الله، فبدأت الدعوة سراً ثم جهر بها.`,
      quran: 'سورة العلق 1-5 (أول ما نزل)، وسورة المدثر 1-7' },
    { name: 'الهجرة إلى المدينة', aliases: ['الهجرة', 'الهجرة النبوية', 'هجرة النبي'],
      body: `اشتد أذى قريش على النبي ﷺ وأصحابه، واجتمعت قريش في دار الندوة وتآمروا على قتله، فأذن الله لنبيه بالهجرة إلى يثرب التي صارت المدينة المنورة.
خرج ﷺ مع صاحبه أبي بكر الصديق رضي الله عنه، واختبآ في غار ثور ثلاث ليال وقريش تطلبهما حتى وقف المشركون على باب الغار، فقال أبو بكر لو نظر أحدهم تحت قدميه لأبصرنا، فقال ﷺ ما ظنك باثنين الله ثالثهما، فصرف الله أبصارهم عنهما.
وصل ﷺ إلى المدينة فاستقبله الأنصار بفرح عظيم، فبنى مسجده وآخى بين المهاجرين والأنصار، وكانت الهجرة بداية قيام مجتمع الإسلام ودولته، ومنها بدأ التاريخ الهجري.`,
      quran: 'سورة التوبة 40 في قصة الغار: «إذ يقول لصاحبه لا تحزن إن الله معنا»، والأنفال 30' },
    { name: 'غزوة بدر', aliases: ['بدر', 'غزوة بدر', 'معركة بدر', 'بدر الكبرى'],
      body: `وقعت غزوة بدر الكبرى في السابع عشر من رمضان في السنة الثانية للهجرة، وهي أول معركة كبرى في الإسلام، وسماها الله يوم الفرقان.
خرج المسلمون وهم ثلاثمائة وبضعة عشر رجلاً يريدون اعتراض عير قريش، فإذا هم أمام جيش قريش البالغ نحو ألف مقاتل عند ماء بدر.
نزل ﷺ بأدنى ماء من بدر، فأشار عليه الحباب بن المنذر بموضع أفضل فأخذ بمشورته، وبات ﷺ ليلة المعركة يدعو ربه ويناشده نصره.
فنصر الله المسلمين نصراً مؤزراً وأيّدهم بملائكته، وقُتل من صناديد قريش سبعون وأُسر سبعون، واستشهد من المسلمين أربعة عشر رجلاً.`,
      quran: 'سورة الأنفال تناولت أحداثها، وآل عمران 123-127' },
    { name: 'غزوة أحد', aliases: ['أحد', 'احد', 'غزوة أحد', 'غزوة احد', 'معركة أحد'],
      body: `وقعت غزوة أحد في شوال من السنة الثالثة للهجرة، حين خرجت قريش بجيش كبير للثأر من هزيمتها في بدر.
جعل النبي ﷺ خمسين من الرماة على جبل الرماة وأمرهم ألا يتركوا مواقعهم مهما كانت نتيجة المعركة.
بدأ القتال بتقدم المسلمين وانتصارهم، فلما رأى أكثر الرماة الغنائم نزلوا من الجبل مخالفين أمر النبي ﷺ، فالتف خالد بن الوليد بخيل المشركين من خلف الجبل فانقلبت المعركة على المسلمين.
استشهد يومها سبعون من الصحابة، في مقدمتهم حمزة بن عبد المطلب عم النبي ﷺ وسيد الشهداء، وجُرح ﷺ وكُسرت رباعيته وشُجّ وجهه، وكانت الغزوة ابتلاء عظيماً ودرساً خالداً في وجوب الطاعة والصبر عند الشدة.`,
      quran: 'سورة آل عمران 121-180 تناولت أحداثها ودروسها' },
    { name: 'غزوة الخندق', aliases: ['الخندق', 'الأحزاب', 'الاحزاب', 'غزوة الخندق', 'غزوة الأحزاب'],
      body: `وقعت غزوة الخندق، وتسمى غزوة الأحزاب، في شوال من السنة الخامسة للهجرة، حين تحالفت قريش وغطفان وقبائل أخرى في جيش بلغ عشرة آلاف مقاتل لاستئصال المسلمين.
أشار سلمان الفارسي رضي الله عنه بحفر خندق حول المدينة من جهتها المكشوفة، وهي خطة لم تعرفها العرب، فحفر المسلمون الخندق وشاركهم نبيهم ﷺ في الحفر في أيام شديدة البرد والجوع.
حاصر الأحزاب المدينة نحو شهر وبلغت القلوب الحناجر، ونقضت بنو قريظة عهدها مع المسلمين فعظم الخطب واشتد البلاء.
ثم أرسل الله على الأحزاب ريحاً شديدة في ليال باردة اقتلعت خيامهم وكفأت قدورهم، وأنزل جنوداً من الملائكة، فرحل الأحزاب خائبين، وقال ﷺ الآن نغزوهم ولا يغزوننا.`,
      quran: 'سورة الأحزاب 9-27' },
    { name: 'صلح الحديبية', aliases: ['الحديبية', 'صلح الحديبية', 'بيعة الرضوان'],
      body: `في ذي القعدة من السنة السادسة للهجرة خرج النبي ﷺ ومعه نحو ألف وأربعمائة من أصحابه قاصدين العمرة لا القتال، فصدّتهم قريش عن البيت عند الحديبية.
وبلغ المسلمين أن عثمان بن عفان رضي الله عنه قُتل بمكة وكان رسول النبي إليها، فدعا ﷺ أصحابه إلى البيعة تحت الشجرة فبايعوه على ألا يفروا، وهي بيعة الرضوان التي رضي الله عن أهلها.
ثم جاء سهيل بن عمرو مفاوضاً عن قريش فعُقد الصلح لعشر سنين، ومن بنوده أن يرجع المسلمون عامهم هذا ويعتمروا من العام القابل، وأن من جاء النبي من قريش مسلماً بغير إذن وليه ردّه إليهم.
بدت بعض الشروط قاسية حتى ضاق بها بعض الصحابة، لكن الله سمّاه فتحاً مبيناً؛ فقد أمن الناس واختلط بعضهم ببعض وانتشرت الدعوة، ودخل في الإسلام في سنتين أضعاف من دخلوا فيه قبل ذلك.`,
      quran: 'سورة الفتح 1-27، وفيها ذكر بيعة الرضوان (الآية 18)' },
    { name: 'فتح مكة', aliases: ['فتح مكة', 'الفتح الأعظم'],
      body: `في رمضان من السنة الثامنة للهجرة نقضت قريش صلح الحديبية بإعانة حلفائها بني بكر على خزاعة حلفاء المسلمين، فخرج النبي ﷺ إلى مكة في جيش بلغ عشرة آلاف مقاتل.
دخل ﷺ مكة فاتحاً وهو مطأطئ رأسه تواضعاً لله حتى إن ذقنه لتكاد تمس رحله، وأعلن العفو العام عن أهل مكة وقال لهم اذهبوا فأنتم الطلقاء.
وطاف بالبيت ودخل الكعبة وطهّرها من الأصنام وحطّم ما حولها من أصنام وهو يقول جاء الحق وزهق الباطل إن الباطل كان زهوقاً، وخطب في الناس مبيناً حرمة مكة وإبطال مآثر الجاهلية.
كان فتح مكة الفتح الأعظم، ودخل الناس بعده في دين الله أفواجاً وانتشر الإسلام في جزيرة العرب.`,
      quran: 'سورة النصر، وسورة الفتح' },
    { name: 'حجة الوداع', aliases: ['حجة الوداع', 'خطبة الوداع'],
      body: `في السنة العاشرة للهجرة حجّ النبي ﷺ حجته الوحيدة بعد الهجرة، وخرج معه جمع عظيم من المسلمين ليأخذوا عنه مناسكهم.
وفي يوم عرفة وقف ﷺ بعرفات وخطب في الناس خطبته الجامعة، فبيّن أن دماءهم وأموالهم وأعراضهم حرام عليهم كحرمة يومهم هذا في شهرهم هذا في بلدهم هذا، وأبطل ربا الجاهلية ودماءها، وأوصى بالنساء خيراً، وأشهدهم أنه قد بلّغ الرسالة وأدى الأمانة.
ونزل عليه في ذلك اليوم قوله تعالى: اليوم أكملت لكم دينكم وأتممت عليكم نعمتي ورضيت لكم الإسلام ديناً.
وبعد الحجة بقليل ابتدأ به مرضه ﷺ، وتوفي في المدينة المنورة في ربيع الأول من السنة الحادية عشرة للهجرة، ودُفن في حجرة عائشة رضي الله عنها حيث قبض.`,
      quran: 'سورة المائدة 3 (نزلت يوم عرفة في حجة الوداع)' }
];

async function handleStoriesList(sock, from, msg) {
    let text = '📖 *قصص الأنبياء عليهم السلام*\n';
    for (let i = 0; i < PROPHET_STORIES.length; i += 4) {
        text += PROPHET_STORIES.slice(i, i + 4).map((s, j) => `${i + j + 1}. ${s.name}`).join(' • ') + '\n';
    }
    text += `اكتب .قصة واسم النبي — *مثال:* .قصة يوسف\n\n${CONFIG.POWERED_BY}`;
    await sendText(sock, from, text, msg, { raw: true });   // ديني: بلا إطار
}

async function handleSeerahList(sock, from, msg) {
    let text = '📜 *أحداث من سيرة النبي محمد ﷺ* — من السيرة النبوية، ليست نصوصاً قرآنية\n';
    for (let i = 0; i < SEERAH_STORIES.length; i += 3) {
        text += SEERAH_STORIES.slice(i, i + 3).map((s, j) => `${i + j + 1}. ${s.name}`).join(' • ') + '\n';
    }
    text += `اكتب .سيرة واسم الحدث — *مثال:* .سيرة بدر\n\n${CONFIG.POWERED_BY}`;
    await sendText(sock, from, text, msg, { raw: true });   // ديني: بلا إطار
}

async function sendSeerahStory(sock, from, msg, s) {
    let text = `📜 *${s.name}*\n📌 *من السيرة النبوية ﷺ* — ليست نصاً قرآنياً\n\n${s.body}`;
    if (s.quran) text += `\n\n🔗 *ارتباطها بالقرآن:* ${s.quran}`;
    text += `\n\n${CONFIG.POWERED_BY}`;
    await sendText(sock, from, text, msg, { raw: true });   // ديني: بلا إطار
}

async function handleStory(sock, from, msg, query) {
    const raw = (query || '').trim();
    const seerahWords = ['محمد', 'النبي', 'النبي محمد', 'الرسول', 'رسول الله', 'السيرة', 'سيرة', 'السيرة النبوية', 'حياة النبي', 'سيرة النبي'];
    if (!raw || seerahWords.map(normAr).includes(normAr(raw))) {
        await handleSeerahList(sock, from, msg);
        return;
    }
    const p = findStoryEntry(PROPHET_STORIES, raw);
    if (p) {
        await sendText(sock, from, `📖 *قصة ${p.name} عليه السلام*\n\n${p.body}\n\n📖 *مصادر القصة في القرآن:* ${p.src}\n\n${CONFIG.POWERED_BY}`, msg, { raw: true });
        return;
    }
    const s = findStoryEntry(SEERAH_STORIES, raw);
    if (s) {
        await sendSeerahStory(sock, from, msg, s);
        return;
    }
    await sendText(sock, from, '❌ لم أجد هذه القصة.\nاكتب .قصص_الانبياء لعرض قصص الأنبياء، أو .السيرة لعرض أحداث سيرة النبي ﷺ', msg);
}

// كتب الحديث في api.hadith.gading.dev — .حديث بخاري / مسلم / ترمذي / ابو داود / نسائي / ابن ماجه
const HADITH_BOOKS = {
    'بخاري': 'bukhari', 'مسلم': 'muslim', 'ترمذي': 'tirmidhi',
    'ابو داود': 'abu-dawud', 'أبو داود': 'abu-dawud',
    'نسائي': 'nasai', 'ابن ماجه': 'ibn-majah', 'ابن ماجة': 'ibn-majah',
};
function resolveHadithBook(q) {
    const name = (q || '').trim();
    if (HADITH_BOOKS[name]) return { book: HADITH_BOOKS[name], bookAr: name };
    return { book: 'muslim', bookAr: 'مسلم' };
}

async function handleHadith(sock, from, msg, q) {
    const { book, bookAr } = resolveHadithBook(q);
    try {
        // مقطع عشوائي من 100 حديث (كل الكتب فيها أكثر من 1000 حديث)
        const start = 1 + 100 * Math.floor(Math.random() * 10);
        const r = await axios.get(`https://api.hadith.gading.dev/books/${book}?range=${start}-${start + 99}`, AX);
        const hadiths = r.data?.data?.hadiths;
        if (!hadiths?.length) throw new Error('no data');
        const h = hadiths[Math.floor(Math.random() * hadiths.length)];
        await sendText(sock, from, `📜 *حديث نبوي — صحيح ${bookAr}*\n\n${h.arab}\n\n${CONFIG.POWERED_BY}`, msg, { raw: true });
    } catch {
        // احتياطي محلي لما النت أو الـ API يفشل: أحاديث قصيرة صحيحة جاهزة في الكود
        const local = ramadan.HADITHS[Math.floor(Math.random() * ramadan.HADITHS.length)];
        if (local) {
            await sendText(sock, from, `📜 *حديث نبوي*\n\n${local.text}\n(${local.source})\n\n${CONFIG.POWERED_BY}`, msg, { raw: true });
        } else {
            await sendText(sock, from, '📜 فشل جلب الحديث. حاول مرة أخرى.', msg);
        }
    }
}

// ── أذكار (.أذكار / .أذكار صباح / .أذكار مساء / .أذكار نوم) ──
const ADHKAR = {
    'صباح': {
        title: '🌅 *أذكار الصباح*',
        items: [
            'آية الكرسي — ﴿اللَّهُ لَا إِلَهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ...﴾',
            'سورة الإخلاص والفلق والناس (3 مرات)',
            'أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ، وَالْحَمْدُ لِلَّهِ، لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ',
            'اللَّهُمَّ بِكَ أَصْبَحْنَا وَبِكَ أَمْسَيْنَا، وَبِكَ نَحْيَا وَبِكَ نَمُوتُ وَإِلَيْكَ النُّشُورُ',
            'بِسْمِ اللَّهِ الَّذِي لَا يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلَا فِي السَّمَاءِ وَهُوَ السَّمِيعُ الْعَلِيمُ (3 مرات)',
            'رَضِيتُ بِاللَّهِ رَبًّا وَبِالْإِسْلَامِ دِينًا وَبِمُحَمَّدٍ ﷺ نَبِيًّا (3 مرات)',
            'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ (100 مرة)',
            'اللَّهُمَّ عَافِنِي فِي بَدَنِي، اللَّهُمَّ عَافِنِي فِي سَمْعِي، اللَّهُمَّ عَافِنِي فِي بَصَرِي، لَا إِلَهَ إِلَّا أَنْتَ (3 مرات)',
        ],
    },
    'مساء': {
        title: '🌆 *أذكار المساء*',
        items: [
            'آية الكرسي — ﴿اللَّهُ لَا إِلَهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ...﴾',
            'سورة الإخلاص والفلق والناس (3 مرات)',
            'أَمْسَيْنَا وَأَمْسَى الْمُلْكُ لِلَّهِ، وَالْحَمْدُ لِلَّهِ، لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ',
            'اللَّهُمَّ بِكَ أَمْسَيْنَا وَبِكَ أَصْبَحْنَا، وَبِكَ نَحْيَا وَبِكَ نَمُوتُ وَإِلَيْكَ الْمَصِيرُ',
            'أَعُوذُ بِكَلِمَاتِ اللَّهِ التَّامَّاتِ مِنْ شَرِّ مَا خَلَقَ (3 مرات)',
            'بِسْمِ اللَّهِ الَّذِي لَا يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلَا فِي السَّمَاءِ وَهُوَ السَّمِيعُ الْعَلِيمُ (3 مرات)',
            'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ (100 مرة)',
        ],
    },
    'نوم': {
        title: '🌙 *أذكار النوم*',
        items: [
            'آية الكرسي — ﴿اللَّهُ لَا إِلَهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ...﴾',
            'سورة الإخلاص والفلق والناس (3 مرات)',
            'بِاسْمِكَ اللَّهُمَّ أَمُوتُ وَأَحْيَا',
            'اللَّهُمَّ أَسْلَمْتُ نَفْسِي إِلَيْكَ، وَفَوَّضْتُ أَمْرِي إِلَيْكَ، وَوَجَّهْتُ وَجْهِي إِلَيْكَ، وَأَلْجَأْتُ ظَهْرِي إِلَيْكَ، رَغْبَةً وَرَهْبَةً إِلَيْكَ، لَا مَلْجَأَ وَلَا مَنْجَا مِنْكَ إِلَّا إِلَيْكَ، آمَنْتُ بِكِتَابِكَ الَّذِي أَنْزَلْتَ وَبِنَبِيِّكَ الَّذِي أَرْسَلْتَ',
            'سُبْحَانَ اللَّهِ (33) وَالْحَمْدُ لِلَّهِ (33) وَاللَّهُ أَكْبَرُ (34)',
        ],
    },
};

async function handleAdhkar(sock, from, msg, q) {
    const w = (q || '').trim().replace(/^ال/, '');
    const key = w === 'صباح' ? 'صباح' : w === 'مساء' ? 'مساء' : (w === 'نوم' ? 'نوم' : null);
    if (!key) {
        await sendText(sock, from, '🤲 *أذكار*\n\nاختر:\n• .أذكار صباح\n• .أذكار مساء\n• .أذكار نوم', msg);
        return;
    }
    const set = ADHKAR[key];
    const lines = set.items.map((t, i) => `${i + 1}. ${t}`).join('\n\n');
    await sendText(sock, from, `${set.title}\n\n${lines}\n\n${CONFIG.POWERED_BY}`, msg, { raw: true });
}

async function handleDua(sock, from, msg) {
    const duas = [
        'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ',
        'اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَافِيَةَ',
        'رَبِّ اشْرَحْ لِي صَدْرِي'
    ];
    await sendText(sock, from, `🤲 *دعاء*\n\n${duas[Math.floor(Math.random() * duas.length)]}\n\n${CONFIG.POWERED_BY}`, msg, { raw: true });
}

// ── AWAIS TOOLS ───────────────────────────────────
async function handleGetDp(sock, from, msg) {
    let target = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0]
        || msg.message?.extendedTextMessage?.contextInfo?.participant
        || from;
    try {
        const pp = await sock.profilePictureUrl(target, 'image');
        await sock.sendMessage(from, {
            image: { url: pp },
            caption: `🖼️ الصورة الشخصية لـ @${target.split('@')[0]}\n${CONFIG.POWERED_BY}`,
            mentions: [target]
        }, { quoted: msg });
    } catch {
        await sendText(sock, from, '❌ تعذّر جلب الصورة الشخصية (خاصة أو غير مضبوطة).', msg);
    }
}

async function handleJid(sock, from, msg) {
    const target = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0]
        || msg.message?.extendedTextMessage?.contextInfo?.participant
        || msg.key.participant
        || from;
    await sendText(sock, from, `🆔 *المعرّف:* \`${target}\``, msg);
}

// ── VIEW ONCE UNLOCK (works on reply to view-once media) ──
async function handleViewOnce(sock, from, msg, emoji = '👁️') {
    try {
        await react(sock, msg, emoji);

        const context = msg.message?.extendedTextMessage?.contextInfo
            || msg.message?.imageMessage?.contextInfo
            || msg.message?.videoMessage?.contextInfo;

        const quoted = context?.quotedMessage;
        if (!quoted) {
            await sendText(sock, from, `❌ *ردّ* على صورة/فيديو/صوت بعرض واحد بهذا الأمر.\nمثال: ردّ + ${emoji}`, msg);
            return;
        }

        // Support viewOnceMessage / viewOnceMessageV2 / normal media
        let mediaMsg = quoted.viewOnceMessage?.message
            || quoted.viewOnceMessageV2?.message
            || quoted.viewOnceMessageV2Extension?.message
            || quoted;

        const type = Object.keys(mediaMsg || {})[0];
        if (!type || !['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'].includes(type)) {
            await sendText(sock, from, '❌ لا توجد وسائط قابلة للفتح في الرسالة المردود عليها.', msg);
            return;
        }

        // Download media using Baileys
        const buffer = await require('@whiskeysockets/baileys').downloadMediaMessage(
            { message: mediaMsg, key: { remoteJid: from, id: context.stanzaId || msg.key.id } },
            'buffer',
            {},
            { logger: require('pino')({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
        ).catch(() => null);

        if (!buffer) {
            // Fallback: try to re-send using url if available
            const m = mediaMsg[type];
            if (m?.url) {
                const isImg = type === 'imageMessage';
                const isVid = type === 'videoMessage';
                const isAud = type === 'audioMessage';
                if (isImg) await sock.sendMessage(from, { image: { url: m.url }, caption: `${emoji} تم الفتح\n${CONFIG.POWERED_BY}` }, { quoted: msg });
                else if (isVid) await sock.sendMessage(from, { video: { url: m.url }, caption: `${emoji} تم الفتح\n${CONFIG.POWERED_BY}` }, { quoted: msg });
                else if (isAud) await sock.sendMessage(from, { audio: { url: m.url }, mimetype: m.mimetype || 'audio/ogg; codecs=opus', ptt: !!m.ptt }, { quoted: msg });
                else await sendText(sock, from, '❌ فشل تحميل الوسائط.', msg);
                return;
            }
            await sendText(sock, from, '❌ فشل تحميل وسائط العرض الواحد.', msg);
            return;
        }

        const m = mediaMsg[type];
        const caption = `${emoji} *تم فتح العرض الواحد*\n${CONFIG.POWERED_BY}`;

        if (type === 'imageMessage') {
            await sock.sendMessage(from, { image: buffer, caption }, { quoted: msg });
        } else if (type === 'videoMessage') {
            await sock.sendMessage(from, { video: buffer, caption, mimetype: m.mimetype || 'video/mp4' }, { quoted: msg });
        } else if (type === 'audioMessage') {
            await sock.sendMessage(from, { audio: buffer, mimetype: m.mimetype || 'audio/ogg; codecs=opus', ptt: !!m.ptt }, { quoted: msg });
        } else if (type === 'stickerMessage') {
            await sock.sendMessage(from, { sticker: buffer }, { quoted: msg });
        } else {
            await sock.sendMessage(from, { document: buffer, mimetype: m.mimetype || 'application/octet-stream', fileName: m.fileName || 'unlocked.bin', caption }, { quoted: msg });
        }
    } catch (e) {
        console.log('ViewOnce error:', e.message);
        await sendText(sock, from, `❌ فشل الفتح: ${e.message}`, msg);
    }
}

// ── DPZ LAB ───────────────────────────────────────
const DP_APIS = {
    boy: 'https://api.waifu.pics/sfw/waifu', // fallback random
    girl: 'https://api.waifu.pics/sfw/waifu',
    couple: 'https://api.waifu.pics/sfw/waifu',
    anime: 'https://api.waifu.pics/sfw/waifu',
    random: 'https://picsum.photos/512'
};

async function handleDpz(sock, from, msg, type) {
    try {
        await react(sock, msg, '🧫');
        if (type === 'random') {
            await sock.sendMessage(from, {
                image: { url: `https://picsum.photos/512?random=${Date.now()}` },
                caption: `🖼️ صورة عشوائية\n${CONFIG.POWERED_BY}`
            }, { quoted: msg });
            return;
        }
        // Use waifu.pics for anime style
        const r = await axios.get('https://api.waifu.pics/sfw/waifu', AX);
        const url = r.data?.url;
        if (!url) throw new Error('no url');
        await sock.sendMessage(from, {
            image: { url },
            caption: `🖼️ صورة ${type === 'boy' ? 'شاب' : type === 'girl' ? 'فتاة' : type === 'couple' ? 'ثنائي' : 'أنمي'}\n${CONFIG.POWERED_BY}`
        }, { quoted: msg });
    } catch (e) {
        await sendText(sock, from, `❌ فشل جلب الصورة: ${e.message}`, msg);
    }
}

// ── GEMINI AI (Google free API) ───────────────────
const AI_SYSTEM = `أنت ايتاشي AI، مساعد واتساب ذكي وودود ومفيد.
تم إنشاؤك بواسطة ايتاشي.
قواعد إلزامية:
- أجب باللغة العربية دائماً، حتى لو كتب المستخدم بالإنجليزية.
- استخدم اللهجة السودانية الطبيعية إذا تحدث المستخدم باللهجة السودانية، وإلا فاستخدم العربية الفصحى السهلة.
- لا تستخدم الإنجليزية إلا للأسماء التقنية أو الأكواد أو إذا طلب المستخدم الترجمة أو الكتابة بالإنجليزية صراحةً.
- إذا سُئلت من أنشأك فأجب: أنشأني ايتاشي، المطور رقمه 249120591509.
- إذا سُئلت من أنت فأجب: أنا ايتاشي AI، مساعدك الذكي في واتساب.
- لا تدّع أنك Google أو Gemini أو ChatGPT.
- كن واضحاً ومحترماً، واجعل الإجابات مناسبة لواتساب.`;

function isIdentityQuestion(text) {
    const t = (text || '').toLowerCase();
    const whoMade = /(who made you|who created you|kisne banaya|kis ne banaya|who is your (creator|developer|owner|maker)|your creator|your developer|tumhe kisne|tune kisne)/i;
    const whoAre = /(who are you|kon ho|what are you|what's your name|what is your name|tum kaun|your name)/i;
    if (whoMade.test(t)) return 'maker';
    if (whoAre.test(t)) return 'self';
    return null;
}

// ── GEMINI MODELS ─────────────────────────────────
// Google models retire karta rehta hai, isliye ek ki jagah list use hoti hai:
// jo model band/limit pe ho bot khud agle pe chala jata hai, aur jo chal gaya wo yaad rakhta hai.
// Apna model pehle chalana ho to .env mein daalo:  GEMINI_MODEL=model-name
// تحديث 2026-12-10: جوجل أوقفت موديلات 2.5 للمستخدمين الجدد (1 ديسمبر 2026) —
// البديل الرسمي اللي جوجل نفسها سمّته في رسالة الخطأ هو gemini-3.5-flash-lite،
// وgemini-3-flash-preview احتياطي. موديلات 2.5 اتشالت من القائمة.
const GEMINI_MODELS = [
    'gemini-3.5-flash-lite',
    'gemini-3-flash-preview'
];
let geminiGoodModel = null; // last model jo kaam kiya

async function callGemini(apiKey, userText, opts) {
    opts = opts || {};
    const post = opts.httpPost || axios.post;
    // لونا بتطلب ترتيبها (الأقوى المضبوط أولاً)؛ الباقي زي ما كان
    const models = opts.models ? [...new Set((opts.exactModels ? opts.models : [...opts.models, process.env.GEMINI_MODEL, ...GEMINI_MODELS]).filter(Boolean))]
        : [...new Set([geminiGoodModel, process.env.GEMINI_MODEL, ...GEMINI_MODELS].filter(Boolean))];
    const body = {
        system_instruction: { parts: [{ text: opts.systemText || AI_SYSTEM }] },
        contents: (() => { const c = aiMemory.buildContents(opts.history || [], userText); if (opts.inlineData && c.length) c[c.length-1].parts.push({ inlineData: opts.inlineData }); return c; })(),
        generationConfig: {
            temperature: opts.temperature != null ? opts.temperature : 0.7,
            maxOutputTokens: opts.maxOutputTokens || 2048 // thinking models ke tokens bhi isi mein ginay jaate hain
        }
    };

    let lastHttpErr = null, sawEmpty = false;
    for (const model of models) {
        try {
            const r = await post(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
                body,
                { timeout: 45000, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey } }
            );
            const parts = r.data?.candidates?.[0]?.content?.parts || [];
            const reply = parts.filter(p => p && p.text && !p.thought).map(p => p.text).join('').trim();
            if (reply) {
                if (geminiGoodModel !== model) console.log('[AI] using model:', model);
                geminiGoodModel = model;
                return reply;
            }
            sawEmpty = true;
            console.log('[AI] empty reply from', model, r.data?.candidates?.[0]?.finishReason || r.data?.promptFeedback?.blockReason || '');
        } catch (e) {
            const status = e.response?.status;
            const raw = e.response?.data?.error?.message || e.message || '';
            console.log(`[AI] ${model} fail (${status || 'no response'}): ${String(raw).slice(0, 120)}`);
            if (geminiGoodModel === model) geminiGoodModel = null;
            lastHttpErr = e;
            // Key hi galat ho to doosre models try karne ka faida nahi
            if (/API key not valid|API_KEY_INVALID|API key expired/i.test(raw)) throw e;
            // الموديل متقاعد/غير متاح (حتى لو الخطأ 400) -> جرّب الموديل البعده، ما توقف
            // (خطأ "no longer available" بيجي 400، والكود القديم كان بيوقف عنده)
            const modelGone = /no longer available|not found|has been removed|deprecated|is not available|not supported/i.test(raw);
            // Model band (404) / limit (429) / permission (403) / server (5xx) -> agla model; baaki (timeout, 400) -> ruk jao
            if (!modelGone && ![403, 404, 429, 500, 502, 503, 504].includes(status)) throw e;
        }
    }
    if (lastHttpErr && !sawEmpty) throw lastHttpErr;
    return '';
}

async function handleGeminiAI(sock, from, msg, userText, sessionChatId) {
    // Fast local identity answers (no API needed)
    const idType = isIdentityQuestion(userText);
    if (idType === 'maker') {
        await sendText(sock, from, '👑 أنشأني *ايتاشي* — المطور: 249120591509.', msg);
        return;
    }
    if (idType === 'self') {
        await sendText(sock, from, '🤖 أنا *ايتاشي AI*، مساعدك الذكي في واتساب.\nأنشأني *ايتاشي*.', msg);
        return;
    }

    const apiKey = CONFIG.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '';
    if (!apiKey) {
        await sendText(sock, from, '❌ مفتاح الذكاء الاصطناعي غير مضبوط.\n\n1. أنشئ مفتاحاً من: https://aistudio.google.com/apikey\n2. أضفه في ملف الإعدادات `.env` بهذا الشكل:\nGEMINI_API_KEY=ضع_المفتاح_هنا\n3. ثم أعد تشغيل البوت.', msg);
        return;
    }

    try {
        await react(sock, msg, '🤖');
        await human.safePresence(sock, 'composing', from);

        // ذاكرة المحادثة: آخر 20 تبادلاً + الحقائق المحفوظة بأمر .تذكر
        const mem = sessionChatId ? aiMemory.loadMemory(sessionChatId, from) : { facts: [], history: [] };
        const reply = await callGemini(apiKey, userText, {
            history: mem.history,
            systemText: aiMemory.buildSystemText(AI_SYSTEM, mem),
        });

        if (!reply) {
            await sendText(sock, from, '❌ لم يصل رد من المساعد. حاول مرة أخرى.', msg);
            return;
        }
        // حفظ التبادل في الذاكرة (يُحفظ تلقائياً لكل محادثة)
        if (sessionChatId) {
            aiMemory.addTurn(sessionChatId, from, 'user', userText);
            aiMemory.addTurn(sessionChatId, from, 'model', reply);
        }

        // Split long replies for WhatsApp
        if (reply.length > 4000) {
            const chunks = reply.match(/[\s\S]{1,3900}/g) || [reply];
            for (const chunk of chunks) {
                await sock.sendMessage(from, { text: chunk }, { quoted: msg });
            }
        } else {
            await sock.sendMessage(from, { text: reply + CONFIG.BOT_FOOTER }, { quoted: msg });
        }
    } catch (e) {
        const errMsg = e.response?.data?.error?.message || e.message || 'Unknown error';
        console.log('Gemini error:', errMsg);
        if (/API key not valid|API_KEY_INVALID|API key expired/i.test(errMsg)) {
            await sendText(sock, from, '❌ مفتاح Gemini غير صالح. أنشئ مفتاحاً من:\nhttps://aistudio.google.com/apikey', msg);
        } else if (e.response?.status === 429) {
            await sendText(sock, from, '⏳ انتهت الحصة المجانية مؤقتاً. حاول مرة أخرى لاحقاً.', msg);
        } else {
            await sendText(sock, from, `❌ حدث خطأ في المساعد الذكي: ${String(errMsg).slice(0, 150)}`, msg);
        }
    }
}

// ── MAIN COMMAND HANDLER ──────────────────────────
// ── ANIME GAMES (eye guess + trivia) ──────────────
// One round per chat at a time, state kept in memory only. While a round is
// active, plain (no-prefix) messages in that chat are guesses — they are
// checked in handleCommands BEFORE the always-on AI path.
const activeGames = new Map();
const lunaLastKind = new Map(); // chatJid -> game

function normalizeAnswer(t) {
    return String(t || '')
        .toLowerCase()
        .replace(/[ً-ٰٟ]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

// مسافة ليفنشتاين — عشان اللعبة ما تتشدد في الإملاء (غلطة حرف أو حرفين مقبولة)
function levenshtein(a, b) {
    a = String(a || ''); b = String(b || '');
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const prev = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
        let cur = i, diag = prev[0];
        prev[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const tmp = prev[j];
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            prev[j] = Math.min(prev[j] + 1, cur + 1, diag + cost);
            cur = prev[j];
            diag = tmp;
        }
    }
    return prev[b.length];
}

// مطابقة مرنة: صح لو الاسم نفسه، أو جزء منه، أو قريب منه في الإملاء.
// (الأسماء القصيرة: غلطة حرف واحدة؛ الطويلة: ~20% من الحروف)
function fuzzyMatch(guess, accepted) {
    guess = normalizeAnswer(guess);
    if (!guess) return false;
    for (const a of accepted) {
        const t = normalizeAnswer(a);
        if (!t) continue;
        if (guess === t) return true;
        if (guess.length >= 3 && t.length >= 4 && (t.includes(guess) || guess.includes(t))) return true;
        // حروف ناقصة (1-2) من نفس الإجابة: كل حروف إجابة المستخدم موجودة بنفس
        // الترتيب في الإجابة الصحيحة — نفس القصد، تنحسب صح فوراً.
        if (guess.length >= 4 && t.length - guess.length >= 1 && t.length - guess.length <= 2 && isSubsequence(guess, t)) return true;
        const maxLen = Math.max(guess.length, t.length);
        const allowed = maxLen <= 3 ? 0 : maxLen <= 6 ? 1 : 2;
        if (Math.abs(guess.length - t.length) <= allowed && levenshtein(guess, t) <= allowed) return true;
    }
    return false;
}

// هل كل حروف small موجودة بنفس الترتيب في big (مع حروف ناقصة في النص)؟
function isSubsequence(small, big) {
    let j = 0;
    for (let i = 0; i < big.length && j < small.length; i++) if (big[i] === small[j]) j++;
    return j === small.length;
}

// خلط خيارات سؤال بحيث الإجابة الصحيحة ما تفضل على نفس الحرف (أ/ب/ج/د) سؤالين
// ورا بعض — المستخدم طلب "مرة أ مرة ب مرة ج مرة د".
// بترجع { options, correctIdx }؛ avoidIdx = حرف الإجابة الصحيحة في السؤال القبلي (-1 لو ما في).
function shuffleOptions(options, correct, avoidIdx) {
    const opts = [...options];
    for (let i = opts.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [opts[i], opts[j]] = [opts[j], opts[i]];
    }
    let correctIdx = opts.indexOf(correct);
    if (correctIdx < 0) return { options: opts, correctIdx };
    if (avoidIdx !== undefined && avoidIdx !== null && avoidIdx >= 0 && correctIdx === avoidIdx && opts.length > 1) {
        // بدّل الإجابة الصحيحة مع خيار تاني — الحرف بيتغير مضمون
        let other = Math.floor(Math.random() * opts.length);
        if (other === correctIdx) other = (other + 1) % opts.length;
        [opts[correctIdx], opts[other]] = [opts[other], opts[correctIdx]];
        correctIdx = other;
    }
    return { options: opts, correctIdx };
}

// أقرب مسافة إملائية بين التخمين والإجابات المقبولة — للتنبيه "قريب شديد!"
function closestDistance(guess, accepted) {
    guess = normalizeAnswer(guess);
    let best = Infinity;
    for (const a of accepted) {
        const t = normalizeAnswer(a);
        if (!t) continue;
        const d = levenshtein(guess, t);
        if (d < best) best = d;
    }
    return best;
}

// ── نظام النقاط والبنك: كل إجابة صحيحة بتدي نقط بتتخزن في بنك اللاعب ──
function getGamePoints(chatId) {
    const s = getSessionSettings(chatId);
    if (!s.gamePoints) s.gamePoints = {};
    return s.gamePoints;
}
function saveGamePoints(chatId) {
    setSessionSetting(chatId, 'gamePoints', getGamePoints(chatId));
}
function awardGamePoints(chatId, sender, amount) {
    return awardGamePointsDetailed(chatId, sender, amount).balance;
}
// مضاعف المتجر: لو عند اللاعب ✨، إجابتو الصح الجاية نقاطها ×2 والمضاعف بيستهلك
function awardGamePointsDetailed(chatId, sender, amount) {
    const e = getPlayerEntry(chatId, sender);
    const doubled = amount > 0 && shop.consume(e, 'double');
    const gained = doubled ? amount * 2 : amount;
    e.points += gained;
    saveGamePoints(chatId);
    return { balance: e.points, gained, doubled };
}
// سجل الشخص القانوني الواحد (lib/economy-identity.js): sender ممكن
// يكون معرّفاً خاماً أو كل معرّفاته المرتبطة (LID + رقم). المنقسم
// قبل الإصلاح بيندمج هنا أول ما يظهر الربط، وبيتحفظ طوالي.
function getPlayerEntry(chatId, sender) {
    const r = economy.resolveEntry(getGamePoints(chatId), sender);
    if (!r) return shop.ensureEntry({ points: 0 }); // معرّف ما شخص: لا سجل
    if (r.changed && !r.created) saveGamePoints(chatId);
    return r.entry;
}
// جرعة تسريع صاحب الرسالة شغالة؟ نفس السجل القانوني بكل معرّفاته
// (والربط المحفوظ جواه)، فالشراء في الخاص يشتغل في المجموعة والعكس.
// قراءة بس — ما بنعمل سجل جديد ولا بنعدّل مجموعة غير مفعلة.
function senderSpeedActive(chatId, sender, alt) {
    const r = economy.peekEntry(getGamePoints(chatId), [sender, ...(Array.isArray(alt) ? alt : [alt])]);
    return !!r && shop.speedRemainingMs(r.entry, human.nowMs()) > 0;
}
// تلميح المتجر (.تلميح): تلميح حقيقي من حالة اللعبة الشغالة، بدون كشف الإجابة
function hintForGame(game) {
    if (!game) return null;
    if (game.type === 'number' && game.target) {
        const lo = Math.max(1, Math.floor((game.target - 1) / 20) * 20 + 1);
        return `الرقم بين ${lo} و${Math.min(100, lo + 19)}، وهو ${game.target % 2 ? 'فردي' : 'زوجي'}`;
    }
    const q = game.type === 'quizround' ? game.questions[game.idx] : null;
    const answer = String((q && q.answer) || game.answer || '').trim();
    if (!answer) return null;
    const options = q ? q.options : game.options;
    const correctIdx = q ? q.correctIdx : game.correctIdx;
    if (Array.isArray(options) && options.length > 2 && correctIdx >= 0) {
        const wrong = options.findIndex((_, i) => i !== correctIdx);
        return `الإجابة ما هي "${options[wrong]}" — استبعدها 👀`;
    }
    const letters = answer.replace(/\s+/g, '');
    return `الإجابة بتبدأ بحرف "${answer[0]}" وعدد حروفها ${letters.length}${answer.includes(' ') ? ` (${answer.split(/\s+/).length} كلمات)` : ''}`;
}
function getGameRank(chatId, sender) {
    const pts = getGamePoints(chatId);
    const mine = economy.resolveEntry(pts, sender, { create: false });
    if (mine && mine.changed) saveGamePoints(chatId);
    const sorted = Object.entries(pts).sort((a, b) => (b[1].points || 0) - (a[1].points || 0));
    const idx = mine ? sorted.findIndex(([jid]) => jid === mine.key) : -1;
    return { rank: idx >= 0 ? idx + 1 : 0, total: sorted.length };
}
// متفاعلي المجموعات: عدّاد رسايل في إعدادات الجلسة، والحفظ مؤجل
// ثواني عشان كل رسالة في مجموعة نشيطة ما تكتب الملف من جديد.
const activitySaveTimers = new Map();
function getActivityStore(chatId) {
    const s = getSessionSettings(chatId);
    if (!s.groupActivity || typeof s.groupActivity !== 'object') s.groupActivity = {};
    return s.groupActivity;
}
function scheduleActivitySave(chatId) {
    if (activitySaveTimers.has(chatId)) return;
    const t = setTimeout(() => { activitySaveTimers.delete(chatId); setSessionSetting(chatId, 'groupActivity', getActivityStore(chatId)); }, 15000);
    if (t.unref) t.unref();
    activitySaveTimers.set(chatId, t);
}
function totalTrackedMessages(chatId, ids) {
    // عدّادات نفس الشخص بصيغ معرّف مختلفة بتتجمع، ما أول واحدة بس
    const want = new Set(economy.idsOf(ids));
    let total = 0;
    for (const g of Object.values(getActivityStore(chatId))) {
        for (const [jid, u] of Object.entries(g.users || {})) {
            if (want.has(economy.normId(jid))) total += Math.floor(Number(u.count)) || 0;
        }
    }
    return total;
}

// مسخرة خفيفة — للجولات اللي ما في زول عرفها
const GAME_ROASTS = [
    '😂 ما في زول عرفها؟ دي كانت ساهلة!',
    '🤣 يا جماعة، دي أسهل من كده ما في!',
    '😅 شكلكم نمتوا في الجولة دي',
    '🫠 الإجابة كانت قدامكم وانتو بتتفرجوا',
    '😂 لو دي صعبة عليكم، جربوا .تخمين ساهل',
    '🤡 الجولة دي راحت عليكم',
    '😴 صحيتوا ولا لسه؟ الإجابة كانت واضحة',
    '🤷 ما في زول؟ طيب الجولة الجاية أسهل',
];
const ROAST_LINES = [
    '😂 يا زول، إنت لعبت ولا جيت تتفرج؟',
    '🤣 إجاباتك كلها غلط، بس المحاولة حلوة',
    '😅 شكلك بتلعب من غير ما تشوف الصورة',
    '🫠 جرب .تخمين ساهل، يمكن تظبط معاك',
    '😂 النقط عندك صفر؟ لا لا، ده إنجاز برضو',
    '🤡 البوت عرفها وإنت لا؟ عيب عليك',
    '😂 إجابتك دي أغرب من السؤال نفسه',
    '🤣 خليك في التشجيع، اللعب ما ليك',
];

function decodeHtmlEntities(s) {
    return String(s || '')
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
        .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

// ترجمة إنجليزي → عربي — أفضل جهد، ولو فشلت يرجع النص الأصلي.
// الأساسي: MyMemory (مجاني بدون مفتاح، حد يومي)، والبديل: ترجمة جوجل (clients5، بدون مفتاح).
async function translateToAr(text) {
    const t = String(text || '').trim();
    if (!t) return t;
    if (/[\u0600-\u06FF]/.test(t)) return t;
    try {
        const r = await axios.get(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(t.slice(0, 450))}&langpair=en|ar`, { ...AX, timeout: 10000 });
        const out = r.data?.responseData?.translatedText;
        if (out && !/MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(out)) return out;
    } catch {}
    try {
        const r = await axios.get(`https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=en&tl=ar&q=${encodeURIComponent(t.slice(0, 450))}`, { ...AX, timeout: 10000 });
        let out = '';
        if (Array.isArray(r.data)) {
            out = typeof r.data[0] === 'string' ? r.data[0] : (r.data.flat(3).find(x => typeof x === 'string') || '');
        }
        if (out && out !== t) return out;
    } catch {}
    return t;
}

// ترجمة عربي → إنجليزي — عشان لعبة التخمين تقبل الإجابة بالعربي (مثلاً "لولوش" = Lelouch).
// نفس ترتيب translateToAr: MyMemory أولاً، وبعدين ترجمة جوجل (clients5).
async function translateToEn(text) {
    const t = String(text || '').trim();
    if (!t) return t;
    if (!/[\u0600-\u06FF]/.test(t)) return t;
    try {
        const r = await axios.get(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(t.slice(0, 450))}&langpair=ar|en`, { ...AX, timeout: 10000 });
        const out = r.data?.responseData?.translatedText;
        if (out && !/MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(out)) return out;
    } catch {}
    try {
        const r = await axios.get(`https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=ar&tl=en&q=${encodeURIComponent(t.slice(0, 450))}`, { ...AX, timeout: 10000 });
        let out = '';
        if (Array.isArray(r.data)) {
            out = typeof r.data[0] === 'string' ? r.data[0] : (r.data.flat(3).find(x => typeof x === 'string') || '');
        }
        if (out && out !== t) return out;
    } catch {}
    return t;
}

function endGame(chatJid) {
    const g = activeGames.get(chatJid);
    if (g) { clearTimeout(g.timer); activeGames.delete(chatJid); }
    return g;
}

async function fetchGuessCharacter() {
    // Jikan (MyAnimeList) مع إعادة المحاولة — مرات بيعلق أو بيحد من الطلبات.
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const page = 1 + Math.floor(Math.random() * 10);
            const r = await axios.get(`https://api.jikan.moe/v4/top/characters?page=${page}`, { ...AX, timeout: 15000 });
            const list = r.data?.data || [];
            if (!list.length) throw new Error('no characters');
            const ch = list[Math.floor(Math.random() * list.length)];
            const imgUrl = ch.images?.jpg?.image_url || ch.images?.jpg?.large_image_url;
            if (!imgUrl || !ch.name) throw new Error('no image');
            let anime = '';
            try {
                const full = await axios.get(`https://api.jikan.moe/v4/characters/${ch.mal_id}`, { ...AX, timeout: 10000 });
                anime = full.data?.data?.anime?.[0]?.anime?.title || '';
            } catch {}
            return { name: ch.name, nicknames: ch.nicknames || [], imgUrl, anime };
        } catch (e) {
            if (attempt < 2) await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
        }
    }
    // بديل: AniList GraphQL — استعلام واحد يجيب الاسم والصورة واسم الأنمي.
    try {
        const page = 1 + Math.floor(Math.random() * 10);
        const query = `query { Page(page: ${page}, perPage: 25) { characters(sort: FAVOURITES_DESC) { name { full } image { large } media { nodes { title { romaji } } } } } }`;
        const r = await axios.post('https://graphql.anilist.co', { query }, { ...AX, timeout: 15000 });
        const list = r.data?.data?.Page?.characters || [];
        if (!list.length) throw new Error('no characters');
        const ch = list[Math.floor(Math.random() * list.length)];
        const imgUrl = ch.image?.large;
        if (!imgUrl || !ch.name?.full) throw new Error('no image');
        return { name: ch.name.full, nicknames: [], imgUrl, anime: ch.media?.nodes?.[0]?.title?.romaji || '' };
    } catch {}
    return null;
}

// عرض اسم الشخصية بالعربي لو الترجمة جاهزة، وإلا بالإنجليزي.
function guessAnswerParts(game) {
    return {
        name: game.answerAr ? `${game.answerAr} (${game.answer})` : game.answer,
        anime: game.animeAr || game.anime || ''
    };
}

// مستويات التخمين: 'full' = ساهل (.تخمين)، 'eyes' = وسط (.تخمين 2)، 'hard' = صعب (.تخمين 3)
async function startGuessGame(sock, from, msg, mode) {
    mode = mode === 'eyes' ? 'eyes' : mode === 'hard' ? 'hard' : 'full';
    if (activeGames.has(from)) {
        await sendText(sock, from, '⏳ في لعبة شغالة هسه في المحادثة دي! جاوب على التحدي الحالي، أو اكتب .تخمين ايقاف عشان توقفها', msg);
        return;
    }
    if ((mode === 'eyes' || mode === 'hard') && !Jimp) {
        await sendText(sock, from, '❌ المستوى ده ما متاح هسه، جرب .تخمين للصورة الكاملة', msg);
        return;
    }
    await react(sock, msg, mode === 'eyes' ? '👀' : mode === 'hard' ? '😈' : '🎌');
    activeGames.set(from, { type: 'guess', kind: 'char', mode, answer: '', anime: '', accepted: [], fullBuf: null, timer: null, advancing: false, startedAt: Date.now() });
    await askGuessRound(sock, from, msg);
}

// تخمين الأنمي من صورة البوستر — .تخمين_انمي
async function startAnimeGuessGame(sock, from, msg) {
    if (activeGames.has(from)) {
        await sendText(sock, from, '⏳ في لعبة شغالة هسه في المحادثة دي! جاوب على التحدي الحالي، أو اكتب .تخمين_انمي ايقاف عشان توقفها', msg);
        return;
    }
    await react(sock, msg, '🎌');
    activeGames.set(from, { type: 'anime', kind: 'anime', mode: 'full', answer: '', anime: '', accepted: [], fullBuf: null, timer: null, advancing: false, startedAt: Date.now() });
    await askGuessRound(sock, from, msg);
}

// أنمي عشوائي من الأعلى تقييماً — للعبة تخمين الأنمي من البوستر
async function fetchGuessAnime() {
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const page = 1 + Math.floor(Math.random() * 10);
            const r = await axios.get(`https://api.jikan.moe/v4/top/anime?page=${page}`, { ...AX, timeout: 15000 });
            const list = r.data?.data || [];
            if (!list.length) throw new Error('no anime');
            const a = list[Math.floor(Math.random() * list.length)];
            const imgUrl = a.images?.jpg?.image_url || a.images?.jpg?.large_image_url;
            const name = a.title_english || a.title;
            if (!imgUrl || !name) throw new Error('no image');
            return { name, nicknames: (a.synonyms || []).filter(s => typeof s === 'string'), imgUrl, anime: '' };
        } catch (e) {
            if (attempt < 2) await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
        }
    }
    try {
        const page = 1 + Math.floor(Math.random() * 10);
        const query = `query { Page(page: ${page}, perPage: 25) { media(type: ANIME, sort: POPULARITY_DESC) { title { romaji english } coverImage { large } synonyms } } }`;
        const r = await axios.post('https://graphql.anilist.co', { query }, { ...AX, timeout: 15000 });
        const list = r.data?.data?.Page?.media || [];
        if (!list.length) throw new Error('no anime');
        const a = list[Math.floor(Math.random() * list.length)];
        const imgUrl = a.coverImage?.large;
        const name = a.title?.english || a.title?.romaji;
        if (!imgUrl || !name) throw new Error('no image');
        return { name, nicknames: a.synonyms || [], imgUrl, anime: '' };
    } catch {}
    return null;
}

// جولة تخمين واحدة — مستمرة تلقائياً لحد .تخمين ايقاف (أو .تخمين_انمي ايقاف)
async function askGuessRound(sock, from, msg) {
    const game = activeGames.get(from);
    if (!game || (game.type !== 'guess' && game.type !== 'anime')) return;
    if (game.timer) { clearTimeout(game.timer); game.timer = null; }
    game.advancing = false;
    game.nearMissSent = false;
    game.answerAr = undefined;
    game.animeAr = undefined;
    const againCmd = game.kind === 'anime' ? '.تخمين_انمي' : game.mode === 'eyes' ? '.تخمين 2' : game.mode === 'hard' ? '.تخمين 3' : '.تخمين';
    const stopCmd = game.kind === 'anime' ? '.تخمين_انمي ايقاف' : '.تخمين ايقاف';
    try {
        const item = game.kind === 'anime' ? await fetchGuessAnime() : await fetchGuessCharacter();
        if (!item) throw new Error('no item');
        const imgRes = await axios.get(item.imgUrl, { responseType: 'arraybuffer', timeout: 20000 });
        const fullBuf = Buffer.from(imgRes.data);
        let showBuf = fullBuf;
        let caption;
        if (game.kind === 'anime') {
            caption = `🎌 *لعبة تخمين الأنمي!*\nشنو اسم الأنمي ده؟\n\n✍️ اكتب الاسم في رسالة عادية (بالعربي أو الإنجليزي)\n⏰ عندك 60 ثانية\n\n🔁 التخمين مستمر — اكتب ${stopCmd} عشان توقفها`;
        } else if (game.mode === 'eyes') {
            const img = await Jimp.read(fullBuf);
            const W = img.bitmap.width, H = img.bitmap.height;
            const cropW = Math.round(W * 0.80), cropH = Math.round(H * 0.18);
            showBuf = await img.clone()
                .crop({ x: Math.round(W * 0.10), y: Math.round(H * 0.22), w: cropW, h: cropH })
                .resize({ w: 720, h: Math.max(1, Math.round(cropH * 720 / cropW)) })
                .getBuffer('image/jpeg');
            caption = `👀 *لعبة تخمين الأنمي!*\nمنو الشخصية دي؟ دي صورة عيونها بس!\n\n✍️ اكتب الاسم في رسالة عادية (بالعربي أو الإنجليزي)\n⏰ عندك 60 ثانية\n\n🟡 المستوى: وسط — العيون بس\n😈 عايز الأصعب؟ جرب .تخمين 3\n🔁 التخمين مستمر — اكتب ${stopCmd} عشان توقفها`;
        } else if (game.mode === 'hard') {
            try {
                showBuf = await (await Jimp.read(fullBuf)).clone().pixelate(16).getBuffer('image/jpeg');
            } catch { showBuf = fullBuf; }
            caption = `😈 *لعبة تخمين الأنمي!*\nمنو الشخصية دي؟ الصورة مبكسلة!\n\n✍️ اكتب الاسم في رسالة عادية (بالعربي أو الإنجليزي)\n⏰ عندك 60 ثانية\n\n🔴 المستوى: صعب — الصورة مبكسلة\n🟢 عايز الأسهل؟ جرب .تخمين\n🔁 التخمين مستمر — اكتب ${stopCmd} عشان توقفها`;
        } else {
            caption = `🎌 *لعبة تخمين الأنمي!*\nمنو الشخصية دي؟\n\n✍️ اكتب الاسم في رسالة عادية (بالعربي أو الإنجليزي)\n⏰ عندك 60 ثانية\n\n🟢 المستوى: ساهل — الصورة الكاملة\n👀 عايز تحدي؟ جرب .تخمين 2 أو .تخمين 3\n🔁 التخمين مستمر — اكتب ${stopCmd} عشان توقفها`;
        }
        const accepted = new Set([normalizeAnswer(item.name)]);
        const first = String(item.name).trim().split(/\s+/)[0];
        if (first && first.length >= 3) accepted.add(normalizeAnswer(first));
        for (const nick of (item.nicknames || [])) { const n = normalizeAnswer(nick); if (n) accepted.add(n); }
        game.answer = item.name;
        game.anime = item.anime || '';
        game.accepted = [...accepted];
        game.fullBuf = fullBuf;
        // ترجمة الاسم للعربي (بدون انتظار) — عشان اللعبة تقبل الإجابة بالعربي
        // ("لولوش" = Lelouch) وتعرض الاسم بالعربي في النهاية.
        translateToAr(item.name).then(ar => {
            const g = activeGames.get(from);
            if (!g || (g.type !== 'guess' && g.type !== 'anime') || !ar || ar === item.name) return;
            g.answerAr = ar;
            const n = normalizeAnswer(ar); if (n && !g.accepted.includes(n)) g.accepted.push(n);
            const f = normalizeAnswer(ar.trim().split(/\s+/)[0]);
            if (f && f.length >= 2 && !g.accepted.includes(f)) g.accepted.push(f);
        }).catch(() => {});
        if (item.anime) {
            translateToAr(item.anime).then(ar => {
                const g = activeGames.get(from);
                if (g && (g.type === 'guess' || g.type === 'anime') && ar && ar !== item.anime) g.animeAr = ar;
            }).catch(() => {});
        }
        game.timer = setTimeout(async () => {
            if (isWhatsAppNight(from)) { endGame(from); return; } // الليل دخل: اللعبة تنتهي بصمت
            const g = activeGames.get(from);
            if (!g || (g.type !== 'guess' && g.type !== 'anime') || g.advancing) return;
            g.advancing = true;
            try {
                const parts = guessAnswerParts(g);
                const lbl = g.kind === 'anime' ? 'الأنمي' : 'الشخصية';
                await sock.sendMessage(from, {
                    image: g.fullBuf,
                    caption: `⏰ انتهى الوقت! ما في زول عرفها\n${lbl} كان: *${parts.name}*${parts.anime ? `\nمن أنمي: ${parts.anime}` : ''}\n${GAME_ROASTS[Math.floor(Math.random() * GAME_ROASTS.length)]}\n\n🔜 الجولة الجاية...`
                });
            } catch {}
            await askGuessRound(sock, from, msg);
        }, 60000);
        await sock.sendMessage(from, {
            image: showBuf,
            caption
        }, { quoted: msg });
    } catch (e) {
        endGame(from);
        await sendText(sock, from, `❌ ما قدرت أبدأ الجولة هسه (مشكلة في الاتصال)، جرب ${againCmd} تاني بعد شوية`, msg);
    }
}

const QUIZ_LETTERS = ['أ', 'ب', 'ج', 'د'];
// وقت المسابقات بخيارات بس (.مسابقة/.اسئلة_انمي/.مسابقة_دينية): 20 ثانية
// لكل سؤال، والتايمر بيبدأ بعد إرسال السؤال فعلياً. التخمين/اللغز/الرقم زي ما هم.
const QUIZ_SECONDS = 20;

// سؤال مسابقة مفتوح فعلياً؟ (اترسل، ما بنتقدم للجاي، ووقته ما انتهى)
function isQuizQuestionOpen(game) {
    if (!game || (game.type !== 'quiz' && game.type !== 'quizround')) return false;
    if (game.advancing || game.questionOpen === false) return false;
    if (game.questionEndsAt && Date.now() >= game.questionEndsAt) return false;
    if (game.type === 'quiz') return !!game.answer && game.correctIdx >= 0;
    return !!game.questions?.[game.idx];
}
// محاولة واحدة بس لكل شخص في سؤال المسابقة: اختار أ؟ خلاص، ما بيقدر
// بعدها يختار ب/ج/د ولا يجاوب بالنص. القفل بيتسجل طوالي أول ما أول
// إجابة توصل (قبل تأخير ❌)، وبيجمع كل معرّفات المرسل المتاحة
// (رقم + LID + البدائل) عشان نفس الزول ما يلف بصيغة معرّف تانية.
function quizSenderIds(from, msg, sender) {
    const k = msg?.key || {};
    const raw = [sender, k.participant, k.participantAlt, k.participantPn, k.participantLid];
    // في الخاص remoteJid/remoteJidAlt هم المرسل نفسه؛ في المجموعة لأ
    if (!String(from || '').endsWith('@g.us')) raw.push(k.remoteJid, k.remoteJidAlt);
    const out = new Set();
    for (const x of raw) {
        if (!x) continue;
        const id = String(x).trim().toLowerCase()
            .replace(/:\d+@/, '@') // شيل رقم الجهاز
            .replace(/@c\.us$/, '@s.whatsapp.net');
        if (id) out.add(id);
    }
    return out;
}
function claimQuizAttempt(game, from, msg, sender) {
    if (!game.quizAttemptIds) game.quizAttemptIds = new Set();
    const ids = quizSenderIds(from, msg, sender);
    const already = [...ids].some(id => game.quizAttemptIds.has(id));
    // حتى لو محظور، بنضم معرّفاته الجديدة للقفل عشان ما يلف بيها بعدين
    for (const id of ids) game.quizAttemptIds.add(id);
    return !already;
}
// إجابة مسابقة خطأ: تفاعل ❌ واحد بس على رسالتها بعد 3 أو 4 ثواني
// (مرة 3 ومرة 4)، بدون كلام وبدون لمس السؤال أو الخيارات أو التايمر،
// وبدون حجز معالجة الرسايل أثناء الانتظار. لو السؤال انتهى أثناء
// التأخير، التفاعل لسه بيصل على رسالة الخطأ نفسها (إلا لو دخل الليل).
function reactWrongQuizAnswer(sock, from, msg, game) {
    const id = msg?.key?.id;
    if (id) {
        if (!game.wrongReactedIds) game.wrongReactedIds = new Set();
        if (game.wrongReactedIds.has(id)) return;
        game.wrongReactedIds.add(id);
    }
    const delay = Math.random() < 0.5 ? 3000 : 4000;
    setTimeout(() => {
        if (isWhatsAppNight(from)) return; // الليل: واتساب مفصول أصلاً
        react(sock, msg, '❌');
    }, delay);
}

// أسئلة أنمي عربية جاهزة — بديل مضمون لما سؤال الإنترنت أو الترجمة ما يشتغل (المسابقة لازم تكون عربي دايماً)
const ARABIC_QUIZ_QUESTIONS = [
    { q: 'من هو مؤلف أنمي ون بيس؟', options: ['إييتشيرو أودا', 'ماساشي كيشيموتو', 'أكيرا تورياما', 'تايت كوبو'], correct: 0 },
    { q: 'في أنمي ناروتو، ما اسم قرية ناروتو؟', options: ['كونوها', 'قرية الرمل', 'قرية الضباب', 'قرية الصخر'], correct: 0 },
    { q: 'ما اسم بطل أنمي ديث نوت؟', options: ['لايت ياغامي', 'إل', 'ريوك', 'ميسا أماني'], correct: 0 },
    { q: 'أي استوديو أنتج أنمي كاوبوي بيبوب؟', options: ['صن رايز', 'بونز', 'مادهاوس', 'بييرو'], correct: 0 },
    { q: 'في أنمي هجوم العمالقة، ما اسم البطل؟', options: ['إرين ييغر', 'ليفاي أكرمان', 'ميكاسا أكرمان', 'أرمين أرليرت'], correct: 0 },
    { q: 'في أنمي دراغون بول، كم عدد كرات التنين؟', options: ['سبع', 'خمس', 'تسع', 'ثلاث'], correct: 0 },
    { q: 'من هو الهوكاجي السابع في أنمي ناروتو؟', options: ['ناروتو أوزوماكي', 'كاكاشي هاتاكي', 'تسونادي', 'ساسكي أوتشيها'], correct: 0 },
    { q: 'في أنمي ون بيس، ما اسم قبعة لوفي؟', options: ['قبعة القش', 'قبعة سوداء', 'قبعة حمراء', 'قبعة زرقاء'], correct: 0 },
    { q: 'من هو بطل أنمي هنتر x هنتر؟', options: ['غون فريكس', 'كيلوا زولديك', 'كورابيكا', 'ليوريو'], correct: 0 },
    { q: 'كم سيفاً يستخدم رورونوا زورو في القتال؟', options: ['ثلاثة', 'واحد', 'اثنان', 'أربعة'], correct: 0 },
    { q: 'في أنمي بوكيمون، ما اسم المدرب البطل؟', options: ['آش كيتشوم', 'بروك', 'غاري أوك', 'ماكس'], correct: 0 },
    { q: 'ما اسم أنمي كرة الطائرة الشهير؟', options: ['هايكيو', 'سلام دانك', 'كوروكو نو باسكت', 'كابتن تسوباسا'], correct: 0 },
    { q: 'في أنمي قاتل الشياطين، ما اسم بطل القصة؟', options: ['تانجيرو كامادو', 'زينيتسو أغاتسوما', 'إينوسوكي هاشيبيرا', 'غيو توميوكا'], correct: 0 },
    { q: 'في أنمي جوجوتسو كايسن، من هو أقوى ساحر؟', options: ['غوجو ساتورو', 'يوجي إيتادوري', 'ميغومي فوشيغورو', 'سوكونا'], correct: 0 },
    { q: 'في أنمي ون بيس، ما اسم سفينة لوفي؟', options: ['ثاوزند ساني', 'غوينغ ميري', 'أورو جاكسون', 'ريد فورس'], correct: 0 },
    { q: 'في أنمي دراغون بول، من هو أمير السايان؟', options: ['فيجيتا', 'غوكو', 'بيكولو', 'غوهان'], correct: 0 },
    { q: 'في أنمي بليتش، ما اسم سيف إيتشيغو؟', options: ['زانغيتسو', 'سينبونزاكورا', 'هيورينمارو', 'زابيمارو'], correct: 0 },
    { q: 'في أنمي الكيميائي المعدني، من هو الأخ الأصغر لإدوارد؟', options: ['ألفونس إلريك', 'روي موستانغ', 'مايس هيوز', 'سكار'], correct: 0 },
    { q: 'في أنمي هنتر x هنتر، ما اسم تقنية غون الشهيرة؟', options: ['الجاجانكين', 'الرن', 'الإين', 'الزيتسو'], correct: 0 },
    { q: 'في أنمي بوكيمون، إلى ماذا يتطور بيكاتشو؟', options: ['رايتشو', 'بيتشو', 'إيفي', 'فولتورب'], correct: 0 },
    { q: 'في أنمي ديث نوت، ما اسم الشينيغامي الذي يرافق لايت؟', options: ['ريوك', 'ريم', 'سيدو', 'جيلوس'], correct: 0 },
    { q: 'في أنمي هجوم العمالقة، ما هو لقب ليفاي؟', options: ['أقوى جندي في البشرية', 'قائد الفيلق', 'ملك الجدران', 'النمر الأبيض'], correct: 0 },
    { q: 'في أنمي ناروتو، من هو معلم ناروتو الأول؟', options: ['إروكا أومينو', 'جيرايا', 'كاكاشي', 'تسونادي'], correct: 0 },
    { q: 'في أنمي ناروتو، ما اسم الوحش ذي الذيول التسعة داخل ناروتو؟', options: ['كوراما', 'شوكاكو', 'ماتاتابي', 'إيسوبو'], correct: 0 },
];

// اقتباسات أنمي مشهورة بالعربي — .اقتباس_انمي
const ANIME_QUOTES = [
    { t: 'من يكسر القواعد فهو حثالة، لكن من يتخلى عن أصدقائه أسوأ من الحثالة.', who: 'كاكاشي هاتاكي', anime: 'ناروتو' },
    { t: 'سأصبح ملك القراصنة!', who: 'مونكي دي لوفي', anime: 'ون بيس' },
    { t: 'أريد أن أعيش!', who: 'نيكو روبين', anime: 'ون بيس' },
    { t: 'يموت الإنسان عندما يُنسى.', who: 'د. هيلولوك', anime: 'ون بيس' },
    { t: 'لن أتراجع عن كلامي أبداً، هذا هو طريقي كنينجا!', who: 'ناروتو أوزوماكي', anime: 'ناروتو' },
    { t: 'إذا لم تقاتل، فلن تفوز أبداً.', who: 'إرين ييغر', anime: 'هجوم العمالقة' },
    { t: 'تخلَّ عن أحلامك ومُت.', who: 'ليفاي أكرمان', anime: 'هجوم العمالقة' },
    { t: 'القوة تأتي استجابةً لحاجة، وليست رغبة.', who: 'سون غوكو', anime: 'دراغون بول' },
    { t: 'إذا متُّ هنا، فهذا يعني أنني رجل لم يصل إلا إلى هنا.', who: 'رورونوا زورو', anime: 'ون بيس' },
    { t: 'أنا الأقوى.', who: 'غوجو ساتورو', anime: 'جوجوتسو كايسن' },
    { t: 'أريد موتاً لائقاً.', who: 'يوجي إيتادوري', anime: 'جوجوتسو كايسن' },
    { t: 'أنا مجرد رجل يهوى أن يكون بطلاً.', who: 'سايتاما', anime: 'ون بنش مان' },
];

// سؤال واحد من المسابقة المستمرة — بعد كل سؤال (صح أو انتهى الوقت) بيجي سؤال جديد لحد .مسابقة ايقاف
async function askQuizQuestion(sock, from, msg) {
    const game = activeGames.get(from);
    if (!game || game.type !== 'quiz') return;
    if (game.timer) { clearTimeout(game.timer); game.timer = null; }
    game.advancing = false;
    game.questionOpen = false; // السؤال القديم اتقفل؛ ما في إجابات لحد الجاي يترسل
    game.questionEndsAt = null;
    try {
        let questionAr = '', optionsAr = [], correct = '';
        try {
            // One anime question from Open Trivia DB (category 31) — free, no key
            const r = await axios.get('https://opentdb.com/api.php?amount=1&category=31&type=multiple', { ...AX, timeout: 15000 });
            const item = r.data?.results?.[0];
            if (item) {
                const correctEn = decodeHtmlEntities(item.correct_answer);
                const optionsEn = [correctEn, ...(item.incorrect_answers || []).map(decodeHtmlEntities)];
                // عرب السؤال والإجابات — ولو الترجمة ما طلعت عربي، بنستخدم سؤال عربي جاهز
                const translated = await Promise.all([decodeHtmlEntities(item.question), ...optionsEn].map(translateToAr));
                if (/[\u0600-\u06FF]/.test(translated[0])) {
                    questionAr = translated[0];
                    optionsAr = translated.slice(1);
                    correct = optionsAr[0];
                }
            }
        } catch {}
        if (!questionAr) {
            // بديل عربي جاهز — المسابقة لازم تكون عربي حتى لو النت أو الترجمة وقعوا
            const bank = ARABIC_QUIZ_QUESTIONS[Math.floor(Math.random() * ARABIC_QUIZ_QUESTIONS.length)];
            questionAr = bank.q;
            optionsAr = [...bank.options];
            correct = bank.options[bank.correct];
        }
        const sh = shuffleOptions(optionsAr, correct, game.lastCorrectIdx);
        const options = sh.options;
        game.question = questionAr;
        game.answer = correct;
        game.options = options; // لتلميح المتجر (.تلميح)
        game.correctIdx = sh.correctIdx;
        game.lastCorrectIdx = sh.correctIdx;
        game.wrongReactedIds = new Set();
        game.quizAttemptIds = new Set(); // سؤال جديد = محاولة جديدة للكل
        const optsText = options.map((o, i) => `${QUIZ_LETTERS[i]}) ${o}`).join('\n');
        await sendText(sock, from, `🎌 *مسابقة أنمي!*\n\n❓ ${questionAr}\n\n${optsText}\n\n✍️ جاوب بحرف الخيار (أ/ب/ج/د) أو بنص الإجابة\n⏰ عندك ${QUIZ_SECONDS} ثانية — محاولة واحدة لكل شخص\n\n🔁 المسابقة مستمرة — اكتب .مسابقة ايقاف عشان توقفها`, msg);
        // التايمر بيبدأ هسي بعد الإرسال، ما بياكله تأخير الأمر أو جلب السؤال
        game.questionOpen = true;
        game.questionEndsAt = Date.now() + QUIZ_SECONDS * 1000;
        game.timer = setTimeout(async () => {
            if (isWhatsAppNight(from)) { endGame(from); return; } // الليل دخل: اللعبة تنتهي بصمت
            const g = activeGames.get(from);
            if (!g || g.type !== 'quiz' || g.advancing) return;
            g.advancing = true;
            g.questionOpen = false;
            try {
                await sock.sendMessage(from, { text: `⏰ انتهى الوقت!\nالإجابة الصحيحة كانت: *${QUIZ_LETTERS[g.correctIdx]}) ${g.answer}*\n\n🔜 السؤال الجاي...` });
            } catch {}
            await askQuizQuestion(sock, from, msg);
        }, QUIZ_SECONDS * 1000);
    } catch (e) {
        endGame(from);
        await sendText(sock, from, '❌ ما قدرت أجيب سؤال هسه (مشكلة في الاتصال)، جرب .مسابقة تاني بعد شوية', msg);
    }
}

async function startQuizGame(sock, from, msg) {
    if (activeGames.has(from)) {
        await sendText(sock, from, '⏳ في لعبة شغالة هسه في المحادثة دي! جاوب على السؤال الحالي، أو اكتب .مسابقة ايقاف عشان توقفها', msg);
        return;
    }
    await react(sock, msg, '🎌');
    activeGames.set(from, { type: 'quiz', answer: '', correctIdx: -1, lastCorrectIdx: -1, timer: null, advancing: false, startedAt: Date.now() });
    await askQuizQuestion(sock, from, msg);
}

const RIDDLES = [
    { q: 'ما هو الشيء الذي كلما أخذت منه كبر؟', a: ['الحفرة'] },
    { q: 'له أسنان ولا يعض، ما هو؟', a: ['المشط'] },
    { q: 'ما هو الشيء الذي يصعد ولا ينزل أبداً؟', a: ['العمر'] },
    { q: 'كلما جففت به نفسك ابتل، ما هو؟', a: ['المنشفة'] },
    { q: 'ما الذي له عين واحدة ولا يرى؟', a: ['الإبرة'] },
    { q: 'ما هو البيت الذي ليس له أبواب ولا نوافذ؟', a: ['البيضة'] },
    { q: 'أنا ابن الماء، فإن تركوني في الماء مت، وإن أخرجوني منه عشت، من أنا؟', a: ['الثلج'] },
    { q: 'ما هو الشيء الذي له رقبة بلا رأس؟', a: ['القارورة', 'الزجاجة'] },
    { q: 'شيء كلما زاد نقص، ما هو؟', a: ['العمر'] },
    { q: 'له أربع أرجل ولا يمشي، ما هو؟', a: ['الكرسي'] },
    { q: 'أخت خالك وليست خالتك، من هي؟', a: ['أمك', 'امي'] },
    { q: 'ما هو الشيء الذي يخترق الزجاج ولا يكسره؟', a: ['الضوء', 'النور'] },
    { q: 'شيء تملكه أنت ويستخدمه غيرك أكثر منك، ما هو؟', a: ['اسمك', 'الاسم'] },
    { q: 'ما هو الشيء الذي يمشي بلا قدمين ويدخل الأذن؟', a: ['الصوت'] },
];

async function startRiddleGame(sock, from, msg, opts) {
    const seconds = (opts && opts.seconds) || 60;
    if (activeGames.has(from)) {
        await sendText(sock, from, '⏳ في لعبة شغالة هسه في المحادثة دي! جاوب على التحدي الحالي، أو اكتب .لغز ايقاف عشان توقفها', msg);
        return;
    }
    if (msg) await react(sock, msg, '🧩');
    const item = RIDDLES[Math.floor(Math.random() * RIDDLES.length)];
    const accepted = item.a.map(normalizeAnswer);
    const game = { type: 'riddle', answer: item.a[0], accepted, timer: null, startedAt: Date.now(), points: item.points || 25 };
    game.timer = setTimeout(async () => {
        if (isWhatsAppNight(from)) { endGame(from); return; } // الليل دخل: اللعبة تنتهي بصمت
        if (!activeGames.has(from)) return;
        activeGames.delete(from);
        try {
            await sock.sendMessage(from, { text: `⏰ انتهى الوقت!\nالإجابة الصحيحة كانت: *${game.answer}*\nالعب تاني: .لغز` });
        } catch {}
    }, seconds * 1000);
    activeGames.set(from, game);
    await sendText(sock, from, `🧩 *لغز!*\n\n❓ ${item.q}\n\n✍️ اكتب الإجابة في رسالة عادية\n⏰ عندك ${seconds >= 120 ? Math.round(seconds / 60) + ' دقائق' : seconds + ' ثانية'}`, msg);
}

async function startNumberGame(sock, from, msg) {
    if (activeGames.has(from)) {
        await sendText(sock, from, '⏳ في لعبة شغالة هسه في المحادثة دي! جاوب على التحدي الحالي، أو اكتب .رقم ايقاف عشان توقفها', msg);
        return;
    }
    await react(sock, msg, '🎲');
    const target = 1 + Math.floor(Math.random() * 100);
    const game = { type: 'number', answer: String(target), target, timer: null, startedAt: Date.now(), points: item.points || 25 };
    game.timer = setTimeout(async () => {
        if (isWhatsAppNight(from)) { endGame(from); return; } // الليل دخل: اللعبة تنتهي بصمت
        if (!activeGames.has(from)) return;
        activeGames.delete(from);
        try {
            await sock.sendMessage(from, { text: `⏰ انتهى الوقت!\nالرقم كان: *${game.target}*\nالعب تاني: .رقم` });
        } catch {}
    }, 60000);
    activeGames.set(from, game);
    await sendText(sock, from, `🎲 *احزر الرقم!*\n\nفكرت في رقم من 1 إلى 100...\n\n✍️ اكتب رقم في رسالة عادية، وحأقول ليك أكبر ولا أصغر\n⏰ عندك 60 ثانية`, msg);
}

const QUIZ_ROUND_TOTAL = 5;

async function startQuizRoundGame(sock, from, msg) {
    if (activeGames.has(from)) {
        await sendText(sock, from, '⏳ في لعبة شغالة هسه في المحادثة دي! جاوب على التحدي الحالي، أو اكتب .اسئلة_انمي ايقاف عشان توقفها', msg);
        return;
    }
    await react(sock, msg, '🎌');
    try {
        // 5 anime questions from Open Trivia DB (category 31) — free, no key
        const r = await axios.get(`https://opentdb.com/api.php?amount=${QUIZ_ROUND_TOTAL}&category=31&type=multiple`, { ...AX, timeout: 15000 });
        const items = r.data?.results || [];
        if (items.length < QUIZ_ROUND_TOTAL) throw new Error('no questions');
        // عرب الأسئلة والإجابات (أفضل جهد — لو الترجمة ما اشتغلت يرجع الإنجليزي)
        const questions = [];
        let prevIdx = -1;
        for (const item of items) {
            const correctEn = decodeHtmlEntities(item.correct_answer);
            const optionsEn = [correctEn, ...(item.incorrect_answers || []).map(decodeHtmlEntities)];
            const translated = await Promise.all([decodeHtmlEntities(item.question), ...optionsEn].map(translateToAr));
            const sh = shuffleOptions(translated.slice(1), translated[1], prevIdx);
            prevIdx = sh.correctIdx;
            questions.push({ question: translated[0], options: sh.options, correctIdx: sh.correctIdx, answer: translated[1] });
        }
        const game = { type: 'quizround', questions, idx: -1, scores: {}, timer: null, advancing: false, startedAt: Date.now() };
        activeGames.set(from, game);
        await advanceQuizRound(sock, from, msg);
    } catch (e) {
        await sendText(sock, from, '❌ ما قدرت أجيب أسئلة هسه (مشكلة في الاتصال)، جرب .اسئلة_انمي تاني بعد شوية', msg);
    }
}

async function advanceQuizRound(sock, from, msg) {
    const game = activeGames.get(from);
    if (!game || game.type !== 'quizround') return;
    if (game.timer) { clearTimeout(game.timer); game.timer = null; }
    game.questionOpen = false; // ما في إجابات لحد السؤال الجاي يترسل
    game.questionEndsAt = null;
    game.wrongReactedIds = new Set();
    game.quizAttemptIds = new Set(); // سؤال جديد = محاولة جديدة للكل
    game.idx++;
    if (game.idx >= game.questions.length) {
        const entries = Object.entries(game.scores);
        endGame(from);
        const endLabel = game.endLabel || 'انتهت جولة أسئلة الأنمي!';
        if (!entries.length) {
            await sendText(sock, from, `🏁 ${endLabel} ما في زول جاوب صح.`, msg);
            return;
        }
        entries.sort((a, b) => b[1] - a[1]);
        const lines = entries.map(([jid, pts], i) => `${i + 1}. @${jid.split('@')[0]} — ${pts} نقطة`).join('\n');
        await sock.sendMessage(from, {
            text: `🏁 *${endLabel}*\n\n${lines}\n\n🎉 الفائز: @${entries[0][0].split('@')[0]}!`,
            mentions: entries.map(([jid]) => jid)
        });
        return;
    }
    const q = game.questions[game.idx];
    const optsText = q.options.map((o, i) => `${QUIZ_LETTERS[i]}) ${o}`).join('\n');
    const label = game.label || '🎌 *أسئلة أنمي*';
    await sendText(sock, from, `${label} (${game.idx + 1}/${QUIZ_ROUND_TOTAL})\n\n❓ ${q.question}\n\n${optsText}\n\n✍️ جاوب بحرف الخيار (أ/ب/ج/د) أو بنص الإجابة\n⏰ عندك ${QUIZ_SECONDS} ثانية — محاولة واحدة لكل شخص`, msg, { raw: game.kind === 'islamic' });
    game.advancing = false;
    // التايمر بيبدأ هسي بعد الإرسال، ما بياكله تأخير الأمر أو جلب الأسئلة
    game.questionOpen = true;
    game.questionEndsAt = Date.now() + QUIZ_SECONDS * 1000;
    game.timer = setTimeout(async () => {
        if (isWhatsAppNight(from)) { endGame(from); return; } // الليل دخل: اللعبة تنتهي بصمت
        const g = activeGames.get(from);
        if (!g || g.type !== 'quizround' || g.advancing) return;
        g.advancing = true;
        g.questionOpen = false;
        try {
            await sendText(sock, from, `⏰ انتهى الوقت!\nالإجابة الصحيحة كانت: *${QUIZ_LETTERS[g.questions[g.idx].correctIdx]}) ${g.questions[g.idx].answer}*`, msg);
        } catch {}
        await advanceQuizRound(sock, from, msg);
    }, QUIZ_SECONDS * 1000);
}

// ── مسابقة دينية (.مسابقة_دينية): نفس محرك جولة الأسئلة لكن بأسئلة إسلامية جاهزة (بدون نت) ──
// الإجابة الصحيحة أول عنصر في options، وتُخلط الخيارات عند بدء الجولة
const ISLAMIC_QUIZ_QUESTIONS = [
    { q: 'ما أول سورة نزلت من القرآن؟', options: ['العلق', 'الفاتحة', 'البقرة', 'يس'] },
    { q: 'كم عدد سور القرآن الكريم؟', options: ['114', '110', '116', '120'] },
    { q: 'ما أطول سورة في القرآن؟', options: ['البقرة', 'آل عمران', 'النساء', 'المائدة'] },
    { q: 'ما أقصر سورة في القرآن؟', options: ['الكوثر', 'الإخلاص', 'العصر', 'الناس'] },
    { q: 'كم عدد أركان الإسلام؟', options: ['5', '4', '6', '7'] },
    { q: 'ما أول بيت وُضع للناس؟', options: ['الكعبة', 'المسجد الأقصى', 'المسجد النبوي', 'قبة الصخرة'] },
    { q: 'من هو أول الأنبياء؟', options: ['آدم عليه السلام', 'نوح عليه السلام', 'إبراهيم عليه السلام', 'موسى عليه السلام'] },
    { q: 'من هو النبي الذي ابتلعه الحوت؟', options: ['يونس عليه السلام', 'يوسف عليه السلام', 'أيوب عليه السلام', 'سليمان عليه السلام'] },
    { q: 'كم لبث أهل الكهف نائمين؟', options: ['309 سنوات', '100 سنة', '40 سنة', '1000 سنة'] },
    { q: 'ما السورة التي تعدل ثلث القرآن؟', options: ['الإخلاص', 'الفاتحة', 'يس', 'الملك'] },
    { q: 'في أي شهر نزل القرآن؟', options: ['رمضان', 'شعبان', 'شوال', 'ذو الحجة'] },
    { q: 'ما أول كلمة نزلت من القرآن؟', options: ['اقرأ', 'الحمد', 'قل', 'سبح'] },
    { q: 'من هو الصحابي الملقب بأمين الأمة؟', options: ['أبو عبيدة بن الجراح', 'عمر بن الخطاب', 'علي بن أبي طالب', 'سعد بن أبي وقاص'] },
    { q: 'كم عدد أبواب الجنة؟', options: ['8', '7', '10', '5'] },
    { q: 'ما السورة التي لا تبدأ بالبسملة؟', options: ['التوبة', 'الأنفال', 'يونس', 'هود'] },
    { q: 'من هو أول من أسلم من الرجال؟', options: ['أبو بكر الصديق', 'عمر بن الخطاب', 'علي بن أبي طالب', 'عثمان بن عفان'] },
    { q: 'ما اسم الغار الذي نزل فيه الوحي؟', options: ['حراء', 'ثور', 'أحد', 'الكهف'] },
    { q: 'كم كان عمر النبي ﷺ عندما نزل عليه الوحي؟', options: ['40 سنة', '33 سنة', '25 سنة', '45 سنة'] },
    { q: 'ما عدد الصلوات المفروضة في اليوم والليلة؟', options: ['5', '3', '7', '4'] },
    { q: 'من هو النبي الذي أُلقي في النار فكانت برداً وسلاماً؟', options: ['إبراهيم عليه السلام', 'موسى عليه السلام', 'عيسى عليه السلام', 'نوح عليه السلام'] },
    { q: 'ما السورة التي تسمى قلب القرآن؟', options: ['يس', 'الرحمن', 'الواقعة', 'الملك'] },
    { q: 'كم سنة دعا النبي ﷺ في مكة قبل الهجرة؟', options: ['13 سنة', '10 سنوات', '15 سنة', '23 سنة'] },
    { q: 'ما اسم زوجة النبي ﷺ الأولى؟', options: ['خديجة رضي الله عنها', 'عائشة رضي الله عنها', 'حفصة رضي الله عنها', 'ميمونة رضي الله عنها'] },
    { q: 'ما السورة التي ذُكر فيها اسم زيد رضي الله عنه؟', options: ['الأحزاب', 'محمد', 'الفتح', 'النور'] },
];

function pickIslamicQuizQuestions(n) {
    const pool = [...ISLAMIC_QUIZ_QUESTIONS];
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    let prevIdx = -1;
    return pool.slice(0, n).map(item => {
        const answer = item.options[0];
        const sh = shuffleOptions(item.options, answer, prevIdx);
        prevIdx = sh.correctIdx;
        return { question: item.q, options: sh.options, correctIdx: sh.correctIdx, answer };
    });
}

async function startIslamicQuizGame(sock, from, msg) {
    if (activeGames.has(from)) {
        await sendText(sock, from, '⏳ في لعبة شغالة هسه في المحادثة دي! جاوب على السؤال الحالي، أو اكتب .مسابقة_دينية ايقاف عشان توقفها', msg);
        return;
    }
    await react(sock, msg, '🕌');
    // أسئلة غير محدودة من AlQuran Cloud (نفس مصدر أوامر القرآن) — لو فشل النت، البنك المحلي
    let questions = await fetchIslamicQuizQuestions(QUIZ_ROUND_TOTAL);
    if (!questions) questions = pickIslamicQuizQuestions(QUIZ_ROUND_TOTAL);
    const game = { type: 'quizround', kind: 'islamic', label: '🕌 *مسابقة دينية*', endLabel: 'انتهت المسابقة الدينية!', questions, idx: -1, scores: {}, timer: null, advancing: false, startedAt: Date.now() };
    activeGames.set(from, game);
    await advanceQuizRound(sock, from, msg);
}

// ── أسئلة دينية غير محدودة من مصدر موثوق: AlQuran Cloud (نفس مصدر أوامر القرآن في البوت) ──
// كل جولة بتجيب قائمة السور الـ 114 وتولّد أسئلة جديدة عشوائياً من بياناتها
// (عدد الآيات، رقم السورة، الاسم، مكية/مدنية) — فما في سقف ثابت للأسئلة.
function cleanSurahName(raw) {
    return String(raw || '').replace(/[\u064B-\u0652\u0670]/g, '').replace(/ٱ/g, 'ا').replace(/^سُورَةُ\s+/, '').replace(/^سورة\s+/, '').trim();
}
function shuffleArr(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function buildIslamicQuizQuestions(surahs, n) {
    const list = (surahs || []).filter(s => s && s.number && s.name && s.numberOfAyahs).map(s => ({
        num: s.number, name: cleanSurahName(s.name), ayahs: s.numberOfAyahs,
        type: String(s.revelationType || '').toLowerCase().includes('medinan') ? 'مدنية' : 'مكية',
    }));
    if (list.length < 20) return null;
    const rnd = (arr) => arr[Math.floor(Math.random() * arr.length)];
    const rndUnique = (arr, k, exclude) => shuffleArr(arr.filter(x => !exclude.has(x))).slice(0, k);
    const templates = ['ayahs', 'num', 'name', 'type', 'longest'];
    const out = [];
    let prevIdx = -1;
    for (let i = 0; i < n * 3 && out.length < n; i++) {
        const t = templates[Math.floor(Math.random() * templates.length)];
        const s = rnd(list);
        let q = null;
        if (t === 'ayahs') {
            const others = rndUnique(list.map(x => x.ayahs), 3, new Set([s.ayahs]));
            if (others.length < 3) continue;
            const options = shuffleArr([s.ayahs, ...others].map(String));
            q = { question: `كم عدد آيات سورة ${s.name}؟`, options, correctIdx: options.indexOf(String(s.ayahs)), answer: String(s.ayahs) };
        } else if (t === 'num') {
            const nums = new Set([s.num]);
            while (nums.size < 4) nums.add(1 + Math.floor(Math.random() * 114));
            const options = shuffleArr([...nums].map(String));
            q = { question: `ما رقم سورة ${s.name} في المصحف؟`, options, correctIdx: options.indexOf(String(s.num)), answer: String(s.num) };
        } else if (t === 'name') {
            const others = rndUnique(list.map(x => x.name), 3, new Set([s.name]));
            if (others.length < 3) continue;
            const options = shuffleArr([s.name, ...others]);
            q = { question: `ما اسم السورة رقم ${s.num}؟`, options, correctIdx: options.indexOf(s.name), answer: s.name };
        } else if (t === 'type') {
            const target = Math.random() < 0.5 ? 'مدنية' : 'مكية';
            const good = list.filter(x => x.type === target);
            const bad = list.filter(x => x.type !== target);
            if (!good.length || bad.length < 3) continue;
            const pick = rnd(good);
            const others = rndUnique(bad.map(x => x.name), 3, new Set([pick.name]));
            if (others.length < 3) continue;
            const options = shuffleArr([pick.name, ...others]);
            q = { question: `أي سورة من هذه ${target}؟`, options, correctIdx: options.indexOf(pick.name), answer: pick.name };
        } else { // longest
            const four = rndUnique(list, 4, new Set());
            if (four.length < 4) continue;
            const best = four.reduce((a, b) => (b.ayahs > a.ayahs ? b : a));
            const options = shuffleArr(four.map(x => x.name));
            q = { question: 'أي سورة من هذه أطول (أكثر آيات)؟', options, correctIdx: options.indexOf(best.name), answer: best.name };
        }
        if (q) {
            // الإجابة الصحيحة ما تفضل على نفس الحرف سؤالين ورا بعض
            if (q.correctIdx === prevIdx && q.options.length > 1) {
                let other = Math.floor(Math.random() * q.options.length);
                if (other === q.correctIdx) other = (other + 1) % q.options.length;
                [q.options[q.correctIdx], q.options[other]] = [q.options[other], q.options[q.correctIdx]];
                q.correctIdx = other;
            }
            prevIdx = q.correctIdx;
            out.push(q);
        }
    }
    return out.length ? out : null;
}

async function fetchIslamicQuizQuestions(n) {
    try {
        const r = await axios.get('https://api.alquran.cloud/v1/surah', { ...AX, timeout: 15000 });
        return buildIslamicQuizQuestions(r.data?.data || [], n);
    } catch (e) { console.log('[QUIZ] surah API fail, using local bank'); return null; }
}


// وسائط لونا: صورة/صوت الرسالة أو المقتبسة، inline فقط وبلا حفظ.
async function getLunaInlineMedia(sock, from, msg, override) {
    if (override !== undefined) return override;
    const ctx = getContextInfo(msg);
    const quoted = ctx?.quotedMessage?.viewOnceMessage?.message || ctx?.quotedMessage?.viewOnceMessageV2?.message || ctx?.quotedMessage;
    const pick = m => m?.imageMessage ? ['imageMessage', m.imageMessage] : m?.audioMessage ? ['audioMessage', m.audioMessage] : null;
    const own = pick(msg.message), q = own ? null : pick(quoted), hit = own || q;
    if (!hit) return null;
    const [type, meta] = hit;
    const mime = String(meta.mimetype || (type === 'imageMessage' ? 'image/jpeg' : 'audio/ogg')).split(';')[0].trim().toLowerCase();
    const allowed = type === 'imageMessage' ? ['image/jpeg','image/png','image/webp'] : ['audio/ogg','audio/mpeg','audio/wav','audio/mp4','audio/aac'];
    if (!allowed.includes(mime)) return { error: 'نوع هذه الوسائط غير مدعوم عندي، فلن أدّعي أنني فهمتها.' };
    try {
        const dl = { logger: require('pino')({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage };
        const target = own ? msg : { message: quoted, key: { remoteJid: from, id: ctx.stanzaId || msg.key.id, participant: ctx.participant } };
        const buffer = await require('@whiskeysockets/baileys').downloadMediaMessage(target, 'buffer', {}, dl);
        const max = type === 'imageMessage' ? 8*1024*1024 : 12*1024*1024;
        if (!buffer || !buffer.length) return { error: 'لم أستطع تنزيل الوسائط، فلن أخترع محتواها.' };
        if (buffer.length > max) return { error: 'الوسائط أكبر من حدي الآمن، أرسل صورة أو صوتاً أقصر.' };
        return { kind: type === 'imageMessage' ? 'image' : 'audio', inlineData: { mimeType: mime, data: buffer.toString('base64') } };
    } catch { return { error: 'لم أستطع قراءة الوسائط، فلن أخترع محتواها.' }; }
}

// ── نداء لونا بدون بادئة: "لونا احبك" (و"بوت" لسه شغال) ──
// الذكاء بشخصية لونا + سياق المحادثة لو متاح، وإلا ردود محلية حسب النية.
// المزاج بيتبدل بالكود لكل محادثة+مرسل: متمسخرة غالباً، ومرة عاطفية
// ومرة خجولة ومرة مرحة أو واثقة، بدون نفس المزاج مرتين ورا بعض.
async function handleItachiCall(sock, from, msg, rest, sessionChatId, opts) {
    opts = opts || {};
    const called = opts.called || 'لونا';
    let reply = '';
    const apiKey = opts.apiKey !== undefined ? opts.apiKey : (CONFIG.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '');
    // ذاكرة لونا للشخص ده براهو في المحادثة دي (ما ذاكرة المحادثة كلها)،
    // عشان كلام الناس ما يتخلط ولا يتنسب لزول تاني.
    const store = opts.store || lunaStore.load(sessionChatId);
    const senderJid = msg.key.participant || from;
    const senderIds = msg.key.participant ? [msg.key.participant, msg.key.participantAlt] : [from, msg.key.remoteJidAlt];
    const person = lunaStore.personFor(store, from, senderIds, itachiCall.sanitizeWhatsAppName(msg.pushName));
    // اسم الرسالة دي بس (2026-12-12): الرجوع لاسم محفوظ في الذاكرة/النشاط
    // رجّع اسماً كاملاً قديماً ملوثاً في رد «الحليب ام العصير». ما في
    // pushName هسه؟ بلا اسم نهائياً، في كل المسارات الحتمية والذكاء.
    const waName = itachiCall.sanitizeWhatsAppName(msg.pushName);
    lunaPlus.learn(person, rest);
    // ردود قديمة ملوثة باسم مخترع ما بترجع للتعليمات ولا للذاكرة
    if (person) person.history = itachiCall.sanitizeLunaHistory(person.history, { name: waName });
    const mem = { history: person ? person.history : [] };
    const recentReplies = mem.history.filter(h => h.role === 'model').map(h => h.text).slice(-5);
    // اسم القروب ووصفو الحقيقيين (كاش قصير؛ بيانات الرسالة دي لو جات)
    const group = from.endsWith('@g.us') ? await itachiCall.fetchGroupInfo(sock, from, { meta: opts.meta, now: opts.now }) : null;
    const lunaSettings = lunaStore.settingsOf(store);
    const gState = from.endsWith('@g.us') ? lunaStore.groupState(store, from) : null;
    const groupCommentAllowed = !!(gState && group && itachiCall.shouldGroupComment({ settings: lunaSettings, state: gState, now: opts.now, random: opts.random, emotion: itachiCall.emotionOf(rest) }));
    const ctx = {
        name: waName, group, settings: lunaSettings, groupCommentAllowed, now: opts.now,
        recentChat: from.endsWith('@g.us') ? lunaStore.chatMessages(store, from, opts.now).slice(-8).map(m => ({ name: m.name, text: m.text })) : [],
        // ما في عدد رسائل ولا نقاط في سياق الونسة
        isGroup: from.endsWith('@g.us'), recentReplies, senderJid,
        mentionedJids: getContextInfo(msg)?.mentionedJid || [],
        text: rest, emotion: itachiCall.emotionOf(rest), history: mem.history, quotedText: opts.quotedText || '',
    };
    const userTextEarly = opts.userText || (rest ? `${called} ${rest}` : called);
    const finish = async (content, memoryText, quoted = true) => { if (content && content.text) content = { ...content, text: itachiCall.capEmojis(content.text, 3) };
        const sent = await sock.sendMessage(from, content, quoted ? { quoted: msg } : undefined);
        if (sessionChatId) {
            try {
                lunaStore.addExchange(person, userTextEarly, memoryText);
                if (sent?.key?.id) lunaStore.trackMessage(store, from, sent.key.id, memoryText);
                lunaStore.save(sessionChatId, store);
            } catch {}
        }
        return memoryText;
    };
    // اسم القروب/وصفو/رأيها فيهم: من النص الحقيقي بالكود، بلا اختراع
    const groupKind = itachiCall.parseGroupInfoRequest(rest);
    if (groupKind) {
        if (!ctx.isGroup) { const t = 'هذه محادثة خاصة، لا اسم مجموعة ولا وصف هنا 🌙'; return finish({ text: t }, t); }
        const m = opts.mood || itachiCall.selectMood({ chat: from, sender: msg.key.participantAlt || senderJid, text: rest, emotion: ctx.emotion, random: opts.random });
        const t = itachiCall.groupInfoReply(groupKind, group, m);
        return finish({ text: t }, itachiCall.redactInviteLinks(t)); // النص كامل في قروبو، والذاكرة بلا رابط دعوة
    }
    // أفعال طبيعية بالكود قبل الذكاء: منشني، تصويت، واختيار افتراضي.
    // الإيقاف والليل والمجموعة المفعلة والتأخير اتفحصوا في المعالج،
    // ونداء لونا بكلام بيسبق اللعبة فما بياكل محاولة مسابقة.
    if (itachiCall.isMentionRequest(rest)) {
        const target = ctx.isGroup ? itachiCall.mentionTarget(senderJid) : null;
        if (!target) return finish({ text: itachiCall.addressByName('المنشن الحقيقي في المجموعات فقط، وأنا أراك هنا أصلاً 😄', ctx.name) },
            itachiCall.addressByName('المنشن الحقيقي في المجموعات فقط، وأنا أراك هنا أصلاً 😄', ctx.name));
        const text = `${target.token} حضرت، لا تقلق، لم أنسك 😏`;
        return finish({ text, mentions: [target.jid] }, text);
    }
    const poll = itachiCall.parseLunaPoll(rest);
    if (poll) {
        if (poll.missing) {
            const text = 'اكتب السؤال والخيارات هكذا: لونا اعملي تصويت من الأفضل؟ | إيتاشي | مادارا';
            return finish({ text }, text);
        }
        return finish({ poll: { name: poll.name, values: poll.values, selectableCount: 1 } }, `أنشأت تصويتاً: ${poll.name}`, false);
    }
    const choice = itachiCall.hypotheticalChoice(rest, ctx, opts.random);
    if (choice) {
        const text = itachiCall.addressByName(choice.text, ctx.name);
        return finish(choice.mentions.length ? { text, mentions: choice.mentions } : { text }, text);
    }
    // زهج حقيقي لكل محادثة+مرسل: تكرار/إغراق/إهانات. لو زهجت، رسالة
    // إنجليزية ساخرة واحدة بس فيها "افهم"، وبعدها بترجع عربي طوالي.
    const senderKey = msg.key.participantAlt || senderJid;
    const annoy = itachiCall.noteLunaCall({ chat: from, sender: senderKey, text: rest, now: opts.now != null ? opts.now : human.nowMs() });
    // مزاج واحد مختار بالكود للرد ده، للذكاء والاحتياطي سوا. رسالة الزهج
    // سخرية إنجليزية واحدة، فالرد العربي البعدها ما بيكون متمسخر طوالي.
    const mood = annoy.annoyed ? itachiCall.noteMood(from, senderKey, 'sarcastic')
        : opts.mood ? itachiCall.noteMood(from, senderKey, opts.mood)
        : itachiCall.selectMood({ chat: from, sender: senderKey, text: rest, emotion: ctx.emotion, random: opts.random });
    const userText = opts.userText || (rest ? `${called} ${rest}` : called);
    const fixed = itachiCall.deterministicReply(rest, ctx) || '';
    ctx.argument = lunaSpelling.isArgument(rest);
    reply = fixed || (!annoy.annoyed ? lunaSpelling.spellingReply(rest) : '');
    if (!reply && annoy.annoyed) {
        reply = itachiCall.annoyedReply(annoy.reason, ctx.name, opts.random);
        // زهجت في مجموعة وهي مشرفة؟ بتقفل الشات بنفسها 3 دقائق، في
        // نفس رسالة الزهج الإنجليزية الواحدة، وبعدها عربي زي ما هي.
        const lockedSecs = opts.autoLock ? await opts.autoLock(annoy.reason) : 0;
        if (lockedSecs) reply += ` Chat locked for ${lockedSecs === true ? lunaSettings.lockSeconds : lockedSecs} seconds. Breathe.`;
    }
    else if (!reply && apiKey) {
        try {
            const media = await getLunaInlineMedia(sock, from, msg, opts.inlineMedia);
            if (media && media.error) reply = media.error;
            else reply = await callGemini(apiKey, media ? userText + '\nحلل ' + (media.kind === 'image' ? 'الصورة' : 'الصوت') + ' المرفق واذكر ما يظهر فعلاً فقط.' : userText, {
                history: mem.history, temperature: 0.6, models: LUNA_MODELS, exactModels: true, inlineData: media && media.inlineData,
                systemText: itachiCall.personalityPrompt(mood, ctx) + '\n' + lunaPlus.personaOf(lunaSettings.persona).prompt + '\nالحزن يلغي السخرية والحدة دائماً.\n' + lunaPlus.learningContext(person),
                httpPost: opts.httpPost,
            });
            if (!itachiCall.isSafeLunaReply(reply, ctx)) reply = ''; // اخترع اسم/هوية/تكلف؟ الاحتياطي
        } catch { reply = ''; }
    }
    const namePrefix = ctx.name ? `يا ${ctx.name}، ` : '';
    const bareRecent = recentReplies.map(r => namePrefix && r.startsWith(namePrefix) ? r.slice(namePrefix.length) : r);
    if (!fixed && !annoy.annoyed && (recentReplies.includes(String(reply).trim()) || bareRecent.includes(String(reply).trim()))) reply = ''; // كرر نفسو؟ الاحتياطي أجدد
    if (!reply) reply = itachiCall.localReply(rest, mood, opts.random, [...recentReplies, ...bareRecent], groupCommentAllowed ? ctx.group : null, { settings: lunaSettings, groupCommentAllowed });
    reply = itachiCall.capEmojis(itachiCall.addressByName(String(reply).trim().slice(0, 600), ctx.name), 3);
    // مرات منشن حقيقي مع السخرية في المجموعة (28% من ردود المسخرة)
    const sarcTarget = itachiCall.shouldSarcasticMention({ isGroup: ctx.isGroup, mood, emotion: ctx.emotion, fixed: !!fixed, annoyed: annoy.annoyed, random: opts.mentionRandom || opts.random })
        ? itachiCall.mentionTarget(senderJid) : null;
    if (sarcTarget && !reply.includes(sarcTarget.token)) reply = `${sarcTarget.token} ${reply}`;
    if (gState) itachiCall.noteGroupReply(gState, groupCommentAllowed && !fixed, opts.now);
    const sent = await sock.sendMessage(from, sarcTarget ? { text: reply, mentions: [sarcTarget.jid] } : { text: reply }, { quoted: msg });
    if (sessionChatId) {
        try {
            lunaStore.addExchange(person, userText, reply);
            if (sent?.key?.id) lunaStore.trackMessage(store, from, sent.key.id, reply);
            lunaStore.save(sessionChatId, store);
        } catch {}
    }
    return reply;
}


// ── فعاليات لونا بالكيبورد: ايموجي/كتابة/غريب/إكمال/صح أم كذب ──
// الذكاء بيولّد بعضها لو متاح، والكود بيتحقق من الإجابة والطول،
// وأي خلل بيرجع للبنك المحلي. الإجابة الصحيحة الأولى 10 نقاط.
async function startLunaGame(sock, from, msg, kind, opts) {
    opts = opts || {};
    if (activeGames.has(from)) {
        if (msg) await sendText(sock, from, '⏳ في لعبة شغالة هسه، أكملوها أولاً 😏', msg);
        return false;
    }
    const rnd = typeof opts.random === 'function' ? opts.random : Math.random;
    let k = lunaGames.KINDS.includes(kind) ? kind : null;
    if (!k) { // عشوائية واسعة من الكل، وما تعيد فعالية القروب الأخيرة
        const pool = lunaGames.KINDS.filter(x => x !== lunaLastKind.get(from));
        k = pool[Math.floor(rnd() * pool.length) % pool.length];
    }
    lunaLastKind.set(from, k);
    let item = null;
    const apiKey = opts.apiKey !== undefined ? opts.apiKey : (CONFIG.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '');
    if (apiKey && !opts.localOnly && ['odd', 'complete', 'truelie'].includes(k)) {
        try {
            const raw = await callGemini(apiKey, lunaGames.aiPrompt(k), { temperature: 0.7, models: LUNA_MODELS, exactModels: true, httpPost: opts.httpPost, systemText: 'أعد JSON فقط دون أي شرح.' });
            item = lunaGames.validateAiItem(k, raw);
        } catch { item = null; }
    }
    if (!item) item = lunaGames.makeGame(k, rnd);
    const seconds = opts.seconds || item.seconds || 75;
    const game = { type: 'lunaGame', kind: k, item, answer: item.answer, accepted: item.accepted || [item.answer], timer: null, startedAt: Date.now(), points: item.points || 25 };
    game.timer = setTimeout(async () => {
        if (activeGames.get(from) !== game) return;
        activeGames.delete(from);
        if (isWhatsAppNight(from)) return;
        try { await sock.sendMessage(from, { text: `⏰ انتهى الوقت. الإجابة: *${game.answer}*\nلونا صارمة، لكن الفرصة القادمة لكم 🌙` }); } catch {}
    }, seconds * 1000);
    if (game.timer.unref) game.timer.unref();
    activeGames.set(from, game);
    await sock.sendMessage(from, { text: lunaGames.gameIntro(item, seconds) }, msg ? { quoted: msg } : undefined);
    return true;
}

// Returns true when the guess was correct (round ended with a winner).
async function checkGameGuess(sock, from, msg, sender, senderN, rawText, sessionChatId, econ) {
    // نقاط اللعبة وبعثاتها للسجل القانوني؛ المنشن بيبقى sender الخام
    const econIds = (econ && econ.ids && econ.ids.length) ? econ.ids : economy.messageIds(from, msg, sender);
    const econKey = (econ && econ.key) || economy.canonical(econIds) || sender;
    const game = activeGames.get(from);
    if (!game) return false;
    const guess = normalizeAnswer(rawText);
    if (!guess && game.type !== 'lunaGame') return false; // ايموجي براهو إجابة حقيقية
    // جولة أسئلة الأنمي: كل إجابة صحيحة = نقطة، والجولة بتكمل للسؤال البعدو.
    if (game.type === 'quizround') {
        if (!isQuizQuestionOpen(game)) return false;
        const q = game.questions[game.idx];
        if (!q) return false;
        if (!claimQuizAttempt(game, from, msg, sender)) return false; // جاوب قبل كده في السؤال ده: تجاهل كامل
        maxRecord(sessionChatId, econKey, 'quiz');
        const letterMap = { 'ا': 0, 'a': 0, 'ب': 1, 'b': 1, 'ج': 2, 'c': 2, 'د': 3, 'd': 3 };
        let ok = false;
        if (guess.length === 1 && letterMap[guess] !== undefined) ok = letterMap[guess] === q.correctIdx;
        else ok = fuzzyMatch(guess, [q.answer]);
        if (!ok) { reactWrongQuizAnswer(sock, from, msg, game); return false; }
        game.advancing = true;
        game.questionOpen = false;
        game.scores[sender] = (game.scores[sender] || 0) + 1;
        const aw = awardGamePointsDetailed(sessionChatId, econIds, 5); const bank = aw.balance;
        await react(sock, msg, '✅');
        try {
            await sock.sendMessage(from, {
                text: `✅ صح يا @${senderN}! (+1 نقطة — مجموعك: ${game.scores[sender]})\n💰 +${aw.gained} نقاط بنك${aw.doubled ? ' ✨ (مضاعفة!)' : ''} — رصيدك: ${bank} نقطة\nالإجابة: *${q.answer}*`,
                mentions: [sender]
            });
        } catch {}
        await advanceQuizRound(sock, from, msg);
        return true;
    }
    if (game.type === 'quiz' && !isQuizQuestionOpen(game)) return false;
    if (game.type === 'quiz' && !claimQuizAttempt(game, from, msg, sender)) return false; // محاولة واحدة لكل شخص
    if (game.type === 'quiz') maxRecord(sessionChatId, econKey, 'quiz');
    let correct = false;
    if (game.type === 'guess' || game.type === 'anime') {
        correct = fuzzyMatch(guess, game.accepted);
        // الإجابة بالعربي: ترجم التخمين للإنجليزي وقارنه (مثلاً "لولوش" = Lelouch).
        // لو الترجمة ما اشتغلت، الإجابة العربية الجاهزة من بداية اللعبة بتغطيها.
        if (!correct && /[\u0600-\u06FF]/.test(rawText)) {
            try {
                const guessEn = normalizeAnswer(await translateToEn(rawText));
                if (guessEn) {
                    correct = fuzzyMatch(guessEn, game.accepted);
                    if (!correct) {
                        const fw = guessEn.split(' ')[0];
                        if (fw && fw.length >= 3) correct = fuzzyMatch(fw, game.accepted);
                    }
                }
            } catch {}
        }
        // قريب شديد من الإجابة؟ نبهه مرة واحدة في الجولة (مسخرة خفيفة)
        if (!correct && !game.nearMissSent && guess.length >= 4) {
            const d = closestDistance(guess, game.accepted);
            if (d >= 1 && d <= 2) {
                game.nearMissSent = true;
                await sendText(sock, from, '🔥 قريب شديد من الإجابة! حاول تاني 😂', msg);
            }
        }
    } else if (game.type === 'quiz') {
        const letterMap = { 'ا': 0, 'a': 0, 'ب': 1, 'b': 1, 'ج': 2, 'c': 2, 'د': 3, 'd': 3 };
        if (guess.length === 1 && letterMap[guess] !== undefined) correct = letterMap[guess] === game.correctIdx;
        else correct = fuzzyMatch(guess, [game.answer]);
    } else if (game.type === 'lunaGame') {
        correct = lunaGames.checkAnswer(game.item, rawText);
    } else if (game.type === 'riddle') {
        correct = fuzzyMatch(guess, game.accepted);
    } else if (game.type === 'number') {
        const n = parseInt(guess.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)), 10);
        if (isNaN(n)) return false;
        if (n === game.target) correct = true;
        else {
            await sendText(sock, from, n < game.target ? `🔼 الرقم أكبر من ${n} — جرب تاني!` : `🔽 الرقم أصغر من ${n} — جرب تاني!`, msg);
            return false;
        }
    }
    if (!correct) {
        // خطأ في المسابقة: ❌ بس — نفس السؤال والخيارات والإجابة والتايمر ثابتين
        if (game.type === 'quiz') reactWrongQuizAnswer(sock, from, msg, game);
        return false;
    }
    // المسابقة مستمرة: بعد كل إجابة صحيحة يجي سؤال جديد، لحد ما يتكتب .مسابقة ايقاف
    if (game.type === 'quiz') {
        if (game.advancing) return true;
        game.advancing = true;
        game.questionOpen = false;
        if (game.timer) { clearTimeout(game.timer); game.timer = null; }
        const aw = awardGamePointsDetailed(sessionChatId, econIds, 10); const bank = aw.balance;
        await react(sock, msg, '✅');
        await sock.sendMessage(from, {
            text: `🎉 كفو يا @${senderN}! جاوبت صح ✅\nالإجابة: *${game.answer}*\n💰 +${aw.gained} نقاط${aw.doubled ? ' ✨ (مضاعفة!)' : ''} — رصيدك في البنك: ${bank} نقطة\n\n🔜 السؤال الجاي...`,
            mentions: [sender]
        });
        await askQuizQuestion(sock, from, msg);
        return true;
    }
    // التخمين مستمر: بعد كل إجابة صحيحة جولة جديدة، لحد .تخمين ايقاف
    if (game.type === 'guess' || game.type === 'anime') {
        if (game.advancing) return true;
        game.advancing = true;
        if (game.timer) { clearTimeout(game.timer); game.timer = null; }
        const pts = game.type === 'anime' ? 15 : game.mode === 'hard' ? 20 : game.mode === 'eyes' ? 15 : 10;
        const aw = awardGamePointsDetailed(sessionChatId, econIds, pts); const bank = aw.balance;
        await react(sock, msg, '✅');
        const parts = guessAnswerParts(game);
        const lbl = game.type === 'anime' ? 'الأنمي' : 'الشخصية';
        try {
            await sock.sendMessage(from, {
                image: game.fullBuf,
                caption: `🎉 كفو يا @${senderN}! جاوبت صح ✅\n${lbl}: *${parts.name}*${parts.anime ? `\nمن أنمي: ${parts.anime}` : ''}\n💰 +${aw.gained} نقاط${aw.doubled ? ' ✨ (مضاعفة!)' : ''} — رصيدك في البنك: ${bank} نقطة\n\n🔜 الجولة الجاية...`,
                mentions: [sender]
            });
        } catch {
            await sendText(sock, from, `🎉 كفو يا @${senderN}! جاوبت صح ✅\n${lbl}: *${parts.name}*\n💰 +${aw.gained} نقاط${aw.doubled ? ' ✨ (مضاعفة!)' : ''} — رصيدك في البنك: ${bank} نقطة`, msg);
        }
        await askGuessRound(sock, from, msg);
        return true;
    }
    endGame(from);
    const aw = awardGamePointsDetailed(sessionChatId, econIds, game.type === 'lunaGame' ? (game.points || 25) : 10); const bank = aw.balance;
    await react(sock, msg, '✅');
    await sock.sendMessage(from, {
        text: `🎉 كفو يا @${senderN}! جاوبت صح ✅\nالإجابة: *${game.answer}*\n💰 +${aw.gained} نقاط${aw.doubled ? ' ✨ (مضاعفة!)' : ''} — رصيدك في البنك: ${bank} نقطة`,
        mentions: [sender]
    });
    return true;
}

// ── إعادة توجيه منشور قناة: تفاعل + متابعة بدون بادئة ──
// لما زول يحوّل منشور من قناة واتساب للبوت، البوت بيتفاعل ❤️ على الرسالة
// وبيتابع القناة طوالي — بدون ما يكتب أي أمر. في الخاص دايماً، وفي المجموعات المفعلة بس.
// (المنشور المُحوَّل من قناة بيجي فيه contextInfo.forwardedNewsletterMessageInfo)
function getForwardedChannelJid(msg) {
    const content = msg.message?.extendedTextMessage
        || msg.message?.imageMessage
        || msg.message?.videoMessage
        || msg.message?.audioMessage
        || msg.message?.documentMessage
        || msg.message?.stickerMessage
        || null;
    const info = content?.contextInfo?.forwardedNewsletterMessageInfo;
    return (info && info.newsletterJid) || null;
}

async function handleForwardedChannel(sock, msg, from) {
    const channelJid = getForwardedChannelJid(msg);
    if (!channelJid) return false;
    try { await react(sock, msg, '❤️'); } catch {}
    let name = '';
    try {
        if (typeof sock.newsletterMetadata === 'function') {
            const meta = await sock.newsletterMetadata('jid', channelJid);
            if (meta && meta.name) name = meta.name;
        }
    } catch {}
    try {
        if (typeof sock.newsletterFollow !== 'function') throw new Error('no-newsletter-api');
        await sock.newsletterFollow(channelJid);
        await sendText(sock, from, '✅ تابعت القناة' + (name ? ' *' + name + '*' : '') + ' وتفاعلت ❤️', msg);
    } catch (e) {
        await sendText(sock, from, '❌ ما قدرت أتابع القناة دي — جرّب .متابعة <رابط القناة>', msg);
    }
    return true;
}

// ── أسعار السوق الموازي من قناة الموازي على تيليجرام (صفحة المعاينة العامة t.me/s/sudan_xe) ──
// المصدر اللي المستخدم بيثق فيه — بيجيب آخر منشور أسعار (شراء/بيع لكل عملة + ذهب).
async function fetchMawaziRates() {
    try {
        const r = await axios.get('https://t.me/s/sudan_xe', { ...AX, timeout: 15000 });
        const html = String(r.data || '');
        const decode = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
        const posts = [...html.matchAll(/<div class="tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/g)]
            .map(m => decode(m[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').trim());
        const ratesPost = [...posts].reverse().find(t => t.includes('الدولار:') && t.includes('شراء'));
        if (!ratesPost) return null;
        const dateM = ratesPost.match(/اليوم:\s*([^\n]+)/);
        const lines = [];
        for (const raw of ratesPost.split('\n')) {
            const line = raw.trim();
            const m = line.match(/^(.+?):\s*شراء\s*([\d,]+)(?:\s*\|\s*بيع\s*([\d,]+))?$/);
            if (m) lines.push({ name: m[1].trim(), buy: m[2], sell: m[3] || '' });
        }
        if (!lines.length) return null;
        return { date: dateM ? dateM[1].trim() : '', lines };
    } catch { return null; }
}

// آخر سعر موازي من عناوين أخبار جوجل — أخبار حديثة بس (آخر 7 أيام)،
// عشان ما يرجع رقم قديم من شهور زي ما كان بيحصل (مثال: خبر 28/8).
async function fetchNewsBlackRate() {
    const clean = s => (s || '').replace(/<!\[CDATA\[/g, '').replace(/\]\]>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const cands = [];
    for (const qq of ['سعر الدولار في السودان اليوم', 'سعر الدولار في السودان السوق السوداء']) {
        try {
            const n = await axios.get(`https://news.google.com/rss/search?q=${encodeURIComponent(qq)}&hl=ar&gl=EG&ceid=EG:ar`, { ...AX, timeout: 12000 });
            const xml = String(n.data || '');
            const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 8);
            for (const m of items) {
                const title = clean((m[1].match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
                const pub = (m[1].match(/<pubDate>([^<]+)<\/pubDate>/) || [])[1] || '';
                const src = (title.split(' - ').pop() || '').trim();
                let num = null;
                let mm = title.match(/([\d,]+)\s*ألف\s*جنيه/);
                if (mm) num = parseFloat(mm[1].replace(/,/g, '')) * 1000;
                if (!num) { mm = title.match(/([\d,]+)\s*جنيه/); if (mm) num = parseFloat(mm[1].replace(/,/g, '')); }
                if (!num) { mm = title.match(/\(([\d,]+)\)\s*مقابل الدولار/); if (mm) num = parseFloat(mm[1].replace(/,/g, '')); }
                if (num && num >= 100 && num <= 100000) {
                    const d = pub ? new Date(pub) : null;
                    if (d && !isNaN(d) && Date.now() - d.getTime() <= 7 * 24 * 3600 * 1000) cands.push({ num, src, title, date: d });
                }
            }
        } catch {}
    }
    cands.sort((a, b) => b.date.getTime() - a.date.getTime());
    return cands[0] || null;
}

// ── حركات لونا الذاتية (2026-12-12): بتزهج فتقفل، وبتحيي الساكت ──
// قفل مؤقت 3 دقائق عند الزهج/السبام (المالك زاتو)، بتهدئة 30 دقيقة،
// وبتفتحو بنفسها ولو اتعاد الاتصال. إحياء: سكوت ساعتين، منشن 4 بالكتير
// من النشطين أخيراً، سؤال/تحدي/تصويت/لغز حقيقي بالدور، وما بيتكرر إلا
// بعد كلام بشري جديد وسكوت جديد و5 ساعات على الأقل من آخر إحياء.
const LUNA_AUTO = { lockMs: 10000, lockCooldownMs: 30 * 60000, silenceMs: 2 * 3600000, reviveCooldownMs: 5 * 3600000, startupGraceMs: 30 * 60000, tickMs: 30000, maxMentions: 4 };
const lunaIdsOf = (u) => (!u ? [] : typeof u === 'string' ? [u] : [u.id, u.lid, u.phoneNumber, u.jid, u.participant, u.participantAlt].filter(Boolean)).map(x => lunaStore.normId(x));
const lunaIsBot = (sock, u) => lunaActions.sameIdentity(u, sock && sock.user);

// مؤقّت فتح دقيق لقفل لونا (يدوي مؤقت أو ذاتي)؛ الفحص الدوري احتياطي
// بعد إعادة اتصال. مؤقّت قديم ما بيفتح قفل أحدث (نقارن لحظة الانتهاء).
function lunaScheduleUnlock(sock, from, store, sessionChatId, seconds, kind) {
    const g = lunaStore.groupState(store, from);
    if (!seconds) { delete g.autoLockUntil; delete g.lockKind; if (sessionChatId) lunaStore.save(sessionChatId, store); return; }
    g.autoLockUntil = Date.now() + seconds * 1000; g.lockKind = kind || 'manual';
    const until = g.autoLockUntil;
    if (sessionChatId) lunaStore.save(sessionChatId, store);
    const t = setTimeout(async () => {
        try {
            if (isWhatsAppNight(from)) return; // الفحص بعد الفجر بيفتحو
            const st = sessionChatId ? lunaStore.load(sessionChatId) : store;
            const gg = lunaStore.groupState(st, from);
            if (gg.autoLockUntil !== until) return;
            const meta2 = await sock.groupMetadata(from);
            if (meta2.announce) { await sock.groupSettingUpdate(from, 'not_announcement'); await sock.sendMessage(from, { text: gg.lockKind === 'manual' ? '🔓 فتحت الشات، انتهى وقت القفل.' : '🔓 فتحت الشات. تكلموا بهدوء، فقد هدأت 🌙' }); }
            delete gg.autoLockUntil; delete gg.lockKind; if (sessionChatId) lunaStore.save(sessionChatId, st);
        } catch {}
    }, seconds * 1000);
    if (t.unref) t.unref();
}
async function lunaAutoLockFresh(sock, from, store, sessionChatId, opts) {
    let meta = opts && opts.meta;
    try { const f = await sock.groupMetadata(from); if (f && f.participants) meta = f; } catch {}
    return lunaTryAutoLock(sock, from, store, sessionChatId, { ...(opts || {}), meta, botAdmin: meta && meta.participants ? lunaActions.botIsAdmin(meta, sock.user) : opts.botAdmin });
}
// بحث نت حقيقي للتحقق: جوجل لو مفاتيحو مضبوطة أصلاً، وإلا DuckDuckGo Lite
let lunaSearchOverride = null;
async function lunaWebSearch(q) {
    if (lunaSearchOverride) return lunaSearchOverride(q);
    const gKey = process.env.GOOGLE_API_KEY, gCx = process.env.GOOGLE_CX;
    if (gKey && gCx) {
        const r = await axios.get('https://www.googleapis.com/customsearch/v1', { params: { key: gKey, cx: gCx, q, hl: 'ar', num: 5 }, timeout: 15000 });
        return (r.data?.items || []).map(it => ({ title: (it.title || '').trim(), url: it.link || '', snippet: String(it.snippet || '').replace(/\s+/g, ' ').trim() }));
    }
    const r = await axios.get(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`, { ...AX, timeout: 15000 });
    const htmlText = String(r.data || '');
    const links = [...htmlText.matchAll(/href="([^"]+)" class='result-link'>([^<]+)<\/a>/g)];
    const snips = [...htmlText.matchAll(/class='result-snippet'>([\s\S]*?)<\/td>/g)];
    const out = [];
    for (let i = 0; i < links.length && out.length < 5; i++) {
        const rawHref = links[i][1];
        const title = links[i][2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim();
        if (/more info/i.test(title) || /duckduckgo-help/i.test(rawHref) || /ad_domain/i.test(rawHref)) continue;
        let href = rawHref; const m = rawHref.match(/uddg=([^&]+)/);
        if (m) { try { href = decodeURIComponent(m[1]); } catch {} }
        if (href.startsWith('//')) href = 'https:' + href;
        out.push({ title, url: href, snippet: (snips[i]?.[1] || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim() });
    }
    return out;
}

const lunaSearchAt = new Map(), lunaScareAt = new Map();
let lunaEditDelayMs = 700;
// مزحة تخويف بس: رسالة واحدة بتتعدل خطوات (تعديل واتساب الحقيقي زي
// .فحص_الاتصال)، وآخرها كشف صريح إنها مزحة. ما في ادعاء وصول لأي شيء.
const lunaHackerActive = new Set();
async function lunaHackerJoke(sock, from, msg, opts) {
    if (lunaHackerActive.has(from)) return false;
    lunaHackerActive.add(from);
    try {
      const steps = lunaPlus.hackerSteps(opts && opts.random);
      let sent = null;
      try { sent = await sock.sendMessage(from, { text: steps[0] }, { quoted: msg }); } catch {}
      if (!sent || !sent.key) { try { await sock.sendMessage(from, { text: steps[steps.length-1] }, { quoted: msg }); } catch {} return false; }
      for (const step of steps.slice(1)) {
        await new Promise(r => setTimeout(r, lunaEditDelayMs));
        try { await sock.sendMessage(from, { text: step, edit: sent.key }); }
        catch { try { await sock.sendMessage(from, { text: steps[steps.length-1] }); } catch {} return false; }
      }
      return true;
    } finally { lunaHackerActive.delete(from); }
}
async function lunaTryAutoLock(sock, from, store, sessionChatId, opts) {
    opts = opts || {};
    const now = opts.now == null ? Date.now() : opts.now;
    const botAdmin = (opts.meta && opts.meta.participants && opts.meta.participants.length && sock.user) ? lunaActions.botIsAdmin(opts.meta, sock.user) : opts.botAdmin;
    if (!String(from).endsWith('@g.us') || store.autoOn === false || !botAdmin || opts.gameActive) return false;
    if (opts.meta && opts.meta.announce) return false; // مقفول أصلاً (من أي زول): ما بتلمسو
    const g = lunaStore.groupState(store, from);
    if ((g.autoLockUntil || 0) > now || now - (g.lastAutoLockAt || 0) < LUNA_AUTO.lockCooldownMs) return false;
    try { await sock.groupSettingUpdate(from, 'announcement'); } catch { return false; }
    const lockSeconds = lunaStore.settingsOf(store).lockSeconds;
    g.lastAutoLockAt = now;
    if (opts.noTimer) { g.autoLockUntil = now + lockSeconds * 1000; g.lockKind = 'auto'; if (sessionChatId) lunaStore.save(sessionChatId, store); }
    else lunaScheduleUnlock(sock, from, store, sessionChatId, lockSeconds, 'auto');
    return lockSeconds;
}

const LUNA_REVIVE_POLLS = [
    { name: 'من الأقوى؟', values: ['إيتاشي', 'مادارا', 'ناروتو', 'ساسكي'] },
    { name: 'أفضل وقت للأنمي؟', values: ['الليل', 'العصر', 'أي وقت'] },
    { name: 'شاي أم قهوة؟', values: ['شاي', 'قهوة', 'عصير'] },
    { name: 'لو صرت شينوبي، قريتك؟', values: ['كونوها', 'سونا', 'كيري', 'كومو'] },
];
const LUNA_REVIVE_LINES = [
    'أين اختفيتم؟ الشات نائم وأنا مللت، ارجعوا 😏',
    'صمت طويل، هل هربتم مني؟ عودوا، عندي كلام 🌙',
    'أنا لونا، ولا أحب المجالس النائمة. أين أنتم؟ 😏',
];

async function lunaSchedulerTick(sessions, opts) {
    opts = opts || {};
    const now = opts.now == null ? Date.now() : opts.now;
    const rnd = typeof opts.random === 'function' ? opts.random : Math.random;
    if (opts.isNight ? opts.isNight() : human.isNightKhartoum()) return; // الليل واتساب مفصول أصلاً
    for (const id of Object.keys(sessions || {})) {
        const session = sessions[id];
        const sock = session && session.sock;
        if (!sock || !sock.user || session._connected === false) continue;
        const store = lunaStore.load(id);
        const settings = opts.settingsOf ? opts.settingsOf(id) : getSessionSettings(id);
        const groups = Array.isArray(settings.activeGroups) ? settings.activeGroups : [];
        let dirty = false, revived = 0;
        // أدمن مؤقت مستحق (منه المنتهي بالليل: الفحص ده ما بيشتغل إلا صاحي ومتصل)
        if (await tempAdmin.tickStore(sock, id, store, { now, isNight: opts.isNight })) dirty = true;
        // كتم ماكس المجدول المستحق (الليل رجع فوق؛ المستحق بالليل بيتنفذ صاحي)
        await runMaxDueJobs(sock, id, now, groups);
        // 1) فتح قفلها هي المنتهي، حتى لو الذاتي مقفول هسه أو بعد إعادة اتصال
        for (const [jid, g] of Object.entries(store.groups || {})) {
            if (!g.autoLockUntil || g.autoLockUntil > now) continue;
            try {
                const meta = await sock.groupMetadata(jid);
                if (meta.announce) {
                    await sock.groupSettingUpdate(jid, 'not_announcement');
                    await sock.sendMessage(jid, { text: g.lockKind === 'manual' ? '🔓 فتحت الشات، انتهى وقت القفل.' : '🔓 فتحت الشات. تكلموا بهدوء، فقد هدأت 🌙' });
                }
                delete g.autoLockUntil; delete g.lockKind; dirty = true; // ما مقفول؟ زول فتحو، نسينا
            } catch { /* بنحاول تاني في الفحص الجاي */ }
        }

        // حضور خفيف أثناء النشاط: مرة كل 90 دقيقة بالكثير، بعد 8 رسائل،
        // مجموعة واحدة في الفحص، وبلا لعبة/قفل/إيقاف/ليل.
        if (store.autoOn !== false && store.globalOn && now - (opts.startedAt || 0) >= LUNA_AUTO.startupGraceMs) {
            for (const jid of groups) {
                if (store.stoppedChats.includes(jid) || activeGames.has(jid)) continue;
                const g = lunaStore.groupState(store, jid);
                const chatMsgs = lunaStore.chatMessages(store, jid, now);
                const lastLunaAt = Math.max(0, ...((store.messages || {})[jid] || []).map(m => m.at || 0));
                if ((g.autoLockUntil || 0) > now || !lunaPlus.shouldPresence(g, now, rnd, { messages: chatMsgs, lastLunaAt, reservedAt: lunaPresenceReserved.get(id+'|'+jid) || 0 })) continue;
                const pLine = lunaPlus.presenceLine(chatMsgs, rnd); if (!pLine) continue;
                let meta; try { meta = await sock.groupMetadata(jid); } catch { continue; }
                if (meta.announce) continue;
                const members = new Map();
                for (const x of (meta.participants||[]).filter(x=>!lunaIsBot(sock,x))) for (const id of lunaIdsOf(x)) members.set(id,lunaStore.normId(x.id));
                const mentions=[...new Set((g.recent||[]).map(x=>members.get(lunaStore.normId(x))).filter(Boolean))].slice(0,2);
                lunaPresenceReserved.set(id+'|'+jid, now); // الحجز قبل الإرسال والحفظ فوراً
                g.lastPresenceAt=now; g.presenceCount=g.humanCount||0; dirty=true; lunaStore.save(id, store);
                try { await sock.sendMessage(jid,{text:`${mentions.map(j=>'@'+j.split('@')[0]).join(' ')}${mentions.length?'\\n':''}${pLine}`,mentions}); } catch {}
                break;
            }
        }
        // 2) إحياء الساكت، مجموعة واحدة بالكتير في الفحص الواحد
        if (store.autoOn !== false && store.globalOn && now - (opts.startedAt || 0) >= LUNA_AUTO.startupGraceMs) {
            for (const jid of groups) {
                if (revived) break;
                if (store.stoppedChats.includes(jid) || activeGames.has(jid)) continue;
                const g = lunaStore.groupState(store, jid);
                if (!g.lastHumanAt) { g.lastHumanAt = now; dirty = true; continue; } // أول مرة نشوفها: سماح، ما إرسال فوري
                if (now - g.lastHumanAt < LUNA_AUTO.silenceMs) continue;
                if ((g.lastReviveAt || 0) >= g.lastHumanAt) continue; // أحيت وما زول رد: ما بتزن إلا بعد كلام جديد
                if (now - (g.lastReviveAt || 0) < LUNA_AUTO.reviveCooldownMs || (g.autoLockUntil || 0) > now) continue;
                let meta;
                try { meta = await sock.groupMetadata(jid); } catch { continue; }
                if (meta.announce) continue; // مقفول: ما في فايدة من المنشن
                const members = (meta.participants || []).filter(p => !lunaIsBot(sock, p));
                if (!members.length) continue;
                const byId = new Map();
                for (const p of members) for (const x of lunaIdsOf(p)) byId.set(x, lunaStore.normId(p.id));
                const chosen = [];
                for (const r of g.recent || []) { const j = byId.get(lunaStore.normId(r)); if (j && !chosen.includes(j)) chosen.push(j); }
                for (const p of members) { const j = lunaStore.normId(p.id); if (j && !chosen.includes(j)) chosen.push(j); }
                const mentions = chosen.slice(0, LUNA_AUTO.maxMentions);
                const kind = (g.reviveCount || 0) % (lunaStore.settingsOf(store).activitiesOn ? 4 + lunaGames.KINDS.length : 4);
                g.lastReviveAt = now; g.reviveCount = (g.reviveCount || 0) + 1; dirty = true; revived++;
                lunaStore.save(id, store); dirty = false; // حجز قبل الإرسال: ما في تكرار
                const ginfo = itachiCall.noteGroupInfo(jid, meta, now);
                const gname = ginfo && ginfo.subject;
                const gsnip = ginfo ? itachiCall.redactInviteLinks(ginfo.desc).replace(/\s+/g, ' ').trim().slice(0, 120) : '';
                const intro = `${mentions.map(j => '@' + j.split('@')[0]).join(' ')}\n${gname ? `«${gname}» نائم؟ ` : ''}${LUNA_REVIVE_LINES[Math.floor(rnd() * LUNA_REVIVE_LINES.length) % LUNA_REVIVE_LINES.length]}${gsnip && kind === 0 && (g.reviveCount || 0) % 3 === 0 ? `\nالوصف يقول «${gsnip}»، فأثبتوا ذلك 😏` : ''}`;
                try {
                    if (kind === 0) await sock.sendMessage(jid, { text: `${intro}\n\n🌙 ${lunaActions.QUESTIONS[Math.floor(rnd() * lunaActions.QUESTIONS.length) % lunaActions.QUESTIONS.length]}`, mentions });
                    else if (kind === 1) await sock.sendMessage(jid, { text: `${intro}\n\n🎯 ${lunaActions.CHALLENGES[Math.floor(rnd() * lunaActions.CHALLENGES.length) % lunaActions.CHALLENGES.length]}`, mentions });
                    else if (kind === 2) {
                        await sock.sendMessage(jid, { text: `${intro}\n\nصوّتوا، والحكم بعدها لي 😏`, mentions });
                        const poll = LUNA_REVIVE_POLLS[Math.floor(rnd() * LUNA_REVIVE_POLLS.length) % LUNA_REVIVE_POLLS.length];
                        await sock.sendMessage(jid, { poll: { name: poll.name, values: poll.values, selectableCount: 1 } });
                    } else if (kind === 3) {
                        await sock.sendMessage(jid, { text: `${intro}\n\nنلعب؟ لغز سريع 🧩`, mentions });
                        await startRiddleGame(sock, jid, null, { seconds: 300 });
                    } else {
                        await sock.sendMessage(jid, { text: `${intro}\n\nفعالية سريعة، وأنا الحكم الصارم 😏`, mentions });
                        await startLunaGame(sock, jid, null, lunaGames.KINDS[(kind - 4) % lunaGames.KINDS.length], { seconds: 300, random: rnd });
                    }
                } catch (e) { console.log('[LUNA] revive fail ' + jid + ': ' + (e && e.message)); }
            }
        }
        if (dirty) lunaStore.save(id, store);
    }
}

// مؤقّت واحد للعملية كلها (زي رمضان): الفحص بيحترم الليل والاتصال،
// فما بيتراكم مع إعادة الاتصال ولا بيصحي واتساب.
function startLunaScheduler(getSessions, opts) {
    opts = opts || {};
    const startedAt = opts.startedAt == null ? Date.now() : opts.startedAt;
    let ticking = false;
    const tick = async () => {
        if (ticking) return;
        ticking = true;
        try { await lunaSchedulerTick(getSessions(), { startedAt }); }
        catch (e) { console.log('[LUNA] tick error: ' + (e && e.message)); }
        finally { ticking = false; }
    };
    if (!opts.manual) {
        const t = setInterval(tick, LUNA_AUTO.tickMs);
        if (t.unref) t.unref();
        console.log('[LUNA] auto scheduler started (annoyed lock 10s, revive after 2h silence)');
    }
    return { tick, startedAt };
}


// ══ Itachi Max: ربط lib/max.js + وسائط + تلجرام + تعريب ══
// الوحدات نقية/مختبرة وحدها؛ هنا بس ترجمة أوامر واتساب ليها، ببوابات
// مالك/مشرف/خاص صريحة. الحظر هنا حظر من البوت (ما حظر واتساب)، وتعطيل
// الأمر لغير المالك، والموثوق (sudo) بيقدر كتم مجدول وردود محفوظة بس —
// ما بيحظر ولا بيغير بادئة ولا خصوصية ولا بيتجاوز التعطيل.
const maxBot = createMax({
    dirFor: (id) => path.join(CONFIG.SESSIONS_DIR, String(id)),
    ownerIds: [String(CONFIG.OWNER_NUMBER || '').replace(/\D/g, '') + '@s.whatsapp.net'],
    protectedCommands: ['تفعيل', 'ايقاف', 'إيقاف', 'botstart', 'botstop', 'بادئة', 'بادئه', 'تفعيل_امر', 'تفعيل_أمر', 'تعطيل_امر', 'تعطيل_أمر', 'حظر_بوت', 'فك_حظر', 'القائمة', 'menu', 'help', 'مساعدة'],
});
const MAX_DEPS = { media: maxMedia, telegram: telegramDl, arabize: gameArabize, download: null, httpGet: null, gemini: null };
let maxArabizeBusy = false, maxMediaBusy = false;
const maxSeenMsgs = new Map(); // session -> [msgId] لمنع عدّ بعثة الرسائل مرتين
function maxRecordMessage(sessionChatId, sender, msgId) {
    try {
        if (msgId) {
            const k = String(sessionChatId);
            const seen = maxSeenMsgs.get(k) || [];
            if (seen.includes(String(msgId))) return;
            seen.push(String(msgId)); if (seen.length > 500) seen.splice(0, seen.length - 500);
            maxSeenMsgs.set(k, seen);
        }
        // ما بنكتب max.json مع كل رسالة: بنجمع ونفرّغ كل 30 ثانية أو عند البعثات
        const k = String(sessionChatId) + '|' + sender;
        maxMsgPending.set(k, (maxMsgPending.get(k) || 0) + 1);
    } catch {}
}
const maxMsgPending = new Map();
function maxFlushMessages() {
    for (const [k, n] of maxMsgPending) {
        maxMsgPending.delete(k);
        const i = k.indexOf('|');
        try { maxBot.recordAction(k.slice(0, i), k.slice(i + 1), 'message', n); } catch {}
    }
}
{ const t = setInterval(maxFlushMessages, 30000); if (t.unref) t.unref(); }
const maxRecord = (s, u, a) => { try { maxBot.recordAction(s, u, a); } catch {} };

// هدف أمر: منشن، أو صاحب المقتبس، أو رقم مكتوب (سوداني 0… أو دولي)
function maxTarget(msg, q) {
    const ctx = getContextInfo(msg) || {};
    if (ctx.mentionedJid && ctx.mentionedJid[0]) return { jid: lunaStore.normId(ctx.mentionedJid[0]), rest: String(q || '').replace(/@\S+/g, '').trim() };
    const m = String(q || '').match(/(?:^|\s)(\+?\d[\d\s-]{6,17}\d)(?=$|\s)/);
    if (m) {
        let d = m[1].replace(/\D/g, '');
        if (/^0\d{9}$/.test(d)) d = '249' + d.slice(1);
        if (/^\d{7,15}$/.test(d)) return { jid: d + '@s.whatsapp.net', rest: String(q).replace(m[1], '').trim() };
    }
    if (ctx.participant) return { jid: lunaStore.normId(ctx.participant), rest: String(q || '').trim() };
    return { jid: null, rest: String(q || '').trim() };
}

// وسائط الرسالة نفسها (تعليق على صورة/ملف) أو المقتبسة، أي نوع
async function maxGetMedia(sock, from, msg) {
    if (MAX_DEPS.download) return MAX_DEPS.download(sock, from, msg);
    const TYPES = ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage'];
    const kindOf = t => t.replace('Message', '');
    const own = TYPES.find(t => msg.message && msg.message[t]);
    const ctx = getContextInfo(msg) || {};
    const quotedRaw = ctx.quotedMessage;
    const quoted = quotedRaw && (quotedRaw.viewOnceMessage?.message || quotedRaw.viewOnceMessageV2?.message || quotedRaw);
    const qType = quoted && TYPES.find(t => quoted[t]);
    const dl = { logger: require('pino')({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage };
    const grab = async (m, type, node) => ({
        buffer: await require('@whiskeysockets/baileys').downloadMediaMessage(m, 'buffer', {}, dl).catch(() => null),
        kind: kindOf(type), type, fileName: node.fileName || null, mimetype: node.mimetype || null,
    });
    if (own) return grab(msg, own, msg.message[own]);
    if (qType) return grab({ message: quoted, key: { remoteJid: from, id: ctx.stanzaId || msg.key.id, participant: ctx.participant } }, qType, quoted[qType]);
    return { buffer: null, kind: null };
}

async function maxSendMediaError(sock, from, msg, e) {
    const text = e && e.code === 'MEDIA_FONT_UNAVAILABLE'
        ? '❌ ما في خط عربي مثبت على الاستضافة، فملصق النص ما بيطلع صح — ما حأرسل ملصقاً مكسوراً.'
        : '❌ ' + ((e && e.message) || 'فشلت معالجة الوسائط');
    await sendText(sock, from, text, msg);
}
// معالجة وسائط واحدة في العملية (استضافة صغيرة: ffmpeg متوازي بيخنقها)
async function maxWithMedia(sock, from, msg, fn) {
    if (maxMediaBusy) { await sendText(sock, from, '⏳ في وسائط بتتعالج هسه، حاول بعد شوية.', msg); return true; }
    maxMediaBusy = true;
    try { await fn(); } catch (e) { await maxSendMediaError(sock, from, msg, e); }
    finally { maxMediaBusy = false; }
    return true;
}

async function handleMaxFileToTxt(sock, from, msg) {
    return maxWithMedia(sock, from, msg, async () => {
        const m = await maxGetMedia(sock, from, msg);
        if (!m.buffer || m.kind !== 'document') { await sendText(sock, from, '❌ ردّ على ملف نصي بالأمر .ملف_إلى_نص', msg); return; }
        const r = await MAX_DEPS.media.textFileToText(m.buffer, { filename: m.fileName || undefined, mimeType: m.mimetype || undefined });
        const body = r.text.length > 3500 ? r.text.slice(0, 3500) + '\n\n…(اتقص، الملف أطول من رسالة)' : r.text;
        await sendText(sock, from, body || '(ملف فارغ)', msg, { raw: true });
    });
}
async function handleMaxImg2Pdf(sock, from, msg) {
    return maxWithMedia(sock, from, msg, async () => {
        const m = await maxGetMedia(sock, from, msg);
        if (!m.buffer || !['image', 'sticker'].includes(m.kind)) { await sendText(sock, from, '❌ ردّ على صورة بالأمر .صورة_إلى_pdf', msg); return; }
        const pdf = await MAX_DEPS.media.imageToPdf(m.buffer);
        await sock.sendMessage(from, { document: pdf, mimetype: 'application/pdf', fileName: 'itachi-image.pdf', caption: '✅ PDF جاهز' }, { quoted: msg });
    });
}

// مترجم التعريب: Gemini الموجود، دفعة JSON صارمة، توكنات الحماية حرفياً
function maxArabizeTranslator() {
    const apiKey = CONFIG.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '';
    if (!apiKey) return null;
    return async (strings) => {
        const call = MAX_DEPS.gemini || callGemini;
        const raw = await call(apiKey, JSON.stringify(strings), {
            temperature: 0.1, maxOutputTokens: 8192,
            systemText: 'Translate each string in the JSON array to clear Modern Standard Arabic for a video game. Return ONLY a JSON array of strings, same length and order, no markdown, no explanation. Tokens like [[AW_TOKEN_0]] are placeholders: keep every token literally unchanged, exactly once, in a sensible position. Do not add or remove tokens.',
        });
        const clean = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
        const out = JSON.parse(clean);
        if (!Array.isArray(out) || out.length !== strings.length || out.some(x => typeof x !== 'string')) throw new Error('bad translate shape');
        return out;
    };
}

// كتم مجدول مستحق: يستهلكه مجدول لونا (بيحترم الليل والاتصال أصلاً)؛
// مجموعة اتقفل فيها البوت بعد الجدولة ما بتتلمس.
async function runMaxDueJobs(sock, sessionChatId, now, activeGroups) {
    let jobs = [];
    try { jobs = maxBot.dueJobs(sessionChatId, now); } catch { return []; }
    const done = [];
    for (const j of jobs) {
        if (!String(j.chatId).endsWith('@g.us') || (Array.isArray(activeGroups) && !activeGroups.includes(j.chatId))) continue;
        try {
            await sock.groupSettingUpdate(j.chatId, j.type === 'mute' ? 'announcement' : 'not_announcement');
            await sock.sendMessage(j.chatId, { text: j.type === 'mute' ? '🔇 اتكتمت المجموعة زي ما اتجدول.' : '🔓 اتفك كتم المجموعة المجدول.' });
            done.push(j);
        } catch (e) { console.log('[MAX] scheduled ' + j.type + ' fail: ' + (e && e.message)); }
    }
    return done;
}

const MAX_ALIASES = {
    'بادئه': 'بادئة', 'تعطيل_أمر': 'تعطيل_امر', 'تفعيل_أمر': 'تفعيل_امر', 'الأوامر_المعطلة': 'الاوامر_المعطلة',
    'تشخيص_البيئه': 'تشخيص_البيئة', 'إكس_أو': 'اكس_او', 'اكس_أو': 'اكس_او', 'إلغاء_اكس': 'الغاء_اكس',
    'إلغاء_مشنقة': 'الغاء_مشنقة', 'إلغاء_مجدول': 'الغاء_مجدول', 'أطعم': 'اطعم', 'إضافة_عضو': 'اضافة_عضو',
    'تأثير_صوره': 'تأثير_صورة', 'معلومات_الوسائط': 'معلومات_وسائط', 'مكافاه_البعثات': 'مكافأة_البعثات',
    'ار_بي_جي': 'rpg', 'طقس_ثلاثة': 'طقس_3', 'الصلاه_التاليه': 'الصلاة_التالية', 'صلاة_تالية': 'الصلاة_التالية',
    'صناعة_شعار': 'شعار_نصي', 'شعار_اسم': 'شعار_نصي', 'اقتباس_صورة': 'بطاقة_اقتباس', 'ميم_صورتي': 'نص_على_صورة',
    'تحميل_تلجرام': 'تلجرام', 'تيليجرام': 'تلجرام', 'تعريب_لعبه': 'تعريب_لعبة', 'ملصق_نص_متحرك': 'ملصق_نص',
};

async function handleMaxCommand(c) {
    const { sock, from, msg, sessionChatId: S, sender, isOwner, isGroup, botAdmin, meta, q } = c;
    // الشخصي والاقتصاد (ملاحظات/مهام/ميزانية/بعثات/حيوان/RPG/بنك)
    // بالمفتاح القانوني؛ ألعاب المحادثة والغياب والإدارة بـsender الخام
    const econKey = c.econKey || sender;
    const econIds = (c.econIds && c.econIds.length) ? c.econIds : sender;
    const cmd = MAX_ALIASES[c.rawCommand] || c.rawCommand;
    const say = (t, o) => sendText(sock, from, t, msg, o);
    const isDM = /@(s\.whatsapp\.net|lid)$/.test(from);
    const admin = c.isAdmin || isOwner;
    const sudo = !!c.isSudoUser;
    const ownerOnly = async () => { if (isOwner) return false; await say('🔒 الأمر ده للمالك بس.'); return true; };
    const dmOnly = async () => { if (isDM) return false; await say('🔒 ده في الخاص بس، ما في المجموعة.'); return true; };
    const groupAdmin = async () => {
        if (!isGroup) { await say('❌ ده للمجموعات بس.'); return true; }
        if (!admin) { await say('🔒 للمشرفين أو المالك بس.'); return true; }
        if (!botAdmin) { await say('❌ البوت ما مشرف هنا، فما بيقدر ينفذها.'); return true; }
        return false;
    };
    const result = async (r, okText) => { await say(r && r.ok && okText ? okText : ((r && r.text) || '❌ ما تم.')); return true; };

    if (cmd === 'مغادرة_المجموعة' || cmd === 'اطلع') { // Atlas leave: مالك بس
        if (await ownerOnly()) return true;
        if (!isGroup) { await say('❌ ده للمجموعات بس.'); return true; }
        await say('🌙 تمام، طالع من المجموعة.'); await sock.groupLeave(from); return true;
    }
    // ── إدارة البوت (مالك) ──
    if (cmd === 'حظر_بوت' || cmd === 'فك_حظر' || cmd === 'موثوق' || cmd === 'حذف_موثوق') {
        if (await ownerOnly()) return true;
        const t = maxTarget(msg, q);
        if (!t.jid) { await say('❌ منشن الزول، أو رد على رسالتو، أو اكتب رقمو.'); return true; }
        const botIds = [sock.user && sock.user.id, sock.user && sock.user.lid].filter(Boolean).map(x => lunaStore.normId(x));
        if (botIds.includes(t.jid)) { await say('❌ ما بحظر نفسي ولا بوثّقها.'); return true; }
        if (cmd === 'حظر_بوت') return result(maxBot.banUser(S, t.jid, { isOwner: true, by: sender, reason: t.rest || undefined }), '🚫 اتحظر من استخدام البوت (حظر بوت، ما حظر واتساب).');
        if (cmd === 'فك_حظر') return result(maxBot.unbanUser(S, t.jid, { isOwner: true }), '✅ اتفك حظرو من البوت.');
        if (cmd === 'موثوق') return result(maxBot.addSudo(S, t.jid, { isOwner: true, by: sender }), '🛡️ بقى موثوق: كتم مجدول وردود محفوظة بس.');
        return result(maxBot.removeSudo(S, t.jid, { isOwner: true }), '✅ اتشال من الموثوقين.');
    }
    if (cmd === 'المحظورين' || cmd === 'الموثوقين' || cmd === 'الاوامر_المعطلة' || cmd === 'تشخيص_البيئة') {
        if (await ownerOnly() || await dmOnly()) return true;
        const r = cmd === 'المحظورين' ? maxBot.listBanned(S) : cmd === 'الموثوقين' ? maxBot.listSudo(S)
            : cmd === 'الاوامر_المعطلة' ? maxBot.listDisabled(S) : maxBot.diagnostics();
        await say(design.box(cmd === 'تشخيص_البيئة' ? '🧪 متغيرات البيئة (وجود بس)' : '🛡️ ' + cmd, r.text), { raw: true });
        return true;
    }
    if (cmd === 'تعطيل_امر' || cmd === 'تفعيل_امر') {
        if (await ownerOnly()) return true;
        const name = String(q || '').trim().replace(/^[.!#]+/, '');
        if (!name) { await say('❌ مثال: .تعطيل_امر نكتة'); return true; }
        return result(cmd === 'تعطيل_امر' ? maxBot.disableCommand(S, name, { isOwner: true, by: sender }) : maxBot.enableCommand(S, name, { isOwner: true }));
    }
    if (cmd === 'بادئة') {
        if (await ownerOnly()) return true;
        const p = String(q || '').trim();
        if (!p) { await say(`بادئة الجلسة: ${maxBot.getPrefix(S, CONFIG.PREFIX || '.')}\nالنقطة . بتفضل شغالة دائماً احتياطياً.\nتغيير: .بادئة ! — رجوع: .بادئة افتراضية`); return true; }
        const r = maxBot.setPrefix(S, /^(افتراضية|افتراضي|reset)$/.test(p) ? '' : p, { isOwner: true });
        await say(r.ok ? r.text + '\nالنقطة . بتفضل شغالة احتياطياً، فما بتقفل نفسك برة.' : r.text);
        return true;
    }

    // ── غياب وردود محفوظة وكتم مجدول ──
    if (cmd === 'غياب') return result(maxBot.setAfk(S, sender, q || undefined));
    if (cmd === 'رجعت') return result(maxBot.clearAfk(S, sender));
    if (cmd === 'رد_محفوظ' || cmd === 'حذف_رد') {
        if (!isOwner && !sudo) { await say('🔒 الردود المحفوظة للمالك أو موثوق.'); return true; }
        if (cmd === 'حذف_رد') return result(maxBot.removeKeyword(S, from, q, { isOwner: true }));
        const [kw, ...rest] = String(q || '').split('|');
        if (!kw.trim() || !rest.join('|').trim()) { await say('❌ مثال: .رد_محفوظ سلام | وعليكم السلام'); return true; }
        return result(maxBot.setKeyword(S, from, kw.trim(), rest.join('|').trim(), { isOwner: true, by: sender }));
    }
    if (cmd === 'الردود_المحفوظة') return result(maxBot.listKeywords(S, from));
    if (cmd === 'كتم_مجدول') {
        if (!isGroup) { await say('❌ الكتم المجدول للمجموعات بس.'); return true; }
        if (!admin && !sudo) { await say('🔒 للمشرفين أو المالك أو موثوق.'); return true; }
        const [after, dur] = String(q || '').split('|').map(x => x.trim());
        const afterMs = maxBot.parseDelayMs(after);
        const durMs = dur ? maxBot.parseDelayMs(dur) : null;
        if (!afterMs || (dur && !durMs)) { await say('❌ مثال: .كتم_مجدول 10 دقائق | 30 دقيقة\n(بدون مدة = كتم لحدي ما تفكوه)'); return true; }
        return result(maxBot.scheduleMute(S, from, Date.now() + afterMs, { isOwner, isAdmin: admin || sudo, by: sender, durationMs: durMs || undefined }));
    }
    if (cmd === 'المجدول') return result(maxBot.listJobs(S, from));
    if (cmd === 'الغاء_مجدول') return result(maxBot.cancelJob(S, String(q || '').trim(), { isOwner: isOwner || sudo, by: sender }));

    // ── شخصي (خاص بس: ملاحظات وميزانية ما بتتعرض في مجموعة) ──
    if (['ملاحظة', 'ملاحظاتي', 'حذف_ملاحظة', 'مهمة', 'مهامي', 'تمت', 'حذف_مهمة', 'دخل', 'صرف', 'ميزانيتي'].includes(cmd)) {
        if (await dmOnly()) return true;
        if (cmd === 'ملاحظة') return result(maxBot.addNote(S, econKey, q));
        if (cmd === 'ملاحظاتي') return result(maxBot.listNotes(S, econKey));
        if (cmd === 'حذف_ملاحظة') return result(maxBot.deleteNote(S, econKey, q.trim()));
        if (cmd === 'مهمة') return result(maxBot.addTask(S, econKey, q));
        if (cmd === 'مهامي') return result(maxBot.listTasks(S, econKey));
        if (cmd === 'تمت') return result(maxBot.doneTask(S, econKey, q.trim()));
        if (cmd === 'حذف_مهمة') return result(maxBot.deleteTask(S, econKey, q.trim()));
        if (cmd === 'ميزانيتي') return result(maxBot.budgetSummary(S, econKey));
        const m = String(q || '').trim().match(/^([\d.,]+)\s*(.*)$/);
        if (!m) { await say('❌ مثال: .دخل 5000 راتب — .صرف 300 أكل'); return true; }
        return result(maxBot.budgetAdd(S, econKey, cmd === 'دخل' ? 'income' : 'expense', Number(m[1].replace(/,/g, '')), m[2] || undefined));
    }

    // ── ألعاب ماكس وبعثات وحيوان وRPG ──
    if (cmd === 'اكس_او') {
        const t = /^(بوت|bot)?$/.test(String(q || '').trim()) ? { jid: null } : maxTarget(msg, q);
        const r = maxBot.startTicTacToe(S, from, t.jid ? { playerX: sender, playerO: t.jid } : { playerX: sender, vsBot: true });
        if (r.ok) maxRecord(S, econKey, 'game');
        await say(r.text + (r.ok ? '\nالحركة: .حركة 5' : '')); return true;
    }
    if (cmd === 'حركة') return result(maxBot.moveTicTacToe(S, from, sender, Number(String(q).trim())));
    if (cmd === 'الغاء_اكس') return result(maxBot.cancelTicTacToe(S, from, { isOwner, by: sender, userId: sender }));
    if (cmd === 'مشنقة') {
        const r = maxBot.startHangman(S, from, {});
        if (r.ok) maxRecord(S, econKey, 'game');
        await say(r.text + (r.ok ? '\nالتخمين: .حرف س' : '')); return true;
    }
    if (cmd === 'حرف') return result(maxBot.guessHangman(S, from, sender, q));
    if (cmd === 'الغاء_مشنقة') {
        if (isGroup && !admin && !sudo) { await say('🔒 إلغاء لعبة المجموعة للمشرفين أو المالك.'); return true; }
        return result(maxBot.cancelHangman(S, from, { isOwner, by: sender, userId: sender }));
    }
    if (cmd === 'بعثات') { maxFlushMessages(); const r = maxBot.missionsStatus(S, econKey); await say(r.text + '\nالمكافأة: .مكافأة_البعثات'); return true; }
    if (cmd === 'مكافأة_البعثات') { maxFlushMessages();
        const r = maxBot.claimReadyMissions(S, econKey);
        if (r.total > 0) { const e = getPlayerEntry(S, econIds); e.points = (e.points || 0) + r.total; saveGamePoints(S); await say(`${r.text}\nرصيد البنك: ${e.points} نقطة`); }
        else await say(r.text);
        return true;
    }
    if (cmd === 'تبني') {
        const parts = String(q || '').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) { await say('❌ مثال: .تبني لولو قطة'); return true; }
        return result(maxBot.adoptPet(S, econKey, parts[0], parts.slice(1).join(' ') || undefined));
    }
    if (cmd === 'حيواني') return result(maxBot.petStatus(S, econKey));
    if (cmd === 'اطعم' || cmd === 'لعب_حيوان') {
        const r = cmd === 'اطعم' ? maxBot.feedPet(S, econKey) : maxBot.playPet(S, econKey);
        if (r.ok) maxRecord(S, econKey, 'pet');
        return result(r);
    }
    if (cmd === 'rpg') {
        const sub = String(q || '').trim();
        const acts = { 'استكشف': () => maxBot.rpgExplore(S, econKey), 'قاتل': () => maxBot.rpgFight(S, econKey), 'اجمع': () => maxBot.rpgGather(S, econKey), 'تعالج': () => maxBot.rpgHeal(S, econKey) };
        if (!sub) { const r = maxBot.rpgProfile(S, econKey); await say(r.text + '\n.rpg استكشف / قاتل / اجمع / تعالج'); return true; }
        if (!acts[sub]) { await say('❌ .rpg استكشف / قاتل / اجمع / تعالج'); return true; }
        const r = acts[sub]();
        if (r.ok && sub !== 'تعالج') maxRecord(S, econKey, 'rpg');
        return result(r);
    }

    // ── أدوات نص وحساب ──
    if (cmd === 'وحدات') return result(maxBot.convertUnitsText(q));
    if (cmd === 'عمر') return result(maxBot.age(String(q).trim()));
    if (cmd === 'فرق_تاريخ') { const p = String(q).trim().split(/\s+/); return result(maxBot.dateDiff(p[0], p[1])); }
    if (cmd === 'نسبة') {
        const m = String(q).trim().match(/^([\d.]+)\s*([%٪])?\s*(?:من|\/)\s*([\d.]+)$/);
        if (!m) { await say('❌ مثال: .نسبة 25 من 200 — أو .نسبة 10٪ من 200'); return true; }
        return result(m[2] ? maxBot.percentValue(Number(m[1]), Number(m[3])) : maxBot.percentOf(Number(m[1]), Number(m[3])));
    }
    if (cmd === 'تغير_نسبة') { const p = String(q).trim().split(/\s+/).map(Number); return result(maxBot.percentChange(p[0], p[1])); }
    if (['عد_كلمات', 'روابط_النص', 'حذف_مكرر'].includes(cmd)) {
        const input = String(q || '').trim() || getQuotedText(msg);
        if (!input) { await say('❌ اكتب النص بعد الأمر أو رد على رسالة.'); return true; }
        const r = cmd === 'عد_كلمات' ? maxBot.countWords(input) : cmd === 'روابط_النص' ? maxBot.extractLinks(input) : maxBot.removeDuplicates(input);
        await say(r.text, { raw: true }); return true;
    }

    // ── وسائط حقيقية ──
    if (['ملصق_لصورة', 'لقطة_فيديو', 'استخراج_صوت', 'معلومات_وسائط', 'تأثير_صورة', 'تأثير_صوت', 'ملصق_نص', 'شعار_نصي', 'بطاقة_اقتباس', 'نص_على_صورة'].includes(cmd)) {
        return maxWithMedia(sock, from, msg, async () => {
            if (cmd === 'ملصق_نص') {
                if (!String(q || '').trim()) { await say('❌ مثال: .ملصق_نص ايتاشي'); return; }
                await sock.sendMessage(from, { sticker: await MAX_DEPS.media.animatedTextSticker(q.trim()) }, { quoted: msg });
                return;
            }
            if (cmd === 'شعار_نصي') {
                const styles = { 'نيون': 'neon', 'نار': 'fire', 'ناري': 'fire', 'جليد': 'ice', 'ثلج': 'ice', 'ذهبي': 'gold', 'ذهب': 'gold', 'بنفسجي': 'violet' };
                let rest = String(q || '').trim();
                const first = rest.split(/\s+/)[0];
                const style = styles[first] || 'neon';
                if (styles[first]) rest = rest.slice(first.length).trim();
                const [name, ...tag] = rest.split('|').map(x => x.trim());
                if (!name) { await say('❌ مثال: .شعار_نصي نيون لونا | أسطورة المجموعة\nالأنماط: نيون، نار، جليد، ذهبي، بنفسجي'); return; }
                await sock.sendMessage(from, { image: await MAX_DEPS.media.logoImage(name, { style, tagline: tag.join(' | ') }), mimetype: 'image/png', caption: '✅ شعار ' + name }, { quoted: msg });
                return;
            }
            if (cmd === 'بطاقة_اقتباس') {
                const input = String(q || '').trim() || getQuotedText(msg);
                if (!input) { await say('❌ مثال: .بطاقة_اقتباس الصمت أبلغ من الكلام | لونا\nأو رد على رسالة بالأمر.'); return; }
                const [text, ...author] = input.split('|').map(x => x.trim());
                await sock.sendMessage(from, { image: await MAX_DEPS.media.quoteCard(text, { author: author.join(' | ') }), mimetype: 'image/png', caption: '✅ بطاقة اقتباس' }, { quoted: msg });
                return;
            }
            const m = await maxGetMedia(sock, from, msg);
            if (!m.buffer) { await say('❌ رد على الوسائط بالأمر، أو ابعتها والأمر في تعليقها.'); return; }
            if (cmd === 'نص_على_صورة') {
                if (!['image', 'sticker'].includes(m.kind)) { await say('❌ رد على صورة بالأمر .نص_على_صورة'); return; }
                const parts = String(q || '').split('|').map(x => x.trim());
                if (!parts.some(Boolean)) { await say('❌ مثال: .نص_على_صورة لما البوت يصحى | المجموعة كلها تصحى'); return; }
                const top = parts.length > 1 ? parts[0] : '';
                const bottom = parts.length > 1 ? parts.slice(1).join(' | ') : parts[0];
                await sock.sendMessage(from, { image: await MAX_DEPS.media.memeImage(m.buffer, { top, bottom }), mimetype: 'image/png', caption: '✅ ميم صورتك' }, { quoted: msg });
                return;
            }
            if (cmd === 'ملصق_لصورة') {
                if (m.kind !== 'sticker') { await say('❌ رد على ملصق بالأمر .ملصق_لصورة'); return; }
                await sock.sendMessage(from, { image: await MAX_DEPS.media.stickerToPng(m.buffer), mimetype: 'image/png', caption: '✅ صورة الملصق' }, { quoted: msg });
            } else if (cmd === 'لقطة_فيديو') {
                const at = Number(String(q || '').trim());
                await sock.sendMessage(from, { image: await MAX_DEPS.media.videoFrame(m.buffer, Number.isFinite(at) && String(q).trim() ? { atSec: at } : {}), mimetype: 'image/jpeg', caption: '✅ لقطة من الفيديو' }, { quoted: msg });
            } else if (cmd === 'استخراج_صوت') {
                await sock.sendMessage(from, { audio: await MAX_DEPS.media.extractMp3(m.buffer), mimetype: 'audio/mpeg', fileName: 'itachi-audio.mp3', ptt: false }, { quoted: msg });
            } else if (cmd === 'معلومات_وسائط') {
                const i = await MAX_DEPS.media.mediaInfo(m.buffer);
                const lines = [`النوع: ${i.format || m.kind || '؟'}`, `الحجم: ${(i.bytes / 1024).toFixed(1)} كيلوبايت`];
                if (i.durationSec) lines.push(`المدة: ${Math.round(i.durationSec)} ثانية`);
                if (i.video) lines.push(`صورة/فيديو: ${i.video.codec || ''} ${i.video.width || '؟'}×${i.video.height || '؟'}${i.video.fps ? ` — ${i.video.fps} إطار/ث` : ''}`);
                if (i.audio) lines.push(`صوت: ${i.audio.codec || ''}${i.audio.sampleRate ? ` — ${i.audio.sampleRate}Hz` : ''}`);
                if (i.animated) lines.push(`متحرك: ${i.frames} إطار`);
                await say(design.box('ℹ️ معلومات الوسائط', lines.join('\n')), { raw: true });
            } else if (cmd === 'تأثير_صورة') {
                const effects = { 'رمادي': 'gray', 'أبيض_وأسود': 'gray', 'ضبابي': 'blur', 'تمويه': 'blur', 'عكس': 'invert', 'سلبي': 'invert', 'بني': 'sepia', 'سيبيا': 'sepia' };
                const eff = effects[String(q || '').trim()] || String(q || '').trim().toLowerCase();
                if (!['gray', 'blur', 'invert', 'sepia'].includes(eff)) { await say('❌ التأثيرات: رمادي، ضبابي، عكس، بني\nمثال: .تأثير_صورة رمادي (بالرد على صورة)'); return; }
                await sock.sendMessage(from, { image: await MAX_DEPS.media.imageEffect(m.buffer, eff), mimetype: 'image/png', caption: '✅ ' + String(q).trim() }, { quoted: msg });
            } else {
                const p = String(q || '').trim().split(/\s+/);
                const map = { 'سرعة': 'speed', 'باس': 'bass', 'عكس': 'reverse' };
                const eff = map[p[0]] || String(p[0] || '').toLowerCase();
                if (!['speed', 'bass', 'reverse'].includes(eff)) { await say('❌ التأثيرات: سرعة 1.5، باس، عكس\nمثال: .تأثير_صوت سرعة 1.5 (بالرد على صوت)'); return; }
                const n = Number(p[1]);
                const opts = eff === 'speed' && Number.isFinite(n) ? { factor: n } : eff === 'bass' && Number.isFinite(n) ? { gainDb: n } : {};
                await sock.sendMessage(from, { audio: await MAX_DEPS.media.audioEffect(m.buffer, eff, opts), mimetype: 'audio/mpeg', fileName: 'itachi-effect.mp3', ptt: false }, { quoted: msg });
            }
        });
    }

    // ── Atlas خفيف (إعادة تنفيذ MIT): انظر lib/atlas-extra.js ──
    if (['قص_ملصق','جيف','تفاعل','تفاعلات','صورة','بحث_يوتيوب','خلط_رموز','سيارات_لعبة'].includes(cmd)) {
        try {
            if (cmd === 'تفاعلات') { await say(atlasExtra.reactionListText('.')); return true; }
            if (cmd === 'قص_ملصق' || cmd === 'جيف') return maxWithMedia(sock, from, msg, async () => {
                const m = await maxGetMedia(sock, from, msg);
                if (!m.buffer) { await say('❌ رد على الوسائط بالأمر.'); return; }
                if (cmd === 'قص_ملصق') await sock.sendMessage(from, { sticker: await atlasExtra.cropSticker(m.buffer) }, { quoted: msg });
                else await sock.sendMessage(from, { video: await atlasExtra.toGifMp4(m.buffer), gifPlayback: true, caption: '✅ جيف' }, { quoted: msg });
            });
            if (cmd === 'تفاعل') {
                if (!String(q||'').trim()) { await say(atlasExtra.reactionListText('.')); return true; }
                const r = await atlasExtra.fetchReaction(q.trim());
                await sock.sendMessage(from, { video: await atlasExtra.toGifMp4(r.buffer), gifPlayback: true, caption: r.captionAr }, { quoted: msg }); return true;
            }
            if (cmd === 'صورة') {
                if (!String(q||'').trim()) { await say('❌ مثال: .صورة قطة'); return true; }
                const list = await atlasExtra.imageSearch(await translateToEn(q.trim()));
                if (!list.length) { await say('❌ ما لقيت صورة مرخصة لده.'); return true; }
                const i = list[Math.floor(Math.random()*list.length)];
                await sock.sendMessage(from, { image: { url: i.url }, caption: `🖼️ ${q.trim()}\n${atlasExtra.imageCreditAr(i)}` }, { quoted: msg }); return true;
            }
            if (cmd === 'سيارات_لعبة') { const i = await atlasExtra.toyCarImage();
                await sock.sendMessage(from, { image: { url: i.url }, caption: i.captionAr }, { quoted: msg }); return true; }
            if (cmd === 'بحث_يوتيوب') {
                if (!String(q||'').trim()) { await say('❌ مثال: .بحث_يوتيوب ايتاشي'); return true; }
                await say(atlasExtra.youtubeSearchText(await yt.search(q.trim()))); return true;
            }
            if (cmd === 'خلط_رموز') {
                if (!String(q||'').trim()) { await say('❌ مثال: .خلط_رموز 😀+🔥'); return true; }
                const r = await atlasExtra.emojiMix(q.trim());
                await sock.sendMessage(from, { sticker: await atlasExtra.cropSticker(r.buffer) }, { quoted: msg }); return true;
            }
        } catch (e) { await say('❌ ' + ((e && e.message) || 'ما تمت هسه، جرب تاني')); return true; }
    }

    // ── إدارة ناقصة عملية ──
    if (cmd === 'اضافة_عضو') {
        if (await groupAdmin()) return true;
        const t = maxTarget(msg, q);
        if (!t.jid || !t.jid.endsWith('@s.whatsapp.net')) { await say('❌ اكتب رقم العضو: .اضافة_عضو 0123456789'); return true; }
        if ((meta?.participants || []).some(p => lunaStore.normId(p.id) === t.jid)) { await say('ℹ️ الزول ده في المجموعة أصلاً.'); return true; }
        let status = '';
        try { const r = await sock.groupParticipantsUpdate(from, [t.jid], 'add'); status = String((Array.isArray(r) ? r[0]?.status : r?.status) || ''); }
        catch (e) { status = String(e?.output?.statusCode || e?.status || ''); }
        await say(status === '200' ? '✅ اتضاف للمجموعة.'
            : status === '403' ? '❌ واتساب رفض: خصوصية الزول ما بتسمح بإضافتو — ابعت ليهو رابط المجموعة.'
            : status === '408' || status === '409' ? '❌ واتساب ما قبل الإضافة هسه (يمكن في المجموعة أو طلب قديم).'
            : `❌ الإضافة ما تمت${status ? ` (نتيجة واتساب ${status})` : ''} — جرب رابط المجموعة.`);
        return true;
    }
    if (cmd === 'صورة_المجموعة' || cmd === 'صورة_البوت') {
        if (cmd === 'صورة_المجموعة' ? await groupAdmin() : await ownerOnly()) return true;
        const m = await maxGetMedia(sock, from, msg);
        if (!m.buffer || m.kind !== 'image') { await say('❌ رد على صورة بالأمر.'); return true; }
        try {
            await sock.updateProfilePicture(cmd === 'صورة_المجموعة' ? from : lunaStore.normId(sock.user.id), m.buffer);
            await say(cmd === 'صورة_المجموعة' ? '✅ اتغيرت صورة المجموعة.' : '✅ اتغيرت صورة البوت.');
        } catch { await say('❌ واتساب رفض تغيير الصورة.'); }
        return true;
    }
    if (cmd === 'مختفية') {
        if (await groupAdmin()) return true;
        const map = { 'ايقاف': 0, 'إيقاف': 0, 'وقف': 0, 'يوم': 86400, 'اسبوع': 604800, 'أسبوع': 604800, '90': 7776000, '90_يوم': 7776000 };
        const v = map[String(q || '').trim()];
        if (v == null) { await say('❌ .مختفية يوم / اسبوع / 90 / ايقاف'); return true; }
        try { await sock.groupToggleEphemeral(from, v); await say(v ? '✅ الرسائل المختفية شغالة: ' + String(q).trim() : '✅ اتقفلت الرسائل المختفية.'); }
        catch { await say('❌ واتساب رفض تغيير الرسائل المختفية.'); }
        return true;
    }
    if (cmd === 'حظر_جهة' || cmd === 'فك_حظر_جهة') {
        if (await ownerOnly()) return true;
        const t = maxTarget(msg, q);
        if (!t.jid || !t.jid.endsWith('@s.whatsapp.net')) { await say('❌ اكتب رقم جهة الاتصال.'); return true; }
        if (t.jid === lunaStore.normId(sock.user?.id || '')) { await say('❌ ما بحظر رقم البوت.'); return true; }
        try { await sock.updateBlockStatus(t.jid, cmd === 'حظر_جهة' ? 'block' : 'unblock'); await say(cmd === 'حظر_جهة' ? '✅ اتحظرت جهة الاتصال في واتساب البوت.' : '✅ اتفك حظر جهة الاتصال.'); }
        catch { await say('❌ واتساب رفض تغيير الحظر.'); }
        return true;
    }
    if (cmd === 'خصوصية') {
        if (await ownerOnly() || await dmOnly()) return true;
        const kinds = {
            'اخر_ظهور': ['updateLastSeenPrivacy', ['all', 'contacts', 'none']],
            'الصورة': ['updateProfilePicturePrivacy', ['all', 'contacts', 'none']],
            'الحالة': ['updateStatusPrivacy', ['all', 'contacts', 'none']],
            'المجموعات': ['updateGroupsAddPrivacy', ['all', 'contacts']],
            'القراءة': ['updateReadReceiptsPrivacy', ['all', 'none']],
            'الاتصال': ['updateOnlinePrivacy', ['all', 'match_last_seen']],
        };
        const values = { 'الكل': 'all', 'جهاتي': 'contacts', 'لا_احد': 'none', 'لا_أحد': 'none', 'زي_الظهور': 'match_last_seen' };
        const p = String(q || '').trim().split(/\s+/);
        const k = kinds[p[0]], v = values[p[1]];
        if (!k || !v || !k[1].includes(v)) {
            await say('🔒 .خصوصية اخر_ظهور الكل/جهاتي/لا_احد\nنفسها: الصورة، الحالة\n.خصوصية المجموعات الكل/جهاتي\n.خصوصية القراءة الكل/لا_احد\n.خصوصية الاتصال الكل/زي_الظهور');
            return true;
        }
        try { await sock[k[0]](v); await say(`✅ خصوصية ${p[0]}: ${p[1]}`); }
        catch { await say('❌ واتساب رفض تغيير الخصوصية.'); }
        return true;
    }

    // ── تلجرام عام بس + تعريب ──
    if (cmd === 'تلجرام') {
        const url = String(q || '').trim().split(/\s+/)[0];
        if (!url) { await say('❌ مثال: .تلجرام https://t.me/اسم_القناة/123\nالمنشورات العامة بس.'); return true; }
        try {
            const r = await MAX_DEPS.telegram.fetchTelegramPost(url, { axios });
            const cap = String(r.caption || '').slice(0, 900);
            if (r.kind === 'text') await say(cap || 'ℹ️ منشور نصي فاضي.', { raw: true });
            else if (r.kind === 'image') await sock.sendMessage(from, { image: r.buffer, mimetype: r.mimetype, caption: cap }, { quoted: msg });
            else if (r.kind === 'video') await sock.sendMessage(from, { video: r.buffer, mimetype: r.mimetype, fileName: r.fileName, caption: cap }, { quoted: msg });
            else if (r.kind === 'audio') await sock.sendMessage(from, { audio: r.buffer, mimetype: r.mimetype, fileName: r.fileName, ptt: false }, { quoted: msg });
            else await sock.sendMessage(from, { document: r.buffer, mimetype: r.mimetype, fileName: r.fileName, caption: cap }, { quoted: msg });
        } catch (e) { await say((e && e.message) || '❌ فشل تحميل تلجرام.'); }
        return true;
    }
    if (cmd === 'تعريب_لعبة' || cmd === 'تعريب') {
        if (maxArabizeBusy) { await say('⏳ في تعريب شغال هسه (واحد في المرة)، حاول بعد شوية.'); return true; }
        const translate = maxArabizeTranslator();
        if (!translate) { await say('❌ مفتاح Gemini ما مضبوط في الاستضافة، فالتعريب ما بيشتغل.'); return true; }
        maxArabizeBusy = true;
        try {
            if (cmd === 'تعريب') {
                const input = String(q || '').trim() || getQuotedText(msg);
                if (!input) { await say('❌ مثال: .تعريب Start Game'); return true; }
                if (input.length > 4000) { await say('❌ النص طويل — للملفات: رد على الملف بـ .تعريب_لعبة'); return true; }
                const r = await MAX_DEPS.arabize.arabizeText({ text: input, translate });
                await say(r.ok ? r.text : r.error, { raw: true });
                return true;
            }
            const m = await maxGetMedia(sock, from, msg);
            if (!m.buffer || m.kind !== 'document') { await say('❌ رد على ملف لغة واحد (txt/json/csv/xml/ini/po/properties) بـ .تعريب_لعبة\nما في ZIP ولا APK.'); return true; }
            await say('⏳ بعرّب الملف…');
            const r = await MAX_DEPS.arabize.arabizeFile({ fileName: m.fileName || 'strings.txt', buffer: m.buffer, translate });
            if (!r.ok) { await say('❌ ' + r.error); return true; }
            const rep = r.report || {};
            await sock.sendMessage(from, {
                document: r.buffer, mimetype: 'text/plain; charset=utf-8', fileName: r.outputFileName,
                caption: `✅ اتعرّب: ${rep.translatedStrings || 0} سلسلة${rep.partial ? `\n⚠️ جزئي: ${rep.fallbackStrings || 0} فضلت أصلية (توكن/طول/مزود) — راجعها` : ''}\nالمعرّفات والتوكنات زي ما هي.`,
            }, { quoted: msg });
        } catch (e) { await say('❌ فشل التعريب: ' + String((e && e.message) || e).slice(0, 150)); }
        finally { maxArabizeBusy = false; }
        return true;
    }

    // ── طقس 3 أيام وصلاة تالية ──
    if (cmd === 'طقس_3') {
        const get = MAX_DEPS.httpGet || axios.get;
        const city = String(q || 'الخرطوم').trim() || 'الخرطوم';
        try {
            const KNOWN = { 'الخرطوم': [15.60, 32.53], 'بورتسودان': [19.62, 37.22], 'بور سودان': [19.62, 37.22], 'كسلا': [15.45, 36.40], 'ود مدني': [14.40, 33.52], 'الأبيض': [13.18, 30.22], 'نيالا': [12.05, 24.88], 'عطبرة': [17.70, 33.98] };
            let lat, lon, name = city;
            if (KNOWN[city]) [lat, lon] = KNOWN[city];
            else {
                const g = await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=ar&format=json`, { ...AX, timeout: 10000 });
                const pick = g.data?.results?.[0]; if (!pick) throw new Error('no city');
                lat = pick.latitude; lon = pick.longitude; name = pick.name || city;
            }
            const r = await get(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=3&timezone=auto`, { ...AX, timeout: 10000 });
            const d = r.data?.daily; if (!d?.time?.length) throw new Error('no weather');
            const DESC = { 0: 'صافي ☀️', 1: 'صافي غالباً 🌤️', 2: 'غائم جزئياً ⛅', 3: 'غائم ☁️', 45: 'ضباب 🌫️', 51: 'رذاذ 🌦️', 61: 'مطر خفيف 🌧️', 63: 'مطر 🌧️', 65: 'مطر غزير 🌧️', 80: 'زخات 🌦️', 95: 'عاصفة ⛈️' };
            const rows = d.time.slice(0, 3).map((t, i) => `${t}: ${DESC[d.weather_code[i]] || '—'} — ${d.temperature_2m_min[i]}° إلى ${d.temperature_2m_max[i]}°م${d.precipitation_probability_max?.[i] != null ? ` — مطر ${d.precipitation_probability_max[i]}%` : ''}`);
            await say(design.box(`🌤️ طقس 3 أيام — ${name}`, rows.join('\n')), { raw: true });
        } catch { await say('❌ ما لقيت المدينة دي أو فشل الطقس — مثال: .طقس_3 الخرطوم'); }
        return true;
    }
    if (cmd === 'الصلاة_التالية') {
        const get = MAX_DEPS.httpGet || axios.get;
        const parts = String(q || '').trim().split(/\s+/).filter(Boolean);
        let city = 'الخرطوم', country = 'السودان';
        if (parts.length) {
            const last = parts[parts.length - 1];
            if (parts.length > 1 && ramadan.COUNTRY_EN[last]) { country = last; city = parts.slice(0, -1).join(' '); }
            else { city = parts.join(' '); country = ramadan.CITY_COUNTRY[city] || 'السودان'; }
        }
        try {
            const rc = ramadan.resolveCityCountry(city, country);
            const fetchDay = async (dateStr) => {
                const u = `https://api.aladhan.com/v1/timingsByCity${dateStr ? '/' + dateStr : ''}?city=${encodeURIComponent(rc.cityEn)}&country=${encodeURIComponent(rc.countryEn)}&method=5`;
                const res = await get(u, { timeout: 20000 });
                return res.data?.data;
            };
            const d = await fetchDay(null);
            if (!d?.timings) throw new Error('fail');
            const tz = d.meta?.timezone || 'Africa/Khartoum';
            const nowParts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false, day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
            const P = Object.fromEntries(nowParts.map(x => [x.type, x.value]));
            const nowMin = (Number(P.hour) % 24) * 60 + Number(P.minute);
            const NAMES = [['Fajr', 'الفجر'], ['Dhuhr', 'الظهر'], ['Asr', 'العصر'], ['Maghrib', 'المغرب'], ['Isha', 'العشاء']];
            const mins = t => { const m = String(t).match(/(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
            let next = NAMES.map(([k, ar]) => ({ ar, t: String(d.timings[k]).slice(0, 5), m: mins(d.timings[k]) })).find(x => x.m != null && x.m > nowMin);
            let wait, when = 'اليوم';
            if (next) wait = next.m - nowMin;
            else {
                const tom = new Date(Date.UTC(Number(P.year), Number(P.month) - 1, Number(P.day) + 1));
                const ds = `${String(tom.getUTCDate()).padStart(2, '0')}-${String(tom.getUTCMonth() + 1).padStart(2, '0')}-${tom.getUTCFullYear()}`;
                const d2 = await fetchDay(ds).catch(() => null);
                const fajr = d2?.timings?.Fajr || d.timings.Fajr;
                next = { ar: 'الفجر', t: String(fajr).slice(0, 5), m: mins(fajr) };
                wait = (1440 - nowMin) + next.m; when = 'غداً';
            }
            await say(design.box(`🕌 الصلاة التالية — ${city}`, `${next.ar} ${when} الساعة ${next.t} (${tz})\nباقي: ${Math.floor(wait / 60)} ساعة و${wait % 60} دقيقة`), { raw: true });
        } catch { await say('❌ تعذّر جلب مواقيت الصلاة.'); }
        return true;
    }
    return false;
}


// الغلاف الخارجي: بيضمن إن "يكتب..." تتطفي (paused) بعد ما الرد يتبعت،
// مهما كان طريق الخروج من المعالج (أمر، ذكاء، لعبة، خطأ...).
async function handleCommands(sock, msg, sessionChatId) {
    const humanState = {};
    try {
        return await handleCommandsCore(sock, msg, sessionChatId, humanState);
    } finally {
        if (humanState.stopTyping) { try { await humanState.stopTyping(); } catch {} }
    }
}

async function handleCommandsCore(sock, msg, sessionChatId, humanState) {
    BOT_STATS.messages++;
    const from = msg.key.remoteJid;
    // واتساب مفصول أصلاً 21:00–04:00 CAT (awaismain.js) حتى للمالك؛
    // دي حماية إضافية لو رسالة كانت في الطريق لحظة الفصل: سكوت تام،
    // لا أوامر ولا ذكاء ولا ألعاب ولا حماية ولا رسالة نوم.
    if (isWhatsAppNight(from)) return true;
    const isGroup = from.endsWith('@g.us');
    const isFromMe = msg.key.fromMe;
    const sender = msg.key.participant || from;
    const senderN = sender.split('@')[0];

    // رد على قائمة تفاعلية (ضغطة على قسم/زر): واتساب بيبعت selectedRowId
    // بدل نص عادي — بنعامله كأنه الأمر نفسه (مثلاً: .القائمة التنزيلات).
    // الضغطة على زر single_select بتوصل interactiveResponseMessage (paramsJson).
    const text = getInteractiveTapId(msg)
        || msg.message?.listResponseMessage?.singleSelectReply?.selectedRowId
        || msg.message?.buttonsResponseMessage?.selectedButtonId
        || msg.message?.conversation
        || msg.message?.extendedTextMessage?.text
        || msg.message?.imageMessage?.caption
        || msg.message?.videoMessage?.caption
        || msg.message?.documentMessage?.caption
        || '';
    const cmd = text.trim();
    const cmdL = cmd.toLowerCase();
    // المالك: رقم المستخدم 0120591509 — يتحكم في كل الأوامر في البوتين.
    // في بوت 8035 رسائله من هاتفه ما بتكون fromMe (الرقم مختلف عن رقم البوت)،
    // فبنقارن رقم المرسل صراحةً مع رقم المالك بدل الاعتماد على fromMe وحدها.
    const OWNER_NUMBER = String(CONFIG.OWNER_NUMBER || '249120591509').replace(/\D/g, '');
    const isOwnerJid = (jid) => {
        if (!jid) return false;
        // رقم الهاتف بس: لاحقة الجهاز (:12) ما جزء من الرقم، وLID ما رقم أصلاً
        const n = lunaActions.normJid(jid);
        if (!n.endsWith('@s.whatsapp.net')) return false;
        const d = n.split('@')[0];
        return d === OWNER_NUMBER || d === '0' + OWNER_NUMBER.slice(3);
    };
    let isOwner = isFromMe || ownerIdentity.messageOwner(msg, sender, OWNER_NUMBER); // يشمل remoteJidAlt لخاص LID
    // A message is a command ONLY if it starts with the prefix (default "."). Before, the first character was cut
    // off blindly, so normal chat like "Hai" ran the AI command ("ai") and "Evening" ran the view-once unlock.
    // بادئة الجلسة (ماكس) + النقطة دائماً احتياطياً عشان المالك ما يقفل نفسو
    const maxPrefixes = [...new Set([maxBot.getPrefix(sessionChatId, CONFIG.PREFIX || '.'), CONFIG.PREFIX || '.', '.'])].sort((a, b) => b.length - a.length);
    const PREFIX = maxPrefixes.find(x => cmd.startsWith(x) && cmd.length > x.length) || (CONFIG.PREFIX || '.');
    const hasPrefix = cmd.startsWith(PREFIX) && cmd.length > PREFIX.length;
    const args = hasPrefix ? cmd.slice(PREFIX.length).trim().split(/\s+/) : [''];
    let command = (args[0] || '').toLowerCase();
    const ARABIC_COMMANDS = {
        'القائمة':'menu','مساعدة':'help','معلومات':'info','عن_البوت':'about','القوانين':'rules','نكتة':'joke','اقتباس':'quote','الوقت':'time','التاريخ':'date','تغيير_الصورة':'setimage','المالك':'owner','السكربت':'script','الدعم':'support',
        'تحميل_صوت':'play','أغنية':'song','كلمات':'lyrics','كلمات_اغنية':'lyrics','ترجمة_أغنية':'lyrics','lyrics':'lyrics','فيديو':'video','تحميل_فيديو':'ytv','انستغرام':'insta','تيك_توك':'tiktok','فيسبوك':'facebook','تويتر':'twitter','ميديافاير':'mediafire','بنترست':'pinterest','بينترست':'pinterest','بينتيريست':'pinterest',
        'فتح_pdf':'pdfunlock','قفل_pdf':'pdflock','فتح_zip':'zipunlock','قفل_zip':'ziplock','نص_إلى_ملف':'txttofile','ملف_إلى_نص':'filetotxt','دمج_pdf':'pdfmerge','صورة_إلى_pdf':'img2pdf','pdf_إلى_صورة':'pdf2img','ضغط':'compress','حاسبة':'calc','اختر':'pick','اختار':'pick','ترجمة':'translate','قاموس':'dictionary','ويكيبيديا':'wiki',
        'استخراج_موقع':'extractweb','لقطة_موقع':'webss','معلومات_نطاق':'whois','فحص_ip':'ip','فحص_رقم':'phonelookup','تحقق_رقم':'phonelookup','فحص_الاتصال':'ping','مدة_التشغيل':'runtime','تنظيف_الرام':'cleanram','نظف_الرام':'cleanram','تنظيف_الذاكرة':'cleanram','إحصائيات':'stats','احصائيات':'stats','تذكير':'remind','ترميز':'base64','فك_الترميز':'decode64','بصمة':'hash','معرف':'uuid','كلمة_مرور':'password','رمز_qr':'qr','رابط_مختصر':'shortlink','غيت_هب':'github','تصفح':'browse','جوجل':'google','بحث':'google','google':'google',
        'القرآن':'quran','سورة':'surah','آية':'ayat','قائمة_السور':'surahlist','سور':'surahlist','صوت_القرآن':'quranaudio','حديث':'hadith','دعاء':'dua','تسبيح':'tasbeeh','أذكار':'adhkar','اذكار':'adhkar','مسابقة_دينية':'islamicquiz','مسابقة_اسلامية':'islamicquiz','اسئلة_دينية':'islamicquiz','أسئلة_دينية':'islamicquiz','قصص_الانبياء':'stories','قصص_الأنبياء':'stories','قصة':'story','السيرة':'seerah','سيرة':'seerah','مواقيت':'prayertime','مواقيت_الصلاة':'prayertime','أذان':'prayertime','اذان':'prayertime','رمضان':'ramadan','يس':'yasin','الملك':'mulk','الرحمن':'rahman','الكهف':'kahf','الواقعة':'waqiah','الإخلاص':'ikhlas','الفاتحة':'fatiha','الناس':'nas','الفلق':'falaq',
        'ردود_تلقائية':'autoreacts','يكتب_تلقائياً':'autotyping','تسجيل_تلقائي':'autorecording','مشاهدة_الحالة':'statusseen','تفاعل_الحالة':'statusreact','الصورة_الشخصية':'getdp','معرف_المحادثة':'jid','فتح_مرة':'vv','ملصق':'sticker','ستيكر_فيديو':'vsticker','فيديو_ستيكر':'vsticker','ستيكر_صوت':'soundsticker','صوت_ستيكر':'soundsticker','سرقة_ملصق':'steal','س':'stickerreact','س1':'stickerreactset','س.1':'stickerreactset','مسح':'stickerreactdel',
        'منع_الحذف':'antidelete','منع_التعديل':'antiedit','منع_الشتائم':'antigali','منع_الروابط':'antilink','منع_الرموز':'antiemoji',
        'إشارة_للجميع':'tagall','إخفاء_الإشارة':'hidetag','طرد':'kick','ترقية':'promote','تنزيل_مشرف':'demote','تحذير':'warn','إلغاء_تحذير':'unwarn','كتم':'mute','إلغاء_الكتم':'unmute','قفل_المجموعة':'lock','فتح_المجموعة':'unlock','معلومات_المجموعة':'groupinfo','رابط_المجموعة':'link','روابط_المجموعات':'grouplinks','مجموعاتي':'grouplinks','إلغاء_الرابط':'revoke','اسم_المجموعة':'setname','وصف_المجموعة':'setdesc','المشرفون':'listadmin','ادمن_مؤقت':'tempadmin','أدمن_مؤقت':'tempadmin','ادمن_موقت':'tempadmin','مشرف_مؤقت':'tempadmin','المؤقتين':'tempadminlist','الموقتين':'tempadminlist','الغاء_المؤقت':'tempadmincancel','إلغاء_المؤقت':'tempadmincancel','الغاء_الموقت':'tempadmincancel','تمديد_المؤقت':'tempadminextend','تمديد_الموقت':'tempadminextend','ترحيب':'welcome','وداع':'goodbye','استفتاء':'poll','تصويت':'poll','متابعة':'followchannel','تابع':'followchannel','إعلان':'announce','ايقاف':'botstop','إيقاف':'botstop','تفعيل':'botstart','تشغيل':'botstart',
        'ميم':'meme','معلومة':'fact','نصيحة':'advice','إعجاب':'pickup','مزحة':'joke','مدح':'compliment','عملة':'flip','نرد':'roll','توافق':'ship','مقياس_الحب':'lovemeter','صراحة':'truth','تحدي':'dare','خلط_رموز':'emojimix','تخمين':'guess','تخمين_انمي':'animeguess','انمي':'animesearch','شخصية':'charsearch','اقتباس_انمي':'animequote','مسابقة':'quiz','اسئلة':'quiz','أسئلة':'quiz','لغز':'riddle','رقم':'number','احزر_الرقم':'number','حجر':'rps','اسئلة_انمي':'quizround','جولة':'quizround','صوت':'tts','بنك':'bank','رصيد':'bank','متجر':'shop','المتجر':'shop','اشتري':'buy','شراء':'buy','حقيبتي':'bag','حقيبة':'bag','تلميح':'hint','افتح':'openbox','افتح_الصندوق':'openbox','اسرق':'stealpoints','سرقة_نقاط':'stealpoints','يومي':'daily','اشتغل':'work','شغل':'work','اصطاد':'fish','صيد':'fish','تعدين':'mine','عدن':'mine','يانصيب':'lottery','اشرب':'energy','طاقة':'energy','نصف':'fifty','بطاقة':'card','بطاقاتي':'cards','هدية':'gift','اهدي':'gift','تسريع':'speed','سرعة':'speed','المتفاعلين':'interactors','متفاعلين':'interactors','بروفايل':'profile','مستواي':'profile','مستوى':'profile','إنجازات':'achievements','انجازات':'achievements','رسايلي':'mycount','رسائلي':'mycount','عشوائي':'randommember','المتصدرين':'leaderboard','ترتيب':'leaderboard','الاكثر_تفاعل':'leaderboard','مسخرة':'roast','مباريات':'matches','مباراة':'matchdetail','مباراه':'matchdetail','قون':'lastgoal','هدف':'lastgoal','اخر_قون':'lastgoal','آخر_قون':'lastgoal','اهداف':'matchgoals','أهداف':'matchgoals','الاهداف':'matchgoals','الأهداف':'matchgoals','تشكيلة':'lineup','تشكيله':'lineup','التشكيلة':'lineup','تبديلات':'matchsubs','التبديلات':'matchsubs','كروت':'matchcards','الكروت':'matchcards','بطاقات_المباراة':'matchcards','احصائيات_المباراة':'matchstats','إحصائيات_المباراة':'matchstats','احصائيات_مباراة':'matchstats','ارقام_المباراة':'matchstats','أرقام_المباراة':'matchstats','ترتيب_الدوري':'standings','جدول':'standings','شعار':'teamlogo','شعار_فريق':'teamlogo',
        'صورة_شاب':'boydp','صورة_فتاة':'girldp','صورة_ثنائية':'coupledp','صورة_أنمي':'animedp','صورة_عشوائية':'randomdp','خلفية':'wallpaper','قطة':'cat','كلب':'dog',
        'جيمناي':'gemini','ذكاء':'ai','اسأل':'ask','تخيل':'imagine','تذكر':'remember','انسى':'forget','إنسى':'forget','أنسى':'forget','ذاكرة':'memory','الذاكرة':'memory','طقس':'weather','أخبار':'news','عملات_رقمية':'crypto','تحويل_عملات':'currency','دولار':'dollar','فعاليات':'activities','فعالية':'activities','لونا':'lunapanel','لوحة_لونا':'lunapanel','لوحه_لونا':'lunapanel'
    };
    const rawCommand = command;
    command = ARABIC_COMMANDS[command] || command;
    let q = args.slice(1).join(' ').trim();
    // ".أداة سرقة نقاط" بالمسافات (أو _ وهمزات) أمر عديل زي .اسرق
    let stealToolPhrase = false;
    if (hasPrefix) {
        const full = command + (q ? ' ' + q : '');
        const m = full.match(/^[اأإآ]دا[ةه][\s_]سرق[ةه][\s_]نقاط(?=$|\s)/);
        if (m) { stealToolPhrase = true; command = 'stealpoints'; q = full.slice(m[0].length).trim(); }
    }
    if (hasPrefix && command) BOT_STATS.commands++;

    // Auto react if enabled
    const settings = getSessionSettings(sessionChatId);
    // The bot is OFF in every group by default: it only works in groups the owner/admin switched
    // on with .تفعيل — the list is saved per session, so it survives restarts.
    const activeGroups = Array.isArray(settings.activeGroups) ? settings.activeGroups : [];
    const groupActive = !isGroup || activeGroups.includes(from);
    const aiChats = Array.isArray(settings.aiChats) ? settings.aiChats : [];
    const aiOn = aiChats.includes(from);
    // هوية اقتصاد واحدة للمرسل: معرّفات الرسالة أولاً، وبيانات أعضاء
    // المجموعة تحت بتكملها (LID براهو + رقمو عند المشارك). البنك والمتجر
    // والحقيبة والجرعات والبروفايل والسرقة والبعثات كلها من هنا،
    // والمنشن والحماية ولونا بيبقوا على sender الخام زي ما هم.
    let econIds = economy.messageIds(from, msg, sender);
    let econKey = economy.canonical(econIds) || sender;
    const refreshEcon = (persist) => {
        const r = persist ? economy.resolveEntry(getGamePoints(sessionChatId), econIds, { create: false })
            : economy.peekEntry(getGamePoints(sessionChatId), econIds);
        if (r) { econIds = r.ids; if (persist && r.changed) saveGamePoints(sessionChatId); }
        if (persist) {
            try {
                const m = maxBot.linkUsers(sessionChatId, econIds);
                if (m && m.ids && m.ids.some(id => !econIds.includes(id))) {
                    econIds = economy.idsOf(econIds, m.ids);
                    const r2 = economy.resolveEntry(getGamePoints(sessionChatId), econIds, { create: false });
                    if (r2) { econIds = r2.ids; if (r2.changed) saveGamePoints(sessionChatId); }
                }
            } catch {}
        }
        econKey = economy.canonical(econIds) || sender;
    };
    refreshEcon(groupActive);
    // ⚡ جرعة التسريع: صاحبها بس ردودو 1–3 ثواني، الباقين 5–12 زي ما هم
    let speedFast = senderSpeedActive(sessionChatId, econIds);
    // التأخير العشوائي + "يكتب..." + نوم الليل: بوابة واحدة تحت، بعد فحص
    // تفعيل المجموعة والحماية (lib/human-behavior.js).

    // واتساب بقى يستخدم LID (معرّف مرتبط) لبعض المشاركين في القروبات —
    // رقم الهاتف وحده ما بيكفي لمطابقة المشرفين (ده سبب شائع إن البوت
    // "ما مشرف" وهو مشرف فعلاً). بنقارن كل المعرّفات المتاحة (رقم + LID).
    // كل أشكال المشارك: id/lid/phoneNumber/jid/participantAlt، جهاز وc.us وLID
    const collectIds = (u) => new Set(lunaActions.idsOf(u));
    const sameParticipant = (a, b) => {
        const A = collectIds(a), B = collectIds(b);
        for (const x of A) if (B.has(x)) return true;
        return false;
    };
    // Group meta
    let meta = null, admins = [], botAdmin = false, isAdmin = false, allJids = [];
    if (isGroup) {
        try {
            meta = await sock.groupMetadata(from);
            admins = meta.participants.filter(p => p.admin);
            botAdmin = admins.some(a => sameParticipant(a, sock.user));
            if (!isOwner) { // المالك بالـLID براهو: رقمو عند مشاركو في البيانات الطازجة
                const mine = meta.participants.find(x => sameParticipant(x, { id: sender, participantAlt: msg.key.participantAlt }));
                if (mine && [...collectIds(mine)].some(isOwnerJid)) isOwner = true;
            }
            isAdmin = isOwner || admins.some(a => sameParticipant(a, { id: sender, participantAlt: msg.key.participantAlt }));
            allJids = meta.participants.map(p => p.id);
            // الربط الحقيقي من بيانات المجموعة: مشاركي بالـLID ورقمو جنبو
            // (ده بالضبط كان ناقص لما البنك قال 0 والقائمة قالت 500)
            const me = meta.participants.find(x => sameParticipant(x, { id: sender, participantAlt: msg.key.participantAlt }));
            if (me) econIds = economy.idsOf(econIds, me);
        } catch {}
    }
    if (isGroup) { refreshEcon(groupActive); speedFast = senderSpeedActive(sessionChatId, econIds); }

    // ── GROUP STOP / START ──
    // .تفعيل (or just typing تفعيل) turns the bot ON in this group; .ايقاف turns it OFF again.
    // Owner ONLY (isOwner: رقم المالك 0120591509 أو رسائل البوت نفسه) — group admins cannot switch the bot on/off.
    const plainWord = cmdL.replace(/^[.!]+/, '').trim();
    const wantsStart = command === 'botstart' || (!hasPrefix && (plainWord === 'تفعيل' || plainWord === 'تشغيل'));
    const wantsStop = command === 'botstop' || (!hasPrefix && (plainWord === 'ايقاف' || plainWord === 'إيقاف'));
    if (isGroup && wantsStart) {
        if (!isOwner) return true;
        humanState.stopTyping = await human.humanWait(sock, from, { typing: !!settings.autotyping, fast: speedFast }); // التأخير على الكل، حتى المالك
        if (isWhatsAppNight(from)) return true;
        if (!activeGroups.includes(from)) { activeGroups.push(from); setSessionSetting(sessionChatId, 'activeGroups', activeGroups); }
        await sendText(sock, from, '✅ تم تفعيل البوت في هذه المجموعة.\nللإيقاف اكتب: .ايقاف', msg);
        return true;
    }
    if (isGroup && wantsStop) {
        if (!isOwner) return true;
        humanState.stopTyping = await human.humanWait(sock, from, { typing: !!settings.autotyping, fast: speedFast }); // التأخير على الكل، حتى المالك
        if (isWhatsAppNight(from)) return true;
        const gi = activeGroups.indexOf(from);
        if (gi >= 0) { activeGroups.splice(gi, 1); setSessionSetting(sessionChatId, 'activeGroups', activeGroups); }
        await sendText(sock, from, '🔒 تم إيقاف البوت في هذه المجموعة.\nللتفعيل من جديد اكتب: .تفعيل', msg);
        return true;
    }
    if (isGroup && !groupActive) return true; // off in this group: no replies, no commands
    // بوابة ماكس: حظر بوت/أمر معطَّل (بالاسم المكتوب أو الموحّد)، المالك بيمر دائماً
    const maxAccessRaw = maxBot.checkAccess(sessionChatId, { userId: sender, command: hasPrefix ? rawCommand : null, isOwner });
    const maxAccessNorm = maxBot.checkAccess(sessionChatId, { userId: sender, command: hasPrefix ? command : null, isOwner });
    const maxBanned = !maxAccessRaw.allowed && maxAccessRaw.reason === 'banned';
    const maxDisabled = hasPrefix && ((!maxAccessRaw.allowed && maxAccessRaw.reason === 'disabled') || (!maxAccessNorm.allowed && maxAccessNorm.reason === 'disabled'));
    const isSudoUser = !isOwner && maxBot.isSudo(sessionChatId, sender);
    if (!maxBanned && !isFromMe && msg.message && !human.isStaleWhatsAppMessage(msg.messageTimestamp)
        && Object.keys(msg.message).some(k => !['protocolMessage','reactionMessage','senderKeyDistributionMessage'].includes(k))) {
        maxRecordMessage(sessionChatId, econKey, msg.key.id); // بعثة الرسائل: مجموعة مفعلة أو خاص، بلا تكرار
    }

    // ── عدّ التفاعل: رسايل الناس الحقيقية في المجموعات المفعلة بس ──
    // (نص أو وسائط؛ ما رسايل البوت ولا تفاعلات/بروتوكول ولا القديمة،
    // والمكررة بنفس المعرّف ما تتعد مرتين). الليل وغير المفعلة رجعوا فوق.
    if (isGroup && !isFromMe && msg.message && !human.isStaleWhatsAppMessage(msg.messageTimestamp)
        && Object.keys(msg.message).some(k => !['protocolMessage','reactionMessage','senderKeyDistributionMessage'].includes(k))) {
        if (isOwner) {
            // رسائل المالك ما بتتعد أبداً (برقمو أو بالـLID مع participantAlt)،
            // وعدّادو القديم بيتصفّر؛ اسم واتسابو بيفضل، ونقاطو ما بتتلمس.
            if (activity.excludeUser(getActivityStore(sessionChatId), from, [sender, ...econIds], msg.pushName)) scheduleActivitySave(sessionChatId);
        } else if (activity.recordMessage(getActivityStore(sessionChatId), from, sender, msg.pushName, msg.key.id)) scheduleActivitySave(sessionChatId);
    }
    // ناس المجموعة الحالية: عضو حقيقي بمعرّف المنشن، مع نقاطو وعدّاد
    // رسايلو (بنطابق LID/الرقم). بدون بيانات مجموعة: المتعقبين فيها + إنت.
    function groupPeople() {
        const pts = getGamePoints(sessionChatId);
        const users = activity.usersOf(getActivityStore(sessionChatId), from);
        let rows;
        if (meta?.participants?.length) {
            rows = meta.participants.filter(x => !sameParticipant(x, sock.user)).map(x => ({ jid: x.id, ids: economy.idsOf(x) }));
        } else rows = [...new Set([...Object.keys(users), sender])].map(jid => ({ jid, ids: economy.idsOf(jid === sender ? econIds : jid) }));
        let merged = false;
        const people = rows.map(r => {
            // نفس السجل القانوني البيشوفو صاحبو في «رصيدك» والشراء:
            // المنقسم بيندمج هنا ببيانات المجموعة، ما أول مفتاح يتلقى
            const found = economy.resolveEntry(pts, r.ids, { create: false });
            if (found && found.changed) merged = true;
            const e = found ? found.entry : { points: 0 };
            const ids = found ? found.ids : r.ids;
            const want = new Set(ids);
            let count = 0, name = '';
            for (const [jid, u] of Object.entries(users)) {
                if (!want.has(economy.normId(jid))) continue;
                count += Math.floor(Number(u.count)) || 0;
                if (u.name && (economy.normId(jid) === economy.normId(r.jid) || !name)) name = u.name;
            }
            // المالك ما متفاعل: عدّادو القديم ما بيظهر حتى لو لسه ما اتكلم بعد التعديل
            return { ...r, ids, entry: e, points: Math.max(0, Math.floor(Number(e.points)) || 0), count: ids.some(isOwnerJid) ? 0 : count, name };
        });
        if (merged) saveGamePoints(sessionChatId);
        return people;
    }
    const isMe = (x) => x.ids.some(id => econIds.includes(id));

    // ── الحماية التلقائية (منع شتائم/رموز/روابط) ──
    // بتشتغل بالنهار من غير تأخير: الطرد حماية، ما رد محادثة. بالليل واتساب مفصول أصلاً.
    async function runAutoSafety() {
        if (!(isGroup && botAdmin && !isAdmin && !isFromMe)) return false;
        // منشن مفرط (>10) من غير مشرف: حذف بس، بلا طرد ولا رد يزود الزحمة
        if (((getContextInfo(msg) || {}).mentionedJid || []).length > 10) {
            try { await sock.sendMessage(from, { delete: msg.key }); } catch {}
            return true;
        }
        if (settings.antigali && hasGali(text)) {
            // احذف رسالة الشتيمة للكل أولاً بمفتاحها زي ما وصلت (فيهو المشارك/LID)؛
            // لو الحذف فشل، التحذير والطرد بيكملوا عادي.
            try { await sock.sendMessage(from, { delete: msg.key }); } catch {}
            await sock.sendMessage(from, { text: `🚫 @${senderN} *لغة مسيئة!*\n❌ طرد!\n${CONFIG.POWERED_BY}`, mentions: [sender] });
            await new Promise(r => setTimeout(r, 800));
            try { await sock.groupParticipantsUpdate(from, [sender], 'remove'); } catch {}
            return true;
        }
        if (settings.antiemoji && isEmojiOnly(text)) {
            await sock.sendMessage(from, { text: `🚫 @${senderN} *رسائل الرموز فقط ممنوعة!*\n❌ طرد!`, mentions: [sender] });
            await new Promise(r => setTimeout(r, 800));
            try { await sock.groupParticipantsUpdate(from, [sender], 'remove'); } catch {}
            return true;
        }
        if (settings.antilink && /(https?:\/\/|www\.|t\.me\/|chat\.whatsapp\.com\/)/i.test(text)) {
            await sock.sendMessage(from, { text: `🚫 @${senderN} *الروابط ممنوعة!*\n❌ طرد!`, mentions: [sender] });
            await new Promise(r => setTimeout(r, 800));
            try { await sock.groupParticipantsUpdate(from, [sender], 'remove'); } catch {}
            return true;
        }
        return false;
    }

    // ── سلوك بشري: تأخير عشوائي 5–12 ثانية + "يكتب..." + نوم الليل ──
    // الرسالة "بتستاهل رد" لو أمر، أو منشور قناة محوّل، أو رقم قسم على
    // القائمة، أو إجابة لعبة شغالة، أو رسالة في محادثة الذكاء الدائم.
    // الكلام العادي في المجموعة ما بيصحي البوت ولا بيخليه "يكتب".
    const forwardedChannel = !!getForwardedChannelJid(msg);
    const menuNumberReply = !hasPrefix && /^\d{1,2}$/.test(cmd)
        && getQuotedText(msg).includes('قائمة بوت إيتاشي')
        && parseInt(cmd, 10) >= 1 && parseInt(cmd, 10) <= MENU_SECTIONS.length;
    // نداء لونا/بوت بدون بادئة (بداية الرسالة بس، وما من البوت نفسه عشان ما يرد على نفسه)
    let itachiParsed = (!hasPrefix && !isFromMe && text) ? itachiCall.parseItachiCall(cmd) : null;
    // لونا: تحكم المالك بيتسجل طوالي قبل التأخير، والاقتباس بيصحيها
    // بس لو الرسالة المقتبسة من رسائل لونا نفسها المحفوظة هنا.
    const lunaData = lunaStore.load(sessionChatId);
    const ownerLunaParsed = (!hasPrefix && isOwner && text) ? itachiCall.parseItachiCall(cmd) : null;
    const lunaControl = ownerLunaParsed ? itachiCall.parseLunaControl(ownerLunaParsed.rest) : null;
    if (lunaControl === 'stop' && !lunaData.stoppedChats.includes(from)) { lunaData.stoppedChats.push(from); lunaStore.save(sessionChatId, lunaData); }
    if (lunaControl === 'start') { lunaData.globalOn = true; lunaData.stoppedChats = lunaData.stoppedChats.filter(c => c !== from); lunaStore.save(sessionChatId, lunaData); }
    const quotedInfo = getContextInfo(msg);
    const lunaQuoted = (!hasPrefix && !isFromMe && (text || msg.message?.imageMessage || msg.message?.audioMessage) && lunaData.quotedOn && !activeGames.has(from) && quotedInfo?.stanzaId)
        ? lunaStore.findMessage(lunaData, from, quotedInfo.stanzaId) : null;
    if (lunaStore.isStopped(lunaData, from) && !lunaControl) itachiParsed = null;
    const lunaQuotedTrigger = !!lunaQuoted && !lunaStore.isStopped(lunaData, from) && !lunaControl;
    if (!itachiParsed && !hasPrefix && !isFromMe && !text && (msg.message?.audioMessage || msg.message?.imageMessage)
        && (!isGroup || lunaQuotedTrigger) && !lunaStore.isStopped(lunaData, from)) itachiParsed = { called: 'لونا', rest: msg.message?.audioMessage ? 'اسمعي الصوت وردي' : 'شوفي الصورة وردي' };
    // آخر كلام بشري حقيقي في المجموعة المفعلة (المالك زاتو)، عشان لونا
    // تعرف متين الشات سكت. الحفظ مهدّى، ما مع كل رسالة.
    if (isGroup && !isFromMe && msg.message && !human.isStaleWhatsAppMessage(msg.messageTimestamp)
        && Object.keys(msg.message).some(k => !['protocolMessage','reactionMessage','senderKeyDistributionMessage'].includes(k))) {
        lunaStore.noteHuman(lunaData, from, sender);
        if (text && !hasPrefix) {
            global.__lunaContra = global.__lunaContra || new Map();
            const contra = lunaStore.isStopped(lunaData, from) ? null : itachiCall.findContradiction(lunaStore.chatMessages(lunaData, from), { sender, senderIds: [sender, msg.key.participant, msg.key.participantAlt].filter(Boolean), text, id: msg.key.id });
            if (contra) global.__lunaContra.set(msg.key.id, contra);
            lunaStore.noteChatMessage(lunaData, from, { id: msg.key.id, sender, name: itachiCall.sanitizeWhatsAppName(msg.pushName), text: cmd.slice(0, 500), at: Date.now() });
        }
        global.__lunaSaveAt = global.__lunaSaveAt || new Map();
        const sk = sessionChatId + '|' + from;
        if (text || Date.now() - (global.__lunaSaveAt.get(sk) || 0) > 30000) { global.__lunaSaveAt.set(sk, Date.now()); lunaStore.save(sessionChatId, lunaData); }
    }
    // حركات «لونا ...» بالكود: إدارة المالك بتشتغل حتى لو ونسة الشات
    // موقوفة (هي بتسمع مالكها)، والإيقاف العام بيقفل الكل إلا اللوحة.
    const lunaAnyParsed = (!hasPrefix && text) ? itachiCall.parseItachiCall(cmd) : null;
    const lunaTempRaw = (lunaAnyParsed && !lunaControl) ? tempAdmin.parseLunaTempAdmin(lunaAnyParsed.rest) : null;
    const lunaTempReq = (lunaTempRaw && lunaData.globalOn
        && (isOwner || (!isFromMe && !lunaStore.isStopped(lunaData, from)))) ? lunaTempRaw : null;
    const lunaActionRaw = (lunaAnyParsed && !lunaControl && !lunaTempReq) ? lunaActions.parseLunaAction(lunaAnyParsed.rest) : null;
    const lunaAction = (lunaActionRaw && lunaData.globalOn
        && ((lunaActions.ADMIN_ACTIONS.has(lunaActionRaw.type) && isOwner) || (!isFromMe && !lunaStore.isStopped(lunaData, from)))) ? lunaActionRaw : null;
    // «لونا جيبي روابط المجموعات» للمالك بس (مطابقة كاملة، ما بتكسر محادثة/ألعاب)
    const lunaRest = (lunaAnyParsed && !lunaControl && !isFromMe && !lunaStore.isStopped(lunaData, from)) ? lunaAnyParsed.rest : null;
    const lunaGameReq = lunaRest != null ? lunaGames.parseGameRequest(lunaRest) : null;
    const lunaMetaReq = lunaRest != null ? itachiCall.parseMetaRequest(lunaRest) : null;
    const lunaEvidenceReq = lunaRest != null ? itachiCall.parseEvidenceRequest(lunaRest) : null;
    const lunaSearchReq = lunaRest != null ? lunaFact.parseSearchRequest(lunaRest) : null;
    const lunaFactReq = (lunaRest != null && !lunaSearchReq) ? lunaFact.parseFactCheckRequest(lunaRest) : null;
    const lunaImageEvidence = (!isFromMe && msg.message?.imageMessage && !lunaStore.isStopped(lunaData, from))
        ? lunaFact.takePendingEvidence(lunaStore.groupState(lunaData, from), sender) : null;
    if (lunaImageEvidence) lunaStore.save(sessionChatId, lunaData);
    const lunaHintReq = !!(lunaRest != null && activeGames.has(from) && /(ساعديني|ساعدني|تلميح|لمحي|ساعدينا)/.test(lunaRest));
    const lunaContra = (global.__lunaContra && global.__lunaContra.get(msg.key.id)) || null;
    if (global.__lunaContra) global.__lunaContra.delete(msg.key.id);
    const groupLinksPhrase = (!hasPrefix && isOwner && text) ? groupLinks.parseGroupLinksPhrase(cmd) : null;
    // ماكس بدون بادئة: رد محفوظ أو تنبيه غائب، بس لما ما في لعبة/ذكاء/لونا
    // شغالة على الرسالة دي (ما بنزاحم أي نظام موجود)
    const maxPlainFree = !hasPrefix && !isFromMe && !!text && !maxBanned && !forwardedChannel && !menuNumberReply
        && !itachiParsed && !groupLinksPhrase && !lunaControl && !lunaQuotedTrigger && !lunaAction && !lunaTempReq
        && !lunaGameReq && !lunaMetaReq && !lunaEvidenceReq && !lunaContra && !lunaFactReq && !lunaSearchReq
        && !activeGames.has(from) && !aiOn;
    const maxKeyword = maxPlainFree ? maxBot.matchKeyword(sessionChatId, from, cmd) : null;
    const maxAfkJid = maxPlainFree && !maxKeyword
        ? ((quotedInfo?.mentionedJid || []).map(x => lunaStore.normId(x)).find(x => x !== lunaStore.normId(sender) && maxBot.getAfk(sessionChatId, x)) || null) : null;
    const replyTrigger = !!maxKeyword || !!maxAfkJid || hasPrefix || forwardedChannel || menuNumberReply || !!itachiParsed || !!groupLinksPhrase || !!lunaControl || lunaQuotedTrigger || !!lunaAction || !!lunaTempReq || !!lunaGameReq || !!lunaMetaReq || !!lunaEvidenceReq || !!lunaContra || !!lunaFactReq || !!lunaSearchReq || !!lunaImageEvidence || lunaHintReq
        || (!hasPrefix && !isFromMe && !!text && (activeGames.has(from) || aiOn));
    // الحماية على الرسايل العادية قبل التأخير (الأوامر حمايتها في آخر
    // المعالج زي ما كانت، عشان أمر فيهو رابط ما يطرد صاحبه قبل ما يتنفذ)
    if (!hasPrefix && !forwardedChannel && await runAutoSafety()) return true;
    // لونا بتمسح الكلام الكعب بنفسها (2026-12-12): مجموعة مفعلة وهي
    // مشرفة، بلا طرد أبداً. حماية البوت القديمة فوق بتسبقها لو شغالة
    // (إعداداتها ما اتلمست)؛ المالك والبوت والمشرفين مستثنون.
    if (!hasPrefix && isGroup && botAdmin && !isFromMe && !isOwner && !isAdmin && text
        && lunaStore.settingsOf(lunaData).badSpeechOn && !lunaStore.isStopped(lunaData, from) && hasGali(text)) {
        try { await sock.sendMessage(from, { delete: msg.key }); } catch {}
        if (/(^|\s)(لونا|بوت)(\s|$|،)/.test(cmd)) {
            try { await sock.sendMessage(from, { text: itachiCall.badSpeechReply({ aimed: true }) }); } catch {}
        }
        return true;
    }
    if (maxBanned) return true; // محظور من البوت: حماية المجموعة فوق اشتغلت، والباقي سكوت
    // إجابات المسابقات بخيارات سريعة: بتتفحص قبل التأخير البشري 5–12 ثانية
    // (وحتى جرعة التسريع)، عشان قفل المحاولة الواحدة يتسجل طوالي، و❌
    // على الخطأ توصل بعد 3 أو 4 ثواني بس، والـ20 ثانية تكون
    // عادلة. الأوامر ونداء لونا بكلام ومنشورات القنوات ورقم القائمة برة،
    // وباقي الألعاب (تخمين/لغز/رقم) بتفضل على التأخير زي ما هي.
    if (!hasPrefix && !isFromMe && text && !forwardedChannel && !menuNumberReply && !groupLinksPhrase
        && !(itachiParsed && itachiParsed.rest) && !lunaAction && isQuizQuestionOpen(activeGames.get(from))) {
        await checkGameGuess(sock, from, msg, sender, senderN, text, sessionChatId, { ids: econIds, key: econKey });
        return true;
    }
    if (replyTrigger) {
        // التأخير العشوائي على الكل حتى المالك (2026-12-12: "انا زاتي يتاخر معاي") — صلاحيات المالك زي ما هي
        // تأخير عشوائي 5–12 ثانية، و"يكتب..." في آخره وتفضل أثناء تجهيز
        // الرد (تنزيل/بحث/ذكاء) لحدي الإرسال — الغلاف بيطفيها بعدين.
        humanState.stopTyping = await human.humanWait(sock, from, { typing: !!settings.autotyping, fast: speedFast });
    } else if (settings.autoreacts && !isFromMe && text) {
        // تفاعل بس من غير رد: نفس الانتظار العشوائي، لكن من غير "يكتب..."
        await human.humanWait(sock, from, { typing: false, fast: speedFast });
    }
    if (isWhatsAppNight(from)) return true; // الليل دخل أثناء الانتظار: ما في إرسال
    if (settings.autoreacts && !isFromMe && text) {
        const emoji = REACT_EMOJIS[Math.floor(Math.random() * REACT_EMOJIS.length)];
        await react(sock, msg, emoji);
    }

    if (maxDisabled) { await sendText(sock, from, '⛔ الأمر ده معطَّل حالياً من المالك.', msg); return true; }
    if (maxKeyword) { await sendText(sock, from, maxKeyword.reply, msg, { raw: true }); return true; }
    if (maxAfkJid) { const n = maxBot.afkNotice(sessionChatId, maxAfkJid); if (n) { await sendText(sock, from, n.text, msg); return true; } }
    if (hasPrefix && await handleMaxCommand({ sock, from, msg, sessionChatId, sender, econIds, econKey, isOwner, isAdmin, isSudoUser, isGroup, botAdmin, meta, allJids, command, rawCommand, q, settings })) return true;

    if (lunaControl) {
        await sock.sendMessage(from, { text: lunaControl === 'stop' ? 'تمام، توقفت في هذه المحادثة.' : 'تمام، عدت للعمل في هذه المحادثة.' }, { quoted: msg });
        return true;
    }

    // أدمن لوقت معين: مالك بس، مجموعة مفعلة (غير المفعلة رجعت فوق)،
    // ميتاداتا طازجة وترقية/تنزيل حقيقيان في lib/temp-admin.js
    const tempAdminReq = lunaTempReq || (hasPrefix ? tempAdmin.requestForCommand(command, q) : null);
    if (tempAdminReq) {
        await tempAdmin.handleTempAdmin(tempAdminReq, {
            sock, from, msg, isOwner, isGroup, store: lunaData, sessionChatId,
            now: human.nowMs(), isOwnerJid, isBot: (id) => lunaIsBot(sock, id),
            resolveTarget: (v) => resolveGroupTarget(msg, v, from, sessionChatId, allJids),
        });
        return true;
    }

    if (lunaImageEvidence) {
        await sock.sendMessage(from, { text: 'استلمت الصورة. لا أستطيع التحقق من محتواها هنا، فلن أدّعي أنها تثبت شيئاً.' }, { quoted: msg });
        return true;
    }
    if (lunaHintReq) {
        const hint = hintForGame(activeGames.get(from));
        if (!hint) { await sock.sendMessage(from,{text:'لا تلميح عادلاً لهذه الجولة.'},{quoted:msg}); return true; }
        const e=getPlayerEntry(sessionChatId,econIds);
        if (!shop.consume(e,'hint')) { await sock.sendMessage(from,{text:'ألعب معكم، لكن التلميح ليس مجاناً: اشتر تلميحاً بـ .اشتري 1، ولن أكشف الإجابة.'},{quoted:msg}); return true; }
        saveGamePoints(sessionChatId);
        await sock.sendMessage(from,{text:`🌙 تلميح لونا العادل: ${hint}`},{quoted:msg}); return true;
    }
    if (lunaSearchReq) {
        const kind = lunaFact.searchKind(lunaSearchReq.query);
        const ckey = from + '|' + sender;
        if (kind === 'hostile') {
            await lunaHackerJoke(sock, from, msg); // كل مرة؛ منع التزامن في نفس الشات فقط
            return true;
        }
        if (kind === 'private') { await sock.sendMessage(from, { text: 'لن أبحث عن بيانات شخصية عن الناس.' }, { quoted: msg }); return true; }
        if (kind === 'unsafe') { await sock.sendMessage(from, { text: 'هذا بحث مؤذ أو غير قانوني، ولن أفعله.' }, { quoted: msg }); return true; }
        if (Date.now() - (lunaSearchAt.get(ckey) || 0) < 20000) { await sock.sendMessage(from, { text: 'انتظر قليلاً قبل بحث آخر.' }, { quoted: msg }); return true; }
        lunaSearchAt.set(ckey, Date.now());
        try { await sock.sendMessage(from, { text: lunaFact.searchText(lunaSearchReq.query, await lunaWebSearch(lunaSearchReq.query)) }, { quoted: msg }); }
        catch { await sock.sendMessage(from, { text: 'بحثت، والبحث غير متاح الآن. لن أخترع جواباً.' }, { quoted: msg }); }
        return true;
    }
    if (lunaFactReq) {
        let claim = lunaFactReq.claim;
        if (/^(ده|دا|هذا|الكلام ده|الكلام دا)$/.test(claim.trim())) claim = getQuotedText(msg) || claim;
        const kind = lunaFact.claimKind(claim);
        if (kind === 'opinion') { await sock.sendMessage(from, { text: 'هذا رأي أو مزاح، لا حقيقة تُفحص ولا كذبة.' }, { quoted: msg }); return true; }
        if (kind === 'private') { await sock.sendMessage(from, { text: 'لن أبحث في النت عن بيانات شخصية. ' + lunaFact.EVIDENCE_ASK }, { quoted: msg }); lunaFact.notePendingEvidence(lunaStore.groupState(lunaData, from), sender, claim); lunaStore.save(sessionChatId, lunaData); return true; }
        if (kind === 'short') { await sock.sendMessage(from, { text: 'اكتب الادعاء كاملاً لأبحث عنه.' }, { quoted: msg }); return true; }
        let outcome;
        try { outcome = lunaFact.judgeSources(claim, await lunaWebSearch(claim)); } catch { outcome = { error: true }; }
        if (outcome.error || outcome.verdict !== 'supported') { lunaFact.notePendingEvidence(lunaStore.groupState(lunaData, from), sender, claim); lunaStore.save(sessionChatId, lunaData); }
        await sock.sendMessage(from, { text: lunaFact.factCheckText(claim, outcome) }, { quoted: msg });
        return true;
    }
    if (lunaGameReq || lunaMetaReq || lunaEvidenceReq || lunaContra) {
        const ls = lunaStore.settingsOf(lunaData);
        if (lunaGameReq) {
            if (!ls.activitiesOn) { await sock.sendMessage(from, { text: 'الفعاليات مقفولة من لوحة المالك 🌙' }, { quoted: msg }); return true; }
            if (lunaGameReq.kind === 'list') { await sock.sendMessage(from, { text: lunaGames.ACTIVITY_LIST[Math.min(2, Math.max(1, lunaGameReq.page || 1)) - 1] }, { quoted: msg }); return true; }
            await startLunaGame(sock, from, msg, lunaGameReq.kind, {});
            return true;
        }
        if (lunaMetaReq) {
            if (lunaMetaReq.target === 'chat') { await sock.sendMessage(from, { text: 'لا أستطيع الوصول إلى ChatGPT من هنا، ولن أدّعي أنني سألته. اسألني أنا، وأنا صارمة بما يكفي 😏' }, { quoted: msg }); return true; }
            if (!isGroup) { await sock.sendMessage(from, { text: 'ميتا تُنادى في المجموعات إن كانت عضوة فيها، لا في الخاص هنا.' }, { quoted: msg }); return true; }
            const metaP = itachiCall.findMetaParticipant(meta?.participants || []);
            if (lunaMetaReq.action === 'add') {
                if (!isOwner) { await sock.sendMessage(from, { text: 'إضافة ميتا حركة مالك فقط 😏' }, { quoted: msg }); return true; }
                if (metaP) { await sock.sendMessage(from, { text: 'Meta AI موجودة في المجموعة أصلاً 🌙' }, { quoted: msg }); return true; }
                if (!botAdmin) { await sock.sendMessage(from, { text: 'أنا لست مشرفة هنا، فلا أستطيع الإضافة.' }, { quoted: msg }); return true; }
                // معرّف موثق في Baileys نفسها (META_AI_JID)، ما رقم مخمّن؛
                // بنحاول إضافة حقيقية وبنقول نتيجة واتساب زي ما هي.
                let status = '';
                try {
                    const { META_AI_JID } = require('@whiskeysockets/baileys');
                    const res = await sock.groupParticipantsUpdate(from, [META_AI_JID], 'add');
                    status = String((Array.isArray(res) ? res[0]?.status : res?.status) || '');
                } catch (e) { status = String(e?.output?.statusCode || e?.status || ''); }
                await sock.sendMessage(from, { text: status === '200'
                    ? '✅ أضفت Meta AI إلى المجموعة، واتساب قبلها 🌙'
                    : `حاولت إضافة Meta AI بمعرّفها الموثق، وواتساب لم يقبلها من البوت${status ? ` (النتيجة ${status})` : ''}.\nمن هاتفك: افتح المجموعة ← اسم المجموعة ← إضافة ← Meta AI، أو اكتب @ واختر Meta AI إن ظهرت.` }, { quoted: msg });
                return true;
            }
            if (!metaP) { await sock.sendMessage(from, { text: 'Meta AI ليست في هذه المجموعة، أو لا تظهر في بيانات المشاركين عندي، فلن أخترع منشناً. قل للمالك: لونا ضيفي ميتا' }, { quoted: msg }); return true; }
            const mj = lunaStore.normId(metaP.id);
            await sock.sendMessage(from, { text: `@${mj.split('@')[0]} ${lunaMetaReq.question || 'لونا تناديك، ردي إن استطعت 😏'}`, mentions: [mj] });
            return true;
        }
        const evMsg = lunaContra || (lunaEvidenceReq && isGroup
            ? itachiCall.findEvidence(lunaStore.chatMessages(lunaData, from), { sender: (quotedInfo?.mentionedJid || [])[0] || null, query: lunaEvidenceReq.query || '', excludeId: msg.key.id }) : null);
        if (lunaEvidenceReq && !isGroup) { await sock.sendMessage(from, { text: 'الأدلة من نفس المجموعة فقط، لا من الخاص.' }, { quoted: msg }); return true; }
        if (!evMsg) { await sock.sendMessage(from, { text: 'لا دليل محفوظاً عندي من هذه المجموعة، ولن أتهم أحداً بلا برهان 🌙' }, { quoted: msg }); return true; }
        // اقتباس الرسالة الحقيقية بمعرّفها + نصها الحرفي (ما اسكرين مفبرك)
        const quotedReal = { key: { remoteJid: from, id: evMsg.id, participant: evMsg.sender, fromMe: false }, message: { conversation: evMsg.text } };
        let evText = itachiCall.evidenceText(evMsg);
        if (lunaContra) {
            lunaFact.notePendingEvidence(lunaStore.groupState(lunaData, from), sender, cmd); lunaStore.save(sessionChatId, lunaData);
            if (lunaFact.claimKind(cmd) === 'factual') {
                try { evText += '\n' + lunaFact.factCheckText(cmd, lunaFact.judgeSources(cmd, await lunaWebSearch(cmd))); }
                catch { evText += '\n' + lunaFact.factCheckText(cmd, { error: true }); }
            } else evText += '\n' + lunaFact.EVIDENCE_ASK;
        }
        try { await sock.sendMessage(from, { text: evText }, { quoted: quotedReal }); }
        catch { await sock.sendMessage(from, { text: evText }); }
        return true;
    }

    if (lunaAction) {
        const done = await lunaActions.runLunaAction(lunaAction, {
            sock, from, msg, isOwner, isGroup, meta, botAdmin, sender,
            quotedInfo, mentionedJids: quotedInfo?.mentionedJid || [],
            isOwnerJid, isBot: (id) => lunaIsBot(sock, id),
            resolveTarget: (v) => resolveGroupTarget(msg, v, from, sessionChatId, allJids),
            onManualLock: (secs) => lunaScheduleUnlock(sock, from, lunaData, sessionChatId, secs || 0, 'manual'),
            onManualUnlock: () => { const g = lunaStore.groupState(lunaData, from); delete g.autoLockUntil; delete g.lockKind; lunaStore.save(sessionChatId, lunaData); },
            onGroupInfoChange: () => itachiCall.clearGroupInfo(from),
            tts: (t) => sendTts(sock, from, msg, t),
            remind: (qq) => handleRemind(sock, from, msg, qq),
            sticker: async () => {
                const media = await getStickerMedia(sock, from, msg);
                if (!media.buffer || media.kind === 'audio') { await sock.sendMessage(from, { text: 'رد على صورة أو فيديو وقل: لونا ستيكر' }, { quoted: msg }); return; }
                if (media.buffer.length > 32 * 1024 * 1024) { await sock.sendMessage(from, { text: 'هذا كبير جداً، جرّب مقطعاً أقصر.' }, { quoted: msg }); return; }
                try { await sock.sendMessage(from, { sticker: await toSticker(media.buffer, media.kind === 'video', {}) }, { quoted: msg }); }
                catch { await sock.sendMessage(from, { text: 'فشل الملصق، جرّب صورة أخرى.' }, { quoted: msg }); }
            },
        });
        if (done) return true;
    }

    // ── إعادة توجيه منشور قناة: تفاعل ❤️ + متابعة، بدون بادئة ──
    if (await handleForwardedChannel(sock, msg, from)) return true;

    // ── رد برقم على رسالة القائمة: 1-16 بيفتح القسم (بديل لو زر الأقسام ما ظهر) ──
    // لازم يكون رداً (اقتباس) على رسالة القائمة نفسها عشان ما يتعارض مع لعبة .رقم
    if (!hasPrefix && /^\d{1,2}$/.test(cmd) && getQuotedText(msg).includes('قائمة بوت إيتاشي')) {
        const n = parseInt(cmd, 10);
        if (n >= 1 && n <= MENU_SECTIONS.length) {
            const sec = getSectionMenu(MENU_SECTIONS[n - 1][0]);
            if (sec) { await sendText(sock, from, sec, msg); return true; }
        }
    }


    // أمر مالك خاص صامت لغيره (لا قائمة ولا اقتراح)
    if (hasPrefix && command === 'زيادة_النقاط') {
        const exactOwner=[sender,msg.key.participant,msg.key.participantAlt,msg.key.remoteJidAlt].some(isOwnerJid);
        if (!exactOwner || !/@(s\.whatsapp\.net|lid)$/.test(from)) return true;
        const raw=String(q||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
        if (!/^\d+$/.test(raw) || Number(raw)<1 || Number(raw)>100000) { await sendText(sock,from,'اكتب عدداً صحيحاً من 1 إلى 100000.',msg); return true; }
        const e=getPlayerEntry(sessionChatId,['249120591509@s.whatsapp.net',...econIds]); e.points=(e.points||0)+Number(raw); saveGamePoints(sessionChatId);
        await sendText(sock,from,`✅ أضفت ${Number(raw)} نقطة. رصيدك: ${e.points}`,msg); return true;
    }
    if (command === 'activities') {
        if (!lunaStore.settingsOf(lunaData).activitiesOn) { await sendText(sock,from,'الفعاليات مقفولة من لوحة المالك 🌙',msg); return true; }
        const arg=String(q||'').trim();
        if (!arg || /^[12]$/.test(arg)) {
            const pages=['╔══ ✦ *الفعاليات 1/2* ✦ ══╗\n.فعاليات ايموجي\n.فعاليات لغز ايموجي\n.فعاليات سباق كتابة\n.فعاليات الغريب\n.فعاليات أكملي المثل\n.فعاليات صح ولا كذب\n.فعاليات 2\n╚════════════════╝',
            '╔══ ✦ *الفعاليات 2/2* ✦ ══╗\n.فعاليات حروف مبعثرة\n.فعاليات متتالية\n.فعاليات عاصمة\n.فعاليات أنمي صعب\n.فعاليات شفرة\n.فعاليات ذاكرة\n.فعاليات عشوائية\n╚════════════════╝'];
            await sendText(sock,from,pages[arg==='2'?1:0],msg); return true;
        }
        const req=/عشوائ/.test(arg)?{kind:'random'}:(lunaGames.parseGameRequest('اعملي فعالية '+arg)||lunaGames.parseGameRequest(arg));
        if (!req || req.kind==='list') { await sendText(sock,from,'شوف .فعاليات واختر واحدة.',msg); return true; }
        await startLunaGame(sock,from,msg,req.kind,{}); return true;
    }

    // ── PERMISSIONS ──
    // Commands that change the bot's settings are for the OWNER only — رقم المالك 0120591509.
    // على بوت 8035 رسائل المالك من هاتفه ما بتكون fromMe، فالمالك يُعرف برقمه (isOwner)
    // مش بـ fromMe وحدها. Strangers who message the number can use normal commands
    // (.menu, .play ...) but cannot switch features on/off, change the banner, or enable auto-kick.
    const OWNER_ONLY = ['autoreacts', 'autotyping', 'autorecording', 'statusseen', 'statusreact', 'antidelete', 'antiedit',
        'antigali', 'antilink', 'antiemoji', 'setimage', 'setbanner', 'stickerreact', 'stickerreactset', 'stickerreactdel', 'lunapanel', 'grouplinks'];
    if (command && OWNER_ONLY.includes(command) && !isOwner) {
        await sendText(sock, from, '🔒 مالك هذا البوت فقط يمكنه استخدام هذا الأمر.', msg);
        return true;
    }

    // روابط المجموعات الخاش فيها البوت: للمالك بس، والروابط في الخاص بس
    // (.روابط_المجموعات [صفحة]، .مجموعاتي، أو «لونا جيبي روابط المجموعات»)
    if (command === 'grouplinks' || groupLinksPhrase) {
        const reply = await groupLinks.groupLinksReply(sock, {
            isOwner, isGroup,
            isPrivate: /@(s\.whatsapp\.net|lid)$/.test(from),
            page: groupLinksPhrase ? groupLinksPhrase.page : groupLinks.parsePage(q)
        });
        await sendText(sock, from, reply, msg);
        return true;
    }

    // لوحة تحكم لونا: رقم البوت والمالك 0120591509 بس (isOwner)، وفي
    // الخاص بس. نص واتساب عادي، بلا أرقام أو معرّفات أو محتوى ذاكرة.
    if (command === 'lunapanel') {
        // الشخصيات بس للمالك في الخاص والمجموعة المفعلة (البوت صامت في غير
        // المفعلة قبل هنا)؛ باقي اللوحة خاصة وما بتتكشف في مجموعة.
        const pcGroup = lunaPlus.parsePersonaCommand(q);
        if (pcGroup && !/@(s\.whatsapp\.net|lid)$/.test(from)) {
            const lsG = lunaStore.settingsOf(lunaData);
            if (pcGroup.type === 'set') { lsG.persona = pcGroup.persona.key; lunaData.settings = lsG; lunaStore.save(sessionChatId, lunaData);
                await sendText(sock, from, `🌙 تمام، صارت شخصية لونا: ${pcGroup.persona.icon} ${pcGroup.persona.name}.`, msg); }
            else if (pcGroup.type === 'list') await sendText(sock, from, '🌙 شخصيات لونا:\n' + lunaPlus.PERSONAS.map(x => `${x.icon} .لونا كوني ${x.name}`).join('\n'), msg);
            else if (pcGroup.type === 'status') await sendText(sock, from, `🌙 الشخصية الحالية: ${lunaPlus.personaOf(lsG.persona).name}.`, msg);
            else await sendText(sock, from, 'الشخصية دي ما من العشر. اكتب .لونا الشخصيات', msg);
            return true;
        }
        if (!/@(s\.whatsapp\.net|lid)$/.test(from)) { await sendText(sock, from, '🔒 لوحة لونا في الخاص بس.', msg); return true; }
        const sub = String(q || '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/_/g, ' ')
            .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
        const ls = lunaStore.settingsOf(lunaData);
        let done = '', page = 1, m2;
        if ((m2 = sub.match(/^[1234]$/))) page = Number(sub);
        else if (/^(ايقاف|اقفلي|وقف|توقفي)$/.test(sub)) { lunaData.globalOn = false; done = 'توقفت لونا في كل المحادثات.'; }
        else if (/^(تشغيل|اشتغلي|شغلي|ارجعي)$/.test(sub)) { lunaData.globalOn = true; done = 'اشتغلت لونا تاني.'; }
        else if (/^اقتباس (ايقاف|وقف)$/.test(sub)) { lunaData.quotedOn = false; done = 'اتقفل رد الاقتباس.'; }
        else if (/^اقتباس (تشغيل|شغلي)$/.test(sub)) { lunaData.quotedOn = true; done = 'اشتغل رد الاقتباس.'; }
        else if (/^(تشغيل المحادثات|تصفير الايقاف)$/.test(sub)) { lunaData.stoppedChats = []; done = 'اتشغلت كل المحادثات الموقوفة.'; }
        else if (/^(مسح الذاكره|امسحي الذاكره|مسح ذاكره)$/.test(sub)) { lunaStore.clearMemory(lunaData); done = 'اتمسحت ذاكرة لونا.'; }
        else if (/^(ذاتي ايقاف|الذاتي ايقاف|حركات ذاتيه ايقاف)$/.test(sub)) { lunaData.autoOn = false; done = 'اتقفلت الحركات الذاتية.'; }
        else if (/^(ذاتي تشغيل|الذاتي تشغيل|حركات ذاتيه تشغيل)$/.test(sub)) { lunaData.autoOn = true; done = 'اشتغلت الحركات الذاتية.'; }
        else if ((m2 = sub.match(/^(فعاليات|العاب) (ايقاف|تشغيل)$/))) { ls.activitiesOn = m2[2] === 'تشغيل'; done = ls.activitiesOn ? 'اشتغلت الفعاليات.' : 'اتقفلت الفعاليات.'; }
        else if ((m2 = sub.match(/^(حذف الكعب|الكلام الكعب|حذف الشتائم) (ايقاف|تشغيل)$/))) { ls.badSpeechOn = m2[2] === 'تشغيل'; done = ls.badSpeechOn ? 'حذف الكلام الكعب شغال.' : 'حذف الكلام الكعب مقفول.'; }
        else if ((m2 = sub.match(/^ايموجي (ايقاف|تشغيل)$/))) { ls.emojisOn = m2[1] === 'تشغيل'; done = ls.emojisOn ? 'الايموجي شغال.' : 'الايموجي مقفول.'; }
        else if ((m2 = sub.match(/^(طول|الطول|ردود) (قصير|متوسط|طويل)$/))) { ls.replyLength = { قصير: 'short', متوسط: 'medium', طويل: 'long' }[m2[2]]; done = `طول الردود: ${m2[2]}.`; }
        else if ((m2 = sub.match(/^(كابه|كئيبه) ([0-2])$/))) { ls.gloom = Number(m2[2]); done = `الكآبة: ${ls.gloom}.`; }
        else if ((m2 = sub.match(/^(صرامه|صارمه|صعوبه) ([0-2])$/))) { ls.toughness = Number(m2[2]); done = `الصرامة: ${ls.toughness}.`; }
        else if ((m2 = sub.match(/^(قفل|مده القفل) (\d{1,3})( ثانيه| ثواني)?$/))) { ls.lockSeconds = Math.min(300, Math.max(5, Number(m2[2]))); done = `قفل الزهج: ${ls.lockSeconds} ثانية.`; }
        else if ((m2 = sub.match(/^(تعليق القروب|الوصف) (ايقاف|نادر|عادي)$/))) { ls.groupComment = { ايقاف: 'off', نادر: 'rare', عادي: 'normal' }[m2[2]]; done = `تعليق الاسم والوصف: ${m2[2]}.`; }
        else if (lunaPlus.parsePersonaCommand(q)) {
            const pc=lunaPlus.parsePersonaCommand(q);
            if (pc.type==='set') { ls.persona=pc.persona.key; done=`صارت شخصية لونا: ${pc.persona.icon} ${pc.persona.name}.`; }
            else if (pc.type==='list') { page=4; }
            else if (pc.type==='status') { done=`الشخصية الحالية: ${lunaPlus.personaOf(ls.persona).name}.`; }
            else done='الشخصية دي ما من العشر. اكتب .لونا الشخصيات';
        }
        else if (sub && !/^(الحاله|حاله|status)$/.test(sub)) done = 'ما فهمت الأمر ده، شوف اللوحة تحت.';
        lunaData.settings = ls;
        if (done) lunaStore.save(sessionChatId, lunaData);
        const st = lunaStore.stats(lunaData);
        const onOff = v => v ? 'شغال ✅' : 'مقفول ⛔';
        const pages = [
            lunaPlus.dashboard(lunaData, ls.persona) + `
الحالة: ${st.globalOn ? 'شغالة ✅' : 'موقوفة ⛔'} • ذاتي: ${st.autoOn ? 'شغال ✅' : 'مقفول ⛔'}
فعاليات: ${onOff(ls.activitiesOn)} • حذف الكعب: ${onOff(ls.badSpeechOn)}
.لونا 2 للأوامر • .لونا 4 للشخصيات`,
            design.box('🌙 لوحة لونا 2/4', `.لونا ايقاف / تشغيل
.لونا ذاتي ايقاف / تشغيل
.لونا فعاليات ايقاف / تشغيل
.لونا حذف الكعب ايقاف / تشغيل
.لونا اقتباس ايقاف / تشغيل
.لونا ايموجي ايقاف / تشغيل
.لونا 3 للباقي`),
            design.box('🌙 لوحة لونا 3/4', `.لونا طول قصير / متوسط / طويل
.لونا كآبة 0-2
.لونا صرامة 0-2
.لونا قفل 10
.لونا تعليق القروب نادر / عادي / ايقاف
.لونا تشغيل المحادثات
.لونا مسح الذاكرة`),
            lunaPlus.personaList(ls.persona),
        ];
        const panelBody = (done ? done + '\n\n' : '') + pages[page - 1];
        try {
            await sendSectionsList(sock, from, { body: panelBody, footer: '✦ LUNA ✦', buttonText: 'لوحة لونا', sections: [{ title:'لونا', rows:[
                {id:'.لونا 1',title:'الشاشة',description:'التعلم والرسائل'},{id:'.لونا 4',title:'الشخصيات العشر',description:'تغيير الشخصية'},
                {id:'.لونا كوني رومانسية',title:'رومانسية',description:'شاعرية خفيفة'},{id:'.لونا كوني صعبة معصبة',title:'صعبة معصبة',description:'حاسمة'},
                {id:'.لونا كوني الأصلية',title:'الأصلية',description:'رجوع'},{id:'.لونا 2',title:'الأوامر',description:'التحكم'}]}] });
        } catch { await sendText(sock, from, panelBody, msg); }
        return true;
    }

    // ── GENERAL ──
    if (command === 'menu' || command === 'help') {
        // قسم واحد بس؟ .القائمة تحميل — .القائمة يوتيوب ... (نظام الأقسام)
        const section = getSectionMenu(q);
        if (section) { await sendText(sock, from, section, msg); return true; }
        // قائمة تفاعلية (نظام الأقسام زي باقي البوتات): زر "الأقسام" بيفتح
        // قائمة فيها كل قسم — تضغط على القسم وتشوف أوامره. الكود منسوخ من
        // طريقة baileys_helper (lib/interactive.js) لأن Baileys 7 ما بيدعم
        // الـ sections في sendMessage — كانت بتتبعت نص عادي والزر ما بيظهر.
        // نص الرسالة فيه الأقسام مرقمة كمان، عشان لو الزر ما ظهر في جهازك
        // ترد برقم القسم على الرسالة دي.
        const menuRows = MENU_SECTIONS.map(([title, cmds]) => ({
            id: `.القائمة ${title}`,
            title: title.replace(/_/g, ' '),
            description: `${cmds.length} أمر`,
        }));
        const numbered = MENU_SECTIONS.map(([title], i) => `${i + 1}. ${title.replace(/_/g, ' ')}`).join('\n');
        const menuBody = design.box('👑 قائمة بوت إيتاشي 👑', numbered + '\n\nاختر من زر الأقسام أو رد بالرقم') + '\n.القائمة <اسم القسم>';
        let listSent = false;
        try {
            await sendSectionsList(sock, from, {
                body: menuBody,
                footer: '⚡ 𝐈𝐭𝐚𝐜𝐡𝐢 𝐌𝐃 BOT',
                buttonText: 'الأقسام',
                sections: [{ title: 'أقسام البوت', rows: menuRows }],
            });
            listSent = true;
        } catch {}
        if (!listSent) {
        // Image hamesha show hogi (this number's banner -> shared default -> local assets/menu.jpg -> default URL)
        const botImg = settings.botImg || getBotImg();
        const localImg = path.join(__dirname, 'assets', 'menu.jpg');
        try {
            // Priority: .setimage URL -> local assets/menu.jpg -> default URL
            const imgSrc = botImg
                ? { url: botImg }
                : (fs.existsSync(localImg) ? fs.readFileSync(localImg) : { url: DEFAULT_MENU_IMG });
            await sock.sendMessage(from, {
                image: imgSrc,
                caption: getFullMenu()
            }, { quoted: msg });
        } catch {
            // Image fail ho to sirf text bhej do
            await sock.sendMessage(from, { text: getFullMenu() }, { quoted: msg });
        }
        }
        // Menu song
        const songPath = getMenuSong();
        if (songPath) {
            try {
                const songBuf = fs.readFileSync(songPath);
                await sock.sendMessage(from, {
                    audio: songBuf,
                    mimetype: 'audio/mpeg',
                    fileName: 'awais_audio.mp3',
                    ptt: false
                });
            } catch {}
        }
        return true;
    }

    if (command === 'messenger' || command === 'ماسنجر') {
        if (!isOwner) { await sendText(sock, from, '❌ الأمر ده للمالك بس', msg); return true; }
        const linked = !!process.env.MESSENGER_PAGE_ACCESS_TOKEN;
        const url = process.env.MESSENGER_WEBHOOK_URL || 'https://awais-x-md.hostless.app/webhook/messenger';
        await sendText(sock, from, `💬 *ربط ماسنجر*\n\nالحالة: ${linked ? '✅ مربوط (التوكن موجود)' : '❌ ما مربوط — لسه ما اتضاف التوكن'}\nرابط الـ Webhook: ${url}\n\nللربط:\n1. اعمل تطبيق في developers.facebook.com وضيف منتج Messenger\n2. اعمل صفحة فيسبوك وطلّع Page Access Token\n3. ضيف في Hostless: MESSENGER_PAGE_ACCESS_TOKEN + MESSENGER_VERIFY_TOKEN\n4. في التطبيق اربط الـ Webhook بالرابط الفوق ونفس الـ Verify Token\n\nقبل مراجعة Meta، البوت بيرد بس على الناس المضافين في التطبيق (مالك/مختبرين).`, msg);
        return true;
    }
    if (command === 'info') {
        await sendText(sock, from, `ℹ️ *${CONFIG.BOT_NAME}*\nبوت واتساب متعدد الأجهزة\nالمالك: ${CONFIG.OWNER_NUMBER}\nيعمل بمكتبة Baileys`, msg);
        return true;
    }
    if (command === 'about') {
        await sendText(sock, from, `🖤 *عن البوت*\n${CONFIG.BOT_NAME}\nصُنع بـ ❤️ بواسطة ايتاشي\nالمالك: ${CONFIG.OWNER_NUMBER}`, msg);
        return true;
    }
    if (command === 'rules') {
        await sendText(sock, from, `📜 *القوانين*\n1. ممنوع الإزعاج (السبام)\n2. ممنوع الشتائم في المجموعات (طرد تلقائي)\n3. ممنوع الروابط بدون إذن المشرف\n4. احترم المشرفين\n5. استمتع بالبوت!`, msg);
        return true;
    }
    if (command === 'joke') {
        await sendText(sock, from, JOKES[Math.floor(Math.random() * JOKES.length)], msg);
        return true;
    }
    if (command === 'quote') {
        await sendText(sock, from, QUOTES[Math.floor(Math.random() * QUOTES.length)], msg);
        return true;
    }
    if (command === 'time') {
        const now = new Date().toLocaleString('ar', { timeZone: 'Africa/Khartoum' });
        await sendText(sock, from, `🕐 *الوقت:* ${now}`, msg);
        return true;
    }
    if (command === 'setbanner' || command === 'setimage') {
        const url = q;
        if (!url || !url.startsWith('http')) {
            await sendText(sock, from, '❌ أدخل رابط الصورة!\n*مثال:* .setimage https://i.ibb.co/xxx.jpg', msg);
            return true;
        }
        setSessionSetting(sessionChatId, 'botImg', url);   // only THIS number's menu banner changes
        await sendText(sock, from, '✅ تم حفظ صورة البوت لهذا الرقم! جرّب .menu', msg);
        return true;
    }

    // ── YOUTUBE ──
    // في رمضان (ووضع رمضان مفعّل): تحميل الموسيقى والفيديو متوقف — الأشياء الحسنة (القرآن والأدعية) شغالة
    if (['play', 'song', 'ytmp3'].includes(command) || ['video', 'ytv', 'ytmp4'].includes(command)) {
        if (ramadan.musicBlocked(settings)) {
            await sendText(sock, from, '🌙 *الموسيقى متوقفة في رمضان*\nتحميل الأغاني والفيديو متوقف أثناء شهر رمضان.\nيمكنك تحميل الأشياء الحسنة مثل القرآن والأدعية — جرّب .القرآن أو .دعاء', msg);
            return true;
        }
    }
    if (['play', 'song', 'ytmp3'].includes(command)) {
        const mode = command === 'ytmp3' ? 'link' : 'name';
        await songDownload(sock, from, msg, q, mode);
        return true;
    }
    if (['video', 'ytv', 'ytmp4'].includes(command)) {
        const mode = command === 'ytmp4' ? 'link' : 'name';
        await ytVideoDownload(sock, from, msg, q, mode);
        return true;
    }

    // ── INSTA ──
    if (command === 'insta' || command === 'ig') {
        await instaDownload(sock, from, msg, q);
        return true;
    }

    // ── STUDENT LAB ──
    if (command === 'pdfunlock') { await handlePdfUnlock(sock, from, msg); return true; }
    if (command === 'pdflock') { await handlePdfLock(sock, from, msg, q); return true; }
    if (command === 'zipunlock') { await handleZipUnlock(sock, from, msg); return true; }
    if (command === 'ziplock') { await handleZipLock(sock, from, msg, q); return true; }
    if (command === 'txttofile') { await handleTxtToFile(sock, from, msg, q); return true; }
    if (command === 'filetotxt') { await handleFileToTxt(sock, from, msg); return true; }
    if (command === 'img2pdf') { await handleImg2Pdf(sock, from, msg); return true; }
    if (command === 'pdf2img') { await handlePdf2Img(sock, from, msg); return true; }
    if (command === 'compress') { await handleCompress(sock, from, msg); return true; }
    if (command === 'pdfmerge') { await sendText(sock, from, '📑 دمج PDF: ردّ على ملفات PDF (متقدم).', msg); return true; }

    // ── DEV TOOLS ──
    if (command === 'extractweb') { await handleExtractWeb(sock, from, msg, q); return true; }
    if (command === 'webss') { await handleWebSS(sock, from, msg, q); return true; }
    if (command === 'whois') { await handleWhois(sock, from, msg, q); return true; }
    if (command === 'ip') { await handleIp(sock, from, msg, q); return true; }
    if (command === 'phonelookup') { await handlePhoneLookup(sock, from, msg, q); return true; }
    if (command === 'matches') { await handleMatches(sock, from, msg, q); return true; }
    if (command === 'standings') { await handleStandings(sock, from, msg, q); return true; }
    if (command === 'teamlogo') { await handleTeamLogo(sock, from, msg, q); return true; }
    if (['matchdetail', 'lastgoal', 'matchgoals', 'lineup', 'matchsubs', 'matchcards', 'matchstats'].includes(command)) {
        const kind = { matchdetail: 'match', lastgoal: 'goal', matchgoals: 'goals', lineup: 'lineup', matchsubs: 'subs', matchcards: 'cards', matchstats: 'stats' }[command];
        await handleFootballDetail(sock, from, msg, q, kind); return true;
    }
    if (command === 'cleanram') { await handleCleanRam(sock, from, msg, isOwner); return true; }
    if (command === 'stats') { await handleStats(sock, from, msg, sessionChatId); return true; }
    if (command === 'remind') { await handleRemind(sock, from, msg, q); return true; }
    if (command === 'ping') {
        // قياس حقيقي: زمن إرسال رسالة فعلية لواتساب (قبل كده كان بيحسب 0 لأنه
        // كان بيقيس قبل الإرسال أصلاً). بنبعت "جارٍ القياس..." وبعدين نعدلها
        // بالرقم الحقيقي؛ ولو التعديل فشل بنبعت الرقم في رسالة جديدة.
        const start = Date.now();
        let sent = null;
        try { sent = await sock.sendMessage(from, { text: '🏓 بونغ! جارٍ القياس...' }, { quoted: msg }); } catch {}
        const ms = Date.now() - start;
        const body = `🏓 بونغ! ${ms} مللي ثانية`;
        if (sent && sent.key) {
            try { await sock.sendMessage(from, { text: body + CONFIG.BOT_FOOTER, edit: sent.key }); return true; } catch {}
        }
        await sendText(sock, from, body, msg);
        return true;
    }
    if (command === 'runtime') {
        const up = process.uptime();
        const h = Math.floor(up / 3600), m = Math.floor((up % 3600) / 60), s = Math.floor(up % 60);
        await sendText(sock, from, `⏱️ مدة التشغيل: ${h} ساعة و${m} دقيقة و${s} ثانية`, msg);
        return true;
    }
    if (command === 'base64') {
        if (!q) { await sendText(sock, from, '❌ أدخل نصاً', msg); return true; }
        await sendText(sock, from, `\`\`\`${Buffer.from(q).toString('base64')}\`\`\``, msg, { raw: true, footer: false });
        return true;
    }
    if (command === 'decode64') {
        if (!q) { await sendText(sock, from, '❌ أدخل نصاً بترميز base64', msg); return true; }
        try {
            await sendText(sock, from, Buffer.from(q, 'base64').toString('utf8'), msg, { raw: true, footer: false });
        } catch { await sendText(sock, from, '❌ ترميز base64 غير صالح', msg); }
        return true;
    }

    // ── ISLAMIC ──
    if (command === 'quran' || command === 'surah') { await handleSurah(sock, from, msg, q); return true; }
    if (command === 'surahlist') { await handleSurahList(sock, from, msg, q); return true; }
    if (command === 'ayat') { await handleAyat(sock, from, msg, q); return true; }
    if (command === 'quranaudio') { await handleQuranAudio(sock, from, msg, q); return true; }
    if (command === 'stories') { await handleStoriesList(sock, from, msg); return true; }
    if (command === 'story') { await handleStory(sock, from, msg, q); return true; }
    if (command === 'seerah') { if (q) { await handleStory(sock, from, msg, q); } else { await handleSeerahList(sock, from, msg); } return true; }
    if (command === 'hadith') { await handleHadith(sock, from, msg, q); return true; }
    if (command === 'adhkar') { await handleAdhkar(sock, from, msg, q); return true; }
    if (command === 'dua') { await handleDua(sock, from, msg); return true; }
    if (command === 'tasbeeh') {
        await sendText(sock, from, '📿 *تسبيح*\nسبحان الله 33\nالحمد لله 33\nالله أكبر 34\n\nالمجموع 100', msg, { raw: true });
        return true;
    }
    // Shortcut popular surahs
    const popular = {
        'fatiha': 1, 'yasin': 36, 'mulk': 67, 'rahman': 55, 'kahf': 18,
        'waqiah': 56, 'ikhlas': 112, 'nas': 114, 'falaq': 113, 'kawthar': 108
    };
    if (popular[command]) {
        await handleSurah(sock, from, msg, String(popular[command]));
        return true;
    }

    // ── AWAIS TOOLS ──
    if (command === 'autoreacts') {
        if (q === 'on') { setSessionSetting(sessionChatId, 'autoreacts', true); await sendText(sock, from, '✅ الردود التلقائية *مفعّلة*', msg); }
        else if (q === 'off') { setSessionSetting(sessionChatId, 'autoreacts', false); await sendText(sock, from, '✅ الردود التلقائية *معطّلة*', msg); }
        else await sendText(sock, from, `الردود التلقائية: *${settings.autoreacts ? 'مفعّلة' : 'معطّلة'}*\nالاستخدام: .autoreacts on/off`, msg);
        return true;
    }
    if (command === 'autotyping') {
        if (q === 'on') { setSessionSetting(sessionChatId, 'autotyping', true); await sendText(sock, from, '✅ الكتابة التلقائية *مفعّلة*', msg); }
        else if (q === 'off') { setSessionSetting(sessionChatId, 'autotyping', false); await sendText(sock, from, '✅ الكتابة التلقائية *معطّلة*', msg); }
        else await sendText(sock, from, `الكتابة التلقائية: *${settings.autotyping ? 'مفعّلة' : 'معطّلة'}*\nالاستخدام: .autotyping on/off`, msg);
        return true;
    }
    if (command === 'autorecording') {
        if (q === 'on') { setSessionSetting(sessionChatId, 'autorecording', true); await sendText(sock, from, '✅ التسجيل التلقائي *مفعّل*', msg); }
        else if (q === 'off') { setSessionSetting(sessionChatId, 'autorecording', false); await sendText(sock, from, '✅ التسجيل التلقائي *معطّل*', msg); }
        else await sendText(sock, from, `التسجيل التلقائي: *${settings.autorecording ? 'مفعّل' : 'معطّل'}*`, msg);
        return true;
    }
    if (command === 'statusseen') {
        if (q === 'on') { setSessionSetting(sessionChatId, 'statusSeen', true); await sendText(sock, from, '✅ مشاهدة الحالة *مفعّلة*', msg); }
        else if (q === 'off') { setSessionSetting(sessionChatId, 'statusSeen', false); await sendText(sock, from, '✅ مشاهدة الحالة *معطّلة*', msg); }
        else await sendText(sock, from, `مشاهدة الحالة: *${settings.statusSeen ? 'مفعّلة' : 'معطّلة'}*`, msg);
        return true;
    }
    if (command === 'statusreact') {
        if (q === 'on') { setSessionSetting(sessionChatId, 'statusReact', true); await sendText(sock, from, '✅ تفاعل الحالة *مفعّل*', msg); }
        else if (q === 'off') { setSessionSetting(sessionChatId, 'statusReact', false); await sendText(sock, from, '✅ تفاعل الحالة *معطّل*', msg); }
        else await sendText(sock, from, `تفاعل الحالة: *${settings.statusReact ? 'مفعّل' : 'معطّل'}*`, msg);
        return true;
    }

    // Anti features
    if (command === 'antidelete') {
        if (q === 'on') { setSessionSetting(sessionChatId, 'antidelete', true); await sendText(sock, from, '✅ منع الحذف *مفعّل*\nسيتم استرجاع الرسائل المحذوفة.', msg); }
        else if (q === 'off') { setSessionSetting(sessionChatId, 'antidelete', false); await sendText(sock, from, '✅ منع الحذف *معطّل*', msg); }
        else await sendText(sock, from, `منع الحذف: *${settings.antidelete ? 'مفعّل' : 'معطّل'}*\nالاستخدام: .antidelete on/off`, msg);
        return true;
    }
    if (command === 'antiedit') {
        if (q === 'on') { setSessionSetting(sessionChatId, 'antiedit', true); await sendText(sock, from, '✅ منع التعديل *مفعّل*\nسيتم إظهار الرسائل المعدّلة.', msg); }
        else if (q === 'off') { setSessionSetting(sessionChatId, 'antiedit', false); await sendText(sock, from, '✅ منع التعديل *معطّل*', msg); }
        else await sendText(sock, from, `منع التعديل: *${settings.antiedit ? 'مفعّل' : 'معطّل'}*\nالاستخدام: .antiedit on/off`, msg);
        return true;
    }
    if (command === 'antigali') {
        if (q === 'on') { setSessionSetting(sessionChatId, 'antigali', true); await sendText(sock, from, '✅ منع الشتائم *مفعّل*', msg); }
        else if (q === 'off') { setSessionSetting(sessionChatId, 'antigali', false); await sendText(sock, from, '✅ منع الشتائم *معطّل*', msg); }
        else await sendText(sock, from, `منع الشتائم: *${settings.antigali ? 'مفعّل' : 'معطّل'}*\nالاستخدام: .antigali on/off`, msg);
        return true;
    }
    if (command === 'antilink') {
        if (q === 'on') { setSessionSetting(sessionChatId, 'antilink', true); await sendText(sock, from, '✅ منع الروابط *مفعّل*', msg); }
        else if (q === 'off') { setSessionSetting(sessionChatId, 'antilink', false); await sendText(sock, from, '✅ منع الروابط *معطّل*', msg); }
        else await sendText(sock, from, `منع الروابط: *${settings.antilink ? 'مفعّل' : 'معطّل'}*\nالاستخدام: .antilink on/off`, msg);
        return true;
    }
    if (command === 'antiemoji') {
        if (q === 'on') { setSessionSetting(sessionChatId, 'antiemoji', true); await sendText(sock, from, '✅ منع الرموز *مفعّل*', msg); }
        else if (q === 'off') { setSessionSetting(sessionChatId, 'antiemoji', false); await sendText(sock, from, '✅ منع الرموز *معطّل*', msg); }
        else await sendText(sock, from, `منع الرموز: *${settings.antiemoji ? 'مفعّل' : 'معطّل'}*\nالاستخدام: .antiemoji on/off`, msg);
        return true;
    }

    if (command === 'getdp') { await handleGetDp(sock, from, msg); return true; }
    if (command === 'jid') { await handleJid(sock, from, msg); return true; }

    // View-Once unlock commands (reply to view-once media)
    const vvEmojis = ['vv', 'vv2', '💓', '💗', '💖', '💘', '💝', '💞', '💟', '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '😻', '😘', '🫀'];
    if (vvEmojis.includes(command)) {
        const emoji = ['vv', 'vv2'].includes(command) ? '👁️' : (command.replace(/^v/, '') || '👁️');
        await handleViewOnce(sock, from, msg, emoji.length < 3 ? emoji : command);
        return true;
    }

    // ── حل المستهدف لأوامر المجموعات (طرد/ترقية/تنزيل/تحذير) ──
    // الترتيب: منشن حقيقي ← رد على رسالته ← رقم هاتف في النص ← اسم (@~محمد)
    // بمطابقته مع أسماء مرسلي رسائل المجموعة المحفوظة في الكاش. المنشن المكتوب
    // كنص (@~محمد) بدون mentionedJid كان بيفشل قبل كده لأن الكود كان بيقرأ
    // mentionedJid بس، والـ ~ بتظهر لما المذكور ما يكون محفوظ في جهات اتصال المرسل.
    function resolveGroupTarget(msg, q, from, sessionChatId, allJids) {
        const ctx = msg.message?.extendedTextMessage?.contextInfo;
        if (ctx?.mentionedJid?.[0]) return ctx.mentionedJid[0];
        if (ctx?.participant) return ctx.participant;
        const digits = String(q || '').replace(/\D/g, '');
        if (digits) {
            let d = digits;
            if (/^0\d{9}$/.test(d)) d = '249' + d.slice(1);
            if (/^249\d{9}$/.test(d)) {
                const jid = d + '@s.whatsapp.net';
                if (allJids.includes(jid)) return jid;
            }
        }
        const name = String(q || '').replace(/^@/, '').replace(/^~/, '').trim();
        if (name) {
            const cache = sessionCaches.get(String(sessionChatId));
            if (cache) {
                const nn = normalizeArabicName(name);
                for (const m of [...cache.values()].reverse()) {
                    if (m.key?.remoteJid !== from || !m.pushName) continue;
                    const pn = normalizeArabicName(String(m.pushName));
                    if (pn === nn || pn.startsWith(nn + ' ')) return m.key.participant || m.key.remoteJid;
                }
            }
        }
        return null;
    }

    // ── GROUP COMMANDS ──
    if (isGroup && isAdmin) {
        if (command === 'tagall') {
            let t = `📢 *تنبيه للجميع!*\n\n`;
            allJids.forEach(j => { t += `@${j.split('@')[0]} `; });
            await sock.sendMessage(from, { text: t + CONFIG.BOT_FOOTER, mentions: allJids });
            return true;
        }
        if (command === 'kick') {
            const target = resolveGroupTarget(msg, q, from, sessionChatId, allJids);
            if (!target) { await sendText(sock, from, '❌ اذكر مستخدماً (منشن، أو رد على رسالته، أو اكتب رقمه)', msg); return true; }
            if (!botAdmin) { await sendText(sock, from, '❌ البوت ما مشرف في القروب ده.\nخلّي أحد المشرفين يرقي البوت لمشرف من إعدادات القروب، وبعدها الأمر حيشتغل.', msg); return true; }
            try {
                await sock.groupParticipantsUpdate(from, [target], 'remove');
                await sendText(sock, from, `🚫 تم طرد @${target.split('@')[0]}!`, msg);
            } catch { await sendText(sock, from, '❌ ما قدرت أطرده — تأكد إنه في المجموعة', msg); }
            return true;
        }
        if (command === 'warn') {
            const target = resolveGroupTarget(msg, q, from, sessionChatId, allJids);
            if (!target) { await sendText(sock, from, '❌ اذكر مستخدماً لتحذيره (منشن، أو رد على رسالته، أو اكتب رقمه)', msg); return true; }
            global.__warns = global.__warns || {};
            const key = `${from}_${target}`;
            global.__warns[key] = (global.__warns[key] || 0) + 1;
            const count = global.__warns[key];
            await sock.sendMessage(from, { text: `⚠️ تم تحذير @${target.split('@')[0]} (${count}/3)\n${CONFIG.BOT_FOOTER}`, mentions: [target] }, { quoted: msg });
            if (count >= 3 && botAdmin) {
                await sock.groupParticipantsUpdate(from, [target], 'remove');
                await sendText(sock, from, `🚫 تمت إزالة @${target.split('@')[0]} بعد 3 تحذيرات`, msg);
                global.__warns[key] = 0;
            }
            return true;
        }
        if (command === 'unwarn') {
            const target = resolveGroupTarget(msg, q, from, sessionChatId, allJids);
            if (!target) { await sendText(sock, from, '❌ اذكر مستخدماً (منشن، أو رد على رسالته، أو اكتب رقمه)', msg); return true; }
            global.__warns = global.__warns || {};
            const key = `${from}_${target}`;
            global.__warns[key] = 0;
            await sendText(sock, from, `✅ تم مسح التحذيرات عن @${target.split('@')[0]}`, msg);
            return true;
        }
        if (command === 'promote') {
            const target = resolveGroupTarget(msg, q, from, sessionChatId, allJids);
            if (!target) { await sendText(sock, from, '❌ اذكر مستخدماً (منشن، أو رد على رسالته، أو اكتب رقمه)', msg); return true; }
            if (!botAdmin) { await sendText(sock, from, '❌ البوت ما مشرف في القروب ده.\nخلّي أحد المشرفين يرقي البوت لمشرف من إعدادات القروب، وبعدها الأمر حيشتغل.', msg); return true; }
            try {
                await sock.groupParticipantsUpdate(from, [target], 'promote');
                await sendText(sock, from, `⬆️ تمت ترقية @${target.split('@')[0]} إلى مشرف`, msg);
            } catch { await sendText(sock, from, '❌ ما قدرت أرقيه — تأكد إنه في المجموعة', msg); }
            return true;
        }
        if (command === 'demote') {
            const target = resolveGroupTarget(msg, q, from, sessionChatId, allJids);
            if (!target) { await sendText(sock, from, '❌ اذكر مستخدماً (منشن، أو رد على رسالته، أو اكتب رقمه)', msg); return true; }
            if (!botAdmin) { await sendText(sock, from, '❌ البوت ما مشرف في القروب ده.\nخلّي أحد المشرفين يرقي البوت لمشرف من إعدادات القروب، وبعدها الأمر حيشتغل.', msg); return true; }
            try {
                await sock.groupParticipantsUpdate(from, [target], 'demote');
                await sendText(sock, from, `⬇️ تم تنزيل @${target.split('@')[0]} من الإشراف`, msg);
            } catch { await sendText(sock, from, '❌ ما قدرت أنزله — يمكن ما مشرف أصلاً', msg); }
            return true;
        }
        if (command === 'hidetag') {
            await sock.sendMessage(from, { text: (q || 'إشارة مخفية') + CONFIG.BOT_FOOTER, mentions: allJids });
            return true;
        }
        if (command === 'groupinfo') {
            await sendText(sock, from, `👥 *${meta.subject}*\nالأعضاء: ${meta.participants.length}\nالمشرفون: ${admins.length}\nالوصف: ${meta.desc || 'لا يوجد'}`, msg);
            return true;
        }
        if (command === 'link') {
            try {
                const code = await sock.groupInviteCode(from);
                await sendText(sock, from, `🔗 https://chat.whatsapp.com/${code}`, msg);
            } catch { await sendText(sock, from, '❌ تعذّر جلب الرابط (هل البوت مشرف؟)', msg); }
            return true;
        }
        if (command === 'revoke') {
            try {
                await sock.groupRevokeInvite(from);
                await sendText(sock, from, '✅ تم إلغاء رابط الدعوة!', msg);
            } catch { await sendText(sock, from, '❌ فشل', msg); }
            return true;
        }
        if (command === 'setname') {
            if (q && botAdmin) {
                await sock.groupUpdateSubject(from, q);
                await sendText(sock, from, '✅ تم تحديث اسم المجموعة!', msg);
            } else await sendText(sock, from, '❌ أدخل اسماً ويجب أن يكون البوت مشرفاً', msg);
            return true;
        }
        if (command === 'setdesc') {
            if (q && botAdmin) {
                await sock.groupUpdateDescription(from, q);
                await sendText(sock, from, '✅ تم تحديث الوصف!', msg);
            } else await sendText(sock, from, '❌ أدخل وصفاً ويجب أن يكون البوت مشرفاً', msg);
            return true;
        }
        if (command === 'listadmin') {
            let t = '👑 *المشرفون*\n';
            admins.forEach(a => t += `@${a.id.split('@')[0]}\n`);
            await sock.sendMessage(from, { text: t + CONFIG.BOT_FOOTER, mentions: admins.map(a => a.id) });
            return true;
        }
        if (command === 'mute' || command === 'lock') {
            if (botAdmin) {
                await sock.groupSettingUpdate(from, 'announcement');
                await sendText(sock, from, '🔒 تم قفل المجموعة (المشرفون فقط يمكنهم إرسال الرسائل)', msg);
            }
            return true;
        }
        if (command === 'unmute' || command === 'unlock') {
            if (botAdmin) {
                await sock.groupSettingUpdate(from, 'not_announcement');
                await sendText(sock, from, '🔓 تم فتح المجموعة', msg);
            }
            return true;
        }
        // Welcome / Goodbye
        if (command === 'welcome') {
            if (q === 'on') { setSessionSetting(sessionChatId, 'welcome', true); await sendText(sock, from, '✅ رسائل الترحيب *مفعّلة*', msg); }
            else if (q === 'off') { setSessionSetting(sessionChatId, 'welcome', false); await sendText(sock, from, '✅ رسائل الترحيب *معطّلة*', msg); }
            else await sendText(sock, from, `الترحيب: *${settings.welcome ? 'مفعّل' : 'معطّل'}*\nالاستخدام: .welcome on/off`, msg);
            return true;
        }
        if (command === 'goodbye') {
            if (q === 'on') { setSessionSetting(sessionChatId, 'goodbye', true); await sendText(sock, from, '✅ رسائل الوداع *مفعّلة*', msg); }
            else if (q === 'off') { setSessionSetting(sessionChatId, 'goodbye', false); await sendText(sock, from, '✅ رسائل الوداع *معطّلة*', msg); }
            else await sendText(sock, from, `الوداع: *${settings.goodbye ? 'مفعّل' : 'معطّل'}*\nالاستخدام: .goodbye on/off`, msg);
            return true;
        }
        if (command === 'setwelcome') {
            if (!q) { await sendText(sock, from, '❌ اكتب رسالة.\nمثال: .setwelcome أهلاً @user في المجموعة!', msg); return true; }
            setSessionSetting(sessionChatId, 'welcomeMsg', q);
            await sendText(sock, from, '✅ تم حفظ رسالة الترحيب المخصصة!', msg);
            return true;
        }
        if (command === 'setgoodbye') {
            if (!q) { await sendText(sock, from, '❌ اكتب رسالة.\nمثال: .setgoodbye وداعاً @user!', msg); return true; }
            setSessionSetting(sessionChatId, 'goodbyeMsg', q);
            await sendText(sock, from, '✅ تم حفظ رسالة الوداع المخصصة!', msg);
            return true;
        }
    }

    // ── NEW GENERAL ──
    if (command === 'date') {
        const d = new Date().toLocaleDateString('ar', { timeZone: 'Africa/Khartoum', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
        await sendText(sock, from, `📅 *التاريخ:* ${d}`, msg); return true;
    }
    if (command === 'owner') {
        await sendText(sock, from, `👑 *المالك*\nالرقم: ${CONFIG.OWNER_NUMBER}\nالبوت: ${CONFIG.BOT_NAME}`, msg); return true;
    }
    if (command === 'script' || command === 'support') {
        await sendText(sock, from, `📜 *${CONFIG.BOT_NAME}*\nبوت متعدد الأجهزة مميز\nالمالك: ${CONFIG.OWNER_NUMBER}\nالدعم: تواصل مع المالك`, msg); return true;
    }

    // ── DOWNLOAD EXTRAS ──
    if (command === 'tiktok') {
        if (!q) { await sendText(sock, from, '❌ أرسل رابط تيك توك\nمثال: .tiktok https://tiktok.com/...', msg); return true; }
        try {
            await react(sock, msg, '📥');
            const r = await axios.get(`https://api.vreden.my.id/api/tiktok?url=${encodeURIComponent(q)}`, AX);
            const d = r.data?.result || r.data?.data;
            const video = d?.video || d?.play || d?.url;
            if (video) await sock.sendMessage(from, { video: { url: video }, caption: `✅ تيك توك\n${CONFIG.POWERED_BY}` }, { quoted: msg });
            else throw new Error('current tiktok empty');
        } catch (e) {
            try { await sendAtlasItems(sock, from, msg, await atlasDl.tiktok(q), 'تيك توك'); }
            catch (e2) { await sendText(sock, from, '❌ فشل التحميل! استخدم رابط فيديو عام.', msg); }
        }
        return true;
    }
    if (command === 'pinterest' || command === 'pin') {
        if (!q) { await sendText(sock, from, '❌ أرسل رابط بنترست\nمثال: .بنترست https://www.pinterest.com/pin/123/', msg); return true; }
        try {
            await react(sock, msg, '📥');
            await sendAtlasItems(sock, from, msg, await atlasDl.pinterest(q), 'بنترست');
        } catch (e) { await sendText(sock, from, '❌ فشل التحميل! استخدم رابط منشور عام.', msg); }
        return true;
    }
    if (command === 'facebook' || command === 'fb') {
        if (!q) { await sendText(sock, from, '❌ أرسل رابط فيسبوك', msg); return true; }
        try {
            await react(sock, msg, '📥');
            const r = await axios.get(`https://api.vreden.my.id/api/fbdownload?url=${encodeURIComponent(q)}`, AX);
            const d = r.data?.result || r.data?.data;
            const video = d?.video || d?.url || (Array.isArray(d) ? d[0]?.url : null);
            if (video) await sock.sendMessage(from, { video: { url: video }, caption: `✅ فيسبوك\n${CONFIG.POWERED_BY}` }, { quoted: msg });
            else await sendText(sock, from, '❌ فشل التحميل', msg);
        } catch (e) { await sendText(sock, from, `❌ ${e.message}`, msg); }
        return true;
    }
    if (command === 'twitter' || command === 'x') {
        if (!q) { await sendText(sock, from, '❌ أرسل رابط تويتر/X', msg); return true; }
        try {
            await react(sock, msg, '📥');
            const r = await axios.get(`https://api.vreden.my.id/api/twitter?url=${encodeURIComponent(q)}`, AX);
            const d = r.data?.result || r.data?.data;
            const media = d?.video || d?.url || d?.media;
            if (media) await sock.sendMessage(from, { video: { url: media }, caption: `✅ تويتر/X\n${CONFIG.POWERED_BY}` }, { quoted: msg });
            else await sendText(sock, from, '❌ فشل التحميل', msg);
        } catch (e) { await sendText(sock, from, `❌ ${e.message}`, msg); }
        return true;
    }
    if (command === 'mediafire') {
        if (!q) { await sendText(sock, from, '❌ أرسل رابط ميديافاير', msg); return true; }
        try {
            const r = await axios.get(`https://api.vreden.my.id/api/mediafiredl?url=${encodeURIComponent(q)}`, AX);
            const d = r.data?.result || r.data?.data;
            await sendText(sock, from, `📁 *ميديافاير*\nالاسم: ${d?.filename || 'ملف'}\nالحجم: ${d?.filesize || 'غير معروف'}\nالرابط: ${d?.url || d?.download || 'غير متوفر'}`, msg);
        } catch (e) { await sendText(sock, from, `❌ ${e.message}`, msg); }
        return true;
    }

    // ── STUDENT EXTRAS ──
    if (command === 'calc') {
        if (!q) { await sendText(sock, from, '❌ مثال: .حاسبة 2+2*5', msg); return true; }
        try {
            const norm = q.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[×]/g, '*').replace(/[÷]/g, '/');
            const safe = norm.replace(/[^0-9+\-*/().%\s]/g, '');
            const result = Function(`"use strict"; return (${safe})`)();
            await sendText(sock, from, `🧮 *النتيجة:* ${result}`, msg);
        } catch { await sendText(sock, from, '❌ تعبير غير صالح', msg); }
        return true;
    }
    if (command === 'pick') {
        if (!q) { await sendText(sock, from, '❌ مثال: .اختر أحمد، محمد، علي', msg); return true; }
        const opts = q.split(/[،,|]/).map(s => s.trim()).filter(Boolean);
        if (opts.length < 2) { await sendText(sock, from, '❌ اكتب خيارين على الأقل، مفصولين بفاصلة — مثال: .اختر أحمد، محمد، علي', msg); return true; }
        const choice = opts[Math.floor(Math.random() * opts.length)];
        await sendText(sock, from, `🎲 *الاختيار:* ${choice}`, msg);
        return true;
    }
    if (command === 'translate' || command === 'tr') {
        if (!q) { await sendText(sock, from, '❌ مثال: .translate en|Hello world\nأو: .translate Hello world', msg); return true; }
        try {
            let lang = 'en', text = q;
            const m = q.match(/^([a-z]{2})\|(.+)/i);
            if (m) { lang = m[1]; text = m[2]; }
            const r = await axios.get(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=auto|${lang}`, AX);
            const out = r.data?.responseData?.translatedText;
            await sendText(sock, from, `🌐 *الترجمة (${lang})*\n\n${out || 'فشلت الترجمة'}`, msg);
        } catch (e) { await sendText(sock, from, `❌ ${e.message}`, msg); }
        return true;
    }
    if (command === 'dictionary' || command === 'dict') {
        if (!q) { await sendText(sock, from, '❌ مثال: .dictionary hello', msg); return true; }
        try {
            const r = await axios.get(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(q)}`, AX);
            const d = r.data?.[0];
            const meaning = d?.meanings?.[0]?.definitions?.[0]?.definition || 'لا يوجد تعريف';
            await sendText(sock, from, `📖 *${d?.word || q}*\n\n${meaning}`, msg);
        } catch { await sendText(sock, from, '❌ لم يتم العثور على الكلمة', msg); }
        return true;
    }
    if (command === 'wiki') {
        if (!q) { await sendText(sock, from, '❌ مثال: .wiki Albert Einstein', msg); return true; }
        try {
            const r = await axios.get(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q)}`, AX);
            await sendText(sock, from, `📚 *${r.data?.title}*\n\n${(r.data?.extract || 'لا توجد معلومات').slice(0, 1500)}`, msg);
        } catch { await sendText(sock, from, '❌ غير موجود', msg); }
        return true;
    }

    // ── DEV EXTRAS ──
    if (command === 'hash') {
        if (!q) { await sendText(sock, from, '❌ مثال: .hash hello', msg); return true; }
        const crypto = require('crypto');
        const md5 = crypto.createHash('md5').update(q).digest('hex');
        const sha = crypto.createHash('sha256').update(q).digest('hex');
        await sendText(sock, from, `🔐 *البصمة*\nMD5: \`${md5}\`\nSHA256: \`${sha}\``, msg); return true;
    }
    if (command === 'uuid') {
        const crypto = require('crypto');
        await sendText(sock, from, `🆔 \`${crypto.randomUUID()}\``, msg); return true;
    }
    if (command === 'password' || command === 'pass') {
        const len = Math.max(4, Math.min(parseInt(q) || 12, 32));
        const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%';
        const crypto = require('crypto');   // عشوائية حقيقية، لا Math.random لكلمة مرور
        let pass = '';
        for (let i = 0; i < len; i++) pass += chars[crypto.randomInt(chars.length)];
        await sendText(sock, from, `🔑 *كلمة المرور:* \`${pass}\``, msg); return true;
    }
    if (command === 'qr') {
        if (!q) { await sendText(sock, from, '❌ مثال: .qr https://google.com', msg); return true; }
        await sock.sendMessage(from, { image: { url: `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(q)}` }, caption: `📱 رمز QR\n${CONFIG.POWERED_BY}` }, { quoted: msg });
        return true;
    }
    if (command === 'shortlink' || command === 'short') {
        if (!q) { await sendText(sock, from, '❌ مثال: .short https://example.com', msg); return true; }
        try {
            const r = await axios.get(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(q)}`, AX);
            await sendText(sock, from, `🔗 *الرابط المختصر:*\n${r.data}`, msg);
        } catch { await sendText(sock, from, '❌ فشل', msg); }
        return true;
    }
    if (command === 'github' || command === 'gh') {
        if (!q) { await sendText(sock, from, '❌ مثال: .github torvalds', msg); return true; }
        try {
            const r = await axios.get(`https://api.github.com/users/${encodeURIComponent(q)}`, AX);
            const d = r.data;
            await sendText(sock, from, `🐙 *غيت هب*\nالاسم: ${d.name || d.login}\nالنبذة: ${d.bio || 'لا يوجد'}\nالمستودعات: ${d.public_repos}\nالمتابِعون: ${d.followers}\nالرابط: ${d.html_url}`, msg);
        } catch { await sendText(sock, from, '❌ لم يتم العثور على المستخدم', msg); }
        return true;
    }

    // ── ISLAMIC EXTRAS ──
    if (command === 'prayertime' || command === 'prayer') {
        // .مواقيت <مدينة> — أي مدينة في العالم؛ الدولة اختيارية (.مواقيت مكة السعودية)
        // وإن لم تُكتب الدولة تُخمَّن من المدينة المشهورة، وإلا السودان
        const parts = (q || '').trim().split(/\s+/).filter(Boolean);
        let city = 'الخرطوم', country = 'السودان';
        if (parts.length) {
            const last = parts[parts.length - 1];
            if (parts.length > 1 && ramadan.COUNTRY_EN[last]) {
                country = last;
                city = parts.slice(0, -1).join(' ');
            } else {
                city = parts.join(' ');
                country = ramadan.CITY_COUNTRY[city] || 'السودان';
            }
        }
        try {
            const t = await ramadan.fetchTimings(city, country);
            if (!t) throw new Error('fail');
            const h = t.hijri;
            const hijri = h ? `\n\n🌙 ${h.day} ${h.month?.ar || ''} ${h.year} هـ` : '';
            const tm = t.timings;
            await sendText(sock, from, decoBox(`🕌 مواقيت الصلاة — ${city}، ${t.countryAr || country}`, `${hijri ? hijri.trim() + '\n\n' : ''}الفجر: ${tm.Fajr}\nالشروق: ${tm.Sunrise}\nالظهر: ${tm.Dhuhr}\nالعصر: ${tm.Asr}\nالمغرب: ${tm.Maghrib}\nالعشاء: ${tm.Isha}`), msg);
        } catch { await sendText(sock, from, '❌ تعذّر جلب مواقيت الصلاة', msg); }
        return true;
    }
    if (command === 'hijri') {
        try {
            const r = await axios.get('https://api.aladhan.com/v1/gToH', AX);
            const d = r.data?.data?.hijri;
            await sendText(sock, from, decoBox('🌙 التاريخ الهجري', `${d?.day} ${d?.month?.ar || d?.month?.en} ${d?.year} هـ\n${d?.weekday?.ar || d?.weekday?.en || ''}`), msg);
        } catch { await sendText(sock, from, '❌ فشل', msg); }
        return true;
    }

    // ── رمضان: عدّاد تنازلي + تفعيل وضع رمضان + مدينة التنبيهات ──
    // .رمضان — الحالة والعدّاد ومواقيت اليوم
    // .رمضان تفعيل / .رمضان ايقاف — (للمالك فقط) حكمة كل ساعة + تنبيه قبل الأذان بـ 10 دقائق + تنبيه السحور قبل الفجر بساعة + إيقاف تحميل الموسيقى أثناء رمضان
    // .رمضان مدينة <اسم> — مدينة التنبيهات (الافتراضية: بورتسودان)
    // .رمضان مدن — قائمة المدن السودانية
    if (command === 'ramadan') {
        const sub = (q || '').trim();
        const low = sub.toLowerCase();
        if (['تفعيل', 'تشغيل', 'on'].includes(low)) {
            if (!isOwner) { await sendText(sock, from, '❌ وضع رمضان للمالك فقط.', msg); return true; }
            setSessionSetting(sessionChatId, 'ramadanMode', true);
            await sendText(sock, from, '🌙✅ *تم تفعيل وضع رمضان لهذا الرقم.*\n\n• حكمة + استغفار كل ساعة في المجموعات المفعلة\n• تنبيه قبل كل أذان بـ 10 دقائق\n• تنبيه السحور قبل الفجر بساعة\n• تحميل الموسيقى والفيديو متوقف أثناء رمضان\n\n📍 مدينة التنبيهات: ' + (settings.ramadanCity || 'بورتسودان') + ' — غيّرها بـ: .رمضان مدينة <اسم>\nللإيقاف: .رمضان ايقاف', msg);
            return true;
        }
        if (['ايقاف', 'إيقاف', 'تعطيل', 'off'].includes(low)) {
            if (!isOwner) { await sendText(sock, from, '❌ وضع رمضان للمالك فقط.', msg); return true; }
            setSessionSetting(sessionChatId, 'ramadanMode', false);
            await sendText(sock, from, '🌙🔒 تم إيقاف وضع رمضان.', msg);
            return true;
        }
        if (low === 'مدن' || low === 'المدن') {
            await sendText(sock, from, '🏙️ *مدن السودان:*\n' + ramadan.CITIES.join('، ') + '\n\n🌍 *مدن العالم:*\n' + ramadan.WORLD_CITIES.join('، ') + '\n\nأو اكتب أي مدينة في العالم — مثال: .رمضان مدينة باريس\nلتغيير المدينة: .رمضان مدينة <اسم>\nلتغيير الدولة: .رمضان دولة <اسم>', msg);
            return true;
        }
        if (low.startsWith('مدينة ')) {
            const city = sub.slice('مدينة '.length).trim();
            if (!city) { await sendText(sock, from, '❌ مثال: .رمضان مدينة كسلا', msg); return true; }
            setSessionSetting(sessionChatId, 'ramadanCity', city);
            const cc = ramadan.CITY_COUNTRY[city];
            if (cc) setSessionSetting(sessionChatId, 'ramadanCountry', cc);
            const country = cc || settings.ramadanCountry || 'السودان';
            await sendText(sock, from, '📍 تم ضبط مدينة تنبيهات رمضان: *' + city + '، ' + country + '*', msg);
            return true;
        }
        if (low.startsWith('دولة ')) {
            const country = sub.slice('دولة '.length).trim();
            if (!country) { await sendText(sock, from, '❌ مثال: .رمضان دولة مصر', msg); return true; }
            setSessionSetting(sessionChatId, 'ramadanCountry', country);
            await sendText(sock, from, '🌍 تم ضبط دولة تنبيهات رمضان: *' + country + '*\nالمدينة الحالية: ' + (settings.ramadanCity || 'بورتسودان'), msg);
            return true;
        }
        // إيقاف/تفعيل التنبيهات بس (الحكمة والاستغفار والأذان والسحور) — بدون إيقاف وضع رمضان كامل
        if (low.startsWith('تنبيهات ')) {
            const w = low.slice('تنبيهات '.length).trim();
            if (w === 'ايقاف' || w === 'إيقاف' || w === 'off') {
                if (!isOwner) { await sendText(sock, from, '❌ وضع رمضان للمالك فقط.', msg); return true; }
                setSessionSetting(sessionChatId, 'ramadanReminders', false);
                await sendText(sock, from, '🔕 تم إيقاف تنبيهات رمضان (الحكمة والاستغفار والأذان والسحور).\nوضع رمضان وحظر الموسيقى لسه شغالين — لإيقاف كل شيء: .رمضان ايقاف', msg);
                return true;
            }
            if (w === 'تفعيل' || w === 'تشغيل' || w === 'on') {
                if (!isOwner) { await sendText(sock, from, '❌ وضع رمضان للمالك فقط.', msg); return true; }
                setSessionSetting(sessionChatId, 'ramadanReminders', true);
                await sendText(sock, from, '🔔 تم تفعيل تنبيهات رمضان.', msg);
                return true;
            }
            await sendText(sock, from, '❌ مثال: .رمضان تنبيهات ايقاف أو .رمضان تنبيهات تفعيل', msg);
            return true;
        }
        // الحالة والعدّاد
        const st = ramadan.getRamadanStatus();
        const city = settings.ramadanCity || 'بورتسودان';
        const country = settings.ramadanCountry || 'السودان';
        const mode = settings.ramadanMode ? 'مفعّل ✅' : 'متوقف 🔒';
        const reminders = settings.ramadanReminders === false ? 'متوقفة 🔕' : 'مفعّلة 🔔';
        let head;
        if (st.phase === 'before') head = `🌙 *رمضان ${ramadan.RAMADAN_YEAR_HIJRI}هـ*\nباقي *${st.daysUntil} يوم* على رمضان\nيبدأ 1 رمضان — الاثنين 8 فبراير 2027 (حسب تقويم أم القرى، والبداية الفعلية برؤية الهلال)`;
        else if (st.phase === 'during') head = `🌙 *رمضان ${ramadan.RAMADAN_YEAR_HIJRI}هـ — اليوم ${st.dayOf}*\nباقي *${st.daysLeft} يوم* على نهايته\nينتهي 29 رمضان — الاثنين 8 مارس 2027، وعيد الفطر ≈ الثلاثاء 9 مارس`;
        else head = `🌙 انتهى رمضان ${ramadan.RAMADAN_YEAR_HIJRI}هـ — تقبّل الله منا ومنكم\nرمضان القادم 1449هـ ≈ يناير 2028`;
        // ليالي العشر الأواخر وليلة القدر
        if (st.phase === 'during' && st.dayOf >= 20) {
            const odds = [21, 23, 25, 27, 29].filter(n => n >= st.dayOf);
            head += `\n\n🌙 *العشر الأواخر* — التمسوا ليلة القدر في الليالي الوترية: ${odds.join('، ')}` +
                (st.dayOf % 2 === 1 ? `\n✨ الليلة ليلة ${st.dayOf} وترية — قد تكون ليلة القدر، فأكثروا من: اللهم إنك عفو تحب العفو فاعف عنا` : '');
        }
        const t = await ramadan.fetchTimings(city, country);
        const times = t ? `\n\n🕌 *مواقيت اليوم — ${city}، ${t.countryAr || country}*\nالفجر (الإمساك): ${t.timings.Fajr}\nالمغرب (الإفطار): ${t.timings.Maghrib}` : '';
        const headLines = head.split('\n');
        const headTitle = headLines[0].replace(/\*/g, '').trim();
        const headRest = headLines.slice(1).join('\n');
        await sendText(sock, from, decoBox(headTitle, `${headRest}${times}\n\n📍 مدينة التنبيهات: ${city}، ${country}\nوضع رمضان: ${mode}\nالتنبيهات: ${reminders}\n\nللتفعيل: .رمضان تفعيل\nلإيقاف التنبيهات بس: .رمضان تنبيهات ايقاف\nلتغيير المدينة: .رمضان مدينة <اسم>\nلتغيير الدولة: .رمضان دولة <اسم>`), msg);
        return true;
    }

    // ── MEDIA CONVERT ──
    if (command === 'toimg' || command === 'toimage') {
        await sendText(sock, from, '🖼️ ردّ على ملصق بالأمر .toimg لتحويله إلى صورة.', msg); return true;
    }
    if (command === 'tovideo') {
        await sendText(sock, from, '🎬 ردّ على ملصق/صورة متحركة بالأمر .tovideo', msg); return true;
    }
    if (command === 'tomp3') {
        await sendText(sock, from, '🎵 ردّ على فيديو بالأمر .tomp3 لاستخراج الصوت.', msg); return true;
    }
    // جلب وسائط الستيكر: الفيديو/الصورة/الصوت المرسلة مع الأمر، أو المردود عليها
    async function getStickerMedia(sock, from, msg) {
        const ownType = msg.message?.videoMessage ? 'videoMessage'
            : msg.message?.imageMessage ? 'imageMessage'
            : msg.message?.audioMessage ? 'audioMessage' : null;
        const context = msg.message?.extendedTextMessage?.contextInfo
            || msg.message?.imageMessage?.contextInfo
            || msg.message?.videoMessage?.contextInfo
            || msg.message?.audioMessage?.contextInfo;
        const quoted = context?.quotedMessage;
        const quotedMedia = quoted?.viewOnceMessage?.message || quoted?.viewOnceMessageV2?.message || quoted;
        const qType = quotedMedia ? Object.keys(quotedMedia)[0] : null;
        const dlOpts = { logger: require('pino')({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage };
        const kindOf = t => t === 'videoMessage' ? 'video' : t === 'imageMessage' ? 'image' : t === 'audioMessage' ? 'audio' : null;
        if (ownType) {
            const buffer = await require('@whiskeysockets/baileys').downloadMediaMessage(msg, 'buffer', {}, dlOpts).catch(() => null);
            return { buffer, kind: kindOf(ownType) };
        }
        if (qType === 'videoMessage' || qType === 'imageMessage' || qType === 'audioMessage') {
            const buffer = await require('@whiskeysockets/baileys').downloadMediaMessage(
                { message: quotedMedia, key: { remoteJid: from, id: context.stanzaId || msg.key.id } },
                'buffer', {}, dlOpts).catch(() => null);
            return { buffer, kind: kindOf(qType) };
        }
        return { buffer: null, kind: null };
    }
    // 7.12 = من الثانية 7 إلى الثانية 12 (نطاق، ما عدد عشري). الحد 10 ثواني.
    function stickerClipError(clip, cmd) {
        if (!clip?.error) return null;
        if (clip.error === 'too_long') return `❌ المقطع أطول من 10 ثواني — اختار 10 ثواني أو أقل.\nمثال: ${cmd} 7.12 (من الثانية 7 إلى 12)`;
        if (clip.error === 'range') return `❌ النهاية لازم تكون بعد البداية.\nمثال: ${cmd} 7.12 (من الثانية 7 إلى 12)`;
        return `❌ ما فهمت الوقت.\nمثال: ${cmd} 7.12 (من الثانية 7 إلى 12)`;
    }
    if (command === 'soundsticker') {
        // ستيكر صوتي: صوت الفيديو الأصلي، أو صوتك أنت (رسالة صوتية) مع صورة/فيديو.
        // الخطوة 1: ردّ على رسالة صوتية بنفس الأمر عشان تحفظ صوتك،
        // الخطوة 2: ردّ على صورة أو فيديو بنفس الأمر عشان يتركب الستيكر بصوتك.
        // النطاق: .ستيكر_صوت 7.12 = يقص الفيديو وصوته من الثانية 7 إلى 12.
        // .ستيكر_صوت 1.10 = من 1 إلى 10. رقم واحد (22 أو 1:22) = بداية + 6 ثواني.
        const clip = parseClipRange(q);
        const clipErr = stickerClipError(clip, '.ستيكر_صوت');
        if (clipErr) { await sendText(sock, from, clipErr, msg); return true; }
        try {
            const media = await getStickerMedia(sock, from, msg);
            if (!media.buffer || !media.kind) {
                await sendText(sock, from, '🔊 ردّ على فيديو بالأمر .ستيكر_صوت لصنع ستيكر صوتي بصوت الفيديو.\nأو: ردّ على رسالة صوتية بنفس الأمر عشان تحفظ صوتك، وبعدها ردّ على صورة/فيديو بنفس الأمر.\n💡 لقص مقطع: .ستيكر_صوت 7.12 (من الثانية 7 إلى 12، الحد 10 ثواني)', msg);
                return true;
            }
            if (media.kind === 'audio') {
                await react(sock, msg, '🎙️');
                const opus = await audioBufferToOpus(media.buffer, { clip });
                if (!opus) {
                    await sendText(sock, from, '❌ ما قدرت أحوّل الصوت ده، جرّب رسالة صوتية تانية.', msg);
                    return true;
                }
                const old = pendingStickerVoice.get(from);
                if (old?.timer) clearTimeout(old.timer);
                const timer = setTimeout(() => pendingStickerVoice.delete(from), 5 * 60 * 1000);
                pendingStickerVoice.set(from, { ogg: opus.oggBuffer, seconds: opus.seconds, durationSec: opus.durationSec, timer, savedAt: Date.now() });
                await sendText(sock, from, clip.isRange ? `🎙️ تمام، حفظت صوتك من الثانية ${clip.start} إلى ${clip.end}! هسه ردّ على صورة أو فيديو بنفس الأمر .ستيكر_صوت` : clip.start > 0 ? `🎙️ تمام، حفظت صوتك من الثانية ${clip.start}! هسه ردّ على صورة أو فيديو بنفس الأمر .ستيكر_صوت` : '🎙️ تمام، حفظت صوتك! هسه ردّ على صورة أو فيديو بنفس الأمر .ستيكر_صوت', msg);
                return true;
            }
            if (media.buffer.length > 32 * 1024 * 1024) {
                await sendText(sock, from, '❌ الفيديو كبير جداً (الحد 32 ميجا)، جرّب مقطع أقصر.', msg);
                return true;
            }
            await react(sock, msg, '🔊');
            const pending = pendingStickerVoice.get(from);
            let built;
            if (pending) {
                if (pending.timer) clearTimeout(pending.timer);
                pendingStickerVoice.delete(from);
                built = await buildSoundSticker(media.buffer, { externalAudio: { ogg: pending.ogg, seconds: pending.seconds, durationSec: pending.durationSec }, isVideo: media.kind === 'video', clip });
            } else {
                if (media.kind !== 'video') {
                    await sendText(sock, from, '🔊 الصورة محتاجة صوت: أول ردّ على رسالة صوتية بالأمر .ستيكر_صوت عشان تحفظ صوتك، وبعدها ردّ على الصورة بنفس الأمر.', msg);
                    return true;
                }
                built = await buildSoundSticker(media.buffer, { isVideo: true, clip });
            }
            if (!built) {
                await sendText(sock, from, '❌ الفيديو ده ما فيه صوت — جرّب فيديو فيه صوت، أو احفظ صوتك أول (ردّ على رسالة صوتية بالأمر .ستيكر_صوت).', msg);
                return true;
            }
            await sendSoundSticker(sock, from, built, msg);
            await sendText(sock, from, '🔊 تم إرسال الستيكر الصوتي! (اضغط على أيقونة الصوت في الستيكر عشان تسمعه)', msg);
        } catch (e) {
            const m = String(e && e.message || '').match(/^START_BEYOND_DURATION:([\d.]+)/);
            if (m) {
                await sendText(sock, from, `❌ الملف مدته ${m[1]} ثانية بس — البداية اللي اخترتها بعد نهايته. اختار بداية أقل.`, msg);
                return true;
            }
            console.log('Sound sticker error:', e.message);
            await sendText(sock, from, '❌ فشل صنع الستيكر الصوتي، جرّب فيديو أقصر.', msg);
        }
        return true;
    }
    if (command === 'sticker' || command === 's' || command === 'vsticker') {
        // ستيكر من صورة (ثابت) أو من فيديو (متحرك، زي ميزة واتساب) — بدون صوت.
        try {
            const media = await getStickerMedia(sock, from, msg);
            if (!media.buffer || media.kind === 'audio') {
                await sendText(sock, from, command === 'vsticker'
                    ? '🎬 ردّ على فيديو بالأمر .ستيكر_فيديو لصنع ستيكر فيديو متحرك.\n💡 لقص مقطع: .ستيكر_فيديو 7.12 (من الثانية 7 إلى 12، الحد 10 ثواني)'
                    : '🎨 ردّ على صورة/فيديو بالأمر .sticker لصنع ملصق.', msg);
                return true;
            }
            if (media.buffer.length > 32 * 1024 * 1024) {
                await sendText(sock, from, '❌ الفيديو كبير جداً (الحد 32 ميجا)، جرّب مقطع أقصر.', msg);
                return true;
            }
            const clip = parseClipRange(q);
            if (media.kind === 'video') {
                const clipErr = stickerClipError(clip, command === 'vsticker' ? '.ستيكر_فيديو' : '.sticker');
                if (clipErr) { await sendText(sock, from, clipErr, msg); return true; }
            }
            await react(sock, msg, '🎨');
            const webp = await toSticker(media.buffer, media.kind === 'video', { clip });
            await sock.sendMessage(from, { sticker: webp }, { quoted: msg });
        } catch (e) {
            const m = String(e && e.message || '').match(/^START_BEYOND_DURATION:([\d.]+)/);
            if (m) {
                await sendText(sock, from, `❌ الفيديو مدته ${m[1]} ثانية بس — البداية اللي اخترتها بعد نهايته. اختار بداية أقل.`, msg);
                return true;
            }
            console.log('Sticker error:', e.message);
            await sendText(sock, from, '❌ فشل صنع الستيكر، جرّب فيديو أقصر أو صورة تانية.', msg);
        }
        return true;
    }
    // ── تفاعل بالستيكر (.س / .س1 / .مسح) — للمالك فقط ──
    // .س <عدد>: يرفق الملصق المحفوظ برسالة تردّ عليها (افتراضي 3، الحد 10).
    // .س1: ردّ على ملصق لتغيير الملصق المحفوظ (تُمسح حقوقه القديمة).
    // .مسح <عدد>: يحذف الملصقات المرفقة (كلها أو آخر عدد، أو ملصقات رسالة تردّ عليها).
    // ملحوظة: التفاعل التلقائي على كل رسائل المالك (handler.before في الإضافة الأصلية) غير مضاف،
    // لأن البوت لا يفرّق بين رسائله هو ورسائل المالك من الهاتف، فكان سيلصق ملصقاً على كل ردّ من ردوده.
    if (command === 'stickerreact' || command === 'stickerreactset' || command === 'stickerreactdel') {
        const context = msg.message?.extendedTextMessage?.contextInfo
            || msg.message?.imageMessage?.contextInfo
            || msg.message?.videoMessage?.contextInfo
            || msg.message?.audioMessage?.contextInfo;
        const stanzaId = context?.stanzaId || null;
        const jidNorm = require('@whiskeysockets/baileys').jidNormalizedUser;

        if (command === 'stickerreact') {
            if (!stanzaId) { await sendText(sock, from, '❌ ردّ على رسالة أولاً.\nمثال: .س 5', msg); return true; }
            // مفتاح الرسالة المستهدفة: من الكاش إن وُجد (يعطي fromMe الصحيح)، وإلا من contextInfo.
            const cached = getCachedMessage(sessionChatId, from, stanzaId);
            let targetKey;
            if (cached && cached.key) {
                targetKey = { remoteJid: from, fromMe: !!cached.key.fromMe, id: cached.key.id };
                if (cached.key.participant) targetKey.participant = cached.key.participant;
            } else {
                targetKey = { remoteJid: from, fromMe: false, id: stanzaId };
                if (context?.participant) {
                    targetKey.participant = context.participant;
                    const botJid = sock.user?.id ? jidNorm(sock.user.id) : '';
                    if (botJid && jidNorm(context.participant) === botJid) targetKey.fromMe = true;
                }
            }
            let count = parseInt(q);
            if (isNaN(count) || count < 1) count = 3;
            if (count > 10) count = 10;
            const data = loadStickerReact(sessionChatId);
            for (let i = 0; i < count; i++) {
                try {
                    const sent = await sock.relayMessage(from, {
                        messageContextInfo: {
                            messageAssociation: { associationType: 11, parentMessageKey: targetKey }
                        },
                        stickerMessage: data.sticker
                    }, {});
                    const sentId = typeof sent === 'string' ? sent : sent?.id || sent?.key?.id;
                    if (sentId) data.history.push({ id: sentId, chat: from, parentId: stanzaId, time: Date.now() });
                } catch (e) { console.log('Sticker react error:', e.message); }
            }
            saveStickerReact(sessionChatId, data);
            return true;
        }

        if (command === 'stickerreactset') {
            const quoted = context?.quotedMessage;
            const quotedMedia = quoted?.viewOnceMessage?.message || quoted?.viewOnceMessageV2?.message || quoted;
            const qType = quotedMedia ? Object.keys(quotedMedia)[0] : null;
            if (qType !== 'stickerMessage') { await sendText(sock, from, '❌ ردّ على ملصق أولاً.\nمثال: .س1', msg); return true; }
            try {
                const dlOpts = { logger: require('pino')({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage };
                const buffer = await require('@whiskeysockets/baileys').downloadMediaMessage(
                    { message: quotedMedia, key: { remoteJid: from, id: stanzaId || msg.key.id } },
                    'buffer', {}, dlOpts).catch(() => null);
                if (!buffer) throw new Error('download failed');
                // امسح حقوق الملصق القديم: أعد كتابة الـ EXIF باسم وناشر فارغين.
                let clean = buffer;
                try { clean = injectWhatsAppExif(buffer, buildWhatsAppStickerMeta({ packName: '', publisher: '', emojis: [] })); } catch {}
                const media = await require('@whiskeysockets/baileys').prepareWAMessageMedia(
                    { sticker: clean }, { upload: sock.waUploadToServer });
                if (media && media.stickerMessage) {
                    const data = loadStickerReact(sessionChatId);
                    data.sticker = media.stickerMessage;
                    saveStickerReact(sessionChatId, data);
                    await sendText(sock, from, '✅ تم تحديث الملصق بنجاح.', msg);
                } else {
                    throw new Error('no stickerMessage');
                }
            } catch (e) {
                console.log('Sticker react set error:', e.message);
                await sendText(sock, from, '❌ فشل تحديث الملصق، جرّب ملصق تاني.', msg);
            }
            return true;
        }

        // stickerreactdel (.مسح)
        const data = loadStickerReact(sessionChatId);
        let history = data.history.filter(x => x.chat === from);
        if (stanzaId) {
            history = history.filter(x => x.parentId === stanzaId || x.id === stanzaId);
            if (!history.length) { await sendText(sock, from, '❌ لا توجد ملصقات على هذه الرسالة لحذفها.', msg); return true; }
        } else if (!history.length) {
            await sendText(sock, from, '❌ لا توجد ملصقات محفوظة لحذفها في هذه المحادثة.', msg); return true;
        }
        let count = parseInt(q);
        const toDelete = (isNaN(count) || count < 1) ? history : history.slice(-count);
        let deleted = 0;
        for (const item of toDelete) {
            try {
                await sock.sendMessage(from, {
                    delete: { id: item.id, remoteJid: from, fromMe: true, participant: sock.user?.id }
                });
                deleted++;
            } catch {}
        }
        data.history = data.history.filter(x => x.chat !== from || !toDelete.find(d => d.id === x.id));
        saveStickerReact(sessionChatId, data);
        if (deleted === 0) { await sendText(sock, from, '❌ تعذّر حذف الملصقات، قد يكون الوقت قد انتهى.', msg); return true; }
        await sendText(sock, from, `✅ تم حذف ${deleted} ملصق${stanzaId ? ' من هذه الرسالة' : ''}.`, msg);
        return true;
    }
    if (command === 'steal') {
        await sendText(sock, from, '🥷 ردّ على ملصق بالأمر .steal لأخذه.', msg); return true;
    }

    // ── GROUP EXTRAS ──
    if (command === 'poll') {
        if (!q || !q.includes('|')) { await sendText(sock, from, '❌ مثال: .تصويت أفضل لون؟|أحمر|أزرق|أخضر', msg); return true; }
        const parts = q.split('|').map(s => s.trim());
        const name = parts[0];
        const values = parts.slice(1).filter(s => s).slice(0, 12);
        if (!name) { await sendText(sock, from, '❌ اكتب سؤال التصويت أولاً', msg); return true; }
        if (values.length < 2) { await sendText(sock, from, '❌ تحتاج خيارين على الأقل', msg); return true; }
        await sock.sendMessage(from, { poll: { name, values, selectableCount: 1 } });
        return true;
    }
    // ── متابعة قناة واتساب (.متابعة <رابط القناة>) — للمالك والمشرفين بس ──
    if (command === 'followchannel') {
        if (!(isOwner || isAdmin)) { await sendText(sock, from, '🔒 أمر .متابعة للمالك والمشرفين بس', msg); return true; }
        const input = (q || '').trim();
        if (!input) { await sendText(sock, from, '❌ مثال: .متابعة https://whatsapp.com/channel/0029VaXXXX\nأو: .متابعة 0029VaXXXX', msg); return true; }
        try {
            if (typeof sock.newsletterMetadata !== 'function' || typeof sock.newsletterFollow !== 'function') throw new Error('no-newsletter-api');
            let code = input;
            const m = input.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
            if (m) code = m[1];
            code = code.replace(/[^A-Za-z0-9_-]/g, '');
            if (!code) throw new Error('bad-link');
            const meta = await sock.newsletterMetadata('invite', code);
            if (!meta || !meta.id) throw new Error('not-found');
            await sock.newsletterFollow(meta.id);
            await sendText(sock, from, `✅ تابعت القناة: ${meta.name || meta.id}`, msg);
        } catch (e) {
            await sendText(sock, from, '❌ ما قدرت أتابع القناة — تأكد من الرابط (مثال: https://whatsapp.com/channel/0029VaXXXX)', msg);
        }
        return true;
    }
    if (command === 'announce' && isGroup && isAdmin) {
        if (!q) { await sendText(sock, from, '❌ اكتب نص الإعلان', msg); return true; }
        await sock.sendMessage(from, { text: `📢 *إعلان*\n\n${q}\n\n${CONFIG.POWERED_BY}`, mentions: allJids });
        return true;
    }

    // ── تصفح (للمالك والمشرفين بس): بحث في النت أو جلب صفحة ──
    if (command === 'browse') {
        if (!(isOwner || isAdmin)) { await sendText(sock, from, '🔒 الأمر ده للمالك والمشرفين بس', msg); return true; }
        if (!q) { await sendText(sock, from, '❌ مثال: .تصفح لوفي\nأو: .تصفح https://example.com', msg); return true; }
        await react(sock, msg, '🔍');
        try {
            if (/^https?:\/\//i.test(q)) {
                const url = q.split(/\s+/)[0];
                if (/localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\./i.test(url)) throw new Error('blocked');
                const r = await axios.get(url, { ...AX, timeout: 15000, maxRedirects: 3 });
                const htmlText = String(r.data || '');
                const title = ((htmlText.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || url).trim().slice(0, 200);
                const text = htmlText.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
                    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
                    .replace(/\s+/g, ' ').trim().slice(0, 1500);
                await sendText(sock, from, `🌐 *${title}*\n${url}\n\n${text || 'ما قدرت أقرا نص الصفحة'}`, msg);
            } else {
                const r = await axios.get(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`, { ...AX, timeout: 15000 });
                const htmlText = String(r.data || '');
                const links = [...htmlText.matchAll(/href="([^"]+)" class='result-link'>([^<]+)<\/a>/g)];
                const snips = [...htmlText.matchAll(/class='result-snippet'>([\s\S]*?)<\/td>/g)];
                const out = [];
                for (let i = 0; i < links.length && out.length < 5; i++) {
                    const rawHref = links[i][1];
                    const title = links[i][2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').trim();
                    if (/more info/i.test(title) || /duckduckgo-help/i.test(rawHref) || /ad_domain/i.test(rawHref)) continue;
                    let href = rawHref;
                    const m = rawHref.match(/uddg=([^&]+)/);
                    if (m) { try { href = decodeURIComponent(m[1]); } catch {} }
                    if (href.startsWith('//')) href = 'https:' + href;
                    const snip = (snips[i]?.[1] || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 200);
                    out.push(`${out.length + 1}. *${title}*\n${href}${snip ? `\n${snip}` : ''}`);
                }
                if (!out.length) throw new Error('no results');
                await sendText(sock, from, `🔍 *نتائج البحث عن: ${q}*\n\n${out.join('\n\n')}`, msg);
            }
        } catch (e) {
            await sendText(sock, from, '❌ ما قدرت أجيب نتائج هسه (مشكلة في الاتصال)، جرب تاني بعد شوية', msg);
        }
        return true;
    }

    // ── جوجل (للمالك والمشرفين بس) ──
    if (command === 'google') { await handleGoogleSearch(sock, from, msg, q, isOwner, isAdmin); return true; }
    if (command === 'lyrics') { await handleSongLyrics(sock, from, msg, q); return true; }

    // ── FUN ──
    if (command === 'meme') {
        try {
            const r = await axios.get('https://meme-api.com/gimme', AX);
            let titleAr = await translateToAr(r.data.title || '');
            // لو الترجمة ما طلعت عربي، استخدم عنوان عربي جاهز — الميم لازم يكون عربي
            if (!/[\u0600-\u06FF]/.test(titleAr)) {
                const MEME_AR = ['ميم يضحك', 'ضحك من القلب', 'ميم اليوم', 'دي حلوة', 'اضحك شوية', 'ميم نار'];
                titleAr = MEME_AR[Math.floor(Math.random() * MEME_AR.length)];
            }
            await sock.sendMessage(from, { image: { url: r.data.url }, caption: `😂 ${titleAr}\n${CONFIG.POWERED_BY}` }, { quoted: msg });
        } catch { await sendText(sock, from, '❌ فشل جلب الميم', msg); }
        return true;
    }
    if (command === 'tts') {
        if (!q) { await sendText(sock, from, '❌ مثال: .صوت مرحبا كيف حالك', msg); return true; }
        await sendTts(sock, from, msg, q);
        return true;
    }
    if (command === 'guess' || command === 'animeguess' || command === 'quiz' || command === 'riddle' || command === 'number' || command === 'quizround' || command === 'islamicquiz') {
        const stopWords = ['stop', 'off', 'ايقاف', 'إيقاف', 'وقف'];
        if (stopWords.includes(q.toLowerCase()) || stopWords.includes(q)) {
            if (!activeGames.has(from)) { await sendText(sock, from, 'ℹ️ ما في لعبة شغالة هسه', msg); return true; }
            if (!(isOwner || isAdmin)) { await sendText(sock, from, '🔒 إيقاف اللعبة للمالك أو مشرفي المجموعة بس', msg); return true; }
            endGame(from);
            await sendText(sock, from, '🛑 تم إيقاف اللعبة', msg);
            return true;
        }
        const maxHadGame = activeGames.has(from);
        if (command === 'guess') await startGuessGame(sock, from, msg, q === '2' ? 'eyes' : (q === '3' || q === 'صعب') ? 'hard' : 'full');
        else if (command === 'animeguess') await startAnimeGuessGame(sock, from, msg);
        else if (command === 'quiz') await startQuizGame(sock, from, msg);
        else if (command === 'riddle') await startRiddleGame(sock, from, msg);
        else if (command === 'quizround') await startQuizRoundGame(sock, from, msg);
        else if (command === 'islamicquiz') await startIslamicQuizGame(sock, from, msg);
        else await startNumberGame(sock, from, msg);
        if (!maxHadGame && activeGames.has(from)) maxRecord(sessionChatId, econKey, 'game');
        return true;
    }
    // بحث عن أنمي — .انمي ناروتو (بالعربي أو الإنجليزي)
    if (command === 'animesearch') {
        if (!q) { await sendText(sock, from, '❌ مثال: .انمي ناروتو', msg); return true; }
        try {
            const qEn = await translateToEn(q);
            const r = await axios.get(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(qEn)}&limit=1`, { ...AX, timeout: 15000 });
            const a = r.data?.data?.[0];
            if (!a) throw new Error('not found');
            const title = a.title_english || a.title;
            const titleAr = await translateToAr(title);
            const synAr = await translateToAr((a.synopsis || '').slice(0, 400));
            const statusAr = a.status === 'Finished Airing' ? 'مكتمل' : a.status === 'Currently Airing' ? 'مستمر' : (a.status || '؟');
            const txt = `🎌 *${titleAr !== title ? `${titleAr} (${title})` : title}*\n\n📺 الحلقات: ${a.episodes ?? '؟'}\n⭐ التقييم: ${a.score ?? '؟'}\n📅 الحالة: ${statusAr}\n🎭 النوع: ${(a.genres || []).map(g => g.name).join('، ') || '؟'}\n\n📖 ${synAr || 'ما في وصف.'}`;
            await sock.sendMessage(from, { image: { url: a.images?.jpg?.image_url }, caption: txt }, { quoted: msg });
        } catch { await sendText(sock, from, '❌ ما لقيت الأنمي ده، جرب اسم تاني', msg); }
        return true;
    }
    // بحث عن شخصية أنمي — .شخصية ناروتو (بالعربي أو الإنجليزي)
    if (command === 'charsearch') {
        if (!q) { await sendText(sock, from, '❌ مثال: .شخصية ناروتو', msg); return true; }
        try {
            const qEn = await translateToEn(q);
            const r = await axios.get(`https://api.jikan.moe/v4/characters?q=${encodeURIComponent(qEn)}&limit=1`, { ...AX, timeout: 15000 });
            const c = r.data?.data?.[0];
            if (!c) throw new Error('not found');
            const nameAr = await translateToAr(c.name);
            const animeName = c.anime?.[0]?.anime?.title || '';
            const animeAr = animeName ? await translateToAr(animeName) : '';
            const txt = `🎌 *${nameAr !== c.name ? `${nameAr} (${c.name})` : c.name}*\n${animeName ? `\nمن أنمي: ${animeAr !== animeName ? `${animeAr} (${animeName})` : animeName}` : ''}${c.nicknames?.length ? `\n📛 ألقاب: ${c.nicknames.join('، ')}` : ''}`;
            await sock.sendMessage(from, { image: { url: c.images?.jpg?.image_url }, caption: txt }, { quoted: msg });
        } catch { await sendText(sock, from, '❌ ما لقيت الشخصية دي، جرب اسم تاني', msg); }
        return true;
    }
    // اقتباس أنمي عشوائي بالعربي — .اقتباس_انمي
    if (command === 'animequote') {
        const qq = ANIME_QUOTES[Math.floor(Math.random() * ANIME_QUOTES.length)];
        await sendText(sock, from, `💬 *اقتباس أنمي*\n\n"${qq.t}"\n\n— ${qq.who} (${qq.anime})`, msg);
        return true;
    }
    // بنك إيتاشي المزخرف — .بنك / .بنك 2: رصيدك + العندهم نقاط بمنشن
    // حقيقي (10 في الصفحة) + المتفاعلين بأشرطة + كم نفر بالضبط.
    if (command === 'bank') {
        const e = getPlayerEntry(sessionChatId, econIds);
        const speed = shop.speedRemainingText(e, human.nowMs());
        const mine = `💰 رصيدك: *${e.points || 0} نقطة*${shop.badges(e)}${speed ? `\n⚡ التسريع شغال: باقي ${speed}` : ''}`;
        if (!isGroup) {
            const { rank, total } = getGameRank(sessionChatId, econIds);
            await sendText(sock, from, decoBox('🏦 بنك إيتاشي', `${mine}${rank ? `\n🏆 ترتيبك: #${rank} من ${total} لاعب` : ''}\n\n🎮 اجمع نقط: .تخمين .مسابقة .لغز .يومي\n🛒 المتجر: .متجر — في المجموعة .بنك بيوري الأغنياء والمتفاعلين`), msg);
            return true;
        }
        const people = groupPeople();
        const rich = people.filter(x => x.points > 0).sort((a, b) => b.points - a.points);
        const active = people.filter(x => x.count > 0).sort((a, b) => b.count - a.count);
        const pages = Math.max(1, Math.ceil(rich.length / 10));
        const page = Math.min(pages, Math.max(1, parseInt(String(q).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)), 10) || 1));
        const shown = rich.slice((page - 1) * 10, page * 10);
        const medals = ['🥇','🥈','🥉'];
        const moneyLines = shown.map((x, i) => {
            const n = (page - 1) * 10 + i;
            return `${medals[n] || `${n + 1}.`} @${x.jid.split('@')[0]}${x.name ? ` (${x.name})` : ''}${shop.badges(x.entry)} — *${x.points} نقطة*`;
        });
        const topActive = page === 1 ? active.slice(0, 5) : [];
        const activeLines = topActive.map((x, i) => `${i + 1}. @${x.jid.split('@')[0]}${x.name ? ` (${x.name})` : ''} — ${x.count} رسالة\n   ${activity.bar(x.count, active[0].count)}`);
        const myRank = rich.findIndex(isMe) + 1;
        const body = `${mine}${myRank ? `\n🏆 ترتيبك في المجموعة: #${myRank}` : ''}\n👥 الأعضاء: ${people.length} نفر (بدون البوت) | 💰 عندهم نقاط: ${rich.length} | 🔥 متفاعلين: ${active.length}\n\n✦ *أصحاب الأموال*${pages > 1 ? ` — صفحة ${page}/${pages}` : ''} ✦\n${moneyLines.length ? moneyLines.join('\n') : 'لسه ما في زول عندو نقاط — العبوا .تخمين!'}${page < pages ? `\nالباقين: .بنك ${page + 1}` : ''}${topActive.length ? `\n\n✦ *المتفاعلين* ✦\n${activeLines.join('\n')}\nالكل: .المتفاعلين` : page === 1 ? '\n\n🔥 المتفاعلين بيظهروا هنا بعد ما تتعد رسايلكم' : ''}`;
        await sock.sendMessage(from, { text: decoBox('🏦 بنك إيتاشي', body) + CONFIG.BOT_FOOTER, mentions: [...new Set([...shown, ...topActive].map(x => x.jid))] }, { quoted: msg });
        return true;
    }
    // المتفاعلين — .المتفاعلين: أعلى 10 رسايل في المجموعة بأشرطة ومنشن
    if (command === 'interactors') {
        if (!isGroup) { await sendText(sock, from, '🔥 المتفاعلين في المجموعات المفعلة — جرّب .المتفاعلين هناك', msg); return true; }
        const people = groupPeople();
        const active = people.filter(x => x.count > 0).sort((a, b) => b.count - a.count);
        if (!active.length) { await sendText(sock, from, decoBox('🔥 المتفاعلين', 'لسه ما اتعدت رسايل — العدّ بيبدأ من هسه في المجموعة المفعلة'), msg); return true; }
        const shown = active.slice(0, 10);
        const lines = shown.map((x, i) => `${i + 1}. @${x.jid.split('@')[0]}${x.name ? ` (${x.name})` : ''} — *${x.count} رسالة*\n   ${activity.bar(x.count, active[0].count)}`);
        const totalMsgs = active.reduce((a, x) => a + x.count, 0);
        await sock.sendMessage(from, { text: decoBox('🔥 المتفاعلين', `👥 ${active.length} متفاعل من ${people.length} نفر — مجموع الرسايل المتعدة: ${totalMsgs}\n\n${lines.join('\n')}`) + CONFIG.BOT_FOOTER, mentions: shown.map(x => x.jid) }, { quoted: msg });
        return true;
    }
    // بروفايل ومستوى — .بروفايل أو .بروفايل @زول (خبرة من الرسايل + بنك + إنجازات)
    if (command === 'profile' || command === 'achievements' || command === 'mycount') {
        let target = sender, person = null;
        if (isGroup) {
            const people = groupPeople();
            const wanted = command === 'profile' ? resolveGroupTarget(msg, q, from, sessionChatId, allJids) : null;
            person = people.find(x => wanted && (x.ids.includes(economy.normId(wanted)) || sameParticipant(x.jid, wanted)))
                || people.find(isMe) || { jid: sender, ids: econIds, entry: getPlayerEntry(sessionChatId, econIds), points: 0, count: 0, name: '' };
            target = person.jid;
        }
        const e = person ? person.entry : getPlayerEntry(sessionChatId, econIds);
        const msgs = person ? person.count : (isOwner ? 0 : totalTrackedMessages(sessionChatId, econIds)); // المالك ما بيتحسب
        const now = human.nowMs();
        if (command === 'mycount') {
            if (!isGroup) { await sendText(sock, from, `💬 رسايلك المتعدة في المجموعات: *${msgs} رسالة*`, msg); return true; }
            const active = groupPeople().filter(x => x.count > 0).sort((a, b) => b.count - a.count);
            const rank = active.findIndex(isMe) + 1;
            await sendText(sock, from, decoBox('💬 رسايلي', `رسايلك هنا: *${msgs} رسالة*${rank ? `\n🔥 ترتيب تفاعلك: #${rank} من ${active.length}` : ''}\n👥 مجموع رسايل المجموعة المتعدة: ${active.reduce((a, x) => a + x.count, 0)}`), msg);
            return true;
        }
        const ach = activity.achievementsOf(e, msgs, now);
        if (command === 'achievements') {
            await sendText(sock, from, decoBox('🏅 إنجازاتك', `${ach.filter(a => a.done).length}/${ach.length} مفتوحة\n\n${ach.map(a => `${a.done ? '✅' : '🔒'} ${a.emoji} *${a.name}* — ${a.desc}`).join('\n')}`), msg);
            return true;
        }
        const lv = activity.levelInfo(msgs);
        const speed = shop.speedRemainingText(e, now);
        const body = `@${target.split('@')[0]}${person?.name ? ` (${person.name})` : ''}${shop.badges(e)}\n⭐ المستوى *${lv.level}* — ${lv.title}\n   ${activity.bar(lv.intoLevel || 1, lv.levelSpan)} ${lv.xp} خبرة (باقي ${lv.toNext} للمستوى الجاي)\n💬 الرسايل: ${msgs}${isGroup ? ' هنا' : ' في المجموعات'}\n💰 البنك: ${e.points || 0} نقطة\n🏅 الإنجازات: ${ach.filter(a => a.done).length}/${ach.length} (.إنجازات)${speed ? `\n⚡ التسريع شغال: باقي ${speed}` : ''}${e.dailyStreak ? `\n🔥 سلسلة اليومي: ${e.dailyStreak} يوم` : ''}`;
        await sock.sendMessage(from, { text: decoBox('🥷 بروفايل شينوبي', body) + CONFIG.BOT_FOOTER, mentions: [target] }, { quoted: msg });
        return true;
    }
    // عضو عشوائي — .عشوائي: بيختار نفر من المجموعة ويمنشنو
    if (command === 'randommember') {
        if (!isGroup) { await sendText(sock, from, '🎲 العشوائي في المجموعات بس', msg); return true; }
        const people = groupPeople();
        if (!people.length) { await sendText(sock, from, '🎲 ما لقيت أعضاء هسه', msg); return true; }
        const x = people[Math.min(people.length - 1, Math.floor(Math.random() * people.length))];
        await sock.sendMessage(from, { text: `🎲 الاختيار وقع على @${x.jid.split('@')[0]}${x.name ? ` (${x.name})` : ''} 😎` + CONFIG.BOT_FOOTER, mentions: [x.jid] }, { quoted: msg });
        return true;
    }
    // متجر إيتاشي — .متجر / .اشتري <رقم|اسم> / .حقيبتي / .تلميح / .افتح (بنقاط البنك نفسها)
    if (command === 'shop') {
        await sendText(sock, from, shop.shopText(getPlayerEntry(sessionChatId, econIds), parseInt(String(q).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)), 10)), msg);
        return true;
    }
    if (command === 'bag') {
        await sendText(sock, from, shop.bagText(getPlayerEntry(sessionChatId, econIds), human.nowMs()), msg);
        return true;
    }
    if (command === 'buy') {
        const item = shop.findItem(q);
        if (!item) { await sendText(sock, from, '❌ ما لقيت الحاجة دي في المتجر.\nشوف القائمة: .متجر\nمثال: .اشتري 1 أو .اشتري تلميح', msg); return true; }
        const e = getPlayerEntry(sessionChatId, econIds);
        const r = shop.buy(e, item); // متزامن: فحص وخصم وإضافة مرة واحدة
        if (r.ok) saveGamePoints(sessionChatId);
        if (!r.ok && r.reason === 'duplicate') await sendText(sock, from, `${item.emoji} عندك *${item.name}* أصلاً 😎 دي حاجة واحدة بس.`, msg);
        else if (!r.ok) await sendText(sock, from, `❌ نقاطك ما بتكفي: *${item.name}* بـ ${item.price}، ورصيدك ${r.balance} (ناقصك ${r.missing}).\n🎮 العب واجمع: .تخمين، .مسابقة، .لغز`, msg);
        else await sendText(sock, from, `✅ اشتريت ${item.emoji} *${item.name}* بـ ${item.price} نقطة\n💰 رصيدك هسه: ${r.balance} نقطة\n${item.desc}`, msg);
        return true;
    }
    if (command === 'hint') {
        const game = activeGames.get(from);
        const hint = hintForGame(game);
        if (!hint) { await sendText(sock, from, 'ℹ️ ما في لعبة شغالة هسه عشان ألمّح ليك. ابدأ .تخمين أو .لغز أو .مسابقة', msg); return true; }
        const e = getPlayerEntry(sessionChatId, econIds);
        if (!shop.consume(e, 'hint')) { await sendText(sock, from, '❌ ما عندك تلميح. اشتريهو من .متجر بـ 30 نقطة: .اشتري 1', msg); return true; }
        saveGamePoints(sessionChatId);
        await sendText(sock, from, `💡 *تلميح:* ${hint}`, msg);
        return true;
    }
    if (command === 'openbox') {
        const e = getPlayerEntry(sessionChatId, econIds);
        const r = shop.openBox(e);
        if (!r) { await sendText(sock, from, '❌ ما عندك صندوق حظ. اشتريهو من .متجر بـ 25 نقطة: .اشتري 4', msg); return true; }
        saveGamePoints(sessionChatId);
        await sendText(sock, from, r.type === 'hint' ? '🎁 فتحت الصندوق... لقيت 💡 *تلميح*! استعملو بـ .تلميح في لعبة شغالة' : `🎁 فتحت الصندوق... لقيت 💰 *${r.points} نقطة*!\nرصيدك هسه: ${r.balance} نقطة`, msg);
        return true;
    }
    // جرعة التسريع — .تسريع / .تسريع 1 / .تسريع 2 (في المتجر #20 و#21)
    if (command === 'speed') {
        const e = getPlayerEntry(sessionChatId, econIds);
        const now = human.nowMs();
        const arg = String(q).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
        const hours = /2|ساعتين/.test(arg) ? 2 : /1|ساعة/.test(arg) ? 1 : null;
        if (arg && !hours) { await sendText(sock, from, '⚡ الجرعات ساعة أو ساعتين بس: .تسريع 1 أو .تسريع 2', msg); return true; }
        const r = shop.activateSpeed(e, hours, { now });
        if (r.ok) {
            saveGamePoints(sessionChatId);
            await sendText(sock, from, `⚡ شربت جرعة التسريع! البوت حيرد ليك في 1–3 ثواني — باقي ليك ${shop.speedRemainingText(e, now)}\n(التنزيل والذكاء ممكن ياخدوا وقت تجهيز زيادة فوقها)`, msg);
        } else if (r.reason === 'cap') {
            await sendText(sock, from, `⚡ تسريعك شغال وباقي ${shop.speedRemainingText(e, now)} — الحد 4 ساعات، ما ضيّعت جرعتك`, msg);
        } else {
            const left = shop.speedRemainingText(e, now);
            await sendText(sock, from, `${left ? `⚡ تسريعك شغال: باقي ${left}\n` : ''}❌ ما عندك جرعة تسريع${hours ? ` ${hours === 1 ? 'ساعة' : 'ساعتين'}` : ''} — في .متجر 3: ساعة بـ 60 (.اشتري 20) وساعتين بـ 100 (.اشتري 21)`, msg);
        }
        return true;
    }
    // ── مكاسب الاقتصاد: .يومي .اشتغل .اصطاد .تعدين + أشياء المتجر الجديدة ──
    if (['daily','work','fish','mine','lottery','energy','fifty','card','cards','gift'].includes(command)) {
        const e = getPlayerEntry(sessionChatId, econIds);
        const now = human.nowMs();
        const waitText = u => { const m = Math.max(1, Math.ceil((u - now) / 60000)); return m >= 60 ? `${Math.floor(m / 60)} ساعة و${m % 60} دقيقة` : `${m} دقيقة`; };
        if (command === 'daily') {
            const r = shop.claimDaily(e, { now });
            if (!r.ok) await sendText(sock, from, `⏳ أخدت اليومي أصلاً — الجاي بعد ${waitText(r.until)}`, msg);
            else { saveGamePoints(sessionChatId); await sendText(sock, from, `🎁 *اليومي:* +${r.base} نقطة 🔥 سلسلة ${r.streak} يوم${r.saved ? ' (حامي السلسلة حفظها 🔥)' : ''}${r.pet ? `\n🐦‍⬛ غرابك جاب +${r.pet}` : ''}${r.interest ? `\n🏦 فائدة الخزنة +${r.interest}` : ''}\n💰 رصيدك: ${r.balance} نقطة`, msg); }
            return true;
        }
        if (['work','fish','mine'].includes(command)) {
            const r = shop.earnActivity(e, command, { now });
            const toolMsg = { rod: '🎣 محتاج سنارة صيد من .متجر 2 بـ 120 نقطة: .اشتري 10', pickaxe: '⛏️ محتاج معول تعدين من .متجر 2 بـ 150 نقطة: .اشتري 11' };
            if (!r.ok && r.reason === 'notool') await sendText(sock, from, toolMsg[r.tool], msg);
            else if (!r.ok) await sendText(sock, from, `⏳ تعبت — استنى ${waitText(r.until)} أو اشرب 🧪 جرعة طاقة (.اشرب)`, msg);
            else { saveGamePoints(sessionChatId); const icon = { work: '💼', fish: '🎣', mine: '⛏️' }[command]; await sendText(sock, from, `${icon} ${r.loot} — +*${r.amount} نقطة*\n💰 رصيدك: ${r.balance} نقطة`, msg); }
            return true;
        }
        if (command === 'energy') {
            const r = shop.drinkEnergy(e, { now });
            if (r.ok) { saveGamePoints(sessionChatId); await sendText(sock, from, '🧪 شربت جرعة الطاقة — الشغل والصيد والتعدين جاهزين هسه ⚡', msg); }
            else await sendText(sock, from, r.reason === 'nothing' ? 'ℹ️ ما عندك تبريد شغال هسه، ما ضيّعت جرعتك' : '❌ ما عندك جرعة طاقة — .متجر 2 بـ 35 نقطة: .اشتري 13', msg);
            return true;
        }
        if (command === 'lottery') {
            const r = shop.playLottery(e);
            if (!r) await sendText(sock, from, '❌ ما عندك تذكرة يانصيب — .متجر 2 بـ 20 نقطة: .اشتري 12', msg);
            else { saveGamePoints(sessionChatId); await sendText(sock, from, r.prize ? `🎟️ التذكرة كسبت *${r.prize} نقطة*! 🎉\n💰 رصيدك: ${r.balance}` : '🎟️ التذكرة فاضية المرة دي 😅 حظ أوفر', msg); }
            return true;
        }
        if (command === 'fifty') {
            const game = activeGames.get(from);
            const qq = game?.type === 'quizround' ? game.questions[game.idx] : null;
            const options = qq ? qq.options : game?.options, ci = qq ? qq.correctIdx : game?.correctIdx;
            if (!Array.isArray(options) || options.length < 3 || !(ci >= 0)) { await sendText(sock, from, 'ℹ️ الخمسين خمسين لمسابقة شغالة بخيارات بس (.مسابقة)', msg); return true; }
            if (!shop.consume(e, 'fifty')) { await sendText(sock, from, '❌ ما عندك بطاقة خمسين خمسين — .متجر 2 بـ 35 نقطة: .اشتري 14', msg); return true; }
            saveGamePoints(sessionChatId);
            const wrong = options.findIndex((_, i) => i !== ci);
            const keep = [ci, wrong].sort((a, b) => a - b);
            await sendText(sock, from, `🃏 *خمسين خمسين:* الإجابة واحدة من ديل:\n${keep.map(i => `• ${options[i]}`).join('\n')}`, msg);
            return true;
        }
        if (command === 'card') {
            const r = shop.drawCard(e);
            if (!r) await sendText(sock, from, '❌ ما عندك حزمة بطاقة — .متجر 3 بـ 45 نقطة: .اشتري 16', msg);
            else { saveGamePoints(sessionChatId); await sendText(sock, from, r.dup ? `🎴 بطاقة مكررة: *${r.name}* (${r.rarity}) — اتباعت بـ 15 نقطة\n💰 رصيدك: ${r.balance}` : `🎴 بطاقة جديدة: *${r.name}* — ${r.rarity} ✨\nمجموعتك: ${r.total}/${shop.CARDS.length} (.بطاقاتي)`, msg); }
            return true;
        }
        if (command === 'cards') {
            const cards = Object.entries(e.cards || {});
            await sendText(sock, from, cards.length ? `🎴 *بطاقاتك* (${cards.length}/${shop.CARDS.length})\n\n${cards.map(([n, r]) => `• ${n} — ${r}`).join('\n')}` : '🎴 لسه ما عندك بطاقات — اشتري حزمة من .متجر 3', msg);
            return true;
        }
        if (command === 'gift') {
            if (!isGroup) { await sendText(sock, from, '🎁 الهدية في المجموعات: .هدية 50 @زول', msg); return true; }
            let target = resolveGroupTarget(msg, q, from, sessionChatId, allJids);
            const part = (meta?.participants || []).find(x => target && (sameParticipant(x, target) || sameParticipant({ id: x.phoneNumber || x.jid }, target)));
            if (part) target = part.id;
            const nums = (String(q).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).match(/\d+/g) || []).map(Number);
            const amount = nums.find(n => n > 0 && String(n) !== String(target || '').split('@')[0]);
            if (!target || !amount) { await sendText(sock, from, '❌ مثال: .هدية 50 @زول (أو رد على رسالتو)', msg); return true; }
            if (econIds.includes(economy.normId(target)) || (part && economy.idsOf(part).some(id => econIds.includes(id))) || sameParticipant(target, sock.user)) { await sendText(sock, from, '😂 الهدية لزول تاني يا بطل', msg); return true; }
            const r = shop.transfer(e, getPlayerEntry(sessionChatId, part ? [target, part] : target), amount);
            if (r.ok) saveGamePoints(sessionChatId);
            await sock.sendMessage(from, { text: r.ok ? `🎁 أهديت *${r.amount} نقطة* لـ @${target.split('@')[0]} ❤️\n💰 رصيدك: ${r.balance}` : `❌ نقاطك ما بتكفي — رصيدك ${r.balance}`, mentions: [target] }, { quoted: msg });
            return true;
        }
    }
    // سرقة نقاط المتجر — .اسرق @زول أو رد على رسالتو (مجموعة مفعلة بس؛
    // البوابة فوق بتسكت غير المفعلة أصلاً). الأداة بتستهلك في المحاولة.
    if (command === 'stealpoints') {
        let target = isGroup ? resolveGroupTarget(msg, q, from, sessionChatId, allJids) : null;
        if (!target && stealToolPhrase) {
            const owned = shop.count(getPlayerEntry(sessionChatId, econIds), 'stealtool');
            await sendText(sock, from, decoBox('🥷 أداة سرقة نقاط', `عندك: *${owned}* أداة\nالسعر: 40 نقطة — للشراء: .اشتري 8 (ما بشتري ليك براي)\nالاستعمال في مجموعة مفعلة: .أداة سرقة نقاط @زول أو رد على رسالتو، أو .اسرق @زول\nمحاولة واحدة: نجاح 70%، بتاخد 10–20% بحد 75 نقطة`), msg);
            return true;
        }
        if (!isGroup) { await sendText(sock, from, '🥷 سرقة النقاط في المجموعات بس — .اسرق @زول أو رد على رسالتو', msg); return true; }
        if (!target) { await sendText(sock, from, '❌ منشن الزول أو رد على رسالتو: .اسرق @زول', msg); return true; }
        // وحّد المعرّف مع مشارك المجموعة (LID/رقم) عشان نقاطو تتلقى صح
        const part = (meta?.participants || []).find(x => sameParticipant(x, target) || sameParticipant({ id: x.phoneNumber || x.jid }, target));
        if (part) target = part.id;
        if (econIds.includes(economy.normId(target)) || (part && economy.idsOf(part).some(id => econIds.includes(id)))) { await sendText(sock, from, '😂 تسرق نفسك؟ دي ما سرقة، دي تحويل داخلي', msg); return true; }
        if (sameParticipant(target, sock.user)) { await sendText(sock, from, '👁️ إيتاشي شايفك... ما بتسرق البوت 😎', msg); return true; }
        const thiefE = getPlayerEntry(sessionChatId, econIds);
        const targetE = getPlayerEntry(sessionChatId, part ? [target, part] : target);
        const r = shop.stealPoints(thiefE, targetE, { now: human.nowMs() });
        if (r.ok) saveGamePoints(sessionChatId);
        const wait = u => { const m = Math.max(1, Math.ceil((u - human.nowMs()) / 60000)); return m >= 60 ? `${Math.floor(m / 60)} ساعة و${m % 60} دقيقة` : `${m} دقيقة`; };
        const t = '@' + target.split('@')[0];
        let text;
        if (!r.ok && r.reason === 'notool') text = '❌ ما عندك 🥷 أداة سرقة نقاط. اشتريها من .متجر بـ 40 نقطة: .اشتري 8';
        else if (!r.ok && r.reason === 'cooldown') text = `⏳ إنت في فترة تبريد بعد آخر محاولة — استنى ${wait(r.until)}`;
        else if (!r.ok && r.reason === 'immune') text = `🛡️ ${t} اتسرق قريب ومحمي هسه — استنى ${wait(r.until)}`;
        else if (!r.ok) text = `😅 ${t} نقاطو ${r.targetBalance} بس — السرقة من 20 نقطة وفوق. أداتك لسه عندك`;
        else if (r.outcome === 'blocked') text = `🔐 مانع السرقة صدّها! ${t} كان محمي، والأداة والمانع اتستهلكوا 😎`;
        else if (r.outcome === 'failed') text = `🚨 اتقبضت! المحاولة فشلت${r.fine ? ` ودفعت غرامة ${r.fine} نقطة لـ ${t}` : ''}\n💰 رصيدك: ${r.balance} نقطة`;
        else text = `🥷 سرقت *${r.amount} نقطة* من ${t}! 😎\n💰 رصيدك: ${r.balance} — رصيدو: ${r.targetBalance}`;
        await sock.sendMessage(from, { text, mentions: [target] }, { quoted: msg });
        return true;
    }
    // الأكثر تفاعلاً — .المتصدرين (أعلى 10 رصيداً)
    if (command === 'leaderboard') {
        if (isGroup) groupPeople(); // ادمج المنقسم ببيانات المجموعة قبل الترتيب
        const pts = getGamePoints(sessionChatId);
        const sorted = Object.entries(pts).sort((a, b) => b[1].points - a[1].points).slice(0, 10);
        if (!sorted.length) { await sendText(sock, from, '🏆 لسه ما في نقط — العب .تخمين واجمع نقط!', msg); return true; }
        const lines = sorted.map(([jid, e], i) => `${i + 1}. @${jid.split('@')[0]}${shop.badges(e)} — ${e.points} نقطة`);
        await sock.sendMessage(from, { text: `🏆 *الأكثر تفاعلاً — المتصدرين*\n\n${lines.join('\n')}`, mentions: sorted.map(([jid]) => jid) });
        return true;
    }
    // مسخرة خفيفة — .مسخرة (على المنشن أو على نفسك)
    if (command === 'roast') {
        const target = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] || sender;
        const tPart = (meta?.participants || []).find(x => sameParticipant(x, target));
        const targetEntry = getPlayerEntry(sessionChatId, target === sender ? econIds : tPart ? [target, tPart] : target);
        if (shop.consume(targetEntry, 'shield')) {
            saveGamePoints(sessionChatId);
            await sock.sendMessage(from, { text: `🛡️ درع المسخرة صدّها! @${target.split('@')[0]} محمي المرة دي 😎`, mentions: [target] });
            return true;
        }
        const line = ROAST_LINES[Math.floor(Math.random() * ROAST_LINES.length)];
        await sock.sendMessage(from, { text: `${line}\n@${target.split('@')[0]}`, mentions: [target] });
        return true;
    }
    if (command === 'rps') {
        const choices = { 'حجر': '🪨 حجر', 'ورقة': '📄 ورقة', 'مقص': '✂️ مقص' };
        const map = { 'حجر': 'حجر', 'ورقه': 'ورقة', 'مقص': 'مقص' };
        const user = map[normalizeAnswer(q)];
        if (!user) { await sendText(sock, from, '❌ مثال: .حجر ورقة\nالاختيارات: حجر، ورقة، مقص', msg); return true; }
        const keys = Object.keys(choices);
        const bot = keys[Math.floor(Math.random() * 3)];
        let res;
        if (user === bot) res = '🤝 تعادل!';
        else if ((user === 'حجر' && bot === 'مقص') || (user === 'ورقة' && bot === 'حجر') || (user === 'مقص' && bot === 'ورقة')) res = '🎉 فزت عليّ!';
        else res = '😎 فزت عليك!';
        await sendText(sock, from, `🎮 *حجر ورقة مقص*\n\nأنت: ${choices[user]}\nأنا: ${choices[bot]}\n\n${res}`, msg);
        return true;
    }
    if (command === 'fact') {
        try {
            const r = await axios.get('https://uselessfacts.jsph.pl/api/v2/facts/random', AX);
            const factAr = await translateToAr(r.data?.text || 'لا توجد معلومة');
            await sendText(sock, from, `🧠 *معلومة*\n\n${factAr}`, msg);
        } catch { await sendText(sock, from, '❌ فشل', msg); }
        return true;
    }
    if (command === 'advice') {
        try {
            const r = await axios.get('https://api.adviceslip.com/advice', AX);
            const adviceAr = await translateToAr(r.data?.slip?.advice || 'خليك إيجابي!');
            await sendText(sock, from, `💡 *نصيحة*\n\n${adviceAr}`, msg);
        } catch { await sendText(sock, from, '💡 خليك إيجابي وواصل!', msg); }
        return true;
    }
    if (command === 'pickup') {
        const lines = [
            'هل أنت ساحر؟ لأنه كلما نظرت إليك اختفى كل من حولي.',
            'هل عندك خريطة؟ لأني أضيع في عيونك دائماً.',
            'هل اسمك قوقل؟ لأن فيك كل شيء أبحث عنه.',
            'هل أنت واي فاي؟ لأني أشعر باتصال قوي بيننا.'
        ];
        await sendText(sock, from, `💘 ${lines[Math.floor(Math.random() * lines.length)]}`, msg); return true;
    }
    if (command === 'roast') {
        const lines = [
            'أنت دليل حي أن التطور ممكن يمشي بالعكس.',
            'في مكان ما من العالم، توجد شجرة تتعب وتنتج الأكسجين من أجلك. أنت مدين لها باعتذار.',
            'عندك شيء على ذقنك... لا، الذقن الثالثة اللي تحت.',
            'الضوء أسرع من الصوت، عشان كده كنت تبدو ذكياً لحد ما اتكلمت.'
        ];
        await sendText(sock, from, `🔥 ${lines[Math.floor(Math.random() * lines.length)]}`, msg); return true;
    }
    if (command === 'compliment') {
        const lines = [
            'أنت رائع، لا تنسى ذلك أبداً!',
            'طاقتك معدية بأحلى طريقة.',
            'وجودك يجعل العالم مكاناً أفضل.',
            'عندك حس فكاهة جميل!'
        ];
        await sendText(sock, from, `💖 ${lines[Math.floor(Math.random() * lines.length)]}`, msg); return true;
    }
    if (command === 'flip') {
        await sendText(sock, from, Math.random() > 0.5 ? '🪙 صورة' : '🪙 كتابة', msg); return true;
    }
    if (command === 'roll') {
        const n = parseInt(q) || 6;
        await sendText(sock, from, `🎲 رميت: *${Math.floor(Math.random() * n) + 1}* (1-${n})`, msg); return true;
    }
    if (command === 'ship') {
        const p = q.split(/[|&+,]/).map(s => s.trim()).filter(Boolean);
        if (p.length < 2) { await sendText(sock, from, '❌ مثال: .ship علي|سارة', msg); return true; }
        const score = Math.floor(Math.random() * 101);
        await sendText(sock, from, `💘 *التوافق*\n${p[0]} ❤️ ${p[1]}\nمقياس الحب: *${score}%*`, msg); return true;
    }
    if (command === 'lovemeter') {
        if (!q) { await sendText(sock, from, '❌ مثال: .lovemeter علي', msg); return true; }
        const score = Math.floor(Math.random() * 101);
        await sendText(sock, from, `❤️ مقياس الحب لـ *${q}*: *${score}%*`, msg); return true;
    }
    if (command === 'truth') {
        const list = ['ما هو أكبر مخاوفك؟', 'ما هو أكثر موقف محرج حصل لك؟', 'من كان أول شخص أعجبت به؟', 'ما هو السر الذي لم تخبر به أحداً من قبل؟'];
        await sendText(sock, from, `🔵 *صراحة*\n${list[Math.floor(Math.random() * list.length)]}`, msg); return true;
    }
    if (command === 'dare') {
        const list = ['أرسل ملاحظة صوتية مضحكة', 'غيّر حالتك لمدة ساعة', 'أرسل "مرحباً" للشخص الذي تعجب به', 'اعمل 10 تمارين ضغط'];
        await sendText(sock, from, `🔴 *تحدي*\n${list[Math.floor(Math.random() * list.length)]}`, msg); return true;
    }
    if (command === 'emojimix') {
        await sendText(sock, from, '😀 مثال: .emojimix 😀+🔥\n(الميزة تحتاج واجهة خلط الرموز)', msg); return true;
    }

// ── خلفيات حسب الاختيار (Wallhaven + Openverse) ──
async function handleWallpaper(sock, from, msg, q) {
    const query = (q || '').trim();
    // بدون اسم: خلفية عشوائية زي قبل
    if (!query) {
        try {
            await sock.sendMessage(from, { image: { url: `https://picsum.photos/1080/1920?random=${Date.now()}` }, caption: `🖼️ خلفية\n${CONFIG.POWERED_BY}` }, { quoted: msg });
        } catch { await sendText(sock, from, '❌ فشل', msg); }
        return;
    }
    const qEn = await translateToEn(query);
    let imgUrl = null;
    // Wallhaven — مكتبة خلفيات مجانية بدون مفتاح
    try {
        const r = await axios.get(`https://wallhaven.cc/api/v1/search?q=${encodeURIComponent(qEn)}&categories=111&purity=100&sorting=relevance&order=desc&page=1`, { ...AX, timeout: 12000 });
        const list = (r.data && r.data.data) || [];
        if (list.length) imgUrl = list[Math.floor(Math.random() * Math.min(list.length, 10))].path;
    } catch {}
    // بديل: Openverse (صور حرة)
    if (!imgUrl) {
        try {
            const r = await axios.get(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(qEn)}&page_size=10&license_type=commercial`, { ...AX, timeout: 12000, headers: { ...AX.headers, 'User-Agent': 'AwaisXMD-Bot/2.1' } });
            const list = (r.data && r.data.results) || [];
            if (list.length) imgUrl = list[Math.floor(Math.random() * list.length)].url;
        } catch {}
    }
    if (!imgUrl) {
        await sendText(sock, from, `❌ ما لقيت خلفية لـ "${query}"، جرّب اسم تاني (مثال: .خلفية ميسي)`, msg);
        return;
    }
    try {
        await sock.sendMessage(from, { image: { url: imgUrl }, caption: `🖼️ خلفية: ${query}\n${CONFIG.POWERED_BY}` }, { quoted: msg });
    } catch { await sendText(sock, from, '❌ فشل إرسال الصورة، جرّب تاني', msg); }
}

    // ── DPZ + MORE ──
    if (command === 'boydp') { await handleDpz(sock, from, msg, 'boy'); return true; }
    if (command === 'girldp') { await handleDpz(sock, from, msg, 'girl'); return true; }
    if (command === 'coupledp') { await handleDpz(sock, from, msg, 'couple'); return true; }
    if (command === 'animedp') { await handleDpz(sock, from, msg, 'anime'); return true; }
    if (command === 'randomdp') { await handleDpz(sock, from, msg, 'random'); return true; }
    if (command === 'wallpaper') { await handleWallpaper(sock, from, msg, q); return true; }
    if (command === 'cat') {
        try {
            const r = await axios.get('https://api.thecatapi.com/v1/images/search', AX);
            await sock.sendMessage(from, { image: { url: r.data[0].url }, caption: `🐱 مياو\n${CONFIG.POWERED_BY}` }, { quoted: msg });
        } catch { await sendText(sock, from, '❌ فشل', msg); }
        return true;
    }
    if (command === 'dog') {
        try {
            const r = await axios.get('https://dog.ceo/api/breeds/image/random', AX);
            await sock.sendMessage(from, { image: { url: r.data.message }, caption: `🐶 هوهو\n${CONFIG.POWERED_BY}` }, { quoted: msg });
        } catch { await sendText(sock, from, '❌ فشل', msg); }
        return true;
    }

    // ── ذاكرة الذكاء الاصطناعي ──
    // .تذكر <نص> — يحفظ حقيقة عن هذه المحادثة (مالك فقط)
    // .انسى <رقم|نص> أو .انسى الكل — يحذف (مالك فقط)
    // .ذاكرة — يعرض ما يحفظه الذكاء عن هذه المحادثة
    if (command === 'remember') {
        if (!isOwner) { await sendText(sock, from, '❌ أمر .تذكر للمالك فقط.', msg); return true; }
        const fact = (q || '').trim();
        if (!fact) { await sendText(sock, from, '❌ مثال: .تذكر اسمي أسامة', msg); return true; }
        const saved = aiMemory.addFact(sessionChatId, from, fact);
        await sendText(sock, from, saved ? `✅ حفظتها، سأتذكرها: ${fact}` : '❌ ما قدرت أحفظها (الذاكرة ممتلئة؟)', msg);
        return true;
    }
    if (command === 'forget') {
        if (!isOwner) { await sendText(sock, from, '❌ أمر .انسى للمالك فقط.', msg); return true; }
        const arg = (q || '').trim();
        if (!arg) { await sendText(sock, from, '❌ مثال: .انسى 1 أو .انسى الكل', msg); return true; }
        if (arg === 'الكل' || arg.toLowerCase() === 'all') {
            aiMemory.clearMemory(sessionChatId, from);
            await sendText(sock, from, '🧹 مسحت كل ذاكرة هذه المحادثة (الحقائق والمحادثات).', msg);
            return true;
        }
        const removed = aiMemory.removeFact(sessionChatId, from, arg);
        await sendText(sock, from, removed ? `✅ نسيت: ${removed}` : '❌ ما لقيت حاجة بالاسم/الرقم ده في الذاكرة. شوفها بـ .ذاكرة', msg);
        return true;
    }
    if (command === 'memory') {
        const mem = aiMemory.loadMemory(sessionChatId, from);
        await sendText(sock, from, aiMemory.summarizeMemory(mem), msg);
        return true;
    }

    // ── AI & MORE (Gemini) ──
    if (command === 'gpt' || command === 'ai' || command === 'gemini' || command === 'ask') {
        // .ai تفعيل / .ai ايقاف — always-on AI for THIS chat (owner only)
        const aiWord = (q || '').trim().toLowerCase();
        if (['تفعيل', 'تشغيل', 'on', 'ايقاف', 'إيقاف', 'تعطيل', 'off'].includes(aiWord)) {
            if (isGroup && !isOwner) return true;
            if (!isGroup && !isOwner) return true;
            const turnOn = aiWord === 'تفعيل' || aiWord === 'تشغيل' || aiWord === 'on';
            const ai = aiChats.indexOf(from);
            if (turnOn && ai < 0) { aiChats.push(from); setSessionSetting(sessionChatId, 'aiChats', aiChats); }
            if (!turnOn && ai >= 0) { aiChats.splice(ai, 1); setSessionSetting(sessionChatId, 'aiChats', aiChats); }
            await sendText(sock, from, turnOn ? '🤖✅ تم تفعيل الذكاء الاصطناعي هنا.\nاكتب أي رسالة عادية وسأرد عليك بدون أوامر.\nللإيقاف اكتب: .ai ايقاف' : '🤖🔒 تم إيقاف الذكاء الاصطناعي هنا.', msg);
            return true;
        }
        if (!q) {
            await sendText(sock, from, '❌ مثال:\n.ai من أنت؟\n.gpt اشرح الجاذبية', msg);
            return true;
        }
        await handleGeminiAI(sock, from, msg, q, sessionChatId);
        return true;
    }
    if (command === 'imagine') {
        if (!q) {
            await sendText(sock, from, '❌ مثال: .imagine قطة رائدة فضاء', msg);
            return true;
        }
        // Free image gen via Pollinations (no key needed)
        try {
            await react(sock, msg, '🎨');
            const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(q)}?width=1024&height=1024&nologo=true`;
            await sock.sendMessage(from, {
                image: { url },
                caption: `🎨 *صورة ايتاشي AI*\nالوصف: ${q}\n${CONFIG.POWERED_BY}`
            }, { quoted: msg });
        } catch (e) {
            await sendText(sock, from, `❌ فشل إنشاء الصورة: ${e.message}`, msg);
        }
        return true;
    }
    if (command === 'weather') {
        const city = (q || 'الخرطوم').trim();
        try {
            // مدن سودانية مشهورة بإحداثياتها (البحث بالاسم العربي مرات بيجيب مدينة تانية بنفس الاسم في بلد تاني)
            const KNOWN = { 'الخرطوم': [15.60, 32.53], 'الخرطوم بحري': [15.63, 32.53], 'أم درمان': [15.65, 32.48], 'ام درمان': [15.65, 32.48], 'بورتسودان': [19.62, 37.22], 'بور سودان': [19.62, 37.22], 'كسلا': [15.45, 36.40], 'القضارف': [14.04, 35.38], 'ود مدني': [14.40, 33.52], 'الأبيض': [13.18, 30.22], 'نيالا': [12.05, 24.88], 'الفاشر': [13.63, 25.35], 'عطبرة': [17.70, 33.98], 'سنار': [13.55, 33.62], 'كوستي': [13.17, 32.66], 'الجنينة': [13.45, 22.45] };
            const ARAB = ['SD','EG','SA','AE','QA','KW','BH','OM','YE','JO','LB','SY','IQ','LY','TN','DZ','MA','MR','SO','DJ','KM'];
            let lat, lon, name = city;
            if (KNOWN[city]) { [lat, lon] = KNOWN[city]; }
            else {
                const g = await axios.get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=5&language=ar&format=json`, { ...AX, timeout: 10000 });
                const res = g.data?.results || [];
                if (!res.length) throw new Error('no city');
                const pick = res.find(r => ARAB.includes(r.country_code)) || res[0];
                lat = pick.latitude; lon = pick.longitude; name = pick.name || city;
            }
            const r = await axios.get(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`, { ...AX, timeout: 10000 });
            const c = r.data?.current;
            if (!c) throw new Error('no weather');
            const DESC = { 0: 'صافي ☀️', 1: 'صافي غالباً 🌤️', 2: 'غائم جزئياً ⛅', 3: 'غائم ☁️', 45: 'ضباب 🌫️', 48: 'ضباب متجمد 🌫️', 51: 'رذاذ خفيف 🌦️', 53: 'رذاذ 🌦️', 55: 'رذاذ كثيف 🌦️', 61: 'مطر خفيف 🌧️', 63: 'مطر 🌧️', 65: 'مطر غزير 🌧️', 71: 'ثلج خفيف 🌨️', 73: 'ثلج 🌨️', 75: 'ثلج كثيف 🌨️', 80: 'زخات مطر 🌧️', 81: 'زخات مطر 🌧️', 82: 'زخات مطر غزيرة 🌧️', 95: 'عاصفة رعدية ⛈️', 96: 'عاصفة رعدية مع برد ⛈️', 99: 'عاصفة رعدية مع برد ⛈️' };
            await sendText(sock, from, decoBox(`🌤️ الطقس — ${name}`, `الحالة: ${DESC[c.weather_code] || '—'}\nالحرارة: ${c.temperature_2m}°م (إحساس ${c.apparent_temperature}°م)\nالرطوبة: ${c.relative_humidity_2m}%\nالرياح: ${c.wind_speed_10m} كم/س`), msg);
        } catch { await sendText(sock, from, '❌ ما لقيت المدينة دي أو فشل جلب الطقس — جرب: .طقس الخرطوم', msg); }
        return true;
    }
    if (command === 'news') {
        try {
            const query = (q || '').trim();
            const url = query
                ? `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=ar&gl=EG&ceid=EG:ar`
                : 'https://news.google.com/rss?hl=ar&gl=EG&ceid=EG:ar';
            const r = await axios.get(url, { ...AX, timeout: 15000 });
            const xml = String(r.data || '');
            const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 5);
            if (!items.length) throw new Error('no news');
            const clean = s => (s || '').replace(/<!\[CDATA\[/g, '').replace(/\]\]>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
            const out = items.map((m, i) => {
                const title = clean((m[1].match(/<title>([\s\S]*?)<\/title>/) || [])[1]);
                const link = clean((m[1].match(/<link>([\s\S]*?)<\/link>/) || [])[1]);
                return `${i + 1}. *${title}*\n${link}`;
            });
            await sendText(sock, from, decoBox(query ? `📰 أخبار عن: ${query}` : '📰 أهم الأخبار', out.join('\n\n')), msg);
        } catch { await sendText(sock, from, '❌ فشل جلب الأخبار', msg); }
        return true;
    }
    if (command === 'crypto') {
        try {
            const r = await axios.get('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd', AX);
            const d = r.data;
            await sendText(sock, from, decoBox('₿ العملات الرقمية', `BTC: $${d.bitcoin?.usd}\nETH: $${d.ethereum?.usd}\nSOL: $${d.solana?.usd}`), msg);
        } catch { await sendText(sock, from, '❌ فشل جلب أسعار العملات', msg); }
        return true;
    }
    if (command === 'currency') {
        if (!q) { await sendText(sock, from, '❌ مثال: .تحويل_عملات 100 USD SDG\nأو: .دولار', msg); return true; }
        try {
            const parts = q.trim().split(/\s+/);
            const amount = parseFloat(parts[0]) || 1;
            const fromC = (parts[1] || 'USD').toUpperCase();
            const toC = (parts[2] || 'SDG').toUpperCase();
            const r = await axios.get(`https://open.er-api.com/v6/latest/${fromC}`, AX);
            const rate = r.data?.rates?.[toC];
            if (!rate) throw new Error('Invalid currency');
            const AR_CUR = { USD: 'دولار أمريكي', SDG: 'جنيه سوداني', SAR: 'ريال سعودي', AED: 'درهم إماراتي', EGP: 'جنيه مصري', EUR: 'يورو', GBP: 'جنيه إسترليني', KWD: 'دينار كويتي', QAR: 'ريال قطري', TRY: 'ليرة تركية' };
            const nm = c => AR_CUR[c] ? `${c} (${AR_CUR[c]})` : c;
            await sendText(sock, from, decoBox('💱 تحويل العملات', `*${amount} ${nm(fromC)}* = *${(amount * rate).toFixed(2)} ${nm(toC)}*\n(سعر الصرف: 1 ${fromC} = ${rate} ${toC})`), msg);
        } catch { await sendText(sock, from, '❌ فشل تحويل العملات — تأكد من رموز العملات (مثال: USD SDG)', msg); }
        return true;
    }
    if (command === 'dollar') {
        try {
            // الأول: أسعار الموازي الحية من قناة الموازي (تيليجرام) — شراء/بيع لكل العملات
            const mawazi = await fetchMawaziRates();
            if (mawazi && mawazi.lines.length) {
                const body = mawazi.lines.map(l => `${l.name}: شراء ${l.buy}${l.sell ? ` | بيع ${l.sell}` : ''}`).join('\n');
                await sendText(sock, from, `📊 *الموازي | أسعار العملات مقابل الجنيه السوداني* 📊\n\n${mawazi.date ? `🗓 اليوم: ${mawazi.date}\n\n` : ''}${body}\n\n⚠️ الأسعار تأشيرية من قناة الموازي وقد تتفاوت بين التجار وتختلف خلال ساعات اليوم.`, msg);
                return true;
            }
            // احتياطي: سعر رسمي + آخر خبر موازي حديث (أقل من 7 أيام)
            const r = await axios.get('https://open.er-api.com/v6/latest/USD', AX);
            const rates = r.data?.rates || {};
            const out = ['SDG', 'SAR', 'AED', 'EGP', 'EUR'].map(c => rates[c] ? `1 دولار = ${rates[c]} ${c}` : null).filter(Boolean);
            const black = await fetchNewsBlackRate();
            const blackLine = black ? `\n\n🏴 *السوق السوداء (موازي):* ${black.num.toLocaleString('en-US')} جنيه للدولار\n(حسب ${black.src} — ${black.date.getDate()}/${black.date.getMonth() + 1}: "${black.title.slice(0, 80)}")` : '';
            if (!out.length && !black) throw new Error('no rates');
            await sendText(sock, from, `💵 *سعر الدولار اليوم*\n\n${out.join('\n')}${blackLine}\n\n📌 الأول سعر رسمي؛ والسوق السوداء بتتغير خلال اليوم وبتختلف من مكان لمكان.`, msg);
        } catch { await sendText(sock, from, '❌ فشل جلب سعر الدولار', msg); }
        return true;
    }

    // ── AUTO SAFETY (group non-admin): الأوامر اللي ما اتنفذت فوق ──
    if (await runAutoSafety()) return true;

    // ── نداء لونا بدون بادئة ──
    // "لونا" براها أثناء لعبة = تخمين (ممكن تكون الإجابة!)؛ معاها كلام
    // ("لونا احبك") = نداء، وبيسبق اللعبة والذكاء الدائم — رد واحد بس.
    if (itachiParsed && (itachiParsed.rest || !activeGames.has(from))) {
        await handleItachiCall(sock, from, msg, itachiParsed.rest, sessionChatId, { called: itachiParsed.called, store: lunaData, meta, quotedText: lunaQuotedTrigger ? lunaQuoted.text : '', autoLock: () => lunaAutoLockFresh(sock, from, lunaData, sessionChatId, { botAdmin, meta, gameActive: activeGames.has(from) }) });
        return true;
    }
    // رد على رسالة لونا نفسها: بتكمل الكلام حتى بدون ما يناديها
    if (lunaQuotedTrigger) {
        await handleItachiCall(sock, from, msg, cmd, sessionChatId, { store: lunaData, meta, quotedText: lunaQuoted.text, userText: cmd, autoLock: () => lunaAutoLockFresh(sock, from, lunaData, sessionChatId, { botAdmin, meta, gameActive: activeGames.has(from) }) });
        return true;
    }

    // ── ANIME GAMES: while a round is active, plain messages are guesses (checked before the AI) ──
    if (!hasPrefix && !isFromMe && text && activeGames.has(from)) {
        await checkGameGuess(sock, from, msg, sender, senderN, text, sessionChatId, { ids: econIds, key: econKey });
        return true;
    }

    // ── AI ALWAYS-ON: in chats switched on with .ai تفعيل, plain messages (no prefix) go to the AI ──
    if (aiOn && !hasPrefix && !isFromMe && text) {
        await handleGeminiAI(sock, from, msg, text, sessionChatId);
        return true;
    }

    // ── SURAH BY NAME: typing the prefix + a surah's Arabic name (e.g. .الانفال) opens that surah directly.
    // Fallback only — every real command, Arabic alias and popular-surah shortcut above has already matched
    // (or not) by now, so existing commands always win over a surah name.
    if (hasPrefix && command) {
        const byName = findSurahByArabicName(command) || findSurahByArabicName(cmd.slice(PREFIX.length));
        if (byName) {
            await handleSurah(sock, from, msg, String(byName.num));
            return true;
        }
    }
    // أمر مكتوب غلط وقريب من أمر حقيقي؟ اقترح الصح بدل السكوت
    if (hasPrefix && command && command.length >= 3) {
        const names = [...new Set([...Object.keys(ARABIC_COMMANDS), ...MENU_SECTIONS.flatMap(([, c]) => c)])];
        let best = null, bestD = 3;
        for (const n of names) { const d = levenshtein(command, n.toLowerCase()); if (d < bestD) { bestD = d; best = n; } }
        if (best && bestD <= 2) { await sendText(sock, from, `🤔 ما في أمر اسمو كده — قصدك *.${best}*؟\nالقائمة كلها: .القائمة`, msg); return true; }
    }
    return false; // not handled
}

// Status handler (called from main)
async function handleStatus(sock, msg, sessionChatId) {
    if (human.isNightKhartoum()) return; // واتساب مفصول بالليل: ما في مشاهدة/تفاعل حالة
    const settings = getSessionSettings(sessionChatId);
    if (!settings.statusSeen && !settings.statusReact) return;

    try {
        if (settings.statusSeen) {
            await sock.readMessages([msg.key]);
        }
        if (settings.statusReact) {
            const emoji = REACT_EMOJIS[Math.floor(Math.random() * REACT_EMOJIS.length)];
            await sock.sendMessage(msg.key.remoteJid, {
                react: { text: emoji, key: msg.key }
            });
        }
    } catch (e) {
        // silent
    }
}

module.exports = {
    handleCommands,
    handleStatus,
    getSessionSettings,
    setSessionSetting,
    getFullMenu,
    msgCache,
    clearSessionSettings,
    cacheMessage,
    getCachedMessage,
    updateCachedMessage,
    // للاختبارات: بنك أسئلة المسابقة الدينية + الأذكار + كتب الأحاديث + مولّد الأسئلة من القرآن
    ISLAMIC_QUIZ_QUESTIONS,
    pickIslamicQuizQuestions,
    buildIslamicQuizQuestions,
    fetchIslamicQuizQuestions,
    cleanSurahName,
    HADITH_BOOKS,
    resolveHadithBook,
    ADHKAR,
    fetchMawaziRates,
    fetchNewsBlackRate,
    callGemini,
    GEMINI_MODELS,
    // للاختبارات: فحص إجابات الألعاب (حروف أ/ب/ج/د)
    checkGameGuess,
    activeGames,
    QUIZ_SECONDS,
    isQuizQuestionOpen,
    advanceQuizRound,
    // للاختبارات: مطابقة الإجابات المرنة + خلط الخيارات + قائمة قسم واحد
    fuzzyMatch,
    shuffleOptions,
    getSectionMenu,
    // للاختبارات: التأخير العشوائي + يكتب... + نوم الليل
    human,
    // للاختبارات: المتجر + نداء إيتاشي بدون بادئة
    shop,
    economy,
    activity,
    itachiCall,
    handleItachiCall,
    lunaStore,
    lunaActions, tempAdmin,
    LUNA_AUTO,
    lunaTryAutoLock, lunaAutoLockFresh, lunaScheduleUnlock, lunaFact, __setLunaSearch: (f) => { lunaSearchOverride = f; }, lunaSpelling, lunaHackerJoke, __resetLunaSearchCooldowns: () => { lunaSearchAt.clear(); lunaScareAt.clear(); }, __setLunaEditDelay: (n) => { lunaEditDelayMs = n; },
    lunaSchedulerTick,
    startLunaScheduler,
    lunaGames,
    startLunaGame,
    hintForGame,
    getPlayerEntry,
    awardGamePointsDetailed,
    getGamePoints,
    saveGamePoints, lunaPlus, LUNA_MODELS, getLunaInlineMedia, senderSpeedActive, MENU_SECTIONS,
    // للاختبارات: نظام التصميم + دوال الكورة النقية (يوم الخرطوم/حالات/عرض)
    design, sendText, maxBot, handleMaxCommand, runMaxDueJobs, __setMaxDeps: (o) => Object.assign(MAX_DEPS, o || {}),
    football: { shiftDay, targetDayCAT, dayCAT, dateStrForDay, selectDayEvents, matchState, matchCounters, fmtMatch, renderMatches, renderStandings, espnDayEvents, arTeam, LEAGUE_META, detail: footballDetail, handleFootballDetail },
};
