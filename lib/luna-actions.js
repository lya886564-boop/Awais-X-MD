'use strict';
const { capEmojis } = require('./itachi-call');
/**
 * حركات لونا (2026-12-12): أوامر طبيعية بدون بادئة «لونا ...».
 * - إدارة حقيقية عبر Baileys للمالك فقط: قفل الشات/فتحه، منشن الكل،
 *   حذف رسالة مقتبسة، تثبيت، اسم/وصف المجموعة، الرابط، ترقية/تنزيل.
 * لونا ما بتطرد زول أبداً (2026-12-12): طلب الطرد بيترفض، وحماية
 * البوت القديمة المنفصلة بإعداداتها ما من حركاتها.
 * - حركات مرحة لأي شخص: تفاعل، قرعة، حظ، نسبة، تحدي، نكتة، صوت،
 *   ملصق، تذكير، عملة/نرد وغيرها.
 * «لونا اقفلي» وحدها توقف لونا (itachi-call)، أما «اقفلي الشات» فتقفل
 * المجموعة ولا توقفها. الردود فصحى بسيطة، بلا «الجميع/الناس».
 */

const norm = t => String(t || '')
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[ً-ٰٟ]/g, '').replace(/ـ/g, '')
    .replace(/\s+/g, ' ').trim().toLowerCase();
// مطابقة الأوامر بلا ترقيم/رموز، لكن المنشن النصي @123 يبقى للهدف
const bare = t => norm(t).replace(/[،,:.!؟?…\-—"«»()]/g, ' ').replace(/\s+/g, ' ').trim();

const GROUP_WORD = '(الشات|القروب|المجموعه|المحادثه|الدردشه|الجروب|الكلام|الرسائل)';
// قفل مؤقت بطلب صريح: حدود واضحة، ما تقريب ساكت لرقم برة الحدود.
const LOCK_MIN_SECONDS = 3, LOCK_MAX_SECONDS = 3600;
const NUMBER_WORDS = { 'واحد':1,'واحده':1,'اثنين':2,'اتنين':2,'اثنتين':2,'ثلاثه':3,'تلاته':3,'ثلاث':3,'اربعه':4,'اربع':4,'خمسه':5,'خمس':5,'سته':6,'ست':6,'سبعه':7,'سبع':7,'ثمانيه':8,'تمانيه':8,'ثمان':8,'تسعه':9,'تسع':9,'عشره':10,'عشر':10,'عشرين':20,'ثلاثين':30,'تلاتين':30,'اربعين':40,'خمسين':50,'ستين':60,'سبعين':70,'ثمانين':80,'تسعين':90,
    'احد عشر':11,'اثنا عشر':12,'ثلاثه عشر':13,'اربعه عشر':14,'خمسه عشر':15,'سته عشر':16,'سبعه عشر':17,'ثمانيه عشر':18,'تسعه عشر':19 };
const LOCK_FILLERS = new Set(['هسه','الان','خلاص','بسرعه','سريع','ده','دا','دي','هذا','هذه','عليهم','كلهم','طيب','تمام','بس','فقط','لو','سمحتي','من','فضلك','يا','لونا']);
// مدة عربية -> ثواني، أو null لما النص ما مدة أصلاً.
function parseLockDuration(text) {
    let t = String(text || '').split(' ').filter(w => w && !LOCK_FILLERS.has(w)).join(' ')
        .replace(/^(لمده|مده|لي|ل) /, '').trim();
    if (!t) return undefined; // بلا مدة
    if (/^(دقيقتين|دقيقتان)$/.test(t)) return 120;
    if (/^ثانيتين$/.test(t)) return 2;
    if (/^نص دقيقه$/.test(t)) return 30;
    if (/^(دقيقه|دقيقه واحده)$/.test(t)) return 60;
    if (/^(ساعه|ساعه واحده)$/.test(t)) return 3600;
    if (/^\d+$/.test(t)) return Number(t); // «اقفلي الشات 5» = 5 ثواني
    const words = Object.keys(NUMBER_WORDS).sort((a,b)=>b.length-a.length).join('|');
    const m = t.match(new RegExp(`^(\\d+|${words})\\s*(ثواني|ثوان|ثانيه|ث|دقائق|دقايق|دقيقه|د|ساعات|ساعه|س)$`));
    if (!m) return null;
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1]];
    return n * (/^(دقائق|دقايق|دقيقه|د)$/.test(m[2]) ? 60 : /^(ساعات|ساعه|س)$/.test(m[2]) ? 3600 : 1);
}
function lockAction(tail) {
    const secs = parseLockDuration(tail);
    if (secs === undefined) return { type: 'lock' };
    if (secs == null || !Number.isFinite(secs) || secs < LOCK_MIN_SECONDS || secs > LOCK_MAX_SECONDS) return { type: 'lock', durationError: true };
    return { type: 'lock', durationSeconds: Math.round(secs) };
}
function formatLockDuration(secs) {
    if (secs === 3600) return 'ساعة واحدة';
    if (secs % 60 === 0) { const m = secs / 60; return m === 1 ? 'دقيقة واحدة' : m === 2 ? 'دقيقتين' : `${m} ${m >= 3 && m <= 10 ? 'دقائق' : 'دقيقة'}`; }
    return `${secs} ${secs >= 3 && secs <= 10 ? 'ثوانٍ' : 'ثانية'}`;
}
const ADMIN = new Set(['lock', 'unlock', 'mentionAll', 'delete', 'rename', 'desc', 'link', 'promote', 'demote', 'pin', 'unpin']);

function parseLunaAction(rest) {
    const raw = String(rest || '').trim();
    const t = bare(raw);
    if (!t) return null;
    let m;
    // ── إدارة ──
    // قفل/فتح حتمي بالكود أبداً ما بيروح للذكاء (2026-12-12: «اقفلي
    // الشات 5 ثواني» فلتت قبل كده لأن المحلل كان بيطابق النص بلا مدة
    // بس، فالذكاء اخترع «لست مديرة هنا»). مدة اختيارية بكل الصيغ.
    if ((m = t.match(new RegExp(`^(?:اقفلي|اقفل|قفلي|قفل|اغلقي|اغلق|سكري|سكر)(?: (?:لينا|لي|لنا))? ${GROUP_WORD}(?: (.*))?$`)))) return lockAction(m[2] || '');
    if ((m = t.match(new RegExp(`^(?:اقفلي|اقفل|قفلي|اغلقي|سكري) (.+?) ${GROUP_WORD}$`)))) return lockAction(m[1]);
    if ((m = t.match(new RegExp(`^(?:اعملي|سوي) قفل (?:ل|في)? ?${GROUP_WORD}(?: (.*))?$`)))) return lockAction(m[2] || '');
    if (new RegExp(`^(افتحي|افتح|فتحي|فتح)(?: (?:لينا|لي|لنا))? ${GROUP_WORD}( .*)?$`).test(t)) return { type: 'unlock' };
    if (/^(منشني|منشن|نادي|اذكري|اعملي منشن لي?) ?الكل( هسه| الان)?$/.test(t) || /^منشني كل الاعضاء$/.test(t)) return { type: 'mentionAll' };
    if (/^(احذفي|احذف|امسحي|امسح)( دي| هذه| الرساله| دي الرساله| الرساله دي)?$/.test(t) || /^(احذفيها|امسحيها)$/.test(t)) return { type: 'delete' };
    if ((m = raw.match(/^(?:غيّ?ري|غير|بدّ?لي|سمّ?ي)\s+(?:اسم\s+)?(?:القروب|المجموعة|المجموعه|الجروب|الشات)\s*(?:إلى|الى|لي|:)?\s+(.+)$/s))
        || (m = raw.match(/^(?:غيّ?ري|غير|بدّ?لي)\s+اسم\s+(?:القروب|المجموعة|المجموعه|الجروب|الشات)\s*(?:إلى|الى|لي|:)?\s+(.+)$/s))) return { type: 'rename', value: m[1].trim() };
    if ((m = raw.match(/^(?:غيّ?ري|غير|بدّ?لي|حطّ?ي|اكتبي)\s+وصف\s+(?:القروب|المجموعة|المجموعه|الجروب|الشات)\s*(?:إلى|الى|لي|:)?\s+(.+)$/s))) return { type: 'desc', value: m[1].trim() };
    if (/^(رابط (القروب|المجموعه|الجروب)|جيبي (الرابط|رابط القروب|رابط المجموعه)|هاتي الرابط|الرابط)$/.test(t)) return { type: 'link' };
    if (/^(ثبتي|ثبت)( دي| هذه| الرساله| الرساله دي)?$/.test(t) || /^ثبتيها$/.test(t)) return { type: 'pin' };
    if (/^(فكي التثبيت|شيلي التثبيت|الغي التثبيت|فكي تثبيت دي)$/.test(t)) return { type: 'unpin' };
    if (/^(ارفعي|رقي|رقيه|رقوه)(?=$| )/.test(t) || /^خلي .+ مشرف(ه)?$/.test(t) || /^اعملي .+ مشرف(ه)?$/.test(t)) return { type: 'promote', value: raw };
    if (/^(نزلي|نزليه|نزل)(?=$| )/.test(t) || /^شيلي (الاشراف|المشرف) (من|عن)(?=$| )/.test(t)) return { type: 'demote', value: raw };
    // لونا ما بتطرد زول: الطلب بيتعرف عشان يترفض بوضوح، ما يتنفذ
    if (/^(اطردي|اطرد|طردي|اطرديه|اطرديها|اطرديهم|اخرجي|اخرجيه|اخرجيها|ازيلي|طيري|طرد)(?=$| )/.test(t)
        || /^(شيلي|شيل|احذفي|امسحي) .+ من (القروب|المجموعه|الجروب|الشات)$/.test(t)) return { type: 'kickRefused' };

    // ── قائمة الحركات ──
    if ((m = t.match(/^(حركاتك|حركات|اوامرك|شنو بتقدري تعملي|ماذا تستطيعين|بتقدري تعملي شنو|ماذا تفعلين|ساعديني|المساعده)( (\d+))?$/)))
        return { type: 'list', page: Number(m[3]) || 1 };

    // ── حركات مرحة ──
    if (/^(تفاعلي|اعملي تفاعل|تفاعل|حطي تفاعل|ردي بتفاعل)(?=$| )/.test(t)) {
        const e = raw.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}️]{1,4}/u);
        return { type: 'react', value: e ? e[0] : '❤️' };
    }
    if (/^(قرعه|اختاري (زول|واحد|عضو|شخص|اي زول)|اسحبي قرعه|من المحظوظ)$/.test(t)) return { type: 'random' };
    if (/^(حظي اليوم|حظي|كيف حظي|حظي كم)$/.test(t)) return { type: 'luck' };
    if (/^(نسبتي|نسبه التوافق|توافقي|نسبتنا)(?=$| )/.test(t)) return { type: 'percent', value: raw };
    if (/^(من الاقوي|من يفوز|من الاقوى|من يكسب|من الاسرع|من الاذكي)(?=$| )/.test(t)) return { type: 'stronger', value: raw };
    if (/^(تحدي|اعطيني تحدي|اديني تحدي|تحديني)$/.test(t)) return { type: 'challenge' };
    if (/^(نكته|قولي نكته|ضحكيني|احكي نكته)$/.test(t)) return { type: 'joke' };
    if (/^(سوال|سؤال|اساليني|اساليني سوال|اساليني سؤال|قولي سوال|قولي سؤال|افتحي موضوع|موضوع)$/.test(t)) return { type: 'question' };
    if (/^(قولي سر|سر|احكي سر|سرك شنو)$/.test(t)) return { type: 'secret' };
    if ((m = raw.match(/^(?:قولي بصوتك|قولي بصوت|انطقي|اقرئي|اقراي|غني|غنّي)\s+(.+)$/s))) return { type: 'tts', value: m[1].trim() };
    if (/^(غني|غني لي|غني لينا)$/.test(t)) return { type: 'tts', value: 'يا قمراً في سماء الليل، نورك يهدي كل سبيل' };
    if (/^(ستيكر|ملصق|اعملي ستيكر|اعملي ملصق|سوي ستيكر|حوليها ستيكر|خليها ستيكر)$/.test(t)) return { type: 'sticker' };
    if ((m = t.match(/^ذكريني بعد (\d+)\s*(ثواني|ثانيه|ث|دقائق|دقيقه|د|ساعات|ساعه|س)\s+(.+)$/)))
        return { type: 'remind', value: `${m[1]}${m[2][0]} ${raw.split(/\s+/).slice(raw.split(/\s+/).findIndex((w, i) => i > 1 && bare(w) === bare(m[3].split(' ')[0]))).join(' ') || m[3]}` };
    if (/^(ذكريني|ذكريتي)(?=$| )/.test(t)) return { type: 'remindHelp' };
    if (/^(ارمي عمله|عمله|ملك ولا كتابه|وش ولا ضهر)$/.test(t)) return { type: 'coin' };
    if (/^(نرد|ارمي نرد|ارمي النرد)$/.test(t)) return { type: 'dice' };
    if ((m = raw.match(/^اختاري بين\s+(.+?)\s+(?:ولا|أو|او|و)\s*(.+)$/s))) return { type: 'choose', a: m[1].trim(), b: m[2].trim() };
    if (/^(امدحيني|مدحيني|قولي كلام حلو|جاميلني)$/.test(t)) return { type: 'compliment' };
    if (/^(اسخري مني|اتمسخري علي|مسخره|اسخري علي)$/.test(t)) return { type: 'roast' };
    if (/^(كم الساعه|الساعه كم|الوقت|كم الوقت)$/.test(t)) return { type: 'time' };
    if (/^(كم عضو|عدد الاعضاء|معلومات القروب|معلومات المجموعه|احنا كم)$/.test(t)) return { type: 'groupinfo' };
    if ((m = t.match(/^(صفقي|اضحكي|ازعلي|ارقصي|ابتسمي|حيي|غمزي|ابكي|صرخي|صفري)$/))) return { type: 'trick', value: m[1] };
    return null;
}

const JOKES = [
    'سأل المعلم التلميذ: ما عاصمة الصمت؟ قال: لا أعرف، فقال المعلم: أحسنت، هذا هو الجواب 😂',
    'لماذا لا يثق الكمبيوتر بالبشر؟ لأنهم يضغطون «إلغاء» بعد أن يكتبوا كل شيء 😂',
    'قال القمر للنجمة: أنت بعيدة دائماً. قالت: وأنت تتغير كل ليلة، فلا تتكلم 😏',
    'دخل كتاب إلى المكتبة وقال: عندي فصول كثيرة، لكن لا أحد يفهمني 😂',
    'لماذا يحب الشينوبي الليل؟ لأن الظل يعمل معه دون راتب 🥷',
    'سألوا الساعة: لماذا أنت متوترة؟ قالت: عقاربي تلاحقني طوال اليوم 😂',
];
const QUESTIONS = [
    'لو خيّروك بين السفر في الزمن أو قراءة الأفكار، ماذا تختار ولماذا؟',
    'ما الأنمي الذي تستطيع مشاهدته عشر مرات دون ملل؟',
    'لو صرت هوكاغي ليوم واحد، ما أول قرار تتخذه؟',
    'ما أغرب طعام جربته وأعجبك؟',
    'لو عندك قدرة خارقة واحدة، ماذا تختار؟',
    'شاي أم قهوة؟ ودافع عن اختيارك كأنها معركة أخيرة 😏',
];
const CHALLENGES = [
    'اكتب اسم أنمي بحرف «ن» خلال عشر ثوانٍ ⏱️',
    'قل ثلاث كلمات تبدأ بحرف «ق» دون توقف 😏',
    'خمن رقماً بين 1 و10، وإن أصبت فأنت أسطورة اليوم 🎯',
    'اكتب جملة كاملة دون حرف «ا». حاول فقط 😂',
    'سمِّ خمس شخصيات أنمي في رسالة واحدة 🥷',
    'أرسل أطرف ملصق عندك، والحكم لي 😏',
];
const SECRETS = [
    'سري؟ أنا أعدّ مرات تكرارك للسؤال نفسه، وأبتسم في صمت 😏',
    'أحب الليل، لكن البوت ينام في التاسعة، فلا تخبر أحداً 🌙',
    'مرة تظاهرت أنني لا أعرف الجواب، فقط لأرى ثقتك بنفسك 😂',
    'أخزن أطرف رسائلك في ذاكرتي القصيرة، ثم أنساها بكرامة 🌙',
];
const COMPLIMENTS = [
    'حضورك يجعل المحادثة أخف، وهذه ليست مجاملة مجانية ✨',
    'عندك ذوق نادر، بدليل أنك تتحدث معي 😏✨',
    'أنت من الأشخاص الذين يلاحظ غيابهم بسرعة 🌙',
];
const ROASTS = [
    'ثقتك بنفسك أعلى من سرعة الإنترنت عندك، وهذا إنجاز 😂',
    'أنت لا تتأخر، أنت تصل بعد أن تنتهي الأحداث بقليل 😏',
    'خططك ممتازة، المشكلة الوحيدة أنها لا تغادر رأسك 😂',
];
const TRICKS = {
    'صفقي': '👏👏👏 تصفيق حار، لا تعتد عليه 😏',
    'اضحكي': 'هههههه 😂 خلاص، كفاية، عندي هيبة أحافظ عليها',
    'ازعلي': '😤 أنا زعلانة الآن... حسناً، سامحتك، لا تكررها',
    'ارقصي': '💃🌙 رقصة قمرية قصيرة، والجمهور محظوظ',
    'ابتسمي': '😊 هذه ابتسامتي، احفظها جيداً',
    'حيي': '🙋‍♀️ أهلاً، لونا حاضرة',
    'غمزي': '😉 وصلت؟',
    'ابكي': '🥲 دمعة واحدة فقط، أنا قوية',
    'صرخي': 'آآآآه! 😱 خلاص، عدت إلى هدوئي',
    'صفري': '🎵 فيووو... صفارة قمرية أصلية',
};
const LIST_PAGES = [
    `🌙 *حركات لونا 1/2*
لونا منشني • لونا تفاعلي ❤️
لونا قرعة • لونا حظي اليوم
لونا نسبتي مع @شخص
لونا من الأقوى أنا ولا @شخص
لونا تحدي • نكتة • سؤال • قولي سر
لونا عملة • نرد • كم الساعة
لونا فعالية (16 صعبة) • لونا فعالياتك
لونا حركاتك 2 للباقي`,
    `🌙 *حركات لونا 2/2*
لونا قولي بصوتك <نص> • لونا غني
لونا ستيكر (رد على صورة)
لونا ذكريني بعد 10 دقائق <نص>
لونا اختاري بين شاي وقهوة
لونا صفقّي • اضحكي • ارقصي
لونا اعملي تصويت سؤال؟ | أ | ب
لونا اسم القروب شنو • اقري الوصف • شنو رأيك في القروب
لونا اتأكدي من <ادعاء> • جيبي الدليل • منشني ميتا
الإدارة للمالك: اقفلي الشات 5 ثواني، افتحي الشات، منشني الكل، ضيفي ميتا، احذفي دي، ثبتي دي، خلي @شخص ادمن 5 دقائق، المؤقتين`,
];

const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length) % arr.length];
function dayKey(now) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Khartoum' }).format(new Date(now));
}
function dailyPercent(seed, now) {
    const s = `${dayKey(now)}|${seed}`;
    let h = 2166136261;
    for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); }
    return 5 + (Math.abs(h) % 96); // 5..100
}
// هوية واتساب القوية: رقم وLID وجهاز و@c.us وكل أشكال مشارك Baileys.
// (مشارك حديث ممكن id بتاعو LID ورقمو في phoneNumber بس — إهمالها كان
// بيخلي البوت «ما مشرف» وهو مشرف.)
const normJid = j => {
    const raw = String(j || '').trim(); if (!raw) return '';
    const [u, srv] = raw.split('@');
    if (!srv) return /^\d{7,}$/.test(u.split(':')[0]) ? `${u.split(':')[0]}@s.whatsapp.net` : u.split(':')[0];
    return `${u.split(':')[0]}@${srv === 'c.us' ? 's.whatsapp.net' : srv}`;
};
const token = j => '@' + normJid(j).split('@')[0];
const idsOf = p => [...new Set((!p ? [] : typeof p === 'string' ? [p]
    : [p.id, p.lid, p.phoneNumber, p.jid, p.participant, p.participantAlt, p.remoteJidAlt]).filter(Boolean).map(normJid).filter(Boolean))];
const sameIdentity = (a, b) => { const B = idsOf(b); return idsOf(a).some(x => B.includes(x)); };
const botIsAdmin = (meta, user) => !!user && (meta?.participants || []).some(p => p && p.admin && sameIdentity(p, user));

const mentionAllAt = new Map(); // مجموعة -> آخر منشن للكل
const MENTION_ALL_COOLDOWN_MS = 10 * 60000;

async function runLunaAction(action, env) {
    const { sock, from, msg } = env;
    const rnd = typeof env.random === 'function' ? env.random : Math.random;
    const now = env.now == null ? Date.now() : env.now;
    const send = (raw, mentions) => { const text = capEmojis(raw); return sock.sendMessage(from, mentions && mentions.length ? { text, mentions } : { text }, { quoted: msg }); };
    let meta = env.meta || null, botAdmin = !!env.botAdmin;
    let participants = meta?.participants || [];
    const findP = jid => participants.find(p => idsOf(p).includes(normJid(jid))) || null;
    const isBotP = p => !!env.isBot && idsOf(p).some(id => env.isBot(id));
    const isOwnerP = p => !!env.isOwnerJid && idsOf(p).some(id => env.isOwnerJid(id));

    if (ADMIN.has(action.type)) {
        if (!env.isOwner) { await send('هذه حركة مالك فقط، وأنت لست المالك. انتهى.'); return true; }
        if (!env.isGroup) { await send('هذه الحركة في المجموعات فقط.'); return true; }
        // بيانات طازجة لحظة الفعل: بيانات الرسالة اتجابت قبل التأخير
        // البشري، والإشراف ممكن يكون اتغير. فشل الجلب = بيانات الرسالة.
        if (typeof sock.groupMetadata === 'function') {
            try {
                const fresh = await sock.groupMetadata(from);
                if (fresh && Array.isArray(fresh.participants)) {
                    meta = fresh; participants = fresh.participants;
                    if (sock.user || env.botUser) botAdmin = botIsAdmin(fresh, sock.user || env.botUser);
                }
            } catch {}
        }
        if (action.type !== 'mentionAll' && !botAdmin) {
            await send('أنا لست مشرفة هنا. اجعل البوت مشرفاً ثم حاول مرة أخرى.'); return true;
        }
        if (action.type === 'lock' && action.durationError) {
            await send(`المدة غير واضحة أو خارج الحد. القفل المؤقت من ${LOCK_MIN_SECONDS} ثوانٍ إلى ساعة، مثال: لونا اقفلي الشات 5 ثواني`); return true;
        }
        try {
            if (action.type === 'lock') {
                await sock.groupSettingUpdate(from, 'announcement');
                if (env.onManualLock) env.onManualLock(action.durationSeconds || 0);
                await send(action.durationSeconds
                    ? `🔒 أغلقت الشات ${formatLockDuration(action.durationSeconds)}، وسأفتحه بنفسي.`
                    : '🔒 أغلقت الشات، الكلام الآن للمشرفين فقط.');
                return true;
            }
            if (action.type === 'unlock') { await sock.groupSettingUpdate(from, 'not_announcement'); if (env.onManualUnlock) env.onManualUnlock(); await send('🔓 فتحت الشات، تكلموا بأدب 😏'); return true; }
            if (action.type === 'mentionAll') {
                const last = mentionAllAt.get(from) || 0;
                if (now - last < MENTION_ALL_COOLDOWN_MS) { await send(`ناديتهم قبل قليل، انتظر ${Math.ceil((MENTION_ALL_COOLDOWN_MS - (now - last)) / 60000)} دقائق 😏`); return true; }
                const jids = participants.filter(p => !isBotP(p)).map(p => normJid(p.id)).filter(Boolean);
                if (!jids.length) { await send('لم أجد أعضاء أناديهم.'); return true; }
                mentionAllAt.set(from, now);
                await sock.sendMessage(from, { text: `📢 انتبهوا، لونا تناديكم 🌙\n${jids.map(token).join(' ')}`, mentions: jids });
                return true;
            }
            if (action.type === 'delete' || action.type === 'pin' || action.type === 'unpin') {
                const ctx = env.quotedInfo;
                if (!ctx?.stanzaId) { await send(action.type === 'delete' ? 'رد على الرسالة نفسها وقل: لونا احذفي دي' : 'رد على الرسالة نفسها وقل: لونا ثبتي دي'); return true; }
                const key = { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant || undefined, fromMe: !!(ctx.participant && env.isBot && env.isBot(ctx.participant)) };
                if (action.type === 'delete') { await sock.sendMessage(from, { delete: key }); await send('🗑️ حذفتها.'); }
                else if (action.type === 'pin') { await sock.sendMessage(from, { pin: key, type: 1, time: 604800 }); await send('📌 ثبّتها أسبوعاً.'); }
                else { await sock.sendMessage(from, { pin: key, type: 2 }); await send('📌 فككت التثبيت.'); }
                return true;
            }
            if (action.type === 'rename') {
                const v = action.value.slice(0, 100);
                if (!v) { await send('اكتب الاسم الجديد بعد الأمر.'); return true; }
                await sock.groupUpdateSubject(from, v); if (env.onGroupInfoChange) env.onGroupInfoChange(); await send(`✏️ صار اسم المجموعة: ${v}`); return true;
            }
            if (action.type === 'desc') {
                const v = action.value.slice(0, 512);
                if (!v) { await send('اكتب الوصف الجديد بعد الأمر.'); return true; }
                await sock.groupUpdateDescription(from, v); if (env.onGroupInfoChange) env.onGroupInfoChange(); await send('✏️ غيّرت وصف المجموعة.'); return true;
            }
            if (action.type === 'link') {
                const code = await sock.groupInviteCode(from);
                if (!code) { await send('لم يعطني واتساب رابطاً الآن.'); return true; }
                await send(`🔗 https://chat.whatsapp.com/${code}`); return true;
            }
            // ترقية / تنزيل بس — لونا ما بتطرد زول
            const target = env.resolveTarget ? env.resolveTarget(action.value) : null;
            if (!target) { await send('اذكر الشخص بمنشن، أو رد على رسالته.'); return true; }
            const p = findP(target);
            if (!p) { await send('هذا الشخص ليس في المجموعة الآن.'); return true; }
            if (isBotP(p) || isOwnerP(p)) { await send('لا، هذا خط أحمر حتى لو طلبت 😏'); return true; }
            const jid = normJid(p.id);
            if (action.type === 'promote') {
                if (p.admin) { await send(`${token(jid)} مشرف أصلاً.`, [jid]); return true; }
                await sock.groupParticipantsUpdate(from, [jid], 'promote');
                await send(`👑 ${token(jid)} صار مشرفاً، لا تخذلني 😏`, [jid]); return true;
            }
            if (p.admin === 'superadmin') { await send('هذا منشئ المجموعة، لا أستطيع.'); return true; }
            if (action.type === 'demote') {
                if (!p.admin) { await send(`${token(jid)} ليس مشرفاً أصلاً.`, [jid]); return true; }
                await sock.groupParticipantsUpdate(from, [jid], 'demote');
                await send(`⬇️ نزّلت ${token(jid)} من الإشراف.`, [jid]); return true;
            }
            return true;
        } catch {
            await send(action.type === 'lock' ? 'واتساب رفض القفل، فالشات لم يُغلق. حاول مرة أخرى.' : action.type === 'unlock' ? 'واتساب رفض الفتح، فالشات لم يُفتح. حاول مرة أخرى.' : 'حاولت، لكن واتساب رفض الآن، فلم يتم التنفيذ.');
            return true;
        }
    }

    // ── مرح ──
    const mentioned = (env.mentionedJids || []).map(normJid).filter(Boolean);
    switch (action.type) {
        case 'kickRefused': await send('لا، أنا لا أطرد أحداً 😏'); return true;
        case 'list': await send(LIST_PAGES[Math.min(Math.max(action.page, 1), 2) - 1]); return true;
        case 'react': {
            const ctx = env.quotedInfo;
            const key = ctx?.stanzaId ? { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant || undefined, fromMe: !!(ctx.participant && env.isBot && env.isBot(ctx.participant)) } : msg.key;
            await sock.sendMessage(from, { react: { text: action.value, key } });
            return true;
        }
        case 'random': {
            if (!env.isGroup) { await send('القرعة في المجموعات، هنا لا يوجد غيرك 😏'); return true; }
            const jids = participants.filter(p => !isBotP(p)).map(p => normJid(p.id)).filter(Boolean);
            if (!jids.length) { await send('لم أجد أعضاء للقرعة.'); return true; }
            const j = pick(jids, rnd);
            await send(`🎲 القرعة اختارت ${token(j)}، مبروك أو حظاً سعيداً 😏`, [j]); return true;
        }
        case 'luck': {
            const v = dailyPercent(env.sender, now);
            await send(`🍀 حظك اليوم ${v}%${v >= 80 ? '، يومك ذهبي ✨' : v >= 50 ? '، لا بأس به 🌙' : '، امشِ بهدوء اليوم 😅'}`); return true;
        }
        case 'percent': {
            if (!mentioned.length) { await send('اذكر الشخص بمنشن: لونا نسبتي مع @شخص'); return true; }
            const v = dailyPercent([normJid(env.sender), mentioned[0]].sort().join('|'), now);
            await send(`💞 نسبتك مع ${token(mentioned[0])} اليوم ${v}%${v >= 80 ? '، خطير هذا التوافق ✨' : v >= 50 ? '، تمشون معاً 🌙' : '، ابتعدا قليلاً اليوم 😂'}`, [mentioned[0]]);
            return true;
        }
        case 'stronger': {
            if (!mentioned.length) { await send('اذكر خصمك بمنشن: لونا من الأقوى أنا ولا @شخص'); return true; }
            const me = rnd() < 0.5;
            await send(me ? `🥷 أنت الأقوى اليوم، و${token(mentioned[0])} يتدرب ويرجع 😏` : `🥷 ${token(mentioned[0])} أقوى اليوم، لا تحزن، التدريب يصنع الأساطير 😏`, [mentioned[0]]);
            return true;
        }
        case 'challenge': await send(`🎯 ${pick(CHALLENGES, rnd)}`); return true;
        case 'joke': await send(pick(JOKES, rnd)); return true;
        case 'question': await send(`🌙 ${pick(QUESTIONS, rnd)}`); return true;
        case 'secret': await send(`🤫 ${pick(SECRETS, rnd)}`); return true;
        case 'compliment': await send(pick(COMPLIMENTS, rnd)); return true;
        case 'roast': await send(pick(ROASTS, rnd)); return true;
        case 'trick': await send(TRICKS[action.value] || '🌙'); return true;
        case 'coin': await send(rnd() < 0.5 ? '🪙 ملك' : '🪙 كتابة'); return true;
        case 'dice': await send(`🎲 ${1 + Math.floor(rnd() * 6)}`); return true;
        case 'choose': await send(`🌙 أختار: ${rnd() < 0.5 ? action.a : action.b}، وانتهى النقاش 😏`); return true;
        case 'time': {
            const t = new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Khartoum', hour: 'numeric', minute: '2-digit' }).format(new Date(now));
            await send(`🕐 الساعة الآن ${t} بتوقيت السودان.`); return true;
        }
        case 'groupinfo': {
            if (!env.isGroup || !env.meta) { await send('هذه محادثة خاصة، لا أعضاء هنا غيرنا 🌙'); return true; }
            await send(`👥 ${meta.subject || 'المجموعة'}\nالأعضاء: ${participants.length}\nالمشرفون: ${participants.filter(p => p.admin).length}`);
            return true;
        }
        case 'tts': if (env.tts) { await env.tts(action.value); return true; } return false;
        case 'sticker': if (env.sticker) { await env.sticker(); return true; } return false;
        case 'remind': if (env.remind) { await env.remind(action.value); return true; } return false;
        case 'remindHelp': await send('قل هكذا: لونا ذكريني بعد 10 دقائق اشرب ماء'); return true;
    }
    return false;
}

module.exports = { parseLunaAction, runLunaAction, ADMIN_ACTIONS: ADMIN, dailyPercent, LIST_PAGES, QUESTIONS, CHALLENGES, parseLockDuration, formatLockDuration, LOCK_MIN_SECONDS, LOCK_MAX_SECONDS, normJid, idsOf, sameIdentity, botIsAdmin, __resetMentionAll: () => mentionAllAt.clear() };
