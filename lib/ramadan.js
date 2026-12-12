'use strict';
// ── وضع رمضان ─────────────────────────────────────────────────────────────
// طلب المستخدم 2026-12-10: عند قدوم رمضان يرسل البوت كل ساعة حكمة + استغفار،
// وينبّه قبل الأذان (المدينة الافتراضية: بورتسودان)، وتنبيه للسحور، وعدّاد
// تنازلي (كم يوم باقي لرمضان / كم يوم باقي فيه)، وإضافة مدن، وإيقاف تحميل
// الموسيقى وكل ما يجرح الصيام أثناء رمضان.
//
// التواريخ حسب تقويم أم القرى (Aladhan API) — تحقّق منها 2026-12-10:
//   1 رمضان 1448هـ = الاثنين 8 فبراير 2027
//   29 رمضان 1448هـ = الاثنين 8 مارس 2027 (التقويم يعطي رمضان 29 يوماً)
//   عيد الفطر ≈ الثلاثاء 9 مارس 2027
// البداية والنهاية الفعليتان برؤية الهلال وقد تختلفان يوماً — الرسائل تذكّر بذلك.
const RAMADAN_START = '2027-02-08'; // 1 Ramadan 1448
const RAMADAN_END = '2027-03-08';   // 29 Ramadan 1448
const RAMADAN_YEAR_HIJRI = 1448;
const DEFAULT_CITY = 'بورتسودان';
const human = require('./human-behavior'); // نوم واتساب 21:00–04:00 CAT واستثناء رمضان

// مدن سودانية لمواقيت الصلاة وتنبيهات رمضان (Aladhan يقبل أي اسم مدينة)
const CITIES = ['الخرطوم', 'الخرطوم بحري', 'أم درمان', 'بورتسودان', 'كسلا', 'القضارف',
    'ود مدني', 'الأبيض', 'نيالا', 'الفاشر', 'عطبرة', 'سنار', 'كوستي', 'الجنينة',
    'الدمازين', 'شندي', 'دنقلا', 'الدويم', 'كادوقلي', 'زالنجي'];

// مدن العالم — أي مدينة في العالم تعمل، وهذه أشهرها (طلب المستخدم 2026-12-10: "خلي جميع العالم")
const WORLD_CITIES = ['مكة المكرمة', 'المدينة المنورة', 'الرياض', 'القاهرة', 'الإسكندرية', 'دبي', 'أبوظبي',
    'الدوحة', 'الكويت', 'عمّان', 'بغداد', 'دمشق', 'بيروت', 'القدس', 'إسطنبول', 'أنقرة',
    'جاكرتا', 'كوالالمبور', 'دكا', 'كراتشي', 'لاهور', 'طهران', 'الجزائر', 'الرباط',
    'الدار البيضاء', 'تونس', 'طرابلس', 'صنعاء', 'عدن', 'مسقط'];

// ترجمة أسماء المدن والدول العربية إلى الإنجليزية لـ Aladhan (الترجمة تزيد دقة النتيجة، وبدونها يمرّ الاسم كما هو)
const CITY_EN = {
    'مكة': 'Mecca', 'مكة المكرمة': 'Mecca', 'المدينة': 'Medina', 'المدينة المنورة': 'Medina', 'الرياض': 'Riyadh',
    'القاهرة': 'Cairo', 'الإسكندرية': 'Alexandria', 'الجيزة': 'Giza', 'الاسكندرية': 'Alexandria',
    'دبي': 'Dubai', 'أبوظبي': 'Abu Dhabi', 'أبو ظبي': 'Abu Dhabi', 'الشارقة': 'Sharjah',
    'الدوحة': 'Doha', 'الكويت': 'Kuwait City', 'عمّان': 'Amman', 'عمان': 'Amman',
    'بغداد': 'Baghdad', 'دمشق': 'Damascus', 'بيروت': 'Beirut', 'القدس': 'Jerusalem',
    'إسطنبول': 'Istanbul', 'اسطنبول': 'Istanbul', 'أنقرة': 'Ankara', 'انقرة': 'Ankara',
    'جاكرتا': 'Jakarta', 'كوالالمبور': 'Kuala Lumpur', 'كوالا لمبور': 'Kuala Lumpur',
    'دكا': 'Dhaka', 'كراتشي': 'Karachi', 'لاهور': 'Lahore', 'إسلام آباد': 'Islamabad', 'اسلام آباد': 'Islamabad',
    'طهران': 'Tehran', 'الجزائر': 'Algiers', 'الرباط': 'Rabat', 'الدار البيضاء': 'Casablanca',
    'تونس': 'Tunis', 'طرابلس': 'Tripoli', 'صنعاء': 'Sanaa', 'عدن': 'Aden', 'مسقط': 'Muscat',
    'الخرطوم': 'Khartoum', 'الخرطوم بحري': 'Khartoum North', 'بورتسودان': 'Port Sudan', 'بور سودان': 'Port Sudan',
    'أم درمان': 'Omdurman', 'ام درمان': 'Omdurman', 'كسلا': 'Kassala', 'القضارف': 'Gedaref',
    'ود مدني': 'Wad Madani', 'الأبيض': 'El Obeid', 'نيالا': 'Nyala', 'الفاشر': 'El Fasher',
    'عطبرة': 'Atbara', 'سنار': 'Sennar', 'كوستي': 'Kosti', 'الجنينة': 'El Geneina',
    'الدمازين': 'Damazin', 'شندي': 'Shendi', 'دنقلا': 'Dongola', 'الدويم': 'El Duiem', 'كادوقلي': 'Kadugli', 'زالنجي': 'Zalingei',
};
const COUNTRY_EN = {
    'السودان': 'Sudan', 'السعودية': 'Saudi Arabia', 'مصر': 'Egypt',
    'الإمارات': 'United Arab Emirates', 'الامارات': 'United Arab Emirates',
    'قطر': 'Qatar', 'الكويت': 'Kuwait', 'الأردن': 'Jordan', 'الاردن': 'Jordan',
    'العراق': 'Iraq', 'سوريا': 'Syria', 'لبنان': 'Lebanon', 'فلسطين': 'Palestine',
    'تركيا': 'Turkey', 'إندونيسيا': 'Indonesia', 'اندونيسيا': 'Indonesia',
    'ماليزيا': 'Malaysia', 'بنجلاديش': 'Bangladesh', 'باكستان': 'Pakistan',
    'إيران': 'Iran', 'ايران': 'Iran', 'الجزائر': 'Algeria', 'المغرب': 'Morocco',
    'تونس': 'Tunisia', 'ليبيا': 'Libya', 'اليمن': 'Yemen', 'عمان': 'Oman', 'البحرين': 'Bahrain',
    'الصومال': 'Somalia', 'جيبوتي': 'Djibouti', 'موريتانيا': 'Mauritania', 'فرنسا': 'France',
    'بريطانيا': 'United Kingdom', 'أمريكا': 'United States', 'امريكا': 'United States',
};
// دولة كل مدينة مشهورة (للتخمين التلقائي عند كتابة المدينة فقط)
const CITY_COUNTRY = {
    'مكة': 'السعودية', 'مكة المكرمة': 'السعودية', 'المدينة': 'السعودية', 'المدينة المنورة': 'السعودية', 'الرياض': 'السعودية',
    'القاهرة': 'مصر', 'الإسكندرية': 'مصر', 'الجيزة': 'مصر', 'الاسكندرية': 'مصر',
    'دبي': 'الإمارات', 'أبوظبي': 'الإمارات', 'أبو ظبي': 'الإمارات', 'الشارقة': 'الإمارات',
    'الدوحة': 'قطر', 'الكويت': 'الكويت', 'عمّان': 'الأردن', 'عمان': 'الأردن',
    'بغداد': 'العراق', 'دمشق': 'سوريا', 'بيروت': 'لبنان', 'القدس': 'فلسطين',
    'إسطنبول': 'تركيا', 'اسطنبول': 'تركيا', 'أنقرة': 'تركيا', 'انقرة': 'تركيا',
    'جاكرتا': 'إندونيسيا', 'كوالالمبور': 'ماليزيا', 'كوالا لمبور': 'ماليزيا',
    'دكا': 'بنجلاديش', 'كراتشي': 'باكستان', 'لاهور': 'باكستان', 'إسلام آباد': 'باكستان', 'اسلام آباد': 'باكستان',
    'طهران': 'إيران', 'الجزائر': 'الجزائر', 'الرباط': 'المغرب', 'الدار البيضاء': 'المغرب',
    'تونس': 'تونس', 'طرابلس': 'ليبيا', 'صنعاء': 'اليمن', 'عدن': 'اليمن', 'مسقط': 'عمان',
};
// حلّ اسم المدينة/الدولة إلى ما يفهمه Aladhan + الدولة العربية للعرض
function resolveCityCountry(city, country) {
    const countryAr = country || CITY_COUNTRY[city] || 'السودان';
    return {
        cityEn: CITY_EN[city] || city,
        countryEn: COUNTRY_EN[countryAr] || countryAr,
        countryAr,
    };
}

// حكم قصيرة — واحدة كل ساعة أثناء رمضان
const WISDOMS = [
    'الصبر مفتاح الفرج، ومن صبر ظفر.',
    'من صام رمضان إيماناً واحتساباً غُفر له ما تقدم من ذنبه.',
    'خير الكلام ما قلّ ودلّ، وخير الأعمال ما دام وإن قلّ.',
    'الصدقة تطفئ الخطيئة كما يطفئ الماء النار.',
    'من لا يشكر الناس لا يشكر الله.',
    'الوقت كالسيف إن لم تقطعه قطعك — فاقطعه بالطاعة.',
    'إن الله يحب إذا عمل أحدكم عملاً أن يتقنه.',
    'الدعاء مخ العبادة، فأكثروا منه في رمضان.',
    'من تواضع لله رفعه الله.',
    'الصيام جُنّة، فإذا كان يوم صوم أحدكم فلا يرفث ولا يصخب.',
    'خيركم من تعلّم القرآن وعلّمه.',
    'الكلمة الطيبة صدقة.',
    'من فطّر صائماً كان له مثل أجره.',
    'إنما الأعمال بالنيات، وإنما لكل امرئ ما نوى.',
    'القرآن شفاء ورحمة، فاقرأ منه كل يوم ولو آية.',
    'من حسن إسلام المرء تركه ما لا يعنيه.',
    'البرّ لا يبلى، والذنب لا يُنسى، والديان لا يموت.',
    'أحب الأعمال إلى الله أدومها وإن قلّ.',
    'ليلة القدر خير من ألف شهر — فالتمسوها في العشر الأواخر.',
    'من قام رمضان إيماناً واحتساباً غُفر له ما تقدم من ذنبه.',
    'الاستغفار يفتح أبواب الرزق ويفرّج الكرب.',
    'تعلّموا العلم فإنه زين للغني وعون للفقير.',
    'الجار قبل الدار، والرفيق قبل الطريق.',
    'من ترك شيئاً لله عوّضه الله خيراً منه.',
];
const ISTIGHFAR = [
    'أستغفر الله العظيم الذي لا إله إلا هو الحي القيوم وأتوب إليه.',
    'سبحان الله وبحمده، أستغفر الله وأتوب إليه.',
    'اللهم إنك عفو تحب العفو فاعف عنا.',
    'أستغفر الله، أستغفر الله، أستغفر الله.',
];

// أحاديث قصيرة صحيحة — تظهر في رسالة الساعة كل ثالث ساعة أثناء رمضان
const HADITHS = [
    { text: 'قال رسول الله ﷺ: "إنما الأعمال بالنيات، وإنما لكل امرئ ما نوى"', source: 'متفق عليه' },
    { text: 'قال رسول الله ﷺ: "من صام رمضان إيماناً واحتساباً غُفر له ما تقدم من ذنبه"', source: 'متفق عليه' },
    { text: 'قال رسول الله ﷺ: "من قام رمضان إيماناً واحتساباً غُفر له ما تقدم من ذنبه"', source: 'متفق عليه' },
    { text: 'قال رسول الله ﷺ: "تسحّروا فإن في السحور بركة"', source: 'متفق عليه' },
    { text: 'قال رسول الله ﷺ: "من فطّر صائماً كان له مثل أجره"', source: 'رواه الترمذي' },
    { text: 'قال رسول الله ﷺ: "خيركم من تعلّم القرآن وعلّمه"', source: 'رواه البخاري' },
    { text: 'قال رسول الله ﷺ: "الكلمة الطيبة صدقة"', source: 'متفق عليه' },
    { text: 'قال رسول الله ﷺ: "الدعاء هو العبادة"', source: 'رواه الترمذي وأبو داود' },
    { text: 'قال رسول الله ﷺ: "من حسن إسلام المرء تركه ما لا يعنيه"', source: 'رواه الترمذي' },
    { text: 'قال رسول الله ﷺ: "لا يؤمن أحدكم حتى يحب لأخيه ما يحب لنفسه"', source: 'متفق عليه' },
    { text: 'قال رسول الله ﷺ: "الطهور شطر الإيمان"', source: 'رواه مسلم' },
    { text: 'قال رسول الله ﷺ: "أحب الأعمال إلى الله أدومها وإن قلّ"', source: 'متفق عليه' },
];

// أدعية — دعاء صريح في كل رسالة ساعة (حكمة أو حديث)، بالنهار وبالليل
const DUAS = [
    'اللهم تقبّل صيامنا وقيامنا، واغفر لنا ذنوبنا، واكتبنا من عتقائك من النار.',
    'اللهم إنك عفو تحب العفو فاعف عنا، وارزقنا ليلة القدر واجعلنا فيها من المقبولين.',
    'اللهم أعنّا على ذكرك وشكرك وحسن عبادتك، وبارك لنا في رمضان.',
    'اللهم اغفر لوالدينا وللمسلمين والمسلمات الأحياء منهم والأموات.',
    'اللهم آتنا في الدنيا حسنة وفي الآخرة حسنة وقنا عذاب النار.',
    'اللهم ارزقنا الإخلاص في الصيام والقيام، واجعل القرآن ربيع قلوبنا.',
];

const PRAYERS = [
    ['Fajr', 'الفجر'],
    ['Dhuhr', 'الظهر'],
    ['Asr', 'العصر'],
    ['Maghrib', 'المغرب'],
    ['Isha', 'العشاء'],
];

// ── الوقت بتوقيت السودان (CAT = UTC+2) — حاوية البوت غالباً UTC ──
function nowCAT(now) {
    const d = now || new Date();
    return new Date(d.getTime() + (120 + d.getTimezoneOffset()) * 60000);
}
function dateStr(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function daysBetween(a, b) { // b - a in whole days, date-only strings YYYY-MM-DD
    const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
    const da = Date.UTC(pa[0], pa[1] - 1, pa[2]), db = Date.UTC(pb[0], pb[1] - 1, pb[2]);
    return Math.round((db - da) / 86400000);
}

// حالة رمضان لتاريخ معيّن (بتوقيت السودان)
function getRamadanStatus(now) {
    const today = dateStr(nowCAT(now));
    if (today < RAMADAN_START) {
        return { phase: 'before', daysUntil: daysBetween(today, RAMADAN_START), dayOf: 0, daysLeft: 0, today };
    }
    if (today > RAMADAN_END) {
        return { phase: 'after', daysUntil: 0, dayOf: 0, daysLeft: 0, today };
    }
    const dayOf = daysBetween(RAMADAN_START, today) + 1;
    return { phase: 'during', daysUntil: 0, dayOf, daysLeft: daysBetween(today, RAMADAN_END), today };
}

// هل تحميل الموسيقى/الفيديو موقوف؟ — وضع رمضان مفعّل ونحن في رمضان
function musicBlocked(settings, now) {
    return !!(settings && settings.ramadanMode) && getRamadanStatus(now).phase === 'during';
}

// ── مواقيت الصلاة (نفس مصدر أمر .مواقيت: Aladhan، طريقة 5) ──
// city/country بالعربية أو الإنجليزية — أي مدينة في العالم
let axios = null;
try { axios = require('axios'); } catch (e) {}
async function fetchTimings(city, country) {
    if (!axios) return null;
    try {
        const r = resolveCityCountry(city, country);
        const u = 'https://api.aladhan.com/v1/timingsByCity?city=' + encodeURIComponent(r.cityEn) + '&country=' + encodeURIComponent(r.countryEn) + '&method=5';
        const res = await axios.get(u, { timeout: 20000 });
        const d = res.data && res.data.data;
        if (!d || !d.timings) return null;
        return { timings: d.timings, hijri: d.date && d.date.hijri, countryAr: r.countryAr };
    } catch (e) { return null; }
}

// ── رسائل المجدول ──
function buildHourlyMessage(hourIndex) {
    const w = WISDOMS[hourIndex % WISDOMS.length];
    const s = ISTIGHFAR[hourIndex % ISTIGHFAR.length];
    return '🌙 *حكمة الساعة*\n' + w + '\n\n🤲 *دعاء:* ' + DUAS[hourIndex % DUAS.length] + '\n\n🤲 ' + s;
}
function buildHadithMessage(hourIndex) {
    const h = HADITHS[hourIndex % HADITHS.length];
    return '📜 *حديث الساعة*\n' + h.text + '\n(' + h.source + ')\n\n🤲 *دعاء:* ' + DUAS[hourIndex % DUAS.length] + '\n\n🤲 ' + ISTIGHFAR[hourIndex % ISTIGHFAR.length];
}
// كل ثالث ساعة حديث بدل الحكمة (الساعات 2، 5، 8، 11...)
function pickHourlyMessage(hourIndex) {
    return (hourIndex % 3 === 2)
        ? { kind: 'hadith', text: buildHadithMessage(hourIndex) }
        : { kind: 'wisdom', text: buildHourlyMessage(hourIndex) };
}
function buildPrayerReminder(prayerAr, prayerTime, city, isMaghrib) {
    const head = isMaghrib ? '🌙 *الإفطار قرب*' : '🕌 *الأذان قرب*';
    return head + '\nصلاة ' + prayerAr + ' بعد 10 دقائق (' + prayerTime + ')\n📍 ' + city;
}
function buildSuhoorMessage(fajrTime) {
    return '🌙 *وقت السحور*\nالفجر بعد ساعة (' + fajrTime + ')\nتسحّروا فإن في السحور بركة 🤲';
}

// ── المجدول: يُستدعى مرة واحدة عند تشغيل البوت ──
// getSessions: () => map من رقم الجلسة إلى الجلسة (فيها .sock)
// getSessionSettings: (chatId) => إعدادات الجلسة (فيها ramadanMode و ramadanCity و activeGroups)
function startRamadanScheduler(getSessions, getSessionSettings, opts) {
    opts = opts || {};
    const sent = new Map(); // sessionId -> { date, keys:Set } (المُرسل والمُحاوَل: ما في تكرار ولا حلقة إعادة)
    const cache = new Map(); // sessionId -> { date, timings }
    const fetchT = opts.fetchTimings || fetchTimings;
    let ticking = false;

    async function sendToGroups(sock, groups, text) {
        for (const jid of groups) {
            try { await sock.sendMessage(jid, { text }); } catch (e) { console.log('[RAMADAN] send fail ' + jid + ': ' + (e && e.message)); }
        }
    }

    async function tick() {
        if (ticking) return; // صحيان رمضان القصير ممكن ياخد دقيقة: ما في فحص متوازي يكرر الإرسال
        ticking = true;
        try {
            const now = nowCAT(new Date(human.nowMs()));
            const today = dateStr(now);
            const hourKey = today + ' ' + String(now.getHours()).padStart(2, '0');
            const status = getRamadanStatus(new Date(human.nowMs()));
            const sessions = getSessions() || {};
            for (const id of Object.keys(sessions)) {
                const session = sessions[id];
                if (!session) continue;
                let settings;
                try { settings = getSessionSettings(id); } catch (e) { continue; }
                // الاستثناء الليلي مشروط بكل ده: وضع رمضان شغال + رمضان فعلاً + التنبيهات شغالة
                if (!settings || !settings.ramadanMode) continue;
                if (settings.ramadanReminders === false) continue;
                const groups = Array.isArray(settings.activeGroups) ? settings.activeGroups : [];
                if (!groups.length) continue;
                if (status.phase !== 'during') continue;
                const city = settings.ramadanCity || DEFAULT_CITY;
                const country = settings.ramadanCountry || 'السودان';
                let st = sent.get(id);
                if (!st || st.date !== today) { st = { date: today, keys: new Set() }; sent.set(id, st); }

                // نجمع المستحق كله أولاً (المواقيت بتتجلب وتتخزن وواتساب مفصول عادي)،
                // عشان الصحيان الليلي الواحد يرسل الحزمة كلها ويفصل.
                const due = [];
                if (!st.keys.has('hour:' + hourKey)) {
                    const hourly = pickHourlyMessage(now.getHours());
                    due.push({ key: 'hour:' + hourKey, text: hourly.text, label: 'hourly ' + hourly.kind + ' + dua (' + hourKey + ')' });
                }
                let c = cache.get(id);
                if (!c || c.date !== today || c.city !== city + '|' + country) {
                    const t = await fetchT(city, country);
                    if (t) { cache.set(id, { date: today, city: city + '|' + country, timings: t.timings }); c = cache.get(id); }
                    else { c = null; }
                }
                if (c) {
                    const timings = c.timings;
                    const mins = now.getHours() * 60 + now.getMinutes();
                    const toMin = x => { const q = String(x || '').split(':'); return (parseInt(q[0], 10) || 0) * 60 + (parseInt(q[1], 10) || 0); };
                    const fajr = toMin(timings.Fajr);
                    if (mins >= fajr - 60 && mins < fajr - 58 && !st.keys.has('suhoor:' + today)) {
                        due.push({ key: 'suhoor:' + today, text: buildSuhoorMessage(timings.Fajr), label: 'suhoor alert' });
                    }
                    for (const [key, ar] of PRAYERS) {
                        const t = toMin(timings[key]);
                        if (!t) continue;
                        if (mins >= t - 10 && mins < t - 8 && !st.keys.has('adhan:' + key + ':' + today)) {
                            due.push({ key: 'adhan:' + key + ':' + today, text: buildPrayerReminder(ar, timings[key], city + '، ' + country, key === 'Maghrib'), label: 'adhan reminder ' + key });
                        }
                    }
                }
                if (!due.length) continue;

                const night = human.isNightKhartoum();
                if (!night && (!session.sock || !session.sock.user || session._connected === false)) continue; // بالنهار بنستنى إعادة الاتصال العادية، ما بنحجز المفاتيح
                for (const m of due) st.keys.add(m.key); // حجز قبل الإرسال: لا تكرار، وفشل الليل ما بيعيد المحاولة طول الليل
                const deliver = async (sock) => {
                    for (const m of due) {
                        await sendToGroups(sock, groups, m.text);
                        console.log('[RAMADAN] ' + m.label + ' sent (' + id + ')');
                    }
                };
                if (night) {
                    // اتصال قصير للإرسال المجدول بس، وبعدين فصل (awaismain.js)؛
                    // الأوامر الواردة أثناءه بتتجاهل تماماً.
                    if (typeof session.withRamadanNightWake === 'function') await session.withRamadanNightWake(deliver);
                } else {
                    await deliver(session.sock);
                }
            }
        } catch (e) { console.log('[RAMADAN] tick error: ' + (e && e.message)); }
        finally { ticking = false; }
    }

    if (!opts.manual) {
        setInterval(tick, 60 * 1000);
        setTimeout(tick, 10000); // أول فحص بعد 10 ثوانٍ من التشغيل
        console.log('[RAMADAN] scheduler started (hourly wisdom + dua, adhan -10min, suhoor -60min; brief night wake in Ramadan only)');
    }
    return { tick };
}

module.exports = {
    RAMADAN_START, RAMADAN_END, RAMADAN_YEAR_HIJRI, DEFAULT_CITY, CITIES, WORLD_CITIES,
    CITY_EN, COUNTRY_EN, CITY_COUNTRY, resolveCityCountry,
    WISDOMS, ISTIGHFAR, HADITHS, DUAS, PRAYERS,
    buildHadithMessage, pickHourlyMessage,
    nowCAT, dateStr, daysBetween, getRamadanStatus, musicBlocked,
    fetchTimings, buildHourlyMessage, buildPrayerReminder, buildSuhoorMessage,
    startRamadanScheduler,
};
