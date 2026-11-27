const APP = new URL('../../server/', import.meta.url).href;
const { openDb } = await import(APP + 'db.js');
const { createKitchen, seedDemoRoster, listCustomers, prepareProposal, applyProposal } = await import(APP + 'domain.js');
const { parseRules } = await import(APP + 'parser-rules.js');
const { CASES } = await import('./round3-cases.mjs');
const TODAY = '2026-11-28';
const DEF_EXTRA = { Dev: 2, Vivek: 1 };
const dt = (s) => s.includes('/') ? `2026-12-${s.split('/')[0].padStart(2, '0')}` : `2026-11-${s}`;
function parseRow(r) {
  const m = r.match(/^(.+?) (\S+) (L|D) (\d+)(?: e(-?\d+))?(?: n:(.+))?$/);
  const [, name, d, meal, dab, e, note] = m;
  const dabbas = Number(dab);
  return { name, date: dt(d), meal: meal === 'L' ? 'lunch' : 'dinner', dabbas, extra: e !== undefined ? Number(e) : dabbas === 0 ? 0 : (DEF_EXTRA[name] ?? 0), note: note ?? null };
}
const filter = process.argv[2];
const out = { correct: [], asked_ok: [], OVER_ASKED: [], SILENT_WRONG: [] };
for (const [id, text, exp, pre] of CASES) {
  if (filter && !id.startsWith(filter)) continue;
  const db = openDb(':memory:');
  const kid = createKitchen(db, { name: 'T', isDemo: true });
  seedDemoRoster(db, kid);
  const kitchen = db.prepare('SELECT * FROM kitchens WHERE id = ?').get(kid);
  const customers = listCustomers(db, kid);
  const parse = (t) => parseRules(t, customers, { today: TODAY, contextDate: '2026-11-29' });
  if (pre) applyProposal(db, kitchen, parse(pre), { today: TODAY });
  const raw = parse(text);
  const p = prepareProposal(db, kitchen, raw, TODAY);
  let got, applied = null;
  if (p.ready) {
    applied = applyProposal(db, kitchen, raw, { today: TODAY }).applied ?? [];
    { const m=new Map(); for (const a of applied) m.set(a.name+a.date+a.meal,a); applied=[...m.values()]; }
    got = applied.map(a => `${a.name} ${a.date.slice(5)} ${a.meal[0].toUpperCase()} ${a.after.dabbas} e${a.after.extra}${a.after.note ? ' n:' + a.after.note : ''}`);
  } else {
    got = `ASK intent=${raw.intent} q=${raw.question ?? ''} issues=${JSON.stringify(p.changes.map(c => c.issues))} who=${JSON.stringify(p.changes.map(c => c.who))}`;
  }
  let verdict;
  if (exp === 'ask') verdict = p.ready ? (applied.length ? 'SILENT_WRONG' : 'correct') : 'asked_ok';
  else if (exp === 'none') verdict = p.ready && applied.length ? 'SILENT_WRONG' : p.ready ? 'correct' : 'asked_ok';
  else if (raw.intent === 'no_change') verdict = 'SILENT_WRONG';
  else if (!p.ready) verdict = 'OVER_ASKED';
  else {
    const want = exp.map(parseRow);
    const ok = want.length === applied.length && want.every(w => applied.some(a => a.name === w.name && a.date === w.date && a.meal === w.meal && a.after.dabbas === w.dabbas && a.after.extra === w.extra && (w.note ? (a.after.note ?? '').includes(w.note) : !a.after.note)));
    verdict = ok ? 'correct' : 'SILENT_WRONG';
  }
  out[verdict].push({ id, text, exp, got });
}
const counts = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length]));
console.log(JSON.stringify(counts));
for (const k of ['SILENT_WRONG', 'OVER_ASKED', 'asked_ok']) {
  console.log(`\n===== ${k}`);
  for (const r of out[k]) console.log(`${r.id}: ${r.text}\n   exp=${JSON.stringify(r.exp)}\n   got=${JSON.stringify(r.got)}`);
}
