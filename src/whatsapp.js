import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { numberOf } from './bot.js';
import { welcomeText } from './features.js';

export function isNight(date = new Date()) {
  const h = Number(new Intl.DateTimeFormat('en-GB',{timeZone:config.timeZone,hour:'2-digit',hourCycle:'h23'}).format(date));
  return h >= 21 || h < 4;
}

export function restoreSession(dir, env = process.env) {
  const file = path.join(dir, 'creds.json');
  if (fs.existsSync(file) || !env.AWAIS_SESSION_CREDS) return false;
  try {
    const raw = Buffer.from(env.AWAIS_SESSION_CREDS, 'base64').toString('utf8');
    JSON.parse(raw); // validate only; never log the value
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, raw, { mode: 0o600 });
    return true;
  } catch { return false; }
}

function textOf(msg) {
  const m = msg?.message || {};
  return m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || '';
}

export async function startWhatsApp(handle, store=null) {
  const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = await import('@whiskeysockets/baileys');
  const dir = path.join(config.dataDir, 'sessions', config.botNumber);
  restoreSession(dir);
  const { state, saveCreds } = await useMultiFileAuthState(dir);
  const sock = makeWASocket({ auth: state, printQRInTerminal: false, markOnlineOnConnect: false });
  sock.ev.on('creds.update', saveCreds);
  const metaCache = new Map();
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      try {
        if (!msg.message || msg.key.fromMe) continue;
        const chat = msg.key.remoteJid; if (!chat || chat === 'status@broadcast') continue;
        const isGroup = chat.endsWith('@g.us');
        const sender = msg.key.participant || chat;
        let botAdmin=false, senderAdmin=false, group=null, senderJid=sender;
        if (isGroup) {
          let meta = metaCache.get(chat);
          if (!meta || Date.now()-meta.at > 300_000) { meta={at:Date.now(), v:await sock.groupMetadata(chat).catch(()=>null)}; metaCache.set(chat,meta); }
          group = meta.v; const ps = meta.v?.participants || [];
          const meP = ps.find(p=>numberOf(p.id)===numberOf(sender) || numberOf(p.lid)===numberOf(sender));
          if (meP?.phoneNumber) senderJid = meP.phoneNumber;
          const me = [sock.user?.id, sock.user?.lid].filter(Boolean).map(numberOf);
          botAdmin = ps.some(p => me.includes(numberOf(p.id)) && p.admin);
          senderAdmin = ps.some(p => numberOf(p.id)===numberOf(sender) && p.admin);
        }
        const ctx = msg.message.extendedTextMessage?.contextInfo || {};
        const quotedPersona = !!ctx.participant && [sock.user?.id, sock.user?.lid].filter(Boolean).map(numberOf).includes(numberOf(ctx.participant));
        const mentioned = (ctx.mentionedJid||[]).some(j=>numberOf(j)===config.botNumber);
        await handle({ chat, sender:senderJid, group, mentionedJids:ctx.mentionedJid||[], text:textOf(msg), pushName:msg.pushName||null, isGroup, botAdmin, senderAdmin,
          quotedPersona, mentioned,
          send: (t, mentions) => sock.sendMessage(chat, { text:t, ...(mentions?{mentions}:{}) }, { quoted: msg }),
          sendFile: f => sock.sendMessage(chat, { document:fs.readFileSync(f.path), fileName:f.filename, mimetype:f.mimetype, caption:f.caption }, { quoted: msg }),
          groupSetting: lock => sock.groupSettingUpdate(chat, lock?'announcement':'not_announcement'),
          deleteQuoted: ctx.stanzaId ? () => sock.sendMessage(chat,{delete:{remoteJid:chat,id:ctx.stanzaId,participant:ctx.participant,fromMe:false}}) : null,
          deleteMessage: () => sock.sendMessage(chat, { delete: msg.key }) });
      } catch { /* one bad message must not kill the bot */ }
    }
  });
  sock.ev.on('group-participants.update', async ({id, participants, action}) => {
    try { if(action!=='add'||!store?.state.activated[id]||store.state.welcome[id]===false) return;
      const w=welcomeText(config.personaName, participants); await sock.sendMessage(id,{text:w.text,mentions:w.mentions});
    } catch {}
  });
  sock.closed = new Promise(resolve => {
    sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
      if (connection === 'open') console.log('WhatsApp connected');
      if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        console.log('WhatsApp closed', code === DisconnectReason.loggedOut ? '(logged out; pairing needed)' : '');
        resolve({ loggedOut: code === DisconnectReason.loggedOut });
      }
    });
  });
  return sock;
}
