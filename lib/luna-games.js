'use strict';
/**
 * فعاليات لوحة مفاتيح للونا (2026-12-12): إيموجي، سباق كتابة، الكلمة
 * الغريبة، أكمل المثل، صح أم كذب.
 * وحدة خالصة: لا إرسال ولا نقاط ولا مؤقّتات هنا — المستدعي يملك الجلسة
 * والمؤقّت ومنح النقاط. كل النصوص بالعربية الفصحى البسيطة.
 * الشكل الموحّد للعبة: { kind, prompt, answer, accepted, display }
 * وdisplay هو answer نفسه (سلسلة جاهزة للإعلان)، وodd تضيف options.
 */

const KINDS = ['emoji', 'typing', 'odd', 'complete', 'truelie'];

const TITLES = {
    emoji: '🎭 لعبة الإيموجي',
    typing: '⌨️ سباق الكتابة',
    odd: '🧩 الكلمة الغريبة',
    complete: '📜 أكمل المثل',
    truelie: '🤔 صح أم كذب؟',
};
const HOW = {
    emoji: 'أول من يرسل الإيموجي الصحيح يفوز.',
    typing: 'انسخوا الجملة كما هي تماماً، وأسرع نسخة صحيحة تفوز.',
    odd: 'اكتبوا الكلمة التي لا تنتمي إلى الباقي.',
    complete: 'اكتبوا الكلمة الناقصة فقط.',
    truelie: 'أجيبوا بـ *صح* أو *كذب* فقط.',
};
const TRUE_WORDS = ['صح', 'صحيح', 'صحيحة', 'حقيقة', 'حقيقي'];
const FALSE_WORDS = ['كذب', 'خطأ', 'غلط', 'كاذب', 'خاطئ'];
const NEGATORS = new Set(['ما', 'لا', 'مش', 'مو', 'ليس', 'ليست', 'غير']);

/* ---------------- تطبيع ومطابقة ---------------- */
// تطبيع عربي للمطابقة فقط (لا يُعرض): بلا تشكيل ولا ترقيم، وهمزات موحّدة.
function normAr(s) {
    return String(s == null ? '' : s)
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
    ['تفاحة', '🍎', ['🍏']], ['سيارة', '🚗', ['🚙']], ['قلب أحمر', '❤️', []],
    ['هلال', '🌙', []], ['شمس', '☀️', ['🌞']], ['نار', '🔥', []],
    ['قطة', '🐱', ['🐈']], ['كتاب مفتوح', '📖', []], ['كرة قدم', '⚽', []],
    ['طائرة', '✈️', []], ['موزة', '🍌', []], ['مفتاح', '🔑', ['🗝️']],
    ['نجمة', '⭐', ['🌟']], ['قهوة', '☕', []], ['فراشة', '🦋', []],
    ['منبّه', '⏰', []],
];
const TYPING_BANK = [
    'القمر يضيء الطريق في الليل',
    'العلم في الصغر كالنقش على الحجر',
    'من جد وجد ومن زرع حصد',
    'الوقت كالسيف إن لم تقطعه قطعك',
    'الصديق وقت الضيق يظهر معدنه',
    'البحر هادئ والسماء صافية اليوم',
    'القراءة غذاء العقل والروح معا',
    'الابتسامة مفتاح القلوب المغلقة',
    'السفر متعة وفائدة لا تنسى',
    'النجاح ثمرة الصبر والعمل المتواصل',
    'القهوة في الصباح لها طعم آخر',
    'الكلمة الطيبة صدقة لا تكلف شيئا',
];
// [الخيارات, الغريبة]
const ODD_BANK = [
    [['تفاح', 'موز', 'برتقال', 'سيارة'], 'سيارة'],
    [['قط', 'كلب', 'أسد', 'طاولة'], 'طاولة'],
    [['أحمر', 'أزرق', 'أخضر', 'سريع'], 'سريع'],
    [['قلم', 'دفتر', 'مسطرة', 'تفاحة'], 'تفاحة'],
    [['شمس', 'قمر', 'نجم', 'بحر'], 'بحر'],
    [['مدرسة', 'مستشفى', 'مكتبة', 'برتقال'], 'برتقال'],
    [['كرسي', 'سرير', 'خزانة', 'مطر'], 'مطر'],
    [['طائرة', 'قطار', 'سفينة', 'شجرة'], 'شجرة'],
    [['ذهب', 'فضة', 'حديد', 'خشب'], 'خشب'],
    [['عين', 'أذن', 'أنف', 'قلم'], 'قلم'],
    [['يناير', 'مارس', 'يونيو', 'الاثنين'], 'الاثنين'],
    [['سباحة', 'جري', 'ملاكمة', 'طبخ'], 'طبخ'],
];
// [المثل مع ____, الإجابة, بدائل مقبولة إضافية] — الإجابة لا ترد في النص
const COMPLETE_BANK = [
    ['العلم في الصغر كالنقش على ____', 'الحجر', []],
    ['من حفر حفرة لأخيه وقع ____', 'فيها', []],
    ['الوقت كالسيف إن لم تقطعه ____', 'قطعك', []],
    ['خير الكلام ما قلّ و____', 'دلّ', ['دل', 'ودل']],
    ['الصبر مفتاح ____', 'الفرج', []],
    ['من جدّ ____ ومن زرع حصد', 'وجد', []],
    ['يد واحدة لا ____', 'تصفّق', ['تصفق']],
    ['القناعة كنز لا ____', 'يفنى', []],
    ['ربّ صدفة خير من ألف ____', 'ميعاد', []],
    ['من طلب العلا سهر ____', 'الليالي', []],
    ['الكذب حبله ____', 'قصير', []],
    ['الجار قبل ____', 'الدار', []],
    ['اتّقِ شرّ من أحسنت ____', 'إليه', []],
];
// [العبارة, هل هي صحيحة]
const TRUELIE_BANK = [
    ['الشمس نجم', true],
    ['القمر يضيء من نفسه ولا يعكس ضوء الشمس', false],
    ['الماء يغلي عند مئة درجة مئوية عند سطح البحر', true],
    ['للعنكبوت ست أرجل', false],
    ['المحيط الهادئ أكبر محيطات الأرض', true],
    ['الخفاش طائر', false],
    ['قلب الإنسان يضخّ الدم إلى أنحاء الجسم', true],
    ['الذهب الخالص ينجذب بقوة إلى المغناطيس', false],
    ['النبات يحتاج إلى ضوء الشمس ليصنع غذاءه', true],
    ['الصوت ينتقل في الفراغ', false],
    ['الحوت الأزرق أكبر حيوان معروف على الأرض', true],
    ['كثافة الثلج أكبر من كثافة الماء السائل', false],
];

const make = (kind, prompt, answer, accepted, extra) =>
    ({ kind, prompt, answer, accepted, display: answer, ...(extra || {}) });
const emojiGame = (word, emoji, alts) =>
    make('emoji', `أرسلوا الإيموجي المناسب لكلمة: *${word}*`, emoji, [emoji, ...(alts || [])]);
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
        const t = stripVs(text);
        return accepted.some(e => e && t.includes(stripVs(e)));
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
        emoji: 'اختر اسماً عربياً شائعاً واحداً له إيموجي واضح لا لبس فيه. '
            + 'الحقول: {"word":"تفاحة","emoji":"🍎"} — word كلمة أو كلمتان بلا إيموجي، وemoji إيموجي واحد فقط.',
        typing: 'اكتب جملة عربية قصيرة سهلة النسخ، من 5 إلى 8 كلمات، بلا علامة ترقيم في آخرها وبلا أرقام. '
            + 'الحقول: {"sentence":"القمر يضيء الطريق في الليل"}',
        odd: 'اصنع أربع كلمات عربية: ثلاث منها من فئة واحدة واضحة وواحدة غريبة عنها بلا لبس. '
            + 'الحقول: {"options":["تفاح","موز","برتقال","سيارة"],"answer":"سيارة"} — answer مكتوبة كما هي في options تماماً.',
        complete: 'اختر مثلاً عربياً مشهوراً واحذف منه كلمة واحدة وضع مكانها ____ مرة واحدة. '
            + 'الحقول: {"prompt":"الصبر مفتاح ____","answer":"الفرج","accepted":[]} — answer كلمة أو كلمتان لا تردان في prompt، وaccepted بدائل صحيحة أخرى إن وجدت.',
        truelie: 'اكتب عبارة علمية أو عامة واحدة يمكن التحقق منها، صحيحة أو خاطئة بوضوح، '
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
    return `*${TITLES[game.kind]}*\n\n${game.prompt}\n\n👉 ${HOW[game.kind]}\n`
        + `⏱️ لديكم ${n} ${unit} • 🏆 الفائز الأول يحصل على 10 نقاط`;
}

module.exports = { KINDS, parseGameRequest, makeGame, checkAnswer, validateAiItem, aiPrompt, gameIntro };
