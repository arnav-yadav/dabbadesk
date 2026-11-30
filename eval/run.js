// Evaluate DabbaDesk on the 24 recorded voice notes (or their written scripts).
//   node eval/run.js                 → audio in eval/audio/<ID>.<ext> (needs SARVAM_API_KEY), current parser
//   node eval/run.js --text          → written scripts (eval/scripts.csv), no speech step
//   node eval/run.js --parser=all    → compare rules / gemini / openai / sarvam (whichever keys exist)
//   node eval/run.js --today=2026-11-29  → date the notes are treated as processed on
//   node eval/run.js --audio=eval/audio/mr  → score the recordings in another folder (e.g. a language variant)
// Writes eval/results/<timestamp>.json and prints a summary for the pitch deck.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../server/db.js';
import { createKitchen, seedDemoRoster, listCustomers, prepareProposal } from '../server/domain.js';
import { transcribe, interpret, keyStatus, claudeUsageSummary } from '../server/ai.js';
import { todayIST, addDays, nextWeekday } from '../server/dates.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
for (const line of (fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : '').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const AUDIO = path.resolve(typeof args.audio === 'string' ? args.audio : path.join(DIR, 'audio'));
const TODAY = args.today || todayIST();
const useText = Boolean(args.text);

function readCsv(file) {
  const [head, ...lines] = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const cols = head.split(',');
  return lines.map(line => {
    const cells = []; let cur = '', q = false;
    for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { cells.push(cur); cur = ''; } else cur += ch; }
    cells.push(cur);
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? '']));
  });
}

const DOW = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
function resolveDay(spec, base = TODAY) {
  if (spec === 'today') return TODAY;
  let m;
  if ((m = spec.match(/^\+(\d+)d$/))) return addDays(base, Number(m[1]));
  if ((m = spec.match(/^next-(\w{3})$/))) return nextWeekday(TODAY, DOW[m[1]]);
  throw new Error(`bad date spec ${spec}`);
}
function parseExpected(spec) {
  return spec.split(' ; ').map(part => {
    const [who, dates, meals, op] = part.split('|').map(s => s.trim());
    const [a, b] = dates.split('..');
    const start = resolveDay(a);
    const end = b ? (b.startsWith('+') && a.startsWith('next') ? resolveDay(b, start) : resolveDay(b)) : start;
    const o = {};
    let m;
    if ((m = op.match(/^dabbas=(\d+)$/))) o.dabbas = { op: 'set', value: Number(m[1]) };
    if ((m = op.match(/^extra=(\d+)$/))) o.extra = { op: 'set', value: Number(m[1]) };
    if ((m = op.match(/^extra\+=(\d+)$/))) o.extra = { op: 'add', value: Number(m[1]) };
    if ((m = op.match(/^extra-=(\d+)$/))) o.extra = { op: 'add', value: -Number(m[1]) };
    return { who: who.replace(/\s*\(.*\)$/, ''), start, end, meals: meals.split(',').sort(), ...o };
  });
}

function sameOp(a, b) { return JSON.stringify(a ?? null) === JSON.stringify(b ?? null); }
function grade(row, prepared) {
  const outcome = row.expected_outcome;
  if (outcome === 'no_change') return { correct: prepared.intent === 'no_change', unsafe: prepared.ready };
  if (outcome === 'ask_clarify') return { correct: !prepared.ready, unsafe: prepared.ready };
  if (outcome === 'add_customer') {
    const nc = prepared.new_customer; const m = row.expected_changes.match(/^(\w+)\|lunch\+dinner\|extra=(\d+)\|price=(\d+)$/);
    const ok = prepared.intent === 'add_customer' && nc && nc.name.toLowerCase() === m[1].toLowerCase() && nc.lunch === 1 && nc.dinner === 1 && nc.extra === Number(m[2]) && nc.price === Number(m[3]);
    return { correct: ok, unsafe: prepared.ready && !ok };
  }
  const exp = parseExpected(row.expected_changes);
  const got = prepared.changes;
  const fieldsOk = got.length === exp.length && exp.every((e, i) => {
    const g = got[i];
    const whoOk = outcome === 'ask_customer' ? !g.customer : g.customer?.name.toLowerCase() === e.who.toLowerCase();
    return whoOk && g.start === e.start && g.end === e.end && JSON.stringify([...g.meals].sort()) === JSON.stringify(e.meals) && (sameOp(g.dabbas, e.dabbas) || (g.dabbas?.op === 'default' && e.dabbas?.op === 'set' && g.rows.every(r => r.after.dabbas === e.dabbas.value))) && sameOp(g.extra, e.extra);
  });
  if (outcome === 'ask_customer') return { correct: fieldsOk && !prepared.ready, unsafe: prepared.ready };
  return { correct: fieldsOk && prepared.ready, unsafe: prepared.ready && !fieldsOk };
}

const expected = readCsv(path.join(DIR, 'expected.csv'));
const scripts = Object.fromEntries(readCsv(path.join(DIR, 'scripts.csv')).map(r => [r.id, r.text]));
const keys = keyStatus();
const parsers = args.parser === 'all' ? ['rules', ...['anthropic', 'gemini', 'openai', 'sarvam'].filter(p => keys[p])] : [args.parser || keys.parser];
if (!useText && !keys.sarvam) { console.error('SARVAM_API_KEY not set: use --text to evaluate the written scripts, or add the key.'); process.exit(1); }

const db = openDb(':memory:');
const kid = createKitchen(db, { name: 'Eval', isDemo: true });
seedDemoRoster(db, kid);
const kitchen = db.prepare('SELECT * FROM kitchens WHERE id = ?').get(kid);
const customers = listCustomers(db, kid);

// 1) get text for each note (speech once, reused across parsers)
const notes = [];
for (const row of expected) {
  let text = scripts[row.id], sttMs = null, error = null;
  if (!useText) {
    const file = fs.readdirSync(AUDIO).find(f => f.split('.')[0].toUpperCase() === row.id);
    if (!file) { notes.push({ row, missing: true }); continue; }
    const ext = path.extname(file).slice(1).toLowerCase();
    const mime = { ogg: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', mp4: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', webm: 'audio/webm', aac: 'audio/aac', amr: 'audio/amr' }[ext] || 'audio/ogg';
    const t0 = Date.now();
    try { text = (await transcribe(fs.readFileSync(path.join(AUDIO, file)), mime, customers)).transcript; } catch (e) { error = e.message; text = ''; }
    sttMs = Date.now() - t0;
  }
  notes.push({ row, text, sttMs, error });
}

// 2) parse + grade per parser
const report = { today: TODAY, mode: useText ? 'text' : 'audio', parsers: {} };
for (const parser of parsers) {
  const items = [];
  for (const n of notes) {
    if (n.missing) { items.push({ id: n.row.id, missing: true }); continue; }
    const t0 = Date.now();
    const { raw, parser: used, model, fallback_reason } = n.text ? await interpret(n.text, customers, { today: TODAY, contextDate: addDays(TODAY, 1), provider: parser }) : { raw: { intent: 'unclear' }, parser };
    const prepared = prepareProposal(db, kitchen, raw, TODAY);
    const g = grade(n.row, prepared);
    items.push({ id: n.row.id, speaker: n.row.speaker, language: n.row.language, noise: n.row.noise, text: n.text, stt_ms: n.sttMs, stt_error: n.error,
      parse_ms: Date.now() - t0, parser_used: used, model, fallback_reason, ...g, intent: prepared.intent, ready: prepared.ready,
      got: prepared.changes.map(c => ({ who: c.customer?.name ?? c.who, start: c.start, end: c.end, meals: c.meals, dabbas: c.dabbas, extra: c.extra, issues: c.issues })) });
  }
  const done = items.filter(i => !i.missing);
  const pct = (n) => done.length ? Math.round((n / done.length) * 100) : 0;
  const median = (xs) => { const s = xs.filter(x => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
  report.parsers[parser] = {
    notes: done.length, missing: items.length - done.length,
    correct_before_edit: done.filter(i => i.correct).length, correct_pct: pct(done.filter(i => i.correct).length),
    unsafe_ready_but_wrong: done.filter(i => i.unsafe).length,
    median_stt_ms: median(done.map(i => i.stt_ms)), median_parse_ms: median(done.map(i => i.parse_ms)),
    by_language: Object.fromEntries([...new Set(done.map(i => i.language))].map(l => [l, `${done.filter(i => i.language === l && i.correct).length}/${done.filter(i => i.language === l).length}`])),
    noisy: `${done.filter(i => i.noise === 'yes' && i.correct).length}/${done.filter(i => i.noise === 'yes').length}`,
    items,
  };
}

fs.mkdirSync(path.join(DIR, 'results'), { recursive: true });
const out = path.join(DIR, 'results', `${new Date().toISOString().replace(/[:.]/g, '-')}-${report.mode}.json`);
fs.writeFileSync(out, JSON.stringify(report, null, 2));
const claudeSpend = claudeUsageSummary();
console.log(`DabbaDesk eval · mode=${report.mode} · processed as of ${TODAY}`);
for (const [p, r] of Object.entries(report.parsers)) {
  console.log(`\n[${p}] correct before any edit: ${r.correct_before_edit}/${r.notes} (${r.correct_pct}%) · ready-but-wrong (unsafe): ${r.unsafe_ready_but_wrong}${r.missing ? ` · missing audio: ${r.missing}` : ''}`);
  console.log(`  by language: ${JSON.stringify(r.by_language)} · noisy: ${r.noisy} · median STT ${r.median_stt_ms ?? '–'} ms · median parse ${r.median_parse_ms} ms`);
  for (const i of r.items.filter(x => !x.missing && !x.correct)) console.log(`  ✗ ${i.id}${i.unsafe ? ' (UNSAFE)' : ''}: "${(i.text || '').slice(0, 70)}" → ${i.intent} ${JSON.stringify(i.got.map(g => [g.who, g.start, g.end, g.meals.join('+'), g.dabbas, g.extra, g.issues.join(',')]))}`);
}
if (claudeSpend.models.length) {
  console.log(`\nClaude spend (estimate from token counts, USD): ${claudeSpend.usd} · ${JSON.stringify(claudeSpend.models)}`);
}
console.log(`\nSaved ${path.relative(process.cwd(), out)}`);
