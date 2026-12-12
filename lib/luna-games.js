'use strict';
/**
 * فعاليات لوحة مفاتيح للونا (2026-12-12): إيموجي، سباق كتابة، الكلمة
 * الغريبة، أكمل المثل، صح أم كذب.
 * وحدة خالصة: لا إرسال ولا نقاط ولا مؤقّتات هنا — المستدعي يملك الجلسة
 * والمؤقّت ومنح النقاط. كل النصوص بالعربية الفصحى البسيطة.
 * الشكل الموحّد للعبة: { kind, prompt, answer, accepted, display }
 * وdisplay هو answer نفسه (سلسلة جاهزة للإعلان)، وodd تضيف options.
 */

const KINDS = ['emoji', 'emojiriddle', 'typing', 'odd', 'complete', 'truelie', 'scramble', 'missing', 'sequence', 'capital', 'anime', 'reverse', 'count', 'cipher', 'memory', 'chain'];

const TITLES = {
    emoji: '🎭 إيموجي صعب للغاية', emojiriddle: '🧿 لغز الإيموجي', typing: '⌨️ سباق كتابة قاس',
    odd: '🧩 الغريبة الصعبة', complete: '📜 مثل نادر', truelie: '🤔 صح أم كذب الصعب',
    scramble: '🔀 حروف مبعثرة', missing: '🕳️ الحروف الناقصة', sequence: '🔢 متتالية منطقية',
    capital: '🗺️ عاصمة صعبة', anime: '🥷 أنمي للخبراء', reverse: '↩️ الكلمة المعكوسة',
    count: '🔍 عد الحروف', cipher: '🔐 شفرة', memory: '🧠 ذاكرة التسلسل', chain: '⛓️ سلسلة كلمات',
};
const HOW = {
    emoji: 'أعد التسلسل كاملاً وبالترتيب نفسه تماماً.',
    emojiriddle: 'اكتب الاسم أو المثل المقصود فقط.',
    typing: 'انسخ الجملة حرفاً بحرف مع الأرقام والترقيم.',
    odd: 'اكتب الكلمة الغريبة فقط.',
    complete: 'اكتب الكلمة الناقصة فقط.',
    truelie: 'أجب بـ *صح* أو *كذب* فقط.',
    scramble: 'رتب الحروف واكتب الكلمة.',
    missing: 'اكتب الكلمة كاملة.',
    sequence: 'اكتب الرقم التالي فقط.',
    capital: 'اكتب اسم العاصمة فقط.',
    anime: 'اكتب الإجابة فقط.',
    reverse: 'اكتبها معكوسة حرفاً بحرف.',
    count: 'اكتب العدد فقط.',
    cipher: 'فك الشفرة واكتب الكلمة.',
    memory: 'أعد التسلسل كاملاً وبالترتيب.',
    chain: 'كلمة واحدة تحقق الشرطين.',
};
const POINTS = { emoji:35, emojiriddle:30, typing:30, odd:25, complete:30, truelie:25, scramble:30, missing:30, sequence:35, capital:30, anime:35, reverse:25, count:30, cipher:40, memory:35, chain:30 };
const SECONDS = { emoji:45, emojiriddle:75, typing:60, odd:60, complete:75, truelie:45, scramble:75, missing:75, sequence:90, capital:60, anime:75, reverse:60, count:75, cipher:120, memory:45, chain:75 };
const TRUE_WORDS = ['صح', 'صحيح', 'صحيحة', 'حقيقة', 'حقيقي'];
const FALSE_WORDS = ['كذب', 'خطأ', 'غلط', 'كاذب', 'خاطئ'];
const NEGATORS = new Set(['ما', 'لا', 'مش', 'مو', 'ليس', 'ليست', 'غير']);

/* ---------------- تطبيع ومطابقة ---------------- */
// تطبيع عربي للمطابقة فقط (لا يُعرض): بلا تشكيل ولا ترقيم، وهمزات موحّدة.
function normAr(s) {
    return String(s == null ? '' : s)
        .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
        .replace(/[ً-ٰٟـ]/g, '')
        .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
        .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ').trim();
}
// إسقاط «ال» التعريف للمقارنة: الحجر = حجر، السيارة = سيارة.
const bare = (w) => (w.startsWith('ال') && w.length >= 5 ? w.slice(2) : w);
const tokensOf = (s) => normAr(s).split(' ').filter(Boolean).map(bare);

// هل ترد seq متتابعةً في tokens من دون نفي يسبقها مباشرة؟
function containsSeq(tokens, seq) {
    if (!seq.length || seq.length > tokens.length) return false;
    for (let i = 0; i + seq.length <= tokens.length; i++) {
        if (seq.every((w, j) => tokens[i + j] === w) && !(i > 0 && NEGATORS.has(tokens[i - 1]))) return true;
    }
    return false;
}
const stripVs = (s) => String(s == null ? '' : s).replace(/[︎️]/g, '');

/* ---------------- بنوك محلية ---------------- */
// [الكلمة, الإيموجي المعروض, بدائل مقبولة إضافية]
const EMOJI_BANK = [
    ['أعد هذا التسلسل النادر تماماً: 🦉🧿🪬🪸🪼🦚', '🦉🧿🪬🪸🪼🦚'],
    ['أعد هذا التسلسل النادر تماماً: 🧬🦠🔬🧫🧪⚗️', '🧬🦠🔬🧫🧪⚗️'],
    ['أعد هذا التسلسل النادر تماماً: 🪐☄️🛰️🔭🌌🚀', '🪐☄️🛰️🔭🌌🚀'],
    ['أعد هذا التسلسل النادر تماماً: 🦤🦩🦢🦚🦜🦉', '🦤🦩🦢🦚🦜🦉'],
    ['أعد هذا التسلسل النادر تماماً: 🪕🎻🎺🪗🥁🎷', '🪕🎻🎺🪗🥁🎷'],
    ['أعد هذا التسلسل النادر تماماً: 🧭🗺️🧳🛂🛃🛄', '🧭🗺️🧳🛂🛃🛄'],
    ['أعد هذا التسلسل النادر تماماً: 🦑🐙🦐🦞🦀🐡', '🦑🐙🦐🦞🦀🐡'],
    ['أعد هذا التسلسل النادر تماماً: 🪨🪵🛖🛕🛖⛩️', '🪨🪵🛖🛕🛖⛩️'],
    ['أعد هذا التسلسل النادر تماماً: 🧿🪬🧲🧰🧱🪜', '🧿🪬🧲🧰🧱🪜'],
    ['أعد هذا التسلسل النادر تماماً: 🦥🦦🦨🦡🦫🦔', '🦥🦦🦨🦡🦫🦔'],
    ['أعد هذا التسلسل النادر تماماً: 🍥🍡🍢🍘🍙🍚', '🍥🍡🍢🍘🍙🍚'],
    ['أعد هذا التسلسل النادر تماماً: 🪁🪀🪃🪅🪆🪄', '🪁🪀🪃🪅🪆🪄'],
];
const EMOJI_RIDDLE_BANK = [
    ['👁️🔥🥷🌙🐦‍⬛ — من الشخصية؟', 'إيتاشي', ['ايتاشي اوتشيها']],
    ['🏴‍☠️👒🌊🍖 — من الشخصية؟', 'لوفي', ['مونكي دي لوفي']],
    ['⚡🐭🔴⚪ — من الشخصية؟', 'بيكاتشو', []],
    ['🕵️🔍👓⚽ — من الشخصية؟', 'كونان', []],
    ['🦁👑🌅 — ما الفيلم؟', 'الأسد الملك', []],
    ['🚢🧊🌊💔 — ما الفيلم؟', 'تايتانيك', ['تيتانيك']],
    ['🧙‍♂️⚡🦉🏰 — من الشخصية؟', 'هاري بوتر', []],
    ['🍎🌳🐍 — ما القصة المشهورة؟', 'آدم وحواء', []],
    ['⏰⚔️✂️ — أكمل معنى المثل بكلمة: الوقت كالسيف إن لم تقطعه', 'قطعك', []],
    ['🐉🔮⭐7️⃣ — ما الأنمي؟', 'دراغون بول', []],
    ['⚔️🧱👹🕊️ — ما الأنمي؟', 'هجوم العمالقة', []],
    ['📓🍎💀 — ما الأنمي؟', 'مذكرة الموت', ['ديث نوت']],
];
const TYPING_BANK = [
    'في 03:47، قرأ 128 صفحة؛ ثم قال: «الدقة لا ترحم المتعجلين!»',
    'سافر 1,247 كيلومتراً في 18 ساعة، ووصل عند 21:05 تماماً؟ نعم!',
    'القاعدة 7: راجع، دقق، ثم اكتب؛ فالخطأ الواحد يفسد 100 سطر.',
    'اشترى 36 قلماً بـ 12.5، وباع 9 منها؛ كم بقي معه؟ لا تستعجل!',
    'بين 1445 و2026 حكايات كثيرة: صبر، تعب، ونجاح لا يأتي صدفة.',
    'قال المدرب: «60 ثانية فقط؛ بلا حذف، بلا تردد، وبلا أخطاء!»',
    'الرمز Q7-42/X لا يشبه Q7-24/X؛ انتبه لكل رقم وشرطة.',
    'في الطابق 13، الغرفة 1307، انتظر 45 دقيقة ثم غادر بهدوء.',
    'ثلاثة أخطاء: همزة، فاصلة، ورقم 8؛ من يجدها قبل انتهاء الوقت؟',
    'كتب 99 مرة: «أنا دقيق»؛ وفي المرة 100 أخطأ في الهمزة!',
];
// [الخيارات, الغريبة]
const ODD_BANK = [
    [['خفاش','حوت','دلفين','قرش'],'قرش'], [['عنكبوت','نملة','نحلة','فراشة'],'عنكبوت'],
    [['ذهب','فضة','بلاتين','برونز'],'برونز'], [['مريخ','زهرة','عطارد','قمر'],'قمر'],
    [['مربع','مستطيل','معين','دائرة'],'دائرة'], [['بيانو','كمان','عود','طبلة'],'طبلة'],
    [['نحاس','حديد','ألمنيوم','زجاج'],'زجاج'], [['شعر','رواية','مسرحية','لوحة'],'لوحة'],
    [['ثانية','دقيقة','ساعة','متر'],'متر'], [['عين','أذن','أنف','قلب'],'قلب'],
    [['ثلج','مطر','بخار','رمل'],'رمل'], [['قمح','أرز','شعير','بطاطس'],'بطاطس'],
    [['زئبق','بروم','ماء','حديد'],'حديد'], [['سنة','شهر','أسبوع','كيلو'],'كيلو'],
];
// [المثل مع ____, الإجابة, بدائل مقبولة إضافية] — الإجابة لا ترد في النص
const COMPLETE_BANK = [
    ['إذا تم العقل نقص ____', 'الكلام', []],
    ['من شب على شيء ____ عليه', 'شاب', []],
    ['رب أخ لك لم تلده ____', 'أمك', []],
    ['أعذر من ____', 'أنذر', []],
    ['من كثر كلامه كثر ____', 'خطؤه', ['خطأه']],
    ['من حفر حفرة لأخيه وقع ____', 'فيها', []],
    ['الوقت كالسيف إن لم تقطعه ____', 'قطعك', []],
    ['خير الكلام ما قلّ و____', 'دلّ', ['دل', 'ودل']],
    ['الصبر مفتاح ____', 'الفرج', []],
    ['من جدّ ____ ومن زرع حصد', 'وجد', []],
    ['يد واحدة لا ____', 'تصفّق', ['تصفق']],
    ['القناعة كنز لا ____', 'يفنى', []],
    ['من طلب العلا سهر ____', 'الليالي', []],
    ['الكذب حبله ____', 'قصير', []],
    ['الجار قبل ____', 'الدار', []],
];
// [العبارة, هل هي صحيحة]
const TRUELIE_BANK = [
    ['يوم الزهرة أطول من سنتها', true],
    ['الموز توت من الناحية النباتية والفراولة ليست كذلك', true],
    ['سور الصين العظيم يرى بالعين المجردة من القمر', false],
    ['للأخطبوط ثلاثة قلوب', true],
    ['البرق لا يضرب المكان نفسه مرتين', false],
    ['القمر يضيء من نفسه ولا يعكس ضوء الشمس', false],
    ['الماء يغلي عند مئة درجة مئوية عند سطح البحر', true],
    ['للعنكبوت ست أرجل', false],
    ['المحيط الهادئ أكبر محيطات الأرض', true],
    ['الخفاش طائر', false],
    ['الحوت الأزرق أكبر حيوان معروف على الأرض', true],
];

const SCRAMBLE_BANK = ['الاستقلال','الاحتمالات','الجاذبية','الملاحظة','المستشفى','التوقعات','المتسابق','الاستكشاف','البرمجة','المسؤولية','التكنولوجيا','المتحف'];
const MISSING_BANK = [
    ['ا_ت_شاف','استكشاف'],['م_ؤو_ية','مسؤولية'],['اح_ما_ات','احتمالات'],['جاذ_ي_','جاذبية'],
    ['م_اح_ة','ملاحظة'],['م_تش_ى','مستشفى'],['ت_نو_وجيا','تكنولوجيا'],['ا_تق_ال','استقلال'],
    ['م_ساب_','متسابق'],['تو_عا_','توقعات'],['ب_مج_','برمجة'],['م_تب_','مكتبة'],
];
const SEQUENCE_BANK = [
    ['2، 6، 12، 20، 30، ؟','42'],['3، 3، 6، 9، 15، 24، ؟','39'],['4، 9، 19، 39، 79، ؟','159'],
    ['100، 95، 85، 70، 50، ؟','25'],['3، 7، 15، 31، ؟','63'],['1، 8، 27، 64، ؟','125'],
    ['6، 11، 21، 36، 56، ؟','81'],['2، 5، 11، 23، 47، ؟','95'],['1، 2، 6، 24، 120، ؟','720'],
    ['9، 7، 10، 6، 11، 5، ؟','12'],['2، 3، 5، 7، 11، 13، ؟','17'],['81، 27، 9، 3، ؟','1'],
];
const CAPITAL_BANK = [
    ['بوتان','تيمفو'],['منغوليا','أولان باتور'],['قيرغيزستان','بيشكيك'],['طاجيكستان','دوشنبه'],
    ['إستونيا','تالين'],['لاتفيا','ريغا'],['سلوفينيا','ليوبليانا'],['مقدونيا الشمالية','سكوبيه'],
    ['مولدوفا','كيشيناو'],['باراغواي','أسونسيون'],['الإكوادور','كيتو'],['موزمبيق','مابوتو'],
    ['بوتسوانا','غابورون'],['ناميبيا','ويندهوك'],['لاوس','فيينتيان'],['كمبوديا','بنوم بنه'],
];
const ANIME_BANK = [
    ['ما اسم سيف إيتشيغو في بليتش؟','زانغيتسو'],['من الهوكاغي الرابع؟','ميناتو'],
    ['ما اسم والد إيرين في هجوم العمالقة؟','غريشا'],['ما الاسم الحقيقي لكونان؟','سينشي كودو'],
    ['ما اسم وحش الذيول التسعة؟','كوراما'],['من الشينيغامي الذي يرافق لايت؟','ريوك'],
    ['من أخو إدوارد إلريك؟','ألفونس'],['ما اسم كوكب السايان الأصلي؟','فيجيتا'],
    ['من مؤلف ون بيس؟','إييتشيرو أودا'],['ما اسم قرية غارا؟','سونا'],
    ['ما تقنية غوجو ساتورو الدفاعية المشهورة؟','اللانهاية'],['من قائد فرقة الاستطلاع بعد إروين؟','هانجي'],
];
const REVERSE_BANK = ['الاستكشاف','المسؤولية','الاحتمالات','التكنولوجيا','المتسابق','الجاذبية','المستشفى','التوقعات','الملاحظة','الاستقلال'];
const COUNT_BANK = [
    ['المسؤولية مسؤولية المسؤول عن المسؤوليات','م'],['الاستكشاف يستكشف المستكشفون الاستكشافات','ا'],
    ['كتب الكاتب كتابا وكتبت الكاتبة كتبا كثيرة','ك'],['الليل طويل والليل يطول على الساهرين','ل'],
    ['سار المسافر مسافة طويلة وسأل عن المسار','س'],['القمر قريب من القلب في ليالي القمر','ق'],
];
const CIPHER_BANK = ['استكشاف','مكتبات','جاذبيه','مستشفي','احتمال','متسابق','توقعات','ملاحظه','استقلال','تكنولوجيا'];
const MEMORY_BANK = ['7Q4M9X2K8','K9X2Q7M4P','482719365','9M4K7Q2X8P','Z3B8N5V1C6','617483925','P8Q3M7X2K9','4K9X2M7Q5'];
const CHAIN_BANK = [['م','ة',7,'مسؤولية'],['ا','ف',7,'استكشاف'],['ت','ة',5,'تجربة'],['س','ر',5,'ستائر'],['ك','ة',8,'كيميائية'],['ج','ة',6,'جاذبية'],['ن','ة',5,'نهاية'],['م','ف',6,'مستكشف']];

const make = (kind, prompt, answer, accepted, extra) =>
    ({ kind, prompt, answer, accepted, display: answer, points: POINTS[kind] || 25, seconds: SECONDS[kind] || 75, ...(extra || {}) });
const emojiGame = (word, emoji, alts) =>
    make('emoji', String(word).includes('التسلسل') ? word : `أرسل الإيموجي الدقيق لكلمة: *${word}*`, emoji, [emoji]);
const typingGame = (sentence) =>
    make('typing', `انسخوا هذه الجملة كما هي تماماً:\n${sentence}`, sentence, [sentence]);
const oddGame = (options, answer) =>
    make('odd', `ما الكلمة التي لا تنتمي إلى الباقي؟\n${options.join(' • ')}`, answer, [answer], { options: [...options] });
const completeGame = (prompt, answer, alts) =>
    make('complete', prompt, answer, [answer, ...(alts || []).filter(a => a !== answer)]);
const truelieGame = (statement, isTrue) =>
    make('truelie', statement, isTrue ? 'صح' : 'كذب',
        isTrue ? ['صح', 'صحيح', 'حقيقة'] : ['كذب', 'خطأ', 'غلط']);

/**
 * لعبة من البنك المحلي. kind غير معروف أو null أو 'random' = نوع عشوائي.
 * random دالة تُعيد [0,1) أو رقم؛ الافتراضي Math.random.
 */
function makeGame(kind, random) {
    const rnd = typeof random === 'function' ? random
        : (Number.isFinite(random) ? () => random : Math.random);
    const pick = (arr) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(Number(rnd()) * arr.length) || 0))];
    const k = KINDS.includes(kind) ? kind : pick(KINDS);
    if (k === 'emoji') { const [w, e, a] = pick(EMOJI_BANK); return emojiGame(w, e, a); }
    if (k === 'typing') return typingGame(pick(TYPING_BANK));
    if (k === 'odd') { const [o, a] = pick(ODD_BANK); return oddGame(o, a); }
    if (k === 'complete') { const [p, a, alts] = pick(COMPLETE_BANK); return completeGame(p, a, alts); }
    if (k === 'emojiriddle') { const [q,a,alts]=pick(EMOJI_RIDDLE_BANK); return make(k,q,a,[a,...(alts||[])]); }
    if (k === 'scramble') { const w=pick(SCRAMBLE_BANK); const L=[...w]; const sc=[...L.slice(3).reverse(),...L.slice(0,3).reverse()].join(' '); return make(k,`رتب الحروف: *${sc}*`,w,[w]); }
    if (k === 'missing') { const [q,a]=pick(MISSING_BANK); return make(k,`الكلمة الناقصة: *${q}*`,a,[a]); }
    if (k === 'sequence') { const [q,a]=pick(SEQUENCE_BANK); return make(k,q,a,[a]); }
    if (k === 'capital') { const [q,a]=pick(CAPITAL_BANK); return make(k,`ما عاصمة ${q}؟`,a,[a]); }
    if (k === 'anime') { const [q,a]=pick(ANIME_BANK); return make(k,q,a,[a]); }
    if (k === 'reverse') { const w=pick(REVERSE_BANK); const a=[...w].reverse().join(''); return make(k,`اكتب *${w}* معكوسة تماماً`,a,[a]); }
    if (k === 'count') { const [q,ch]=pick(COUNT_BANK); const a=String([...q].filter(x=>x===ch).length); return make(k,`كم مرة يظهر حرف «${ch}» هنا؟\n${q}`,a,[a]); }
    if (k === 'cipher') { const w=pick(CIPHER_BANK); const AB='ابتثجحخدذرزسشصضطظعغفقكلمنهوي'; const code=[...w].map(c=>AB.indexOf(c)+1).join('-'); return make(k,`أ=1، ب=2، ت=3... ي=28. فك: *${code}*`,w,[w]); }
    if (k === 'memory') { const a=pick(MEMORY_BANK); return make(k,`أعد التسلسل كما هو تماماً: *${a}*`,a,[a]); }
    if (k === 'chain') { const [a,b,n,ex]=pick(CHAIN_BANK); return make(k,`كلمة واحدة تبدأ بـ «${a}» وتنتهي بـ «${b}» وطولها ${n} حروف على الأقل`,ex,[],{start:a,end:b,min:n}); }
    const [s, t] = pick(TRUELIE_BANK); return truelieGame(s, t);
}

/* ---------------- فهم الطلب ---------------- */
const NOUN = '(?:لعبه|اللعبه|فعاليه|الفعاليه|فعاليات|نشاط|تحدي|مسابقه)';
const REQUEST_RE = /(?:^|\s)(?:اعملي|اعمل|تعملي|سوي|ابداي|ابديي|ابدي|ابدا|شغلي|جهزي|جيبي|جيب|هاتي|هات|ادينا|اعطينا|العبي|العب|نلعب|خلينا|تعالي|عايزين|عاوزين|دايرين|داير|عايز|عاوز|نريد|اريد|ابغي|بدنا|بدي|ممكن|سمحتي|فضلك|اطلقي|نزلي|ورينا|قولي|حطي|يلا|هيا)(?:\s|$)/;

/**
 * بقية الرسالة بعد «لونا» -> { kind } حيث kind أحد KINDS أو 'random'
 * للطلب العام، أو null إن لم يكن طلب لعبة. لا يختطف الكلام العادي:
 * «احب اللعبة دي» و«أكملي» (تابعي كلامك) و«اللعبة حلوة» كلها null.
 */
function parseGameRequest(rest) {
    const s = normAr(rest).replace(/(?:^|\s)(?:يا\s+)?لونا(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s || s.split(' ').length > 12) return null;
    if (/(?:^|\s)(?:ما|لا|مش|مو)\s+(?:تعملي|تلعبي|نلعب|عايز|عاوز|اريد|بدي|تشغلي|تبدي)(?:\s|$)/.test(s)) return null;
    const req = REQUEST_RE.test(s);
    // رأي أو وصف من دون طلب = كلام عادي، مهما ذُكر اسم لعبة.
    if (!req && /(?:^|\s)(?:احب|بحب|نحب|اكره|بكره|عجبتني|اعجبتني|حلوه|جميله|ممله|صعبه|سهله|رائعه)(?:\s|$)/.test(s)) return null;
    const has = (re) => re.test(s);
    const noun = new RegExp(`(?:^|\\s)${NOUN}(?:\\s|$)`).test(s);
    const listM = s.match(/^(?:قائمه |قايمه )?(?:الفعاليات|فعالياتك|العابك|الالعاب)(?: (\d+))?$/) || s.match(/^(?:الفعاليات|فعالياتك) (\d+)$/);
    if (listM) return { kind: 'list', page: Number(listM[1]) || 1 };
    const KIND_WORDS = [
        ['emojiriddle', /لغز (?:ال)?ايموجي/], ['scramble', /حروف مبعثره|مبعثره|ترتيب حروف/],
        ['missing', /حروف ناقصه|الناقصه|كلمه ناقصه/], ['sequence', /متتاليه|تسلسل ارقام|الرقم التالي/],
        ['capital', /عاصمه|عواصم/], ['anime', /(?:لعبه|فعاليه|سؤال|تحدي) انمي|انمي صعب|انمي للخبراء/],
        ['reverse', /معكوسه|عكس الكلمه/], ['count', /عد الحروف|عد حروف/],
        ['cipher', /شفره|تشفير|فك الشفره/], ['memory', /ذاكره التسلسل|لعبه ذاكره|ذاكره/],
        ['chain', /سلسله كلمات|سلسله/],
    ];
    for (const [k, re] of KIND_WORDS) if (re.test(s) && (noun || req || s.split(' ').length <= 4)) return { kind: k };

    if (has(/(?:^|\s)(?:صح|حقيقه|صدق)\s+(?:(?:ولا|ام|او)\s+)?و?(?:كذب|خطا)(?:\s|$)/)) return { kind: 'truelie' };
    if (has(/(?:سباق|سرعه|تحدي|لعبه|فعاليه)\s+(?:ال\s+)?(?:ال)?كتابه|كتابه\s+سريعه|نسخ\s+(?:ال)?جمله/)
        || (req && has(/(?:^|\s)(?:ال)?كتابه(?:\s|$)/))) return { kind: 'typing' };
    const emojiWord = has(/(?:^|\s)(?:ال)?(?:ايموجي|ايموجيز|emoji)(?:\s|$)|رموز\s+تعبيريه/);
    if (emojiWord && (noun || req || /^(?:ال)?ايموجي$/.test(s))) return { kind: 'emoji' };
    if (has(/كلمه\s+(?:ال)?(?:غريبه|دخيله)|لا\s+ينتمي/)
        || (has(/(?:^|\s)(?:ال)?(?:غريب|دخيل|غريبه|دخيله)(?:\s|$)/) && (noun || req || /^(?:ال)?(?:غريب|دخيل)$/.test(s))))
        return { kind: 'odd' };
    if (has(/(?:اكملي|كملي|اكمل)\s+(?:ال)?(?:مثل|جمله|كلمه|عباره|الامثال)|اكمال\s+(?:ال)?(?:مثل|جمله|كلمه|عباره)|مثل\s+ناقص/)
        || (has(/(?:^|\s)(?:ال)?اكمال(?:\s|$)/) && (noun || req || /^(?:ال)?اكمال$/.test(s))))
        return { kind: 'complete' };

    if (has(new RegExp(`(?:^|\\s)${NOUN}\\s+(?:كيبورد|لوحه\\s+(?:ال)?مفاتيح|كلمات)(?:\\s|$)`))
        || (req && has(/(?:^|\s)كيبورد(?:\s|$)/))) return { kind: 'random' };
    // عام: «لعبة» وحدها، أو طلب صريح للعبة/فعالية، أو «العبي معانا».
    if (/^(?:لعبه|فعاليه|نشاط)(?:\s+(?:جديده|سريعه|الان|بسرعه|تانيه|ثانيه|اخري))?$/.test(s)) return { kind: 'random' };
    if (req && has(/(?:^|\s)(?:لعبه|اللعبه|فعاليه|الفعاليه|فعاليات|نشاط|العاب)(?:\s|$)/)) return { kind: 'random' };
    if (s.split(' ').length <= 5 && has(/(?:^|\s)(?:العبي|العب|نلعب)(?:\s|$)/)) return { kind: 'random' };
    return null;
}

/* ---------------- تصحيح الإجابة ---------------- */
function checkAnswer(game, text) {
    if (!game || !KINDS.includes(game.kind) || !String(text || '').trim()) return false;
    const accepted = Array.isArray(game.accepted) && game.accepted.length ? game.accepted : [game.answer];

    if (game.kind === 'emoji') {
        // تسلسل كامل بالترتيب: لواحق العرض وZWJ تتجاهل، والترتيب لا
        const seq = x => (String(x).match(/\p{Extended_Pictographic}/gu) || []).join('|');
        return !!seq(text) && seq(text) === seq(game.answer);
    }
    if (game.kind === 'memory') return String(text).replace(/\s+/g,'').toUpperCase() === String(game.answer).toUpperCase();
    if (game.kind === 'chain') {
        const w = String(text).trim().split(/\s+/);
        if (w.length !== 1) return false;
        const L=[...w[0].replace(/[^\p{L}]/gu,'')];
        return L.length >= game.min && L[0] === game.start && L[L.length-1] === game.end;
    }
    if (game.kind === 'typing') {
        // مطابقة تامة (الهمزات والترقيم الداخلي كما عُرضت) عدا مسافات
        // مضغوطة وعلامة ترقيم أخيرة اختيارية.
        const clean = (x) => String(x).replace(/\s+/g, ' ').trim().replace(/[.،,؛:!?؟…]+$/u, '').trim();
        return accepted.some(a => clean(text) === clean(a));
    }
    if (game.kind === 'truelie') {
        const tokens = tokensOf(text);
        if (!tokens.length || tokens.length > 6) return false;
        const said = (words) => words.some(w => containsSeq(tokens, tokensOf(w)));
        const t = said(TRUE_WORDS), f = said(FALSE_WORDS);
        if (t === f) return false;   // لا حكم، أو حكمان معاً
        return game.answer === 'صح' ? t : f;
    }
    // odd / complete: الإجابة كاملة، أو واردة في رسالة قصيرة.
    const tokens = tokensOf(text);
    if (!tokens.length) return false;
    if (accepted.some(a => tokensOf(a).join(' ') === tokens.join(' '))) return true;
    if (tokens.length > 5) return false;
    // سرد خيارات أخرى مع الإجابة ليس إجابة (لا فوز بنسخ السؤال).
    if (game.kind === 'odd' && Array.isArray(game.options)
        && game.options.some(o => normAr(o) !== normAr(game.answer) && containsSeq(tokens, tokensOf(o)))) return false;
    return accepted.some(a => containsSeq(tokens, tokensOf(a)));
}

/* ---------------- عناصر من Gemini ---------------- */
const BLOCKED = ['جنس', 'جنسي', 'جنسيه', 'اباحي', 'عاري', 'عاريه', 'ثدي', 'قضيب', 'مهبل',
    'سكس', 'شهوه', 'غبي', 'احمق', 'حقير', 'قذر', 'لعين', 'وغد', 'سافل', 'يلعن', 'الاجابه'];

// نص عربي نظيف بطول معقول، أو null: لا روابط ولا منشن ولا أرقام طويلة
// ولا حروف لاتينية ولا محتوى جنسي/مهين ولا تنسيق واتساب.
function cleanText(v, min, max, allowUnderscore) {
    if (typeof v !== 'string') return null;
    const s = v.replace(/\s+/g, ' ').trim().replace(/^["'«»]+|["'«»]+$/g, '').trim();
    if (s.length < min || s.length > max) return null;
    if (!/[؀-ۿ]/.test(s) || /[A-Za-z]/.test(s) || /[\u0000-\u001f*`~@#]/.test(s)) return null;
    if (!allowUnderscore && s.includes('_')) return null;
    if (/https?:|www\.|\S+\.(?:com|net|org|io|app|me|ly)\b/i.test(s)) return null;
    if (/[0-9٠-٩۰-۹]{5,}/.test(s) || (s.match(/[0-9٠-٩۰-۹]/g) || []).length >= 8) return null;
    const tokens = tokensOf(s);
    if (BLOCKED.some(w => tokens.includes(bare(w)))) return null;
    return s;
}
const wordCount = (s) => s.split(' ').filter(Boolean).length;

/** تعليمة Gemini لنوع واحد: JSON فقط بالحقول التي يقبلها validateAiItem. */
function aiPrompt(kind) {
    if (!KINDS.includes(kind)) return null;
    const common = 'أعد كائن JSON واحداً فقط، من دون Markdown ومن دون أي شرح. '
        + 'العربية الفصحى البسيطة فقط، محتوى عائلي نظيف: لا روابط، لا أرقام طويلة، '
        + 'لا محتوى جنسياً ولا إهانات ولا أسماء أشخاص حقيقيين، ولا تذكر الإجابة داخل نص السؤال.';
    const spec = {
        emoji: 'اختر اسماً عربياً سهلاً شائعاً واحداً له إيموجي واضح لا لبس فيه. '
            + 'الحقول: {"word":"تفاحة","emoji":"🍎"} — word كلمة أو كلمتان بلا إيموجي، وemoji إيموجي واحد فقط.',
        typing: 'اكتب جملة عربية قصيرة سهلة النسخ، من 5 إلى 8 كلمات، بلا علامة ترقيم في آخرها وبلا أرقام. '
            + 'الحقول: {"sentence":"القمر يضيء الطريق في الليل"}',
        odd: 'اصنع أربع كلمات عربية صعبة للغاية لكن عادلة: ثلاث منها من فئة واحدة واضحة وواحدة غريبة عنها بلا لبس. '
            + 'الحقول: {"options":["تفاح","موز","برتقال","سيارة"],"answer":"سيارة"} — answer مكتوبة كما هي في options تماماً.',
        complete: 'اختر مثلاً عربياً نادراً صعباً واحذف منه كلمة واحدة وضع مكانها ____ مرة واحدة. '
            + 'الحقول: {"prompt":"الصبر مفتاح ____","answer":"الفرج","accepted":[]} — answer كلمة أو كلمتان لا تردان في prompt، وaccepted بدائل صحيحة أخرى إن وجدت.',
        truelie: 'اكتب عبارة علمية صعبة للغاية لكن محسومة واحدة يمكن التحقق منها، صحيحة أو خاطئة بوضوح، '
            + 'ليست سؤالاً ولا أمراً متنازعاً عليه ولا خبراً حديثاً. '
            + 'الحقول: {"statement":"الشمس نجم","isTrue":true} — isTrue قيمة منطقية.',
    }[kind];
    return `${spec}\n${common}`;
}

/**
 * تحقق من عنصر Gemini (سلسلة JSON، ولو داخل ```، أو كائن) وأعد لعبة
 * بالشكل الموحّد، أو null عند أي خلل — المستدعي يرجع حينها للبنك المحلي.
 */
function validateAiItem(kind, raw) {
    if (!KINDS.includes(kind)) return null;
    let d = raw;
    if (typeof raw === 'string') {
        const s = raw.replace(/```(?:json)?/gi, '').trim();
        try { d = JSON.parse(s); } catch {
            const a = s.indexOf('{'), b = s.lastIndexOf('}');
            if (a < 0 || b <= a) return null;
            try { d = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
        }
    }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;

    if (kind === 'emoji') {
        const word = cleanText(d.word, 2, 30);
        const emoji = typeof d.emoji === 'string' ? d.emoji.trim() : '';
        if (!word || wordCount(word) > 2 || /\p{Extended_Pictographic}/u.test(word)) return null;
        if (!/\p{Extended_Pictographic}/u.test(emoji) || /[\p{L}\p{N}\s]/u.test(emoji)
            || [...emoji].length > 4) return null;
        return emojiGame(word, emoji, []);
    }
    if (kind === 'typing') {
        const s = cleanText(d.sentence, 12, 80);
        if (!s || wordCount(s) < 3 || wordCount(s) > 10 || /\p{Extended_Pictographic}/u.test(s)) return null;
        return typingGame(s.replace(/[ً-ٰٟـ]/g, '').replace(/[.،,؛:!?؟…]+$/u, '').trim());
    }
    if (kind === 'odd') {
        if (!Array.isArray(d.options) || d.options.length !== 4) return null;
        const options = d.options.map(o => cleanText(o, 2, 25));
        const answer = cleanText(d.answer, 2, 25);
        if (options.some(o => !o) || !answer) return null;
        if (new Set(options.map(o => tokensOf(o).join(' '))).size !== 4) return null;
        const shown = options.find(o => tokensOf(o).join(' ') === tokensOf(answer).join(' '));
        return shown ? oddGame(options, shown) : null;
    }
    if (kind === 'complete') {
        let prompt = cleanText(d.prompt, 8, 120, true);
        const answer = cleanText(d.answer, 2, 30);
        if (!prompt || !answer || wordCount(answer) > 3) return null;
        prompt = prompt.replace(/\.{3,}|…/g, '____').replace(/_{3,}/g, '____');
        if ((prompt.match(/____/g) || []).length !== 1) return null;
        if (containsSeq(tokensOf(prompt), tokensOf(answer))) return null;   // تسريب
        let alts = [];
        if (d.accepted != null) {
            if (!Array.isArray(d.accepted) || d.accepted.length > 4) return null;
            alts = d.accepted.map(a => cleanText(a, 2, 30));
            if (alts.some(a => !a || wordCount(a) > 3)) return null;
        }
        return completeGame(prompt, answer, alts);
    }
    // truelie
    const statement = cleanText(d.statement, 10, 140);
    if (!statement || /[؟?]\s*$/.test(statement)) return null;
    if (/^(?:صح|كذب|حقيقه|خطا)(?:\s|$)/.test(normAr(statement))) return null;   // تسريب
    let isTrue = null;
    if (typeof d.isTrue === 'boolean') isTrue = d.isTrue;
    else if (typeof d.answer === 'boolean') isTrue = d.answer;
    else if (typeof d.answer === 'string') {
        const a = normAr(d.answer);
        if (TRUE_WORDS.some(w => normAr(w) === a) || a === 'true') isTrue = true;
        else if (FALSE_WORDS.some(w => normAr(w) === a) || a === 'false') isTrue = false;
    }
    return isTrue == null ? null : truelieGame(statement.replace(/[.]+$/u, '').trim(), isTrue);
}

/* ---------------- نص الإعلان ---------------- */
/** نص واتساب جاهز: عنوان وسؤال وطريقة الإجابة والوقت و10 نقاط. */
function gameIntro(game, seconds) {
    if (!game || !KINDS.includes(game.kind)) return '';
    const n = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 30;
    const unit = n >= 3 && n <= 10 ? 'ثوانٍ' : 'ثانية';
    return `*${TITLES[game.kind]}*
${game.prompt}
${HOW[game.kind]} لديكم ${n} ${unit}، والفائز ${game.points || 25} نقطة. التلميح بأداة .تلميح فقط.`;
}

const ACTIVITY_LIST = [
    '🎭 *فعاليات لونا 1/2 — صعبة للغاية*\nلونا لعبة ايموجي\nلونا لغز ايموجي\nلونا سباق كتابة\nلونا الغريب\nلونا أكملي المثل\nلونا صح ولا كذب\nلونا حروف مبعثرة\nلونا حروف ناقصة\nلونا فعالياتك 2',
    '🔐 *فعاليات لونا 2/2 — صعبة للغاية*\nلونا متتالية\nلونا عاصمة\nلونا أنمي صعب\nلونا معكوسة\nلونا عد الحروف\nلونا شفرة\nلونا ذاكرة\nلونا سلسلة كلمات\nلونا فعالية = عشوائية من الكل',
];
module.exports = { KINDS, ACTIVITY_LIST, POINTS, SECONDS, parseGameRequest, makeGame, checkAnswer, validateAiItem, aiPrompt, gameIntro };
