import { config } from './config.js';
import { runCommand } from './commands.js';
import { handleGameText } from './features.js';
import { moderationAction, shouldAskAdmin } from './moderation.js';
import { shouldReply, moodFor, buildPrompt, geminiReply, honestIdentity, stripBanned } from './persona.js';

export const numberOf = jid => String(jid||'').split('@')[0].split(':')[0];

export function makeHandler({ store, ai = geminiReply, name = config.personaName, rng = Math.random, fetchFn = fetch, downloader }) {
  const recent = new Map();
  return async function handle(m) {
    // m: {chat,sender,text,pushName,isGroup,botAdmin,senderAdmin,quotedPersona,mentioned,now,send,deleteMessage}
    const now = m.now ?? Date.now();
    const isOwner = numberOf(m.sender) === config.ownerNumber;
    const text = (m.text||'').trim(); if (!text) return null;
    const activated = !m.isGroup || !!store.state.activated[m.chat];
    const ctx = { store, chat:m.chat, sender:m.sender, isOwner, isGroup:m.isGroup, name, rng, fetchFn, now,
      senderAdmin:m.senderAdmin, botAdmin:m.botAdmin, group:m.group, mentionedJids:m.mentionedJids||[],
      send:m.send, sendFile:m.sendFile, downloader, groupSetting:m.groupSetting, deleteQuoted:m.deleteQuoted };
    const sendLong = async out => { const t=stripBanned(out); let buf='';
      for(const line of t.split('\n')){ if((buf+'\n'+line).length>3000&&buf){await m.send(buf);buf='';} buf=buf?buf+'\n'+line:line; }
      if(buf) await m.send(buf); };
    // Owner activation command is the only thing heard in a silent group.
    if (!activated) {
      if (isOwner && /^\.تفعيل(?:\s|$)/.test(text)) {
        const out = await runCommand(text, ctx);
        if (out) await sendLong(out);
        return out;
      }
      return null;
    }
    const key = m.chat+'|'+m.sender;
    const arr = (recent.get(key)||[]).filter(t=>now-t<10_000); arr.push(now); recent.set(key,arr);
    const act = moderationAction({ text, protection:!!store.state.protection[m.chat], recentCount:arr.length,
      botAdmin:!!m.botAdmin, exempt:isOwner||!!m.senderAdmin });
    if (act?.type === 'delete' && m.deleteMessage) { await m.deleteMessage(); return act; }
    if (act?.type === 'request-admin' && shouldAskAdmin(store.state.adminAsked[m.chat]||0, now)) {
      store.state.adminAsked[m.chat]=now; store.save();
      const out='عشان أحذف المخالفات لازم أدمن موجود يرقّيني أدمن. ما بقدر أرقّي نفسي.';
      await m.send(out); return act;
    }
    if (text.startsWith(config.prefix)) {
      const out = await runCommand(text, ctx);
        if (out) await sendLong(out);
      return out;
    }
    const game = handleGameText(text, ctx);
    if (game) { await m.send(stripBanned(game)); return game; }
    if (!shouldReply({ text, isGroup:m.isGroup, quotedPersona:m.quotedPersona, mentioned:m.mentioned,
      now, lastReplyAt:store.state.lastReply[m.chat]||0, rng, name })) return null;
    let reply = honestIdentity(text);
    if (!reply) {
      const memory = store.mem(m.chat, m.sender);
      const mood = moodFor(store.nextCounter(m.chat,m.sender), text);
      try { reply = await ai(buildPrompt({ name, pushName:m.pushName||null, mood, memory, text })); }
      catch { reply = null; }
      if (!reply) reply = 'الذكاء ما متاح هسي، جرّب بعد شوية.';
    }
    reply = stripBanned(reply);
    store.learn(m.chat, m.sender, text, reply);
    store.state.lastReply[m.chat]=now; store.save();
    await m.send(reply);
    return reply;
  };
}
