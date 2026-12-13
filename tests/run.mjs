import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Store } from '../src/store.js';
import { makeHandler } from '../src/bot.js';
import { stripBanned, BANNED, MOOD_CYCLE, moodFor, shouldReply, honestIdentity, buildPrompt, extractFacts } from '../src/persona.js';
import { calc } from '../src/commands.js';
import { moderationAction } from '../src/moderation.js';
import { isNight, restoreSession } from '../src/whatsapp.js';

let pass=0, fail=0;
const t=(name,cond)=>{ cond?pass++:(fail++,console.log('FAIL',name)); };
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claus-'));
const store=new Store(dir);
let prompts=[];
const ai=async p=>{prompts.push(p); return 'رأيي مختلف، وبدافع عنه 🥰😍';};
const NAME='اختبار';
const handle=makeHandler({store,ai,name:NAME,rng:()=>0.5});
const sent=[]; let deleted=0;
const base={chat:'1@g.us',sender:'249111111111@s.whatsapp.net',isGroup:true,pushName:'✦ زول ✦',send:async x=>sent.push(x),deleteMessage:async()=>deleted++};

// silence + activation
t('silent group', await handle({...base,text:'.بنق'})===null && sent.length===0);
t('non-owner cannot activate', await handle({...base,text:'.تفعيل'})===null);
t('owner activates', !!(await handle({...base,sender:'249120591509@s.whatsapp.net',text:'.تفعيل'})));
t('ping', (await handle({...base,text:'.بنق'}))==='موجودة.');
t('menu short', (await handle({...base,text:'.القائمة'})).split('\n').length<=6);
t('developer exact', (await handle({...base,text:'.المطور'}))==='المطور: Obito Uchiha\nالرقم: 249120591509' && (await handle({...base,text:'.القائمة'})).includes('Obito Uchiha 249120591509'));
t('calc', calc('2+3*4')===14 && calc('(2+3)*4')===20 && calc('process.exit()')===null);
t('choice', /أختار:/.test(await handle({...base,text:'.اختر شاي، قهوة'})));

// persona selectivity
t('group ordinary ignored', !shouldReply({text:'صباح الخير',isGroup:true,rng:()=>0,name:NAME}));
t('called replies', shouldReply({text:NAME+' شنو رأيك',isGroup:true,name:NAME}));
t('quoted replies', shouldReply({text:'ليه؟',isGroup:true,quotedPersona:true,name:NAME}));
t('cooldown', !shouldReply({text:'شنو رأيكم؟',isGroup:true,now:1000,lastReplyAt:999,rng:()=>0,name:NAME}));
t('romantic exactly 40%', MOOD_CYCLE.filter(m=>m==='romantic').length===4 && MOOD_CYCLE.length===10);
t('minor no romantic', moodFor(0,'عمري 14')==='warm');
t('sad warm', moodFor(0,'أنا حزين')==='warm');
t('emoji filter all', stripBanned('أ'+BANNED.join('')+'ب')==='أب');
t('honest identity', /ذكاء اصطناعي/.test(honestIdentity('انتي إنسان بجد؟')||''));
t('pushName exact', buildPrompt({name:NAME,pushName:'✦ زول ✦',mood:'witty',memory:{},text:'هاي'}).includes('✦ زول ✦'));
t('no invented name', buildPrompt({name:NAME,pushName:null,mood:'witty',memory:{},text:'هاي'}).includes('لا تخترعي'));
t('facts', extractFacts('أنا بحب الكورة').length===1);
t('no sensitive memory', extractFacts('تذكري أن https://chat.whatsapp.com/x').length===0);

// learning/adaptation + argument prompt + filtered output
const r=await handle({...base,text:NAME+' أنا بحب الكورة، رأيك شنو؟'});
t('ai reply filtered', r && !r.includes('🥰') && !r.includes('😍'));
t('argue in prompt', /غالطي واختلفي ودافعي/.test(prompts.at(-1)));
t('learned fact', store.mem(base.chat,base.sender).facts.some(f=>f.includes('الكورة')));
t('style adapted', !!store.mem(base.chat,base.sender).style);
t('memory isolated', store.mem('2@g.us',base.sender).facts.length===0);

// moderation
t('delete only admin', moderationAction({text:'https://x',protection:true,botAdmin:false,exempt:false}).type==='request-admin');
t('admin deletes', moderationAction({text:'https://x',protection:true,botAdmin:true,exempt:false}).type==='delete');
t('exempt', moderationAction({text:'https://x',protection:true,botAdmin:true,exempt:true})===null);
t('protection off', moderationAction({text:'https://x',protection:false,botAdmin:true,exempt:false})===null);
store.state.protection[base.chat]=true;
const ask=await handle({...base,text:'شوف https://example.com',botAdmin:false,now:Date.now()+10_000_000});
t('asks admin, no self promote', ask?.type==='request-admin' && sent.at(-1).includes('ما بقدر أرقّي نفسي'));
await handle({...base,text:'https://example.com',botAdmin:true,now:Date.now()+20_000_000});
t('real delete call', deleted===1);

// night + session restore (fake creds only)
t('night 22 Khartoum', isNight(new Date('2026-12-13T20:00:00Z'))===true);
t('day 12 Khartoum', isNight(new Date('2026-12-13T10:00:00Z'))===false);
const sdir=path.join(dir,'sess');
t('session restore', restoreSession(sdir,{AWAIS_SESSION_CREDS:Buffer.from('{"fake":true}').toString('base64')})===true && fs.existsSync(path.join(sdir,'creds.json')));
t('session not overwritten', restoreSession(sdir,{AWAIS_SESSION_CREDS:Buffer.from('{"x":1}').toString('base64')})===false);

// source hygiene
const src=['index.js','src/bot.js','src/persona.js','src/commands.js','src/features.js','src/moderation.js','src/store.js','src/whatsapp.js','src/config.js']
  .map(f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8')).join('\n');
t('no eval/exec', !/\beval\s*\(|child_process|execSync/.test(src));
t('no old AI', !/simsimi|openai|chatgpt|X-Forwarded-For/i.test(src));
t('no embedded key', !/AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z]{20,}/.test(src));
t('gemini env only', src.includes('process.env.GEMINI_API_KEY'));
t('single name placeholder', (src.match(/PERSONA_NAME_PLACEHOLDER = /g)||[]).length===1);

console.log(`tests ${pass}/${pass+fail}`);
process.exit(fail?1:0);
