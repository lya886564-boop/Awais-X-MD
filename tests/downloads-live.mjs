// Manual live check (not in npm test): small public PDF + public Telegram post.
// Production pinned-DNS path first. Some sandboxes resolve everything to fake
// 198.18.x.x proxy addresses, which SSRF protection correctly refuses; in that
// case only, content/parsing is re-checked via system fetch and labelled as such.
import fs from 'node:fs';
import { createDownloader } from '../src/downloads.js';
const cases = d => [
  ['direct-pdf', () => d.downloadFile('https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf')],
  ['telegram', () => d.downloadTelegram(process.argv[2] || 'https://t.me/telegram/441')],
];
async function run(d, label) {
  let dnsBlocked = false;
  for (const [name, fn] of cases(d)) {
    try {
      const f = await fn();
      console.log(label, name, 'OK', f.filename, f.mimetype, f.bytes, 'bytes');
      fs.rmSync(f.path, { force:true });
    } catch (e) {
      console.log(label, name, 'FAILED', e.message);
      if (String(e.message).includes('خاص')) dnsBlocked = true;
    }
  }
  return dnsBlocked;
}
if (await run(createDownloader(), 'production')) {
  console.log('sandbox fake DNS detected; content-only recheck (SSRF path covered by harness)');
  const transport = async url => {
    const r = await fetch(url, { redirect:'manual', headers:{ 'user-agent':'obito-uchiha-bot/1.0' } });
    return { status:r.status, headers:Object.fromEntries(r.headers), body:r.body };
  };
  await run(createDownloader({ transport, lookupFn: async () => [{ address:'93.184.216.34', family:4 }] }), 'content-only');
}
