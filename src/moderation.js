// Clear rules only. No self-promotion, no exploits, no arbitrary kicks.
const SEVERE = ['يا كلب','يا حمار','ابن الكلب','يلعن ابوك','يلعن أبوك','تفو عليك'];
export function violation(text='', { protection=false, recentCount=0 } = {}) {
  if (!protection) return null;
  if (recentCount >= 6) return 'سبام';
  if (/chat\.whatsapp\.com\/|https?:\/\//i.test(text)) return 'رابط';
  const t = ' ' + text.trim() + ' ';
  if (SEVERE.some(w => t.includes(w))) return 'إساءة';
  return null;
}
export function moderationAction({ text, protection, recentCount, botAdmin, exempt }) {
  const v = violation(text, { protection, recentCount });
  if (!v || exempt) return null;
  if (!botAdmin) return { type: 'request-admin', reason: v };
  return { type: 'delete', reason: v };
}
export function shouldAskAdmin(lastAsked=0, now=Date.now()) { return now - lastAsked > 6*3600_000; }
