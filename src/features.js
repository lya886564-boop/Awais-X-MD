// Clean, original, lightweight Arabic features. No original Claus plugin code,
// no embedded keys, no unofficial download/AI APIs, no eval/exec.
import crypto from 'node:crypto';
import { config } from './config.js';

export const norm = (s='') => String(s).replace(/[\u064B-\u065F\u0670]/g,'')
  .replace(/[إأآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/\s+/g,' ').trim().toLowerCase();
const num = s => Number(String(s||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(',','.'));
const pick = (a,rng=Math.random) => a[Math.floor(rng()*a.length)];
const fmtMs = ms => ms>=3600e3?`${Math.ceil(ms/3600e3)} ساعة`:ms>=60e3?`${Math.ceil(ms/60e3)} دقيقة`:`${Math.ceil(ms/1000)} ثانية`;

export function user(store, sender) {
  return (store.state.users[sender] ||= { points:0, bag:{}, cool:{}, wins:0, games:0, title:'', multiplierUntil:0, notes:[] });
}
function earn(u, base, now) { const v = u.multiplierUntil>now ? base*2 : base; u.points+=v; return v; }
function cooldown(u,key,ms,now){ const left=(u.cool[key]||0)+ms-now; if(left>0) return left; u.cool[key]=now; return 0; }

export const QUESTIONS = [
 ['ما عاصمة السودان؟',['الخرطوم','بورتسودان','ود مدني','الأبيض'],0],
 ['كم عدد أيام السنة الكبيسة؟',['365','366','364','367'],1],
 ['أكبر كوكب في المجموعة الشمسية؟',['زحل','الأرض','المشتري','نبتون'],2],
 ['ما العنصر الكيميائي الذي رمزه O؟',['ذهب','أكسجين','حديد','فضة'],1],
 ['كم عدد لاعبي فريق كرة القدم في الملعب؟',['9','10','11','12'],2],
 ['أطول نهر في أفريقيا؟',['النيجر','الكونغو','النيل','الزامبيزي'],2],
 ['ما وحدة قياس القوة؟',['جول','نيوتن','واط','أمبير'],1],
 ['كم عدد قارات العالم؟',['5','6','7','8'],2],
 ['من كتب مسرحية هاملت؟',['ديكنز','شكسبير','تولستوي','هوجو'],1],
 ['ما أسرع حيوان بري؟',['الأسد','الفهد','الحصان','الغزال'],1],
 ['كم دقيقة في ثلاث ساعات؟',['120','160','180','200'],2],
 ['ما الغاز الذي نتنفسه للبقاء؟',['النيتروجين','الأكسجين','الهيدروجين','الهيليوم'],1],
 ['أصغر عدد أولي؟',['0','1','2','3'],2],
 ['ما عاصمة اليابان؟',['سيول','بكين','طوكيو','بانكوك'],2],
 ['كم عدد أضلاع السداسي؟',['5','6','7','8'],1],
 ['أقرب كوكب إلى الشمس؟',['الزهرة','عطارد','المريخ','الأرض'],1],
 ['ما أكبر محيط؟',['الأطلسي','الهندي','المتجمد','الهادئ'],3],
 ['كم عدد حروف كلمة «استقلال»؟',['7','8','9','10'],1],
];
const RIDDLES = [
 ['شيء له مفاتيح ولا يفتح باباً؟','البيانو'],['يمشي بلا أرجل ويدخل الأذن؟','الصوت'],
 ['له عين واحدة ولا يرى؟','الإبرة'],['كلما أخذت منه كبر؟','الحفرة'],
 ['شيء يزيد ولا ينقص؟','العمر'],['بيت بلا أبواب ولا نوافذ؟','بيت الشعر'],
 ['أخضر في الأرض وأسود في السوق وأحمر في البيت؟','الشاي'],['له أسنان ولا يعض؟','المشط'],
];
const JOKES=['مرة واحد اشترى ساعة ضد الموية، لقاها بتخاف من العرق.','الكتاب قال للقلم: كفاية، حياتي كلها خطوطك.','واحد نام متأخر عشان يصحى بدري في الحلم.'];
const FACTS=['الأخطبوط عنده ثلاثة قلوب.','العسل لا يفسد تقريباً إذا حُفظ جيداً.','ضوء الشمس يستغرق نحو 8 دقائق ليصل الأرض.','أطول عظمة في جسم الإنسان هي عظمة الفخذ.'];
export const SHOP = { 'تلميح':30, 'مضاعف':80, 'طاقة':50, 'لقب':150 };
export const SURAHS = 'الفاتحة،البقرة،آل عمران،النساء،المائدة،الأنعام،الأعراف،الأنفال،التوبة،يونس،هود،يوسف،الرعد،إبراهيم،الحجر،النحل،الإسراء،الكهف،مريم،طه،الأنبياء،الحج،المؤمنون،النور،الفرقان،الشعراء،النمل،القصص،العنكبوت،الروم،لقمان،السجدة،الأحزاب،سبأ،فاطر،يس،الصافات،ص،الزمر،غافر،فصلت،الشورى،الزخرف،الدخان،الجاثية،الأحقاف،محمد،الفتح،الحجرات،ق،الذاريات،الطور،النجم،القمر،الرحمن،الواقعة،الحديد،المجادلة،الحشر،الممتحنة،الصف،الجمعة،المنافقون،التغابن،الطلاق،التحريم،الملك،القلم،الحاقة،المعارج،نوح،الجن،المزمل،المدثر،القيامة،الإنسان،المرسلات،النبأ،النازعات،عبس،التكوير،الانفطار،المطففين،الانشقاق،البروج،الطارق،الأعلى،الغاشية،الفجر،البلد،الشمس،الليل،الضحى،الشرح،التين،العلق،القدر،البينة،الزلزلة،العاديات،القارعة،التكاثر،العصر،الهمزة،الفيل،قريش،الماعون،الكوثر،الكافرون،النصر،المسد،الإخلاص،الفلق،الناس'.split('،');
export function surahNumber(arg='') {
  const a=norm(arg).replace(/^سوره /,''); if(/^\d+$/.test(a)){const n=Number(a);return n>=1&&n<=114?n:null;}
  const i=SURAHS.findIndex(s=>norm(s)===a || norm(s).replace(/^ال/,'')===a.replace(/^ال/,''));
  return i<0?null:i+1;
}
const ADHKAR={
 صباح:'أصبحنا وأصبح الملك لله، والحمد لله.\nاللهم بك أصبحنا وبك أمسينا وبك نحيا وبك نموت وإليك النشور.\nرضيت بالله رباً وبالإسلام ديناً وبمحمد صلى الله عليه وسلم نبياً.',
 مساء:'أمسينا وأمسى الملك لله، والحمد لله.\nاللهم بك أمسينا وبك أصبحنا وبك نحيا وبك نموت وإليك المصير.\nأعوذ بكلمات الله التامات من شر ما خلق.',
 نوم:'باسمك اللهم أموت وأحيا.\nاللهم قني عذابك يوم تبعث عبادك.\nسبحان الله 33، والحمد لله 33، والله أكبر 34.'};

async function getJson(url, fetchFn=fetch){ const r=await fetchFn(url,{signal:AbortSignal.timeout(15000)}); if(!r.ok) throw new Error('http '+r.status); return r.json(); }
async function geocode(city, fetchFn){
  const u=new URL('https://geocoding-api.open-meteo.com/v1/search');
  u.search=new URLSearchParams({name:city,count:'1',language:'ar',format:'json'}).toString();
  return (await getJson(u,fetchFn)).results?.[0]||null;
}
const WMO={0:'صافي',1:'صافي غالباً',2:'غائم جزئياً',3:'غائم',45:'ضباب',48:'ضباب',51:'رذاذ',53:'رذاذ',55:'رذاذ',61:'مطر خفيف',63:'مطر',65:'مطر غزير',80:'زخات',81:'زخات',82:'زخات غزيرة',95:'عاصفة رعدية'};

export function handleGameText(text, ctx) {
  const {store,chat,sender}=ctx, now=ctx.now??Date.now(), q=store.state.quizzes[chat];
  if(!q) return null;
  if(now>q.until){ delete store.state.quizzes[chat]; store.save(); return null; }
  if(q.tried[sender]) return null;
  const letters=['أ','ب','ج','د']; let idx=letters.indexOf(text.trim());
  if(idx<0) idx=q.options.findIndex(o=>norm(o)===norm(text));
  if(idx<0) return null; // ordinary chatter is not swallowed
  q.tried[sender]=true; const u=user(store,sender); u.games++;
  if(idx===q.answer){ delete store.state.quizzes[chat]; u.wins++; const v=earn(u,25,now); store.save(); return `صح! كسبت ${v} نقطة. رصيدك ${u.points}.`; }
  store.save(); return 'غلط، محاولتك انتهت. الباقين يكملوا.';
}

const reminders=new Map();
export const FEATURES=[
 'قفل المجموعة','فتح المجموعة','ترحيب','منشن محدود','معلومات المجموعة','حذف بالرد',
 'نقاط وبنك','يومي','اشتغل','صيد','تعدين','هدية نقاط','ترتيب','متجر','شراء','حقيبة','استخدام أدوات','بروفايل','إنجازات',
 'مسابقة','تلميح مسابقة','تخمين رقم','حجر ورقة مقص','لغز','صندوق نقاط',
 'سورة بالاسم','آية','أذكار','مواقيت','تاريخ هجري','طقس',
 'تذكير','تصويت ونتائج','ملاحظات','تحويل وحدات','نسبة','عمر','مؤشر كتلة','رقم عشوائي','كلمة سر','عكس نص','عدّ نص','حذف تشكيل','زخرفة','ساعة مدن','نكتة','معلومة'];

export async function featureCommand(cmd, arg, ctx) {
  const {store,chat,sender,isOwner,isGroup}=ctx, now=ctx.now??Date.now(), rng=ctx.rng||Math.random;
  const u=user(store,sender), admin=isOwner||ctx.senderAdmin;
  const save=v=>{store.save();return v;};
  switch(cmd){
   case 'قفل': case 'فتح': {
     if(!isGroup||!admin) return 'للأدمن في المجموعات بس.';
     if(!ctx.botAdmin||!ctx.groupSetting) return 'لازم أكون أدمن أولاً؛ أدمن موجود يرقّيني.';
     await ctx.groupSetting(cmd==='قفل'); return cmd==='قفل'?'قفلت المجموعة.':'فتحت المجموعة.'; }
   case 'ترحيب': if(!isGroup||!isOwner) return 'للمالك في المجموعات بس.'; store.state.welcome[chat]=arg!=='ايقاف'; return save(store.state.welcome[chat]?'الترحيب شغال.':'الترحيب وقف.');
   case 'منشن': {
     if(!isGroup||!admin) return 'للأدمن في المجموعات بس.';
     const ps=(ctx.group?.participants||[]).slice(0,20); if(!ps.length) return 'ما عندي قائمة أعضاء هسي.';
     await ctx.send((arg||'تنبيه')+'\n'+ps.map(p=>'@'+String(p.id).split('@')[0].split(':')[0]).join(' '), ps.map(p=>p.id)); return ''; }
   case 'معلومات_المجموعة': { if(!isGroup||!ctx.group) return 'في المجموعات بس.';
     const ps=ctx.group.participants||[]; return `${ctx.group.subject||'مجموعة'}\nالأعضاء: ${ps.length}، الأدمن: ${ps.filter(p=>p.admin).length}\n${(ctx.group.desc||'بلا وصف').slice(0,300)}`; }
   case 'احذف': if(!admin) return 'للأدمن بس.'; if(!ctx.botAdmin||!ctx.deleteQuoted) return 'رد على الرسالة، ولازم أكون أدمن.'; await ctx.deleteQuoted(); return 'حذفتها.';
   case 'نقاطي': case 'بنك': { const all=Object.entries(store.state.users).sort((a,b)=>b[1].points-a[1].points);
     return `رصيدك: ${u.points} نقطة\nترتيبك: ${all.findIndex(([k])=>k===sender)+1} من ${all.length}${u.title?'\nلقبك: '+u.title:''}`; }
   case 'يومي': { const l=cooldown(u,'daily',20*3600e3,now); if(l) return `ارجع بعد ${fmtMs(l)}.`; const v=earn(u,50,now); return save(`يوميتك ${v} نقطة. رصيدك ${u.points}.`); }
   case 'اشتغل': { const l=cooldown(u,'work',3600e3,now); if(l) return `تعبان، ارجع بعد ${fmtMs(l)}.`; const v=earn(u,15+Math.floor(rng()*26),now); return save(`اشتغلت وكسبت ${v}. رصيدك ${u.points}.`); }
   case 'صيد': { const l=cooldown(u,'fish',30*60e3,now); if(l) return `السمك شبعان، ارجع بعد ${fmtMs(l)}.`; const f=pick([['بلطي',12],['قرموط',18],['عجل',30],['ولا شيء',0]],rng); const v=f[1]?earn(u,f[1],now):0; return save(`صدت: ${f[0]} (+${v}). رصيدك ${u.points}.`); }
   case 'تعدين': { const l=cooldown(u,'mine',30*60e3,now); if(l) return `المعول سخن، ارجع بعد ${fmtMs(l)}.`; const f=pick([['حجر',5],['حديد',15],['فضة',28],['ذهب',60]],rng); const v=earn(u,f[1],now); return save(`لقيت ${f[0]} (+${v}). رصيدك ${u.points}.`); }
   case 'صندوق': { const l=cooldown(u,'box',6*3600e3,now); if(l) return `الصندوق الجاي بعد ${fmtMs(l)}.`; const v=earn(u,10+Math.floor(rng()*41),now); return save(`فتحت صندوق: +${v}. رصيدك ${u.points}.`); }
   case 'هدية': { const to=ctx.mentionedJids?.[0], v=Math.floor(num(arg.replace(/@\d+/g,'')));
     if(!to||to===sender||!(v>0)) return 'مثال: .هدية @شخص 20'; if(u.points<v) return 'رصيدك ما يكفي.';
     u.points-=v; user(store,to).points+=v; return save(`أهديت ${v} نقطة. رصيدك ${u.points}.`); }
   case 'ترتيب': { const a=Object.entries(store.state.users).sort((x,y)=>y[1].points-x[1].points).slice(0,10);
     return a.length?a.map(([k,v],i)=>`${i+1}. ${k.split('@')[0]} — ${v.points}`).join('\n'):'ما في نقاط لسه.'; }
   case 'متجر': return Object.entries(SHOP).map(([k,v])=>`${k}: ${v}`).join('\n')+'\n.اشتري تلميح';
   case 'اشتري': { const item=Object.keys(SHOP).find(k=>norm(k)===norm(arg)); if(!item) return 'شوف .متجر';
     if(u.points<SHOP[item]) return 'رصيدك ما يكفي.'; u.points-=SHOP[item];
     if(item==='لقب') u.title='نجم لونا'; else u.bag[item]=(u.bag[item]||0)+1; return save(`اشتريت ${item}. رصيدك ${u.points}.`); }
   case 'حقيبة': { const a=Object.entries(u.bag).filter(([,v])=>v>0); return a.length?a.map(([k,v])=>`${k} ×${v}`).join('\n'):'حقيبتك فاضية.'; }
   case 'استخدم': { const item=Object.keys(SHOP).find(k=>norm(k)===norm(arg));
     if(!item||!u.bag[item]) return 'ما عندك الأداة دي.';
     if(item==='مضاعف'){u.bag[item]--;u.multiplierUntil=now+3600e3;return save('النقاط مضاعفة ساعة.');}
     if(item==='طاقة'){u.bag[item]--;delete u.cool.work;return save('تقدر تشتغل هسي.');}
     if(item==='تلميح') return 'استعمل .تلميح أثناء مسابقة.'; return 'اللقب بيظهر في بروفايلك.'; }
   case 'بروفايل': return `${u.title||'لاعب'}\nالنقاط: ${u.points}، المستوى: ${1+Math.floor(u.points/200)}\nفوز: ${u.wins}، ألعاب: ${u.games}`;
   case 'إنجازات': case 'انجازات': { const a=[]; if(u.points>=100)a.push('جمع 100 نقطة'); if(u.points>=500)a.push('جمع 500 نقطة'); if(u.wins>=5)a.push('فاز 5 مرات'); if(u.games>=10)a.push('لعب 10 ألعاب'); if(u.title)a.push('عنده لقب'); return a.join('\n')||'لسه ما في إنجاز.'; }
   case 'مسابقة': { if(store.state.quizzes[chat]&&store.state.quizzes[chat].until>now) return 'في مسابقة شغالة.';
     const [q,options,answer]=pick(QUESTIONS,rng); store.state.quizzes[chat]={q,options,answer,tried:{},until:now+60e3}; store.save();
     return q+'\n'+options.map((o,i)=>`${'أبجد'[i]}. ${o}`).join('\n')+'\nجاوب بحرف، محاولة واحدة، 60 ثانية.'; }
   case 'تلميح': { const q=store.state.quizzes[chat]; if(!q) return 'ما في مسابقة.'; if(!u.bag['تلميح']) return 'اشتري تلميح من .متجر';
     u.bag['تلميح']--; return save(`الإجابة ما هي: ${q.options[(q.answer+1)%q.options.length]}`); }
   case 'خمن': { store.state.guess[chat]={n:1+Math.floor(rng()*100),tries:0}; return save('اخترت رقم 1-100. .تخمين 50'); }
   case 'تخمين': { const g=store.state.guess[chat]; if(!g) return 'ابدأ بـ .خمن'; const v=Math.floor(num(arg)); if(!(v>=1&&v<=100)) return 'رقم من 1 إلى 100.';
     g.tries++; if(v===g.n){delete store.state.guess[chat];u.wins++;u.games++;const p=earn(u,Math.max(5,35-g.tries*3),now);return save(`صح! +${p} نقطة.`);}
     return save(v<g.n?'أكبر.':'أصغر.'); }
   case 'حجر': { const mine=pick(['حجر','ورقة','مقص'],rng), yours=['حجر','ورقة','مقص'].find(x=>norm(arg).includes(norm(x)))||'حجر';
     u.games++; const win=(yours==='حجر'&&mine==='مقص')||(yours==='ورقة'&&mine==='حجر')||(yours==='مقص'&&mine==='ورقة');
     if(win){u.wins++;earn(u,10,now);} return save(`أنت ${yours}، أنا ${mine}. ${yours===mine?'تعادل.':win?'فزت +10.':'فزت أنا.'}`); }
   case 'لغز': { const [q,a]=pick(RIDDLES,rng); store.state.riddle[chat]={a}; return save(q+'\n.حل إجابتك'); }
   case 'حل': { const r=store.state.riddle[chat]; if(!r) return 'ابدأ بـ .لغز';
     if(norm(arg)===norm(r.a)||norm(arg).replace(/^ال/,'')===norm(r.a).replace(/^ال/,'')){delete store.state.riddle[chat];u.wins++;u.games++;const v=earn(u,20,now);return save(`صح! +${v}.`);} return 'لا، فكر تاني.'; }
   case 'سورة': { const n=surahNumber(arg); if(!n) return 'مثال: .سورة الأنفال أو .سورة 8';
     try{ const j=await getJson(`https://api.alquran.cloud/v1/surah/${n}/quran-uthmani`,ctx.fetchFn); const d=j.data;
       if(d.number!==n) return 'المصدر رجّع سورة غلط، وقفت.';
       return `سورة ${SURAHS[n-1]} (${n}) — ${d.numberOfAyahs} آية\n`+d.ayahs.map(a=>`${a.text} (${a.numberInSurah})`).join('\n');
     }catch{ return 'مصدر القرآن ما رد هسي.'; } }
   case 'آية': case 'اية': { const m=arg.match(/(\d{1,3})[:：](\d{1,3})/); if(!m) return 'مثال: .آية 2:255';
     try{ const j=await getJson(`https://api.alquran.cloud/v1/ayah/${m[1]}:${m[2]}/quran-uthmani`,ctx.fetchFn);
       return `${j.data.text}\n[${SURAHS[Number(m[1])-1]} ${m[2]}]`; }catch{ return 'ما لقيتها أو المصدر ما رد.'; } }
   case 'أذكار': case 'اذكار': return ADHKAR[Object.keys(ADHKAR).find(k=>norm(arg).includes(norm(k)))||'صباح'];
   case 'هجري': return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura',{timeZone:config.timeZone,dateStyle:'full'}).format(new Date(now));
   case 'طقس': { try{ const p=await geocode(arg||'الخرطوم',ctx.fetchFn); if(!p) return 'ما لقيت المدينة.';
       const u2=new URL('https://api.open-meteo.com/v1/forecast');
       u2.search=new URLSearchParams({latitude:p.latitude,longitude:p.longitude,current:'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m',daily:'temperature_2m_max,temperature_2m_min',timezone:'auto',forecast_days:'3'}).toString();
       const j=await getJson(u2,ctx.fetchFn), c=j.current;
       return `${p.name}${p.country?'، '+p.country:''}: ${WMO[c.weather_code]||'طقس متغير'}\n${c.temperature_2m}° (إحساس ${c.apparent_temperature}°)، رطوبة ${c.relative_humidity_2m}%، رياح ${c.wind_speed_10m} كم/س\nاليوم ${j.daily.temperature_2m_min[0]}–${j.daily.temperature_2m_max[0]}°\nالمصدر: Open-Meteo`;
     }catch{ return 'الطقس ما رد هسي.'; } }
   case 'مواقيت': { try{ const p=await geocode(arg||'الخرطوم',ctx.fetchFn); if(!p) return 'ما لقيت المدينة.';
       const parts=new Intl.DateTimeFormat('en-GB',{timeZone:p.timezone||config.timeZone,day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(now)).split('/');
       const j=await getJson(`https://api.aladhan.com/v1/timings/${parts.join('-')}?latitude=${p.latitude}&longitude=${p.longitude}&method=5`,ctx.fetchFn);
       const t=j.data.timings, clean=x=>String(x).slice(0,5);
       return `مواقيت ${p.name}\nالفجر ${clean(t.Fajr)}، الشروق ${clean(t.Sunrise)}\nالظهر ${clean(t.Dhuhr)}، العصر ${clean(t.Asr)}\nالمغرب ${clean(t.Maghrib)}، العشاء ${clean(t.Isha)}`;
     }catch{ return 'المواقيت ما ردت هسي.'; } }
   case 'تذكير': { const m=arg.match(/^(\d+)\s*(ث|د|س)?\s+(.+)/); if(!m) return 'مثال: .تذكير 10د اشرب موية';
     const ms=Number(m[1])*({ث:1000,د:60e3,س:3600e3}[m[2]||'د']); if(ms<1000||ms>24*3600e3) return 'من ثانية إلى 24 ساعة.';
     const key=chat+'|'+sender+'|'+now; reminders.set(key,setTimeout(()=>{reminders.delete(key);ctx.send('تذكير: '+m[3]).catch(()=>{});},ms));
     return 'حأذكرك. التذكير بيضيع لو البوت اتعاد تشغيله.'; }
   case 'تصويت': { const p=arg.split('|').map(x=>x.trim()).filter(Boolean); if(p.length<3||p.length>7) return 'مثال: .تصويت أحسن؟ | شاي | قهوة';
     store.state.polls[chat]={q:p[0],options:p.slice(1),votes:{}}; return save(p[0]+'\n'+p.slice(1).map((o,i)=>`${i+1}. ${o}`).join('\n')+'\n.صوت 1'); }
   case 'صوت': { const p=store.state.polls[chat]; if(!p) return 'ما في تصويت.'; const i=Math.floor(num(arg))-1; if(!p.options[i]) return 'رقم خيار صحيح.';
     p.votes[sender]=i; return save('اتسجل صوتك.'); }
   case 'نتائج': { const p=store.state.polls[chat]; if(!p) return 'ما في تصويت.';
     return p.q+'\n'+p.options.map((o,i)=>`${o}: ${Object.values(p.votes).filter(v=>v===i).length}`).join('\n'); }
   case 'ملاحظة': if(!arg) return 'اكتب الملاحظة.'; u.notes=[...u.notes,arg.slice(0,300)].slice(-20); return save('اتحفظت.');
   case 'ملاحظاتي': return u.notes.length?u.notes.map((n,i)=>`${i+1}. ${n}`).join('\n'):'ما عندك ملاحظات.';
   case 'مسح_ملاحظة': { const i=Math.floor(num(arg))-1; if(!u.notes[i]) return 'رقم غلط.'; u.notes.splice(i,1); return save('اتمسحت.'); }
   case 'تحويل': { const m=arg.match(/([\d.]+)\s*(\S+)\s+(?:إلى|الى|ل)?\s*(\S+)/); if(!m) return 'مثال: .تحويل 5 كم ميل';
     const v=Number(m[1]), a=norm(m[2]), b=norm(m[3]);
     const table={'كم|ميل':0.621371,'ميل|كم':1.60934,'م|قدم':3.28084,'قدم|م':0.3048,'كجم|رطل':2.20462,'رطل|كجم':0.453592,'كم|م':1000,'م|كم':0.001,'كجم|جم':1000,'جم|كجم':0.001};
     if(a==='سيلسيوس'&&b==='فهرنهايت') return `${(v*9/5+32).toFixed(2)} فهرنهايت`;
     if(a==='فهرنهايت'&&b==='سيلسيوس') return `${((v-32)*5/9).toFixed(2)} سيلسيوس`;
     const f=table[a+'|'+b]; return f?`${(v*f).toFixed(4).replace(/0+$/,'').replace(/\.$/,'')} ${m[3]}`:'وحدات مدعومة: كم، ميل، م، قدم، كجم، رطل، جم، سيلسيوس، فهرنهايت.'; }
   case 'نسبة': { const [a,b]=arg.split(/\s+/).map(num); return b?`${(a/b*100).toFixed(2)}%`:'مثال: .نسبة 45 60'; }
   case 'عمر': { const d=new Date(arg); if(isNaN(d)||d>new Date(now)) return 'مثال: .عمر 2005-05-01';
     const y=(now-d)/(365.2425*86400e3); return `العمر تقريباً ${Math.floor(y)} سنة و${Math.floor((y%1)*12)} شهر.`; }
   case 'كتلة': { const [w,h]=arg.split(/\s+/).map(num); if(!w||!h) return 'مثال: .كتلة 70 1.75'; const m=h>3?h/100:h; return `مؤشر الكتلة: ${(w/(m*m)).toFixed(1)}`; }
   case 'عشوائي': { const [a=1,b=100]=arg.split(/\s+/).filter(Boolean).map(num); const lo=Math.min(a,b),hi=Math.max(a,b); return String(lo+Math.floor(rng()*(hi-lo+1))); }
   case 'كلمة_سر': { const n=Math.min(40,Math.max(10,Math.floor(num(arg))||16)), cs='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
     return [...crypto.randomBytes(n)].map(x=>cs[x%cs.length]).join(''); }
   case 'عكس': return [...arg].reverse().join('')||'اكتب نصاً.';
   case 'عد': return `حروف: ${[...arg].length}، كلمات: ${arg.trim()?arg.trim().split(/\s+/).length:0}`;
   case 'بدون_تشكيل': return arg.replace(/[\u064B-\u065F\u0670]/g,'');
   case 'زخرفة': return arg?`✦ ${arg.split('').join('ـ')} ✦`:'اكتب نصاً.';
   case 'ساعة': { const cities={'الخرطوم':'Africa/Khartoum','القاهرة':'Africa/Cairo','الرياض':'Asia/Riyadh','دبي':'Asia/Dubai','لندن':'Europe/London','طوكيو':'Asia/Tokyo','نيويورك':'America/New_York'};
     const c=Object.keys(cities).find(k=>norm(k)===norm(arg)); if(!c) return 'مدن: '+Object.keys(cities).join('، ');
     return c+': '+new Intl.DateTimeFormat('ar',{timeZone:cities[c],dateStyle:'medium',timeStyle:'short'}).format(new Date(now)); }
   case 'نكتة': return pick(JOKES,rng);
   case 'معلومة': return pick(FACTS,rng);
   default: return null;
  }
}
export function welcomeText(name, participants){
  const ps=participants.slice(0,10);
  return { text:`أهلاً ${ps.map(p=>'@'+String(p).split('@')[0].split(':')[0]).join(' ')}، أنا ${name}. نورتوا.`, mentions:ps };
}
