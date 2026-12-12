'use strict';
/* تفاصيل مباراة كرة قدم من ESPN summary (2026-12-12) — نقي وقابل للاختبار.
   المصدر الحقيقي المتحقق منه حياً:
   GET https://site.api.espn.com/apis/site/v2/sports/soccer/<league>/summary?event=<id>
   فيه header (النتيجة/الحالة) وkeyEvents (أهداف/تبديلات/كروت بنص حدث
   إنجليزي قالبي) وrosters (تشكيلة/احتياط/خطة) وboxscore (إحصائيات).
   قبل المباراة: لا keyEvents ولا roster، وboxscore فيه أرقام موسم لا
   أرقام مباراة — عشان كده الإحصائيات بتتقرأ بمفاتيح المباراة بس، والغياب
   بيتقال بصدق أو بيتحذف، وما بنخترع ضغط ولا ترتيب ولا وصف لعبة ولا
   مسجلين جايين. التوقع موسوم رأياً دائماً ومبني على النتيجة/الدقيقة/
   الأرقام الظاهرة بس.
   الربط: باسم الفريق (عربي/إنجليزي/اختصار) في مباريات اليوم ثم أمس
   بتوقيت الخرطوم — أوامر عند الطلب بس، بلا تنبيهات تلقائية جديدة.
   أسماء اللاعبين من المصدر كما هي؛ وصف القون الإنجليزي القالبي بيترجم
   بعبارات معروفة بس، ولو فضل فيه إنجليزي ما معروف بيتحذف الوصف بدل
   ما نطلع ترجمة مخترعة. */

const design = require('./design');

// نفس تطبيع awaiscode.js (همزات/ة/ى/تشكيل) + فك لهجات لاتينية للأسماء
function normalizeName(s) {
    return String(s == null ? '' : s)
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[ً-ٰٟۖ-ۭ]/g, '')
        .replace(/ـ/g, '')
        .replace(/[إأآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

// أسماء شائعة عند المستخدمين → الاسم المترجم في AR_TEAMS (مطبّعة)
const TEAM_ALIASES = {
    'مالقا': 'ملقه', 'برشا': 'برشلونه', 'البرشا': 'برشلونه', 'البارسا': 'برشلونه',
    'الريال': 'ريال مدريد', 'السيتي': 'مانشستر سيتي', 'اليونايتد': 'مانشستر يونايتد',
    'البايرن': 'بايرن ميونخ', 'الليفر': 'ليفربول', 'الارسنال': 'ارسنال',
    'باريس': 'باريس سان جيرمان', 'اليوفي': 'يوفنتوس', 'الاتليتي': 'اتلتيكو مدريد',
};

const variants = (s) => {
    const n = normalizeName(s);
    return [...new Set([n, n.replace(/^ال/, '')].filter(Boolean))];
};

function createFootballDetail({ arTeam }) {
    const teamAr = (t) => arTeam(t && t.displayName, t && t.shortDisplayName) || '';

    // ── ربط الفريق بمباراة حقيقية من أحداث scoreboard ──
    // entries: [{ code, event }] — مطابقة تامة أولاً ثم جزئية، والتعادل
    // بين أكتر من فريق = غموض صريح بقائمة، لا تخمين.
    function findMatch(entries, query) {
        const q0 = normalizeName(query);
        if (!q0) return { status: 'none' };
        const queries = [...new Set([TEAM_ALIASES[q0], q0].filter(Boolean).flatMap(variants))];
        const hits = [];
        for (const entry of entries || []) {
            const comp = (entry.event && entry.event.competitions && entry.event.competitions[0]) || {};
            for (const c of comp.competitors || []) {
                const t = c.team || {};
                const names = [teamAr(t), t.displayName, t.shortDisplayName, t.abbreviation].filter(Boolean);
                const nameVars = [...new Set(names.flatMap(variants))];
                let score = 0;
                if (queries.some(q => nameVars.includes(q))) score = 3;
                else if (queries.some(q => q.length >= 3 && nameVars.some(n => n.includes(q)))) score = 2;
                else if (queries.some(q => nameVars.some(n => n.length >= 3 && q.includes(n)))) score = 1;
                if (score) hits.push({ ...entry, side: c.homeAway, team: t, score });
            }
        }
        if (!hits.length) return { status: 'none' };
        const best = Math.max(...hits.map(h => h.score));
        const top = hits.filter(h => h.score === best);
        const seen = new Set(), uniq = [];
        for (const h of top) {
            const k = `${h.event.id}|${h.side}`;
            if (!seen.has(k)) { seen.add(k); uniq.push(h); }
        }
        if (uniq.length > 1) return { status: 'ambiguous', candidates: uniq };
        return { status: 'ok', ...uniq[0] };
    }

    // ── قراءة summary ──
    function stateOf(status) {
        const t = (status && status.type) || {};
        const name = String(t.name || '').toUpperCase();
        const detail = String(t.shortDetail || t.detail || '');
        if (/POSTPONED|CANCELED|CANCELLED|ABANDONED/.test(name) || /postponed|cancel/i.test(detail)) return 'postponed';
        if (/HALFTIME/.test(name) || detail === 'HT') return 'halftime';
        if (t.state === 'in') return 'live';
        if (t.state === 'post') return 'finished';
        return 'upcoming';
    }
    const minuteOf = (clock) => {
        const nums = String(clock || '').match(/\d+/g);
        return nums ? nums.reduce((a, n) => a + Number(n), 0) : null;
    };
    const people = (e) => (e.participants || []).map(p => p && p.athlete && p.athlete.displayName).filter(Boolean);

    /* ترجمة وصف القون القالبي من ESPN بعبارات معروفة بس (الأطول أولاً).
       أي إنجليزي يفضل بعد الترجمة = وصف ما بنعرفه، بيرجع null ويتحذف. */
    const HOW_PHRASES = [
        [/converts the penalty with an?\s+/i, 'سجلها من ركلة جزاء ب'],
        [/converts the penalty/i, 'سجلها من ركلة جزاء'],
        [/scores (?:a goal )?from the penalty spot/i, 'سجلها من نقطة الجزاء'],
        [/penalty (?:kick )?goal/i, 'ركلة جزاء'],
        [/direct free kick/i, 'ركلة حرة مباشرة'],
        [/free kick/i, 'ركلة حرة'],
        [/right[- ]footed shot/i, 'تسديدة بالرجل اليمين'],
        [/left[- ]footed shot/i, 'تسديدة بالرجل الشمال'],
        [/headed goal|header/i, 'رأسية'],
        [/from the (?:centre|center) of the (?:box|penalty area)/i, 'من قلب منطقة الجزاء'],
        [/from outside the (?:box|penalty area)/i, 'من برة منطقة الجزاء'],
        [/from the right side of the six yard box/i, 'من يمين منطقة الست ياردات'],
        [/from the left side of the six yard box/i, 'من شمال منطقة الست ياردات'],
        [/from the right side of the (?:box|penalty area)/i, 'من يمين منطقة الجزاء'],
        [/from the left side of the (?:box|penalty area)/i, 'من شمال منطقة الجزاء'],
        [/from very close range/i, 'من مسافة قريبة شديد'],
        [/from close range/i, 'من مسافة قريبة'],
        [/from a difficult angle on the right/i, 'من زاوية صعبة على اليمين'],
        [/from a difficult angle on the left/i, 'من زاوية صعبة على الشمال'],
        [/from more than (\d+) yards/i, 'من أكتر من $1 ياردة'],
        [/from (\d+) yards/i, 'من $1 ياردة'],
        [/from long range/i, 'من بعيد'],
        [/from the right wing/i, 'من الجناح اليمين'],
        [/from the left wing/i, 'من الجناح الشمال'],
        [/to the bottom left corner/i, 'في الزاوية الشمال التحت'],
        [/to the bottom right corner/i, 'في الزاوية اليمين التحت'],
        [/to the top left corner/i, 'في الزاوية الشمال الفوق'],
        [/to the top right corner/i, 'في الزاوية اليمين الفوق'],
        [/to the high (?:centre|center) of the goal/i, 'في أعلى وسط المرمى'],
        [/to the (?:centre|center) of the goal/i, 'في وسط المرمى'],
        [/to the bottom (?:centre|center) of the goal/i, 'في أسفل وسط المرمى'],
        [/following a corner/i, 'بعد ركنية'],
        [/following a set piece situation/i, 'بعد كرة ثابتة'],
        [/following a fast break/i, 'بعد هجمة مرتدة سريعة'],
        [/following a counter[- ]?attack/i, 'بعد هجمة مرتدة'],
        [/with a headed pass/i, 'بتمريرة بالراس'],
        [/with a through ball/i, 'بتمريرة بينية'],
        [/with a cross/i, 'بعرضية'],
        [/with a pass/i, 'بتمريرة'],
        [/\bshot\b/i, 'تسديدة'],
        [/\bgoal\b/i, 'قون'],
    ];
    function translateHow(raw) {
        let s = String(raw || '').trim().replace(/\.+$/, '').trim();
        if (!s) return null;
        for (const [re, ar] of HOW_PHRASES) s = s.replace(re, ar);
        s = s.replace(/\s+/g, ' ').replace(/\s+([،.])/g, '$1').trim();
        return /[A-Za-z]/.test(s) ? null : s;
    }

    /* حدث قون واحد: النتيجة بعد القون من نص الحدث نفسه
       ("Goal! Malaga 0, Barcelona 1." — صاحب الأرض أولاً في قالب ESPN،
       ومتحقق حياً) أو تراكمياً لو النص غايب؛ الصانع بس لو النص قال
       Assisted by (ركلة الجزاء ما عندها صانع)، والوصف من النص الحقيقي. */
    function parseGoal(e, running) {
        const text = String(e.text || '');
        const type = String((e.type && e.type.type) || '');
        const names = people(e);
        const m = text.match(/^Goal!\s+.+?\s+(\d+),\s+.+?\s+(\d+)\.\s*/);
        let score = null;
        if (m) { score = { home: Number(m[1]), away: Number(m[2]) }; running.home = score.home; running.away = score.away; }
        const ownGoal = /own/.test(type) || /^Own goal/i.test(text.replace(/^Goal!\s+.+?\s+\d+,\s+.+?\s+\d+\.\s*/, ''));
        const penalty = /penalty/.test(type);
        let how = ownGoal ? 'هدف في مرمى فريقه' : null, assistHow = null;
        const rest = m ? text.slice(m[0].length) : text;
        const assisted = /\.?\s*Assisted by\s+/i.test(rest);
        if (rest && !ownGoal) {
            const [main, assistPart] = rest.split(/\.?\s*Assisted by\s+/i);
            let desc = String(main || '').trim();
            const paren = desc.indexOf(') ');
            if (paren >= 0) desc = desc.slice(paren + 2);
            else if (names[0] && desc.startsWith(names[0])) desc = desc.slice(names[0].length).trim();
            how = translateHow(desc);
            if (assistPart) {
                const suffix = String(assistPart).match(/\b(with|following|after)\b[\s\S]*$/i);
                if (suffix) assistHow = translateHow(suffix[0]);
            }
        }
        return {
            minute: (e.clock && e.clock.displayValue) || '',
            teamId: e.team && e.team.id != null ? String(e.team.id) : null,
            scorer: names[0] || null,
            assist: assisted ? (names[1] || null) : (!text && !penalty && !ownGoal ? (names[1] || null) : null),
            assistHow, how, penalty, ownGoal, score,
        };
    }

    function parseSummary(summary) {
        const comp = summary && summary.header && summary.header.competitions && summary.header.competitions[0];
        if (!comp) return null;
        const pick = (ha) => (comp.competitors || []).find(c => c.homeAway === ha);
        const home = pick('home'), away = pick('away');
        if (!home || !away) return null;
        const side = (c) => ({
            id: c.team && c.team.id != null ? String(c.team.id) : null,
            team: c.team || {}, name: teamAr(c.team),
            score: c.score == null || c.score === '' ? null : Number(c.score),
        });
        const detail = {
            date: comp.date || null, state: stateOf(comp.status),
            clock: (comp.status && comp.status.displayClock) || '',
            home: side(home), away: side(away),
            goals: [], subs: [], cards: [], rosters: {}, stats: {},
        };
        const sideOf = (teamId) => teamId && teamId === detail.home.id ? 'home' : teamId && teamId === detail.away.id ? 'away' : null;
        detail.sideOf = sideOf;

        const running = { home: 0, away: 0 };
        for (const e of summary.keyEvents || []) {
            if (!e) continue;
            const type = String((e.type && e.type.type) || '');
            const minute = (e.clock && e.clock.displayValue) || '';
            const teamId = e.team && e.team.id != null ? String(e.team.id) : null;
            if (e.scoringPlay) {
                const g = parseGoal(e, running);
                if (!g.score) {   // بلا نص نتيجة: تراكمي، والهدف العكسي للخصم
                    const s = sideOf(g.teamId);
                    const forSide = g.ownGoal && s ? (s === 'home' ? 'away' : 'home') : s;
                    if (forSide) running[forSide]++;
                    g.score = { ...running };
                }
                detail.goals.push(g);
            } else if (type === 'substitution') {
                const n = people(e);
                if (n.length) detail.subs.push({ minute, teamId, in: n[0], out: n[1] || null });
            } else if (/card/.test(type)) {
                const n = people(e);
                if (n.length) detail.cards.push({ minute, teamId, player: n[0], red: /red/.test(type) });
            }
        }
        for (const r of summary.rosters || []) {
            const s = r.homeAway === 'home' || r.homeAway === 'away' ? r.homeAway : sideOf(r.team && String(r.team.id));
            if (s && Array.isArray(r.roster) && r.roster.length) detail.rosters[s] = r;
        }
        for (const t of (summary.boxscore && summary.boxscore.teams) || []) {
            const s = t.homeAway === 'home' || t.homeAway === 'away' ? t.homeAway : sideOf(t.team && String(t.team.id));
            if (!s) continue;
            const map = {};
            for (const st of t.statistics || []) if (st && st.name) map[st.name] = st.displayValue;
            detail.stats[s] = map;
        }
        return detail;
    }

    // ── عرض ──
    const scoreLine = (d, score) => {
        const s = score || { home: d.home.score, away: d.away.score };
        return s.home == null || s.away == null
            ? `${d.home.name} × ${d.away.name}` : `${d.home.name} ${s.home} - ${s.away} ${d.away.name}`;
    };
    function statusLine(d) {
        const when = d.date ? new Date(d.date).toLocaleString('ar-EG', { timeZone: 'Africa/Khartoum', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
        const st = { live: `🔴 مباشر ${d.clock}`.trim(), halftime: '⏸️ استراحة', finished: '✅ انتهت', postponed: '🟠 مؤجلة', upcoming: '🕐 لسه ما بدت' }[d.state];
        return [st, when ? `${when} بتوقيت الخرطوم` : ''].filter(Boolean).join(' • ');
    }
    const num = (d, side, key) => {
        const v = Number(d.stats[side] && d.stats[side][key]);
        return Number.isFinite(v) ? v : null;
    };
    const hasMatchStats = (d) => ['possessionPct', 'totalShots', 'shotsOnTarget'].some(k => num(d, 'home', k) != null || num(d, 'away', k) != null);

    // تعليق قصير من الظاهر بس: فارق/دقيقة + أرقام موجودة فعلاً
    function comment(d) {
        if (d.home.score == null || d.away.score == null) return null;
        const parts = [];
        const diff = d.home.score - d.away.score;
        const at = d.state === 'live' && d.clock ? ` في الدقيقة ${d.clock}` : d.state === 'halftime' ? ' في الاستراحة' : d.state === 'finished' ? ' في النهاية' : '';
        parts.push(diff === 0 ? `النتيجة متعادلة ${d.home.score} - ${d.away.score}${at}.`
            : `الفارق ${Math.abs(diff)} لصالح ${diff > 0 ? d.home.name : d.away.name}${at}.`);
        const ph = num(d, 'home', 'possessionPct'), pa = num(d, 'away', 'possessionPct');
        const sh = num(d, 'home', 'shotsOnTarget'), sa = num(d, 'away', 'shotsOnTarget');
        if (ph != null && pa != null) {
            const lead = ph >= pa ? ['home', ph, sh, sa] : ['away', pa, sa, sh];
            let s = `الأرقام الظاهرة: استحواذ ${d[lead[0]].name} ${lead[1]}%`;
            if (lead[2] != null && lead[3] != null) s += `، والتسديد على المرمى ${lead[2]} مقابل ${lead[3]}`;
            parts.push(s + '.');
        }
        return parts.join(' ');
    }

    /* توقع رأي بسيط وشفاف: النتيجة الحالية + قون واحد للأخطر في الأرقام
       الظاهرة لو الوقت كافي (اتنين بس لو بدري والأفضلية كبيرة شديد)،
       وبلا أرقام قون للمتقدم لو بدري. ما بنسمي مسجلين جايين أبداً. */
    function predict(d) {
        if (!['live', 'halftime'].includes(d.state) || d.home.score == null || d.away.score == null) return null;
        const minute = d.state === 'halftime' ? 45 : (minuteOf(d.clock) ?? 0);
        const rem = 90 - minute;
        const out = { home: d.home.score, away: d.away.score };
        if (rem <= 8) return out;
        const sh = num(d, 'home', 'shotsOnTarget'), sa = num(d, 'away', 'shotsOnTarget');
        const ph = num(d, 'home', 'possessionPct'), pa = num(d, 'away', 'possessionPct');
        if (sh != null && sa != null && sh !== sa) {
            const side = sh > sa ? 'home' : 'away';
            const diff = Math.abs(sh - sa), poss = side === 'home' ? ph : pa;
            if (diff >= 2 || rem >= 30) out[side] += (rem >= 40 && diff >= 5 && poss != null && poss >= 70) ? 2 : 1;
        } else if (rem >= 30 && d.home.score !== d.away.score) {
            out[d.home.score > d.away.score ? 'home' : 'away'] += 1;
        }
        return out;
    }
    function predictionLines(d) {
        const p = predict(d);
        if (!p) return [];
        return ['', 'تتوقع كم تنتهي؟', `توقعي أنا (رأي بس، ما حقيقة): ${scoreLine(d, p)}.`];
    }

    function goalBlock(d, g, full) {
        const lines = [`⚽ القون جابو ${g.scorer || 'لاعب ما ذكرو المصدر'}!`, scoreLine(d, g.score)];
        if (g.minute) lines.push(`الدقيقة ${g.minute}`);
        if (g.assist) lines.push(`الصنعو: ${g.assist}${g.assistHow ? ` — ${g.assistHow}` : ''}`);
        else if (full && !g.penalty && !g.ownGoal) lines.push('الصناعة: المصدر ما ذكر صانع.');
        if (g.how) lines.push(`كيف دخل: ${g.how}.`);
        return lines;
    }
    const noGoals = (d) => d.state === 'upcoming' ? 'المباراة لسه ما بدت، ما في أهداف.'
        : d.state === 'postponed' ? 'المباراة مؤجلة.' : 'ما في أهداف لحدي هسي حسب المصدر.';

    // .قون: آخر قون بالشكل الطلبو المستخدم + تعليق + سؤال توقع
    function renderLastGoal(d) {
        if (!d.goals.length) return design.box('⚽ القون', [scoreLine(d), statusLine(d), '', noGoals(d)].join('\n'));
        const lines = goalBlock(d, d.goals[d.goals.length - 1], true);
        const c = comment(d);
        if (c) lines.push('', c);
        lines.push(...predictionLines(d));
        if (d.state === 'finished') lines.push('', 'المباراة انتهت خلاص.');
        return design.box('⚽ آخر قون', lines.join('\n'));
    }
    // .اهداف: كل الأهداف بنفس الشكل، والتعليق والتوقع مرة واحدة في الآخر
    function renderGoals(d) {
        const lines = [scoreLine(d), statusLine(d)];
        if (!d.goals.length) lines.push('', noGoals(d));
        for (const g of d.goals) lines.push('', ...goalBlock(d, g, false));
        const c = d.goals.length ? comment(d) : null;
        if (c) lines.push('', c);
        lines.push(...(d.goals.length ? predictionLines(d) : []));
        return design.box('⚽ أهداف المباراة', lines.join('\n'));
    }

    const POSITION_AR = [
        [/goalkeeper/i, 'حارس'], [/left back|left wing back/i, 'ظهير شمال'], [/right back|right wing back/i, 'ظهير يمين'],
        [/defender|centre[- ]?back|center[- ]?back/i, 'مدافع'], [/defensive mid/i, 'وسط دفاعي'], [/attacking mid/i, 'وسط هجومي'],
        [/midfielder/i, 'وسط'], [/winger|wing/i, 'جناح'], [/forward|striker/i, 'مهاجم'],
    ];
    const positionAr = (p) => {
        const n = (p && (p.name || p.displayName)) || '';
        const hit = POSITION_AR.find(([re]) => re.test(n));
        return hit ? hit[1] : '';
    };
    // .تشكيلة <فريق>: فريق واحد (الطلبتو) — أساسي + احتياط، قائمة قصيرة
    function renderLineup(d, side) {
        const s = side === 'away' ? 'away' : 'home';
        const r = d.rosters[s];
        const head = [scoreLine(d), statusLine(d), ''];
        if (!r) return design.box(`👕 تشكيلة ${d[s].name}`, [...head, 'التشكيلة لسه ما متوفرة عند المصدر.'].join('\n'));
        const starters = r.roster.filter(x => x.starter)
            .sort((a, b) => (Number(a.formationPlace) || 99) - (Number(b.formationPlace) || 99));
        const bench = r.roster.filter(x => !x.starter);
        const lines = [...head];
        if (r.formation) lines.push(`الخطة: ${r.formation}`, '');
        lines.push(`*الأساسي (${starters.length}):*`);
        for (const x of starters) {
            const pos = positionAr(x.position);
            lines.push(`${x.jersey ? `${x.jersey}. ` : ''}${x.athlete && x.athlete.displayName}${pos ? ` — ${pos}` : ''}${x.subbedOut ? ' ↓' : ''}`);
        }
        if (bench.length) {
            lines.push('', `*الاحتياط (${bench.length}):*`);
            const names = bench.map(x => `${x.jersey ? `${x.jersey} ` : ''}${x.athlete && x.athlete.displayName}${x.subbedIn ? ' ↑' : ''}`);
            for (let i = 0; i < names.length; i += 3) lines.push(names.slice(i, i + 3).join(' • '));
        }
        const other = s === 'home' ? 'away' : 'home';
        lines.push('', `✦ تشكيلة ${d[other].name}: .تشكيلة ${d[other].name}`);
        return design.box(`👕 تشكيلة ${d[s].name}`, lines.join('\n'));
    }

    function renderSubs(d) {
        const lines = [scoreLine(d), statusLine(d), ''];
        if (!d.subs.length) lines.push(d.state === 'upcoming' ? 'المباراة لسه ما بدت.' : 'ما في تبديلات لحدي هسي حسب المصدر.');
        for (const s of d.subs) {
            const team = d.sideOf(s.teamId) ? d[d.sideOf(s.teamId)].name : '';
            lines.push(`${s.minute ? `${s.minute} ` : ''}🔁 ${team ? `${team}: ` : ''}دخل ${s.in}${s.out ? `، طلع ${s.out}` : ''}`);
        }
        return design.box('🔁 تبديلات المباراة', lines.join('\n'));
    }
    function renderCards(d) {
        const lines = [scoreLine(d), statusLine(d), ''];
        if (!d.cards.length) lines.push(d.state === 'upcoming' ? 'المباراة لسه ما بدت.' : 'ما في كروت لحدي هسي حسب المصدر.');
        for (const c of d.cards) {
            const team = d.sideOf(c.teamId) ? d[d.sideOf(c.teamId)].name : '';
            lines.push(`${c.minute ? `${c.minute} ` : ''}${c.red ? '🟥' : '🟨'} ${c.player}${team ? ` (${team})` : ''}`);
        }
        return design.box('🟨 كروت المباراة', lines.join('\n'));
    }

    const STAT_ROWS = [
        ['possessionPct', 'الاستحواذ', v => `${v}%`], ['totalShots', 'التسديدات'], ['shotsOnTarget', 'على المرمى'],
        ['wonCorners', 'الركنيات'], ['foulsCommitted', 'الأخطاء'], ['offsides', 'التسللات'], ['saves', 'التصديات'],
        ['totalPasses', 'التمريرات'], ['totalTackles', 'الافتكاكات'], ['interceptions', 'قطع الكرات'],
        ['totalClearance', 'التشتيتات'], ['yellowCards', 'كروت صفرا'], ['redCards', 'كروت حمرا'],
    ];
    function renderStats(d) {
        const lines = [scoreLine(d), statusLine(d), ''];
        if (!hasMatchStats(d)) {
            lines.push(d.state === 'upcoming' ? 'المباراة لسه ما بدت، ما في إحصائيات مباراة.' : 'إحصائيات المباراة ما متوفرة عند المصدر هسي.');
            return design.box('📊 إحصائيات المباراة', lines.join('\n'));
        }
        lines.push(`${d.home.name} │ ${d.away.name}`);
        for (const [key, label, fmt] of STAT_ROWS) {
            const h = d.stats.home && d.stats.home[key], a = d.stats.away && d.stats.away[key];
            if (h == null && a == null) continue;
            const f = (v) => v == null ? '—' : (fmt ? fmt(v) : v);
            lines.push(`${label}: ${f(h)} - ${f(a)}`);
            if (key === 'totalPasses') {   // الدقة محسوبة من رقمين حقيقيين، لا passPct المدوّرة
                const acc = (s) => { const t = num(d, s, 'totalPasses'), ok = num(d, s, 'accuratePasses'); return t && ok != null ? `${Math.round(ok / t * 100)}%` : null; };
                const ah = acc('home'), aa = acc('away');
                if (ah || aa) lines.push(`دقة التمرير: ${ah || '—'} - ${aa || '—'}`);
            }
        }
        return design.box('📊 إحصائيات المباراة', lines.join('\n'));
    }

    // .مباراة <فريق>: بطاقة سريعة + المسجلين + أوامر التفاصيل
    function renderMatch(d, queryTeam) {
        const lines = [scoreLine(d), statusLine(d)];
        if (d.goals.length) {
            lines.push('', '*الأهداف:*');
            for (const g of d.goals) lines.push(`⚽ ${g.minute ? `${g.minute} ` : ''}${g.scorer || 'ما ذكرو المصدر'} (${g.score.home} - ${g.score.away})${g.penalty ? ' — ركلة جزاء' : g.ownGoal ? ' — في مرماه' : ''}`);
        } else if (d.state !== 'upcoming') lines.push('', noGoals(d));
        const t = queryTeam || d.home.name;
        lines.push('', `✦ .قون ${t} • .اهداف ${t}`, `✦ .تشكيلة ${t} • .تبديلات ${t}`, `✦ .كروت ${t} • .احصائيات_المباراة ${t}`);
        return design.box('⚽ المباراة', lines.join('\n'));
    }

    return { findMatch, parseSummary, renderLastGoal, renderGoals, renderLineup, renderSubs, renderCards, renderStats, renderMatch, comment, predict, translateHow, minuteOf };
}

module.exports = { createFootballDetail, normalizeName };
