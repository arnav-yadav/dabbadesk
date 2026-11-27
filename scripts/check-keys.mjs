// One-minute check that the API keys in .env really work, before recording or deploying.
//   npm run check-keys
// With SARVAM_API_KEY: Sarvam reads a Hindi sentence aloud, then Sarvam transcribes that audio back (a full round trip).
// With GEMINI_API_KEY / OPENAI_API_KEY (or PARSER=sarvam): the AI turns the sentence into a change, checked by the app.
// Uses a few paise of credit. Prints timings and any error exactly as the service returned it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { console.log('No .env file found — copy .env.example to .env and paste your keys.'); }

const { keyStatus, speak, transcribe, interpret } = await import('../server/ai.js');
const { openDb } = await import('../server/db.js');
const D = await import('../server/domain.js');
const { todayIST, addDays } = await import('../server/dates.js');

const SENTENCE = 'Rohit Sharma ka kal lunch cancel kar do, aur Neha ko do roti extra dena';
const ms = (t0) => `${Math.round(performance.now() - t0)} ms`;
const k = keyStatus();
console.log(`Keys: Sarvam ${k.sarvam ? 'set' : 'not set'} · Gemini ${k.gemini ? 'set' : 'not set'} · OpenAI ${k.openai ? 'set' : 'not set'} · parser in use: ${k.parser}\n`);

const db = openDb(':memory:');
const kid = D.createKitchen(db, { name: 'Check', isDemo: true });
D.seedDemoRoster(db, kid);
const kitchen = db.prepare('SELECT * FROM kitchens WHERE id = ?').get(kid);
const customers = D.listCustomers(db, kid);
const today = todayIST();
let ok = true;
let heard = SENTENCE;

if (k.sarvam) {
  let t0 = performance.now();
  try {
    const wav = await speak('रोहित शर्मा का कल लंच कैंसल कर दो, और नेहा को दो रोटी एक्स्ट्रा देना', 'hi-IN');
    console.log(`✓ Sarvam read-aloud (bulbul): ${wav.length} bytes in ${ms(t0)}`);
    fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'data', 'check-keys.wav'), wav);
    t0 = performance.now();
    const r = await transcribe(wav, 'audio/wav', customers);
    heard = r.transcript;
    console.log(`✓ Sarvam speech-to-text (saaras): "${r.transcript}" (${r.language ?? '?'}) in ${ms(t0)}`);
  } catch (e) { ok = false; console.log(`✗ Sarvam: ${e.message}`); }
} else console.log('– Sarvam not set: skipping read-aloud and speech-to-text (the app uses the phone mic / typing instead).');

const t0 = performance.now();
const r = await interpret(heard, customers, { today, contextDate: addDays(today, 1) });
if (r.fallback_reason) { ok = false; console.log(`✗ AI parser (${k.parser}) failed, fell back to rules: ${r.fallback_reason}`); }
else console.log(`✓ Parser "${r.parser}" answered in ${ms(t0)}`);
const p = D.prepareProposal(db, kitchen, r.raw, today);
console.log(`  → ${p.intent}, ready to confirm: ${p.ready}`);
for (const c of p.changes) console.log(`    ${c.customer?.name ?? c.who ?? '?'} · ${c.start} · ${c.meals.join('+')} · ${c.rows.map(x => `${x.before.dabbas}→${x.after.dabbas} dabba, roti ${x.before.roti}→${x.after.roti}`).join('; ')}${c.issues.length ? ` · issues: ${c.issues.join(', ')}` : ''}`);
const expect = p.changes.some(c => c.customer?.name === 'Rohit Sharma' && c.rows.some(x => x.after.dabbas === 0)) && p.changes.some(c => c.customer?.name === 'Neha' && c.rows.some(x => x.after.extra === 2));
console.log(expect ? '✓ Understood correctly: Rohit Sharma lunch cancelled, Neha +2 roti' : '✗ Not the expected result (see above)');
const anyKey = k.sarvam || k.gemini || k.openai;
console.log(`\n${!(ok && expect) ? 'Something needs attention (see ✗ above).' : anyKey ? 'All good: the app is ready with these keys.' : 'No keys set: the app runs keyless (built-in parser, phone mic). Add keys to .env and run this again.'}`);
process.exitCode = ok && expect ? 0 : 1;
