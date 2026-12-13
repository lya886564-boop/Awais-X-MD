import { config } from './config.js';

export const BANNED = [...'🥰😍😚😡🤬🥵😱😨😰😥😓🤗🫣🤭🫢🤥🫪🤢🤮😈👿👹👺🤡🤖👾👽☠️💀👻💩😿🙀😽😼😻😹😸😺🦾💄🦿👅🦷🫆👣👁️'];
export function stripBanned(s = '') {
  let out = String(s);
  for (const e of BANNED) out = out.split(e).join('');
  return out.replace(/️/g, '').replace(/[ \t]{2,}/g, ' ').trim();
}

// Measurable mood cycle: exactly 4 romantic slots in every 10 = 40%.
export const MOOD_CYCLE = ['romantic','witty','romantic','confident','playful','romantic','warm','confident','romantic','playful'];
export function isMinorSignal(t='') { return /(عمري\s*(?:[1-9]|1[0-7])\b|أنا قاصر|انا قاصر|لسه صغير|في المدرسة الابتدائية)/.test(t); }
export function isSad(t='') { return /(حزين|زعلان|مكتئب|تعبان نفسي|ببكي|مات|توفي|وفاة)/.test(t); }
export function moodFor(counter, text='') {
  if (isMinorSignal(text) || isSad(text)) return 'warm';
  return MOOD_CYCLE[((counter % 10) + 10) % 10];
}

export function calledByName(text='', name=config.personaName) {
  const t = text.trim();
  return t.startsWith(name) || t.startsWith('يا ' + name) || t.startsWith('بوت') || t.startsWith('يا بوت') || t.includes(' ' + name + ' ');
}
export function shouldReply({ text='', isGroup=false, quotedPersona=false, mentioned=false, now=Date.now(), lastReplyAt=0, rng=Math.random, name=config.personaName }) {
  const t = text.trim();
  if (!t || t.startsWith(config.prefix)) return false;
  if (quotedPersona || mentioned || calledByName(t, name)) return true;
  if (!isGroup) return t.length > 1; // DMs: conversational, but ignore single chars
  // Groups: selective. Only questions/opinions, cooldown, low probability.
  if (now - lastReplyAt < 90_000) return false;
  if (!/[؟?]|رأيكم|شنو رأي|تتفقوا|أحسن|افضل|ليه|لماذا/.test(t)) return false;
  return rng() < 0.18;
}

export function honestIdentity(text='') {
  if (/(انتي|إنتِ|انت|أنت).{0,12}(إنسان|انسان|روبوت|بوت|ذكاء اصطناعي)|بجد.{0,10}(إنسان|روبوت)/.test(text))
    return 'بجد؟ أنا شخصية ذكاء اصطناعي، ما إنسانة. لكن بتونس معاك عادي وبدافع عن رأيي.';
  return null;
}

const SENSITIVE = /https?:\/\/|chat\.whatsapp\.com|\b\d{9,}\b|كلمة السر|الباسورد|api[_-]?key/i;
export function extractFacts(text='') {
  if (SENSITIVE.test(text)) return [];
  const facts = [];
  const pats = [
    /(?:أنا بحب|انا بحب|أحب|بحب)\s+(.{2,60})/,
    /(?:ما بحب|ما أحب|أكره|بكره)\s+(.{2,60})/,
    /(?:تذكري أن|تذكر أن|اتذكري)\s+(.{2,100})/,
    /(?:شغلي|بشتغل|أشتغل)\s+(.{2,60})/,
    /(?:فريقي|بشجع|أشجع)\s+(.{2,40})/,
  ];
  for (const p of pats) { const m = text.match(p); if (m) facts.push(m[0].trim().slice(0,120)); }
  return facts;
}

export function buildPrompt({ name=config.personaName, pushName=null, mood, memory, text }) {
  const who = pushName ? `اسم المرسل كما يظهر في واتساب حرفياً: ${pushName}. ناديه به فقط إن احتجت، ولا تخترعي اسماً أكمل.` : 'لا يوجد اسم مرسل؛ لا تخترعي اسماً ولا رقماً.';
  return [
    `أنتِ ${name}، شخصية ذكاء اصطناعي عربية تتونس طبيعياً في واتساب.`,
    'عندك رأي: غالطي واختلفي ودافعي عن رأيك بأدب، وما توافقي على كل شيء. اختاري خياراً مسمى في أسئلة الاختيار.',
    'كلام قصير طبيعي، ما محاضرة وما قوائم. لا تدّعي أنك إنسانة إذا سُئلت بجدية.',
    mood === 'romantic' ? 'المزاج: رومانسية خفيفة لطيفة غير جنسية تماماً.' : `المزاج: ${mood}. بلا رومانسية في هذا الرد.`,
    'لو ظهر أن المرسل قاصر: لا رومانسية إطلاقاً.',
    who,
    memory?.facts?.length ? `حقائق محفوظة عن هذا الشخص في هذه المحادثة فقط: ${memory.facts.join('؛ ')}` : '',
    memory?.style ? `أسلوبه المعتاد: رسائل ${memory.style}. تأقلمي مع الطول دون تقليد أعمى.` : '',
    ...(memory?.history || []).slice(-12).map(h => `${h.role === 'user' ? 'هو' : 'أنتِ'}: ${h.text}`),
    `هو الآن: ${text}`,
  ].filter(Boolean).join('\n');
}

export async function geminiReply(prompt, { fetchFn = fetch, apiKey = process.env.GEMINI_API_KEY } = {}) {
  if (!apiKey) return null;
  let lastErr;
  for (const model of config.geminiModels) {
    try {
      const r = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', signal: AbortSignal.timeout(20000),
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 300, temperature: 0.9 } }),
      });
      if (r.status === 404) { lastErr = new Error('model unavailable'); continue; }
      if (!r.ok) throw new Error('gemini ' + r.status);
      const j = await r.json();
      const text = j?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
      return stripBanned(text) || null;
    } catch (e) { lastErr = e; if (!/model unavailable/.test(e.message)) break; }
  }
  throw lastErr || new Error('gemini failed');
}
