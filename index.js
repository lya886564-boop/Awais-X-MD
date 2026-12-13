import http from 'node:http';
import { config } from './src/config.js';
import { Store } from './src/store.js';
import { makeHandler } from './src/bot.js';
import { startWhatsApp, isNight } from './src/whatsapp.js';

const port = Number(process.env.PORT || 8000);
http.createServer((req,res)=>{ res.writeHead(200,{'content-type':'text/plain'}); res.end('ok'); }).listen(port);

if (process.env.SIMULATE_ONLY !== '1') {
  const store = new Store(config.dataDir);
  const handle = makeHandler({ store });
  let sock = null;
  async function tick() {
    try {
      if (isNight()) { if (sock) { try { sock.end(undefined); } catch {} sock = null; } return; }
      if (!sock) {
        sock = await startWhatsApp(handle, store);
        sock.closed.then(({loggedOut}) => { sock = null; if (!loggedOut) setTimeout(tick, 15000); });
      }
    } catch (e) { sock = null; console.log('start error:', e.message); }
  }
  tick();
  setInterval(tick, 60_000).unref?.();
}
