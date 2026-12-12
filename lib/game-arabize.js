'use strict';
// ── تعريب ملفات لغة الألعاب ─────────────────────────────────────────────────
// وحدة مستقلة تماماً: بلا أي تبعية، وبلا شبكة، وبلا كتابة على القرص، وبلا
// احتفاظ بأي شيء بعد انتهاء الاستدعاء (لا cache ولا سجلات ولا محتوى في
// التقرير). المترجم يُحقن من البوت (Gemini مثلاً) فالوحدة لا تعرف أي مزود.
//
// الحد الصريح: لا ZIP ولا APK ولا أي أرشيف أو صيغة ثنائية هنا — الوحدة
// تعرّب ملف لغة نصياً واحداً فقط، وفكّ الأرشيفات/إعادة حزمها خارج نطاقها.
//
// ── API ─────────────────────────────────────────────────────────────────────
//   const { arabizeFile, arabizeText, LIMITS, SUPPORTED_EXTENSIONS } =
//       require('./lib/game-arabize');
//
//   const r = await arabizeFile({
//       fileName: 'strings.json',        // الاسم فقط يحدد الصيغة من الامتداد
//       buffer,                          // Buffer (أو Uint8Array)
//       translate,                       // async (strings[], meta) => strings[]
//       // اختياري: limits: { maxBytes, maxStrings, maxStringChars,
//       //                    batchStrings, batchChars },
//       //          csvHeader: true (الافتراضي — أول صف مفاتيح لا يُترجم),
//       //          propertiesUnicodeEscape: false (true = \uXXXX لجافا القديمة)
//   });
//   // نجاح:  { ok:true, format, fileName, outputFileName:'strings.ar.json',
//   //          buffer, text, report }
//   // فشل متوقَّع (لا يرمي): { ok:false, code, error:'رسالة عربية', report }
//   //   code: UNSUPPORTED_FORMAT | UNSUPPORTED_ARCHIVE | TOO_LARGE |
//   //         TOO_MANY_STRINGS | CORRUPT | INVALID_ENCODING | BINARY |
//   //         NO_TRANSLATOR | TRANSLATE_FAILED | BAD_INPUT
//
//   const t = await arabizeText({ text, translate });  // أو arabizeText(text, translate)
//   // { ok:true, text, report } — سطراً سطراً مثل TXT، بلا فحص "نص آلي".
//
// عقد translate: يستلم مصفوفة سلاسل (دفعة واحدة) ويعيد مصفوفة بنفس الطول
// والترتيب، سلسلة مترجمة مقابل كل مدخلة. داخل السلاسل توكنات حماية بشكل
// [[AW_TOKEN_0]] — على تعليمات المزود في البوت أن تطلب إبقاءها حرفياً كما هي
// (كل توكن مرة واحدة). meta = { format, batchIndex, batchCount } للعلم فقط.
// أي سلسلة راجعة بتوكن مفقود/مكرر/مجهول، أو فارغة، أو فيها محارف تحكم أو
// backslash خام، أو أطول بجنون: تُرفض وحدها وتبقى الأصلية مكانها (تقرير،
// لا كسر للملف). دفعة ترمي أو تعيد شكلاً خاطئاً: تبقى أصلية وتكمل باقي
// الدفعات؛ فإن فشلت كل الدفعات فالنتيجة ok:false بدل ملف غير مترجم متنكّر.
//
// report = { format, stringsFound, uniqueStrings, translatedStrings,
//            fallbackStrings, skippedStrings, batches, providerFailures,
//            partial, fallbackReasons:{سبب:عدد}, skippedReasons:{سبب:عدد} }
//   stringsFound/skippedStrings بعدد المواضع، والباقي بعدد السلاسل الفريدة
//   (التكرارات تُترجم مرة واحدة). التقرير أعداد فقط — لا محتوى فيه أبداً.
//   على البوت أن ينظر في translatedStrings وpartial قبل ادّعاء النجاح الكامل.
//
// ── ما يُحمى بتوكن قبل الترجمة ويُتحقق بعده ─────────────────────────────────
// {name} و{0} و{0:F2} و{{name}} و${VAR} و$VAR و$1، وprintf مثل %s و%d
// و%1$d و%.2f و%%، والروابط والبريد والمسارات ذات الامتداد، ووسوم <color=red>
// وBBCode مثل [b] و[color=red]، وكيانات &amp;، وتسلسلات الهرب \n و\t وأكواد
// RPG Maker مثل \V[1]، والأسطر والتابات الفعلية داخل السلسلة، وألوان #FF0000،
// والأرقام (5 و1,000 و3.14 و10:30 و100%). المسافات في أول السلسلة وآخرها تبقى
// خارج الترجمة أصلاً. النص العربي أصلاً، وما لا حروف فيه خارج التوكنات،
// لا يُرسل للمزود.
//
// نص "آلي" على الأرجح (menu.start وplayer_name وicon.png وen-US و@string/x
// وUUID...) وقيم مفاتيح آلية (id/path/icon/url/font...) تُترك كما هي، في
// الملفات كلها — كسر معرّف أسوأ من ترك كلمة بلا ترجمة. PO والنص الصريح
// (arabizeText) مستثنيان لأن النص فيهما مصدر ترجمة معلن.
//
// ── الصيغ وحدودها بصدق ──────────────────────────────────────────────────────
// TXT: سطراً سطراً، نهايات الأسطر كما هي. فقرة ملفوفة على أسطر تُترجم أسطراً.
// JSON: قيم نصية فقط، لا مفاتيح أبداً. مسح حرفي بعد تحقق JSON.parse، فالتنسيق
//   والأرقام (1.0 والأعداد الضخمة) وترتيب المفاتيح وحتى المفاتيح المكررة تبقى
//   بايتاً ببايت خارج السلاسل المترجمة. ملف تالف = رفض كامل قبل أي ترجمة.
// CSV: اقتباس RFC 4180 (فواصل وأسطر و"" داخل الحقول)، كشف الفاصل , أو ; أو
//   تاب من أول صف. أول صف ترويسة لا يُترجم افتراضياً (csvHeader:false لغير
//   ذلك) وأعمدة id/key/path... تُترك. صفوف متفاوتة الطول تمر كما هي.
// XML: نص العناصر وCDATA وسمات آمنة محددة فقط (text/label/title/hint/
//   tooltip/description/placeholder/caption/message/prompt/alt/summary/
//   contentDescription/displayName... ولو بمقدمة android:) — name وid وباقي
//   السمات لا تُلمس، فملفات Android strings.xml آمنة. التعليقات وPI وDOCTYPE
//   كما هي، والتوازن/الجذر الواحد/الكيانات تُتحقق وإلا رفض. كيان غير معروف
//   يترك سلسلته كما هي. نص مختلط (Hello <b>x</b> again) يُترجم عقدة عقدة.
//   عناصر script/style/id/path... لا تُترجم. أسماء وسوم ASCII فقط.
// INI: قيم فقط؛ الأقسام والتعليقات الكاملة والمفاتيح كما هي، والاقتباس محفوظ.
//   تعليق آخر السطر لا يُفصل عن القيمة (يُترجم معها)، وبلا أسطر امتداد.
// PROPERTIES: key=value أو key: value أو key value، تعليقات # و! كما هي،
//   \uXXXX تُفك قبل الترجمة وتسلسلات \n وغيرها محمية. إدخال ممتد بـ\ آخر
//   السطر يُترك كاملاً كما هو. الناتج UTF-8 عربي مرئي (Java 9+) إلا إن طُلب
//   propertiesUnicodeEscape. مفتاح فيه هرب \= يُترك سطره كما هو.
// PO: msgid إلى msgstr مع msgctxt والتعليقات والمتقادم #~ كما هي، والترويسة
//   تُحدَّث Language: ar وcharset=UTF-8 فقط. علم fuzzy يُزال عما تُرجم فعلاً
//   (وإلا تجاهله gettext). msgstr عربي أصلاً يُترك. الجمع: msgstr[0] من
//   المفرد وباقي الصيغ الموجودة من msgid_plural — هذه ليست صيغ الجمع العربية
//   الست، تحتاج مراجعة بشرية. الناتج msgstr في سطر واحد بهرب صحيح.
//
// الترميز: UTF-8 (بـBOM أو بدونه) وUTF-16LE/BE بـBOM، والناتج بنفس الترميز.
// غير ذلك (Windows-1256 مثلاً) يُرفض بدل تخمين يفسد النص.
//
// الحدود الافتراضية: 512KB، و1000 سلسلة فريدة (تجاوزها رفض قبل المزود، لا
// قصّ صامت)، و4000 محرف للسلسلة (الأطول تبقى أصلية مع تقرير)، ودفعات 30
// سلسلة / 10000 محرف.

const LIMITS = Object.freeze({
    maxBytes: 512 * 1024,
    maxStrings: 1000,
    maxStringChars: 4000,
    batchStrings: 30,
    batchChars: 10000,
});

const SUPPORTED_EXTENSIONS = Object.freeze(['txt', 'json', 'csv', 'xml', 'ini', 'po', 'properties']);
const ARCHIVE_EXTENSIONS = new Set(['zip', 'apk', 'aab', 'rar', '7z', 'tar', 'gz', 'jar', 'ipa', 'exe', 'dll', 'bin', 'dat', 'pak', 'assets', 'bundle']);

class ArabizeError extends Error {
    constructor(code, message) { super(message); this.code = code; }
}
function corrupt(what) { return new ArabizeError('CORRUPT', `الملف تالف أو غير صالح: ${what}`); }

// ── حماية التوكنات ──────────────────────────────────────────────────────────
// الترتيب مهم: الرابط قبل الرقم، و%% وprintf قبل الرقم، والهرب قبل غيره.
const PROTECT_RE = new RegExp([
    String.raw`[A-Za-z][A-Za-z0-9+.-]*://[^\s<>"')\]]+`,          // رابط بمخطط
    String.raw`www\.[^\s<>"')\]]+`,
    String.raw`[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}`,   // بريد
    String.raw`[A-Za-z]:\\[^\s<>"']+`,                            // مسار ويندوز
    String.raw`(?:\.{0,2}/)?(?:[\w.-]+/)+[\w.-]*\.[A-Za-z0-9]{1,5}\b`, // مسار بامتداد
    String.raw`&(?:#\d+|#x[0-9A-Fa-f]+|[A-Za-z]{2,10});`,         // كيان
    String.raw`</?[A-Za-z][^<>]*>`,                               // وسم <color=red>
    String.raw`\[/?[A-Za-z][\w-]*(?:=[^\]]*)?\]`,                 // BBCode / [E]
    String.raw`\{\{[^{}]+\}\}`,                                   // {{name}}
    String.raw`\$\{[^{}]+\}`,                                     // ${VAR}
    String.raw`\{[A-Za-z0-9_][^{}]*\}`,                           // {name} {0:F2}
    String.raw`%%`,
    String.raw`%(?:\d+\$)?[-+0#]*(?:\d+|\*)?(?:\.\d+)?[diouxXeEfFgGaAcspn]`, // %s %1$d
    String.raw`\$[A-Za-z_][A-Za-z0-9_]*`,                         // $VAR
    String.raw`\$\d+`,
    String.raw`\\[A-Za-z]\[[^\]]*\]`,                             // \V[1] \C[3]
    String.raw`\\.`,                                              // \n \t \" إلخ
    String.raw`#(?:[0-9A-Fa-f]{8}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{3,4})\b`, // لون
    String.raw`\r\n|[\r\n\t]`,                                    // أسطر/تابات فعلية
    String.raw`\d+(?:[.,:/]\d+)*(?:%(?![A-Za-z]))?`,              // أرقام
].join('|'), 'g');

function protectString(core) {
    // بادئة لا توجد في النص أصلاً، فلا يتصادم توكن مع محتوى حقيقي.
    let salt = '';
    while (core.includes(`[[AW${salt}_TOKEN_`)) salt += 'X';
    const tokens = [];
    const text = core.replace(PROTECT_RE, (m) => {
        const token = `[[AW${salt}_TOKEN_${tokens.length}]]`;
        tokens.push({ token, original: m });
        return token;
    });
    let bare = text;
    for (const t of tokens) bare = bare.split(t.token).join(' ');
    return { text, tokens, bare };
}

function lettersOf(s) { return s.match(/\p{L}/gu) || []; }
function isArabicOnly(value) {
    const letters = lettersOf(protectString(String(value)).bare);
    return letters.length > 0 && letters.every((ch) => /\p{Script=Arabic}/u.test(ch));
}

// نص آلي على الأرجح: بلا مسافات دائماً، فجملة حقيقية لا تقع فيه.
function isMachineString(core) {
    if (/\s/.test(core)) return false;
    return /^[@?][\w.\/:]+$/.test(core)                                   // @string/x ?attr/y
        || /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(core)
        || /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(core)
        || /^[a-z]{2,3}[-_][A-Za-z]{2}$/.test(core)                      // en-US
        || /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(core)                    // MENU_START
        || /^[a-z0-9]+(_[a-z0-9]+)+$/.test(core)                         // player_name
        || /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/.test(core)                    // menu.start icon.png
        || /^[\w-]+\.(png|jpe?g|gif|webp|svg|mp3|ogg|wav|ttf|otf|json|xml|txt|scene|prefab|mat|shader|fbx|obj|anim|mp4)$/i.test(core)
        || /^[A-Za-z]:\\/.test(core) || /^\.{0,2}\//.test(core)
        || /\/.*\//.test(core) || /[\/\\][^\/\\]*\.[A-Za-z0-9]{1,5}$/.test(core);
}

const MACHINE_KEYS = new Set([
    'id', 'key', 'code', 'uuid', 'guid', 'locale', 'lang', 'languagecode',
    'icon', 'image', 'sprite', 'texture', 'sound', 'audio', 'music', 'path',
    'file', 'filename', 'url', 'src', 'font', 'color', 'colour', 'class',
    'script', 'scene', 'prefab', 'animation', 'shader', 'material', 'mesh',
    'version', 'hash', 'checksum', 'format', 'encoding', 'mime', 'extension', 'type',
    'ids', 'keys', 'icons', 'images', 'sprites', 'textures', 'sounds', 'paths',
    'files', 'urls', 'fonts', 'scripts', 'scenes', 'animations',
]);
function isMachineKey(rawKey) {
    if (!rawKey) return false;
    const last = String(rawKey).trim().split(/[.\/]/).pop();
    if (MACHINE_KEYS.has(last.toLowerCase())) return true;
    // playerId / icon_path / assetURL — بحدّ كلمة، فلا تقع monkey ولا valid.
    return /[_-](id|path|url|file|icon|key|uuid)$/i.test(last)
        || /(Id|ID|Path|Url|URL|File|Icon|Key|Uuid|UUID)$/.test(last);
}

// ── جامع السلاسل + الترجمة بالدفعات ─────────────────────────────────────────
function newReport(format) {
    return {
        format, stringsFound: 0, uniqueStrings: 0, translatedStrings: 0,
        fallbackStrings: 0, skippedStrings: 0, batches: 0, providerFailures: 0,
        partial: false, fallbackReasons: {}, skippedReasons: {},
    };
}
function bump(obj, key) { obj[key] = (obj[key] || 0) + 1; }

class Collector {
    constructor(limits, report) {
        this.limits = limits; this.report = report;
        this.entries = []; this.byValue = new Map();
    }
    noteSkipped(reason) {
        this.report.stringsFound++; this.report.skippedStrings++;
        bump(this.report.skippedReasons, reason);
    }
    // يعيد مرجعاً إن كانت السلسلة قابلة للترجمة، وإلا null (وتبقى الأصلية).
    add(value, opts = {}) {
        this.report.stringsFound++;
        const skip = (reason) => { this.report.skippedStrings++; bump(this.report.skippedReasons, reason); return null; };
        const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(String(value));
        const [, prefix, core, suffix] = m;
        if (!core) return skip('empty');
        if (core.length > this.limits.maxStringChars) { this.report.partial = true; return skip('too_long'); }
        if (opts.machine !== false && isMachineString(core)) return skip('machine_string');
        const p = protectString(core);
        const letters = lettersOf(p.bare);
        if (!letters.length) return skip('no_letters');
        if (letters.every((ch) => /\p{Script=Arabic}/u.test(ch))) return skip('already_arabic');
        const existing = this.byValue.get(value);
        if (existing) return existing;
        if (this.entries.length >= this.limits.maxStrings) {
            throw new ArabizeError('TOO_MANY_STRINGS',
                `الملف فيه أكثر من ${this.limits.maxStrings} سلسلة فريدة — قسّمه أو ارفع الحد.`);
        }
        const entry = {
            index: this.entries.length, value, prefix, suffix,
            protectedText: p.text, tokens: p.tokens, result: null,
        };
        this.entries.push(entry); this.byValue.set(value, entry);
        return entry;
    }
}

function verifyTranslated(entry, out) {
    if (typeof out !== 'string') return 'not_string';
    if (!out.trim()) return 'empty';
    // الأسطر والتابات والهرب الأصلية كلها توكنات، فأي خام منها هنا من اختراع المزود.
    if (/[\\\u0000-\u001F\u007F]/.test(out)) return 'control_chars';
    if (out.length > Math.max(200, entry.protectedText.length * 6)) return 'too_long_output';
    for (const t of entry.tokens) {
        if (out.split(t.token).length !== 2) return 'token_mismatch'; // مفقود أو مكرر
    }
    const known = new Set(entry.tokens.map((t) => t.token));
    for (const found of out.match(/\[\[AWX*_TOKEN_\d+\]\]/g) || []) {
        if (!known.has(found)) return 'token_mismatch';
    }
    if (/\[\[AW/.test(out.replace(/\[\[AWX*_TOKEN_\d+\]\]/g, ''))) return 'token_mismatch';
    return null;
}

async function translateAll(collector, translate, format, report) {
    const entries = collector.entries;
    report.uniqueStrings = entries.length;
    if (!entries.length) return;
    if (typeof translate !== 'function') {
        throw new ArabizeError('NO_TRANSLATOR', 'لا يوجد مترجم محقون (translate).');
    }
    const { batchStrings, batchChars } = collector.limits;
    const batches = [];
    let cur = [], chars = 0;
    for (const e of entries) {
        if (cur.length && (cur.length >= batchStrings || chars + e.protectedText.length > batchChars)) {
            batches.push(cur); cur = []; chars = 0;
        }
        cur.push(e); chars += e.protectedText.length;
    }
    if (cur.length) batches.push(cur);
    report.batches = batches.length;

    const fallback = (entry, reason) => {
        entry.result = { text: entry.value, translated: false };
        report.fallbackStrings++; bump(report.fallbackReasons, reason); report.partial = true;
    };
    for (let b = 0; b < batches.length; b++) {
        const batch = batches[b];
        let out = null;
        try {
            out = await translate(batch.map((e) => e.protectedText),
                { format, batchIndex: b, batchCount: batches.length });
        } catch (e) { out = null; }
        if (!Array.isArray(out) || out.length !== batch.length) {
            report.providerFailures++;
            for (const e of batch) fallback(e, 'provider_failure');
            continue;
        }
        batch.forEach((entry, i) => {
            const bad = verifyTranslated(entry, out[i]);
            if (bad) { fallback(entry, bad); return; }
            let text = out[i].trim();
            for (const t of entry.tokens) text = text.split(t.token).join(t.original);
            entry.result = { text: entry.prefix + text + entry.suffix, translated: true };
            report.translatedStrings++;
        });
    }
    if (report.providerFailures === batches.length) {
        const e = new ArabizeError('TRANSLATE_FAILED', 'فشل مزود الترجمة في كل الدفعات — لم يُنتج ملف.');
        e.report = report;
        throw e;
    }
}

// مقطع ناتج: نص حرفي، أو دالة تستلم get(entry) بعد الترجمة.
function renderSegments(segments) {
    const get = (entry) => entry.result || { text: entry.value, translated: false };
    return segments.map((s) => (typeof s === 'function' ? s(get) : s)).join('');
}
// سلسلة مترجمة بترميز الصيغة، أو الأصل الحرفي بايتاً ببايت عند أي رجوع.
function seg(entry, originalLiteral, encode) {
    return (get) => { const r = get(entry); return r.translated ? encode(r.text) : originalLiteral; };
}

function splitLines(text) {
    const lines = [];
    const re = /([^\r\n]*)(\r\n|\n|\r|$)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
        if (m[0] === '') break;
        lines.push({ content: m[1], eol: m[2] });
        if (m[2] === '') break;
    }
    return lines;
}

// ── TXT ─────────────────────────────────────────────────────────────────────
function parseTxt(text, collector, options) {
    const segments = [];
    for (const line of splitLines(text)) {
        const entry = line.content.trim() ? collector.add(line.content, { machine: options._machine }) : null;
        if (entry) segments.push(seg(entry, line.content, (t) => t));
        else segments.push(line.content);
        segments.push(line.eol);
    }
    return segments;
}

// ── JSON ────────────────────────────────────────────────────────────────────
function parseJson(text, collector) {
    try { JSON.parse(text); } catch (e) { throw corrupt('JSON غير صالح'); }
    const segments = [];
    let i = 0;
    // مكدس سياق: مفتاح القيمة هو مفتاح كائنها، أو المفتاح الذي أُسندت إليه
    // مصفوفتها — فلا يلوّث id داخل عنصرٍ ما بعده من نصوص المصفوفة.
    const stack = [];
    const contextKey = () => {
        const top = stack[stack.length - 1];
        return top ? (top.type === 'obj' ? top.currentKey : top.key) : null;
    };
    const scanStructure = (chunk) => {
        for (const c of chunk) {
            if (c === '{') stack.push({ type: 'obj', currentKey: null });
            else if (c === '[') stack.push({ type: 'arr', key: contextKey() });
            else if (c === '}' || c === ']') stack.pop();
        }
    };
    while (i < text.length) {
        const q = text.indexOf('"', i);
        if (q === -1) { segments.push(text.slice(i)); break; }
        scanStructure(text.slice(i, q));
        segments.push(text.slice(i, q));
        let j = q + 1;
        while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
        const literal = text.slice(q, j + 1);
        // في JSON صالح: السلسلة مفتاح إن كان أول غير مسافة بعدها ':' — لا غير.
        let k = j + 1;
        while (k < text.length && /\s/.test(text[k])) k++;
        if (text[k] === ':') {
            const top = stack[stack.length - 1];
            if (top && top.type === 'obj') top.currentKey = JSON.parse(literal);
            segments.push(literal);
        } else if (isMachineKey(contextKey())) {
            if (JSON.parse(literal).trim()) collector.noteSkipped('machine_key');
            segments.push(literal);
        } else {
            const value = JSON.parse(literal);
            const entry = value.trim() ? collector.add(value) : null;
            segments.push(entry ? seg(entry, literal, (t) => JSON.stringify(t)) : literal);
        }
        i = j + 1;
    }
    return segments;
}

// ── CSV ─────────────────────────────────────────────────────────────────────
function detectDelimiter(text) {
    const counts = { ',': 0, ';': 0, '\t': 0 };
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '"') { if (text[i + 1] === '"' && inQuotes) i++; else inQuotes = !inQuotes; }
        else if (!inQuotes && (c === '\n' || c === '\r')) break;
        else if (!inQuotes && c in counts) counts[c]++;
    }
    return Object.keys(counts).reduce((a, b) => (counts[b] > counts[a] ? b : a), ',');
}

function parseCsvRows(text, delim) {
    const rows = [];
    let i = 0;
    while (i < text.length) {
        const fields = [];
        let eol = '';
        for (;;) {
            const start = i;
            let value = '', quoted = false;
            if (text[i] === '"') {
                quoted = true; i++;
                for (;;) {
                    if (i >= text.length) throw corrupt('اقتباس CSV غير مغلق');
                    if (text[i] === '"') {
                        if (text[i + 1] === '"') { value += '"'; i += 2; }
                        else { i++; break; }
                    } else value += text[i++];
                }
                if (i < text.length && text[i] !== delim && text[i] !== '\n' && text[i] !== '\r') {
                    throw corrupt('محارف بعد اقتباس CSV مغلق');
                }
            } else {
                while (i < text.length && text[i] !== delim && text[i] !== '\n' && text[i] !== '\r') i++;
                value = text.slice(start, i);
            }
            fields.push({ raw: text.slice(start, i), value, quoted });
            if (text[i] === delim) {
                i++;
                if (i >= text.length) { fields.push({ raw: '', value: '', quoted: false }); break; }
                continue;
            }
            if (text[i] === '\r' && text[i + 1] === '\n') { eol = '\r\n'; i += 2; }
            else if (text[i] === '\n' || text[i] === '\r') { eol = text[i]; i++; }
            break;
        }
        rows.push({ fields, eol });
    }
    return rows;
}

function encodeCsvField(value, delim, wasQuoted) {
    const need = wasQuoted || value.includes(delim) || /["\r\n]/.test(value) || /^\s|\s$/.test(value);
    return need ? '"' + value.replace(/"/g, '""') + '"' : value;
}

function parseCsv(text, collector, options) {
    const delim = detectDelimiter(text);
    const rows = parseCsvRows(text, delim);
    const hasHeader = options.csvHeader !== false && rows.length > 0;
    const skipCols = new Set();
    if (hasHeader) rows[0].fields.forEach((f, c) => { if (isMachineKey(f.value)) skipCols.add(c); });
    const segments = [];
    rows.forEach((row, r) => {
        row.fields.forEach((field, c) => {
            if (c) segments.push(delim);
            if ((hasHeader && r === 0) || !field.value.trim()) { segments.push(field.raw); return; }
            if (skipCols.has(c)) { collector.noteSkipped('machine_key'); segments.push(field.raw); return; }
            const entry = collector.add(field.value);
            segments.push(entry
                ? seg(entry, field.raw, (t) => encodeCsvField(t, delim, field.quoted))
                : field.raw);
        });
        segments.push(row.eol);
    });
    return segments;
}

// ── XML ─────────────────────────────────────────────────────────────────────
const SAFE_ATTRS = new Set([
    'text', 'label', 'title', 'description', 'desc', 'tooltip', 'hint',
    'placeholder', 'caption', 'message', 'prompt', 'alt', 'summary',
    'contentdescription', 'displayname', 'display_name', 'headertext', 'subtext',
]);
const SKIP_ELEMENTS = new Set(['script', 'style', 'id', 'key', 'code', 'path', 'file', 'url', 'icon', 'sprite', 'font', 'locale', 'uuid', 'hash']);
const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

// null = كيان غير معروف (تبقى السلسلة كما هي)؛ & خام أو رقم باطل = تلف.
function decodeXml(raw) {
    if (/&(?!(?:#\d+|#x[0-9A-Fa-f]+|[A-Za-z]+);)/.test(raw)) throw corrupt('& خام في XML');
    let unknown = false;
    const out = raw.replace(/&(#\d+|#x[0-9A-Fa-f]+|[A-Za-z]+);/g, (m, body) => {
        if (body[0] === '#') {
            const cp = body[1] === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
            if (!cp || cp > 0x10FFFF || (cp < 0x20 && ![9, 10, 13].includes(cp))) throw corrupt('كيان رقمي باطل في XML');
            return String.fromCodePoint(cp);
        }
        if (!(body in XML_ENTITIES)) { unknown = true; return m; }
        return XML_ENTITIES[body];
    });
    return unknown ? null : out;
}
const escapeXmlText = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function escapeXmlAttr(t, quote) {
    let out = escapeXmlText(t).replace(/\r/g, '&#13;').replace(/\n/g, '&#10;').replace(/\t/g, '&#9;');
    return quote === '"' ? out.replace(/"/g, '&quot;') : out.replace(/'/g, '&apos;');
}

function parseXml(text, collector) {
    const segments = [];
    const stack = [];
    let roots = 0, i = 0;
    const inSkipElement = () => stack.some((n) => SKIP_ELEMENTS.has(n.split(':').pop().toLowerCase()));

    while (i < text.length) {
        if (text.startsWith('<!--', i)) {
            const end = text.indexOf('-->', i + 4);
            if (end === -1) throw corrupt('تعليق XML غير مغلق');
            segments.push(text.slice(i, end + 3)); i = end + 3; continue;
        }
        if (text.startsWith('<![CDATA[', i)) {
            const end = text.indexOf(']]>', i + 9);
            if (end === -1) throw corrupt('CDATA غير مغلق');
            const raw = text.slice(i, end + 3), content = text.slice(i + 9, end);
            const entry = !inSkipElement() && content.trim() ? collector.add(content) : null;
            segments.push(entry
                ? (get) => { const r = get(entry); return r.translated && !r.text.includes(']]>') ? `<![CDATA[${r.text}]]>` : raw; }
                : raw);
            i = end + 3; continue;
        }
        if (text.startsWith('<?', i)) {
            const end = text.indexOf('?>', i + 2);
            if (end === -1) throw corrupt('تعليمة معالجة XML غير مغلقة');
            segments.push(text.slice(i, end + 2)); i = end + 2; continue;
        }
        if (text.startsWith('<!', i)) { // DOCTYPE ورفاقه، بمجموعة داخلية محتملة [ ]
            let j = i + 2, brackets = 0, quote = null;
            for (; j < text.length; j++) {
                const c = text[j];
                if (quote) { if (c === quote) quote = null; }
                else if (c === '"' || c === "'") quote = c;
                else if (c === '[') brackets++;
                else if (c === ']') brackets--;
                else if (c === '>' && brackets <= 0) break;
            }
            if (j >= text.length) throw corrupt('DOCTYPE غير مغلق');
            segments.push(text.slice(i, j + 1)); i = j + 1; continue;
        }
        if (text[i] === '<') {
            let j = i + 1, quote = null;
            for (; j < text.length; j++) {
                const c = text[j];
                if (quote) { if (c === quote) quote = null; }
                else if (c === '"' || c === "'") quote = c;
                else if (c === '>') break;
                else if (c === '<') throw corrupt('وسم XML غير مغلق');
            }
            if (j >= text.length) throw corrupt('وسم XML غير مغلق');
            const tag = text.slice(i, j + 1);
            i = j + 1;
            const closing = /^<\/([A-Za-z_][\w.:-]*)\s*>$/.exec(tag);
            if (closing) {
                if (stack.pop() !== closing[1]) throw corrupt(`وسم إغلاق لا يطابق: ${closing[1]}`);
                segments.push(tag); continue;
            }
            const open = /^<([A-Za-z_][\w.:-]*)((?:\s+[A-Za-z_][\w.:-]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>$/.exec(tag);
            if (!open) throw corrupt('وسم XML مشوّه');
            if (!stack.length && ++roots > 1) throw corrupt('أكثر من جذر واحد في XML');
            const elementSkipped = inSkipElement()
                || SKIP_ELEMENTS.has(open[1].split(':').pop().toLowerCase());
            // السمات: الآمنة المحددة فقط تُترجم، والباقي حرفي.
            const attrRe = /([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
            let pos = 0, m;
            while ((m = attrRe.exec(tag)) !== null) {
                const quoted = m[2], rawValue = m[3] !== undefined ? m[3] : m[4];
                if (rawValue.includes('<')) throw corrupt('< خام في سمة XML');
                const valueStart = m.index + m[0].indexOf(quoted) + 1;
                const local = m[1].split(':').pop().toLowerCase();
                if (elementSkipped || !SAFE_ATTRS.has(local) || !rawValue.trim()) continue;
                const decoded = decodeXml(rawValue);
                if (decoded === null) { collector.noteSkipped('unknown_entity'); continue; }
                const entry = collector.add(decoded);
                if (!entry) continue;
                segments.push(tag.slice(pos, valueStart));
                segments.push(seg(entry, rawValue, (t) => escapeXmlAttr(t, quoted[0])));
                pos = valueStart + rawValue.length;
            }
            segments.push(tag.slice(pos));
            if (!open[3]) stack.push(open[1]);
            continue;
        }
        const next = text.indexOf('<', i);
        const raw = text.slice(i, next === -1 ? text.length : next);
        i = next === -1 ? text.length : next;
        if (!raw.trim() || inSkipElement()) { segments.push(raw); continue; }
        if (!stack.length) throw corrupt('نص خارج جذر XML');
        const decoded = decodeXml(raw);
        if (decoded === null) { collector.noteSkipped('unknown_entity'); segments.push(raw); continue; }
        const entry = collector.add(decoded);
        segments.push(entry ? seg(entry, raw, escapeXmlText) : raw);
    }
    if (stack.length) throw corrupt(`وسم XML غير مغلق: ${stack[stack.length - 1]}`);
    if (roots !== 1) throw corrupt('لا جذر في XML');
    return segments;
}

// ── INI ─────────────────────────────────────────────────────────────────────
function parseIni(text, collector) {
    const segments = [];
    for (const line of splitLines(text)) {
        const { content, eol } = line;
        const m = !/^\s*[;#\[]/.test(content) && /^(\s*[^=;#][^=]*?)(\s*=\s*)(.*)$/.exec(content);
        if (!m || !m[3].trim() || isMachineKey(m[1])) {
            if (m && m[3].trim() && isMachineKey(m[1])) collector.noteSkipped('machine_key');
            segments.push(content + eol); continue;
        }
        const [, key, sep, rawValue] = m;
        const quoted = /^(")(.*)"$/.exec(rawValue) || /^(')(.*)'$/.exec(rawValue);
        const value = quoted ? quoted[2] : rawValue;
        const entry = value.trim() ? collector.add(value) : null;
        if (!entry) { segments.push(content + eol); continue; }
        segments.push(key + sep);
        segments.push(seg(entry, rawValue, (t) => quoted
            ? quoted[1] + t.split(quoted[1]).join('\\' + quoted[1]) + quoted[1]
            : t));
        segments.push(eol);
    }
    return segments;
}

// ── PROPERTIES ──────────────────────────────────────────────────────────────
const oddTrailingBackslashes = (s) => ((s.match(/\\+$/) || [''])[0].length % 2) === 1;
function parseProperties(text, collector, options) {
    const segments = [];
    let continuing = false;
    for (const { content, eol } of splitLines(text)) {
        if (continuing) { // بقية إدخال ممتد: كما هي، لا تُكسر
            segments.push(content + eol);
            continuing = oddTrailingBackslashes(content);
            continue;
        }
        const m = !/^\s*[#!]/.test(content) && /^(\s*[^\s=:]+?)(\s*[=:]\s*|\s+)(.*)$/.exec(content);
        if (!m || m[1].includes('\\') || !m[3].trim()) { segments.push(content + eol); continue; }
        if (oddTrailingBackslashes(content)) {
            collector.noteSkipped('continuation');
            continuing = true;
            segments.push(content + eol); continue;
        }
        if (isMachineKey(m[1])) { collector.noteSkipped('machine_key'); segments.push(content + eol); continue; }
        // \uXXXX تُفك لتُترجم حروفاً؛ \n وأخواتها تبقى هرباً تحميه التوكنات.
        const value = m[3].replace(/\\u+([0-9a-fA-F]{4})/g, (x, h) => String.fromCharCode(parseInt(h, 16)));
        const entry = collector.add(value);
        if (!entry) { segments.push(content + eol); continue; }
        segments.push(m[1] + m[2]);
        segments.push(seg(entry, m[3], (t) => options.propertiesUnicodeEscape
            ? t.replace(/[^\x00-\x7F]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
            : t));
        segments.push(eol);
    }
    return segments;
}

// ── PO ──────────────────────────────────────────────────────────────────────
function decodePoString(s) {
    return s.replace(/\\(.)/g, (m, c) => ({ n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\', a: '\x07', b: '\b', f: '\f', v: '\v' }[c] ?? c));
}
const encodePoString = (t) => t.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    .replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');

function parsePo(text, collector, options, report) {
    const lines = splitLines(text);
    const items = []; // { raw } أو إدخال
    let comments = [];
    let i = 0;
    const DIRECTIVE = /^(msgctxt|msgid_plural|msgid|msgstr(?:\[(\d+)\])?)\s+"((?:[^"\\]|\\.)*)"\s*$/;
    const CONTINUATION = /^\s*"((?:[^"\\]|\\.)*)"\s*$/;

    while (i < lines.length) {
        const { content, eol } = lines[i];
        if (!content.trim()) {
            if (comments.length) { items.push({ raw: comments.join('') }); comments = []; }
            items.push({ raw: content + eol }); i++; continue;
        }
        if (content.startsWith('#')) { comments.push(content + eol); i++; continue; }
        if (!DIRECTIVE.test(content)) throw corrupt(`سطر PO لا يُفهم: ${content.slice(0, 40)}`);
        const entry = { comments, parts: [], msgid: null, plural: null, msgstrs: [], ctxt: false };
        comments = [];
        while (i < lines.length && DIRECTIVE.test(lines[i].content)) {
            const m = DIRECTIVE.exec(lines[i].content);
            const part = {
                kind: m[1].startsWith('msgstr') ? 'msgstr' : m[1],
                index: m[2] === undefined ? null : Number(m[2]),
                value: decodePoString(m[3]),
                raw: lines[i].content + lines[i].eol,
                eol: lines[i].eol || '\n',
            };
            i++;
            while (i < lines.length && CONTINUATION.test(lines[i].content)) {
                part.value += decodePoString(CONTINUATION.exec(lines[i].content)[1]);
                part.raw += lines[i].content + lines[i].eol;
                i++;
            }
            entry.parts.push(part);
            if (part.kind === 'msgid') { if (entry.msgid) throw corrupt('msgid مكرر في إدخال PO'); entry.msgid = part; }
            else if (part.kind === 'msgid_plural') entry.plural = part;
            else if (part.kind === 'msgctxt') entry.ctxt = true;
            else entry.msgstrs.push(part);
        }
        if (!entry.msgid || !entry.msgstrs.length) throw corrupt('إدخال PO بلا msgid أو msgstr');
        items.push(entry);
    }
    if (comments.length) items.push({ raw: comments.join('') });

    const segments = [];
    for (const item of items) {
        if (item.raw !== undefined) { segments.push(item.raw); continue; }
        const isHeader = item.msgid.value === '' && !item.ctxt;
        if (isHeader) {
            segments.push(item.comments.join(''));
            for (const part of item.parts) {
                let raw = part.raw;
                if (part.kind === 'msgstr') {
                    raw = raw.replace(/(Language:\s*)[^\s"\\]*(\\n)/, '$1ar$2');
                    if (options._encoding === 'utf8') raw = raw.replace(/charset=[^\\"\s]+/, 'charset=UTF-8');
                }
                segments.push(raw);
            }
            continue;
        }
        const alreadyArabic = item.msgstrs.every((s) => !s.value.trim() || isArabicOnly(s.value))
            && item.msgstrs.some((s) => isArabicOnly(s.value));
        let singular = null, plural = null;
        if (alreadyArabic) collector.noteSkipped('already_arabic');
        else {
            singular = collector.add(item.msgid.value, { machine: false });
            if (item.plural) {
                report.pluralEntries = (report.pluralEntries || 0) + 1;
                plural = collector.add(item.plural.value, { machine: false });
            }
        }
        const refs = [singular, plural].filter(Boolean);
        // علم fuzzy يُزال فقط إن تُرجم شيء فعلاً — وإلا بقيت التعليقات حرفية.
        segments.push((get) => {
            if (!refs.some((r) => get(r).translated)) return item.comments.join('');
            return item.comments.map((line) => {
                if (!/^#,/.test(line) || !/\bfuzzy\b/.test(line)) return line;
                const eol = (/\r\n$|\n$|\r$/.exec(line) || [''])[0];
                const flags = line.slice(2, line.length - eol.length).split(',')
                    .map((f) => f.trim()).filter((f) => f && f !== 'fuzzy');
                return flags.length ? `#, ${flags.join(', ')}${eol}` : '';
            }).join('');
        });
        for (const part of item.parts) {
            if (part.kind !== 'msgstr') { segments.push(part.raw); continue; }
            const ref = part.index === null || part.index === 0 ? singular : (plural || singular);
            if (!ref) { segments.push(part.raw); continue; }
            const label = part.index === null ? 'msgstr' : `msgstr[${part.index}]`;
            segments.push(seg(ref, part.raw, (t) => `${label} "${encodePoString(t)}"${part.eol}`));
        }
    }
    return segments;
}

const PARSERS = {
    txt: parseTxt, json: parseJson, csv: parseCsv, xml: parseXml,
    ini: parseIni, po: parsePo, properties: parseProperties,
};

// ── الترميز ─────────────────────────────────────────────────────────────────
function decodeBuffer(buffer) {
    let encoding = 'utf8', bom = Buffer.alloc(0), body = buffer;
    if (buffer.length >= 3 && buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF) {
        bom = buffer.subarray(0, 3); body = buffer.subarray(3);
    } else if (buffer.length >= 2 && buffer[0] === 0xFF && buffer[1] === 0xFE) {
        encoding = 'utf16le'; bom = buffer.subarray(0, 2); body = buffer.subarray(2);
    } else if (buffer.length >= 2 && buffer[0] === 0xFE && buffer[1] === 0xFF) {
        encoding = 'utf16be'; bom = buffer.subarray(0, 2); body = buffer.subarray(2);
    }
    let text;
    try {
        text = new TextDecoder(encoding === 'utf8' ? 'utf-8' : encoding === 'utf16le' ? 'utf-16le' : 'utf-16be',
            { fatal: true }).decode(body);
    } catch (e) {
        throw new ArabizeError('INVALID_ENCODING', 'ترميز الملف ليس UTF-8 ولا UTF-16 بـBOM — حوّله إلى UTF-8 أولاً.');
    }
    if (text.includes('\u0000')) throw new ArabizeError('BINARY', 'الملف ثنائي على الأرجح، لا ملف لغة نصي.');
    return { text, encoding, bom };
}
function encodeBuffer(text, encoding, bom) {
    let body = encoding === 'utf8' ? Buffer.from(text, 'utf8') : Buffer.from(text, 'utf16le');
    if (encoding === 'utf16be') body = Buffer.from(body).swap16();
    return Buffer.concat([bom, body]);
}

// ── المدخلان ────────────────────────────────────────────────────────────────
function mergeLimits(over) {
    const limits = { ...LIMITS };
    for (const k of Object.keys(LIMITS)) {
        if (over && Number.isFinite(over[k]) && over[k] > 0) limits[k] = Math.floor(over[k]);
    }
    return limits;
}

async function run(format, text, translate, options) {
    const report = newReport(format);
    const collector = new Collector(mergeLimits(options.limits), report);
    let segments;
    try {
        segments = PARSERS[format](text, collector, options, report);
        await translateAll(collector, translate, format, report);
    } catch (e) {
        if (e instanceof ArabizeError && !e.report) e.report = report;
        throw e;
    }
    return { text: renderSegments(segments), report };
}

async function arabizeFile(input = {}) {
    const { fileName, translate } = input;
    let { buffer } = input;
    try {
        if (!fileName || typeof fileName !== 'string') throw new ArabizeError('BAD_INPUT', 'يلزم fileName.');
        if (buffer instanceof Uint8Array && !Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
        if (!Buffer.isBuffer(buffer)) throw new ArabizeError('BAD_INPUT', 'يلزم buffer.');
        const base = fileName.split(/[\\/]/).pop();
        const dot = base.lastIndexOf('.');
        const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
        if (ARCHIVE_EXTENSIONS.has(ext)) {
            throw new ArabizeError('UNSUPPORTED_ARCHIVE',
                'لا ZIP ولا APK ولا أرشيفات هنا — استخرج ملف اللغة النصي وأرسله وحده.');
        }
        if (!SUPPORTED_EXTENSIONS.includes(ext)) {
            throw new ArabizeError('UNSUPPORTED_FORMAT',
                `صيغة غير مدعومة. المدعوم: ${SUPPORTED_EXTENSIONS.join('، ')}.`);
        }
        const limits = mergeLimits(input.limits);
        if (buffer.length > limits.maxBytes) {
            throw new ArabizeError('TOO_LARGE',
                `الملف ${(buffer.length / 1024).toFixed(0)}KB والحد ${Math.round(limits.maxBytes / 1024)}KB — قسّمه.`);
        }
        const { text, encoding, bom } = decodeBuffer(buffer);
        const options = { ...input, _encoding: encoding };
        const out = await run(ext, text, translate, options);
        return {
            ok: true, format: ext, fileName: base,
            outputFileName: `${base.slice(0, dot)}.ar.${base.slice(dot + 1)}`,
            text: out.text, buffer: encodeBuffer(out.text, encoding, bom), report: out.report,
        };
    } catch (e) {
        if (e instanceof ArabizeError) return { ok: false, code: e.code, error: e.message, report: e.report || null };
        throw e;
    }
}

async function arabizeText(input, maybeTranslate) {
    const opts = typeof input === 'string' ? { text: input, translate: maybeTranslate } : (input || {});
    try {
        if (typeof opts.text !== 'string') throw new ArabizeError('BAD_INPUT', 'يلزم text.');
        const limits = mergeLimits(opts.limits);
        if (Buffer.byteLength(opts.text, 'utf8') > limits.maxBytes) {
            throw new ArabizeError('TOO_LARGE', `النص أكبر من حد ${Math.round(limits.maxBytes / 1024)}KB.`);
        }
        const out = await run('txt', opts.text, opts.translate, { ...opts, _machine: false, _encoding: 'utf8' });
        return { ok: true, text: out.text, report: out.report };
    } catch (e) {
        if (e instanceof ArabizeError) return { ok: false, code: e.code, error: e.message, report: e.report || null };
        throw e;
    }
}

module.exports = {
    arabizeFile, arabizeText, LIMITS, SUPPORTED_EXTENSIONS,
    _internals: { protectString, isMachineString, isMachineKey, isArabicOnly, verifyTranslated },
};
