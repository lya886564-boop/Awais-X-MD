import { config } from './config.js';
import { featureCommand } from './features.js';
import { downloadCommand } from './downloads.js';

export function calc(expr='') {
  const s = expr.replace(/[×x]/g,'*').replace(/÷/g,'/').replace(/[٠-٩]/g, d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  if (!/^[\d+\-*/().\s]+$/.test(s) || s.length > 80) return null;
  const toks = s.match(/\d+(?:\.\d+)?|[+\-*/()]/g); if (!toks) return null;
  let i = 0;
  const peek=()=>toks[i], next=()=>toks[i++];
  function factor(){ if(peek()==='('){next();const v=exprFn();if(next()!==')')throw 0;return v;} if(peek()==='-'){next();return -factor();} const n=Number(next()); if(!Number.isFinite(n))throw 0; return n; }
  function term(){ let v=factor(); while(peek()==='*'||peek()==='/'){const o=next(),r=factor(); v=o==='*'?v*r:v/r;} return v; }
  function exprFn(){ let v=term(); while(peek()==='+'||peek()==='-'){const o=next(),r=term(); v=o==='+'?v+r:v-r;} return v; }
  try { const v=exprFn(); return i===toks.length && Number.isFinite(v) ? v : null; } catch { return null; }
}

const WISDOM = ['الصبر مفتاح الفرج.','من جدّ وجد.','العلم في الصغر كالنقش على الحجر.','خير الكلام ما قلّ ودلّ.','الوقت كالسيف إن لم تقطعه قطعك.'];

export function menu(name=config.personaName, section='') {
  const sections={
   'ألعاب':['.مسابقة .خمن .لغز .حجر ورقة', '.نقاطي .يومي .اشتغل .صيد .تعدين', '.متجر .حقيبة .ترتيب .بروفايل'].join('\n'),
   'دين':['.سورة الأنفال .آية 2:255', '.أذكار صباح .مواقيت الخرطوم .هجري'].join('\n'),
   'أدوات':['.حاسبة .تحويل .تذكير .تصويت', '.طقس .ملاحظة .عكس .عد .زخرفة', '.نسبة .عمر .كتلة .ساعة', '.ملف رابط_مباشر .تلجرام رابط_منشور'].join('\n'),
   'مجموعة':['.قفل .فتح .حماية .ترحيب', '.منشن .معلومات_المجموعة .احذف بالرد'].join('\n'),
  };
  if(sections[section]) return sections[section];
  return ['أنا '+name+' | المطور: '+config.developerName+' '+config.developerNumber,'.القائمة ألعاب','.القائمة دين','.القائمة أدوات','.القائمة مجموعة','.المطور | كلمني باسمي أو رد عليّ.'].join('\n');
}

export async function runCommand(text, ctx) {
  const [cmd, ...rest] = text.slice(1).trim().split(/\s+/);
  const arg = rest.join(' ');
  const { store, chat, sender, isOwner, isGroup } = ctx;
  switch (cmd) {
    case 'القائمة': case 'قائمة': case 'منيو': return menu(ctx.name,arg);
    case 'بنق': case 'ping': return 'موجودة.';
    case 'المطور': case 'مطور': return `المطور: ${config.developerName}\nالرقم: ${config.developerNumber}`;
    case 'حاسبة': { const v=calc(arg); return v===null?'اكتب عملية صحيحة، مثال: .حاسبة 2+3*4':`الناتج: ${v}`; }
    case 'اختر': { const o=arg.split(/[،,]/).map(x=>x.trim()).filter(Boolean); return o.length<2?'اديني خيارين مفصولين بفاصلة.':`أختار: ${o[Math.floor((ctx.rng||Math.random)()*o.length)]}`; }
    case 'نرد': return `النرد: ${1+Math.floor((ctx.rng||Math.random)()*6)}`;
    case 'عملة': return (ctx.rng||Math.random)()<0.5?'صورة.':'كتابة.';
    case 'حكمة': return WISDOM[Math.floor((ctx.rng||Math.random)()*WISDOM.length)];
    case 'وقت': return new Intl.DateTimeFormat('ar-SD',{timeZone:config.timeZone,dateStyle:'full',timeStyle:'short'}).format(new Date());
    case 'رام': return `الرام المستخدم: ${Math.round(process.memoryUsage().rss/1048576)}MB`;
    case 'انساني': store.forget(chat,sender); return 'مسحت ذاكرتي عنك في المحادثة دي.';
    case 'تفعيل': if(!isOwner) return 'التفعيل للمالك بس.'; store.state.activated[chat]=true; store.save(); return 'اتفعّلت هنا.';
    case 'ايقاف': case 'إيقاف': if(!isOwner) return 'الإيقاف للمالك بس.'; delete store.state.activated[chat]; store.save(); return 'وقفت هنا.';
    case 'حماية': if(!isOwner||!isGroup) return 'الحماية للمالك في المجموعات بس.'; store.state.protection[chat]=arg!=='ايقاف'; store.save(); return store.state.protection[chat]?'الحماية شغالة: روابط وسبام وإساءة واضحة.':'الحماية وقفت.';
    case 'ملف': case 'تلجرام': case 'تيليغرام': case 'تحميل_تلجرام': return downloadCommand(cmd,arg,ctx);
    default: return featureCommand(cmd,arg,ctx);
  }
}
