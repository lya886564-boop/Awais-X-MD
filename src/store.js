import fs from 'node:fs';
import path from 'node:path';
import { extractFacts } from './persona.js';

export class Store {
  constructor(dir) {
    this.file = path.join(dir, 'state.json');
    this.state = { activated: {}, protection: {}, memory: {}, counters: {}, adminAsked: {}, lastReply: {}, users: {}, quizzes: {}, polls: {}, guess: {}, riddle: {}, welcome: {} };
    try { this.state = { ...this.state, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch {}
    this.dir = dir;
  }
  save() {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.state));
    fs.renameSync(tmp, this.file);
  }
  mem(chat, sender) {
    const k = chat + '|' + sender;
    return (this.state.memory[k] ||= { facts: [], history: [], lengths: [], style: 'قصيرة' });
  }
  learn(chat, sender, text, reply) {
    const m = this.mem(chat, sender);
    for (const f of extractFacts(text)) if (!m.facts.includes(f)) m.facts.push(f);
    m.facts = m.facts.slice(-20);
    m.history.push({ role: 'user', text: text.slice(0, 400) });
    if (reply) m.history.push({ role: 'assistant', text: reply.slice(0, 400) });
    m.history = m.history.slice(-24);
    m.lengths = [...m.lengths, text.length].slice(-20);
    const avg = m.lengths.reduce((a,b)=>a+b,0) / m.lengths.length;
    m.style = avg < 30 ? 'قصيرة' : avg < 90 ? 'متوسطة' : 'طويلة';
    this.save();
    return m;
  }
  forget(chat, sender) { delete this.state.memory[chat+'|'+sender]; this.save(); }
  nextCounter(chat, sender) {
    const k = chat+'|'+sender;
    const n = this.state.counters[k] || 0;
    this.state.counters[k] = n + 1; this.save();
    return n;
  }
}
