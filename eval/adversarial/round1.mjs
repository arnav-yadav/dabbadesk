// Adversarial harness: node run.mjs
const APP = new URL('../../server/', import.meta.url).href;
const { openDb } = await import(APP + 'db.js');
const { createKitchen, seedDemoRoster, listCustomers, prepareProposal, applyProposal, getOrder } = await import(APP + 'domain.js');
const { addDays } = await import(APP + 'dates.js');
const { parseRules } = await import(APP + 'parser-rules.js');
const { cases } = await import('./round1-cases.mjs');

const TODAY = '2026-11-28';
const CTX = '2026-11-29';
function setup() {
  const db = openDb(':memory:');
  const id = createKitchen(db, { name: 'T', isDemo: true });
  seedDemoRoster(db, id);
  const kitchen = db.prepare('SELECT * FROM kitchens WHERE id = ?').get(id);
  return { db, kitchen, customers: listCustomers(db, id) };
}
const ctx = setup();
const byName = Object.fromEntries(ctx.customers.map(c => [c.name, c]));

function effect(prep) {
  const out = [];
  for (const ch of prep.changes) for (const r of ch.rows) {
    const b = r.before, a = r.after;
    if (b.dabbas === a.dabbas && b.extra === a.extra && (b.note ?? null) === (a.note ?? null)) continue;
    out.push(`${ch.customer.name}|${r.date}|${r.meal}|d${a.dabbas}|x${a.dabbas ? a.extra : 0}|n${(a.note ?? '').toLowerCase()}`);
  }
  return out.sort();
}
function finalState(rawFn) {
  const c = setup();
  const bn = Object.fromEntries(c.customers.map(x => [x.name, x]));
  const raw = rawFn(bn);
  applyProposal(c.db, c.kitchen, raw, { today: TODAY });
  const out = [];
  for (const cu of listCustomers(c.db, c.kitchen.id)) for (let i = 0; i < 20; i++) for (const meal of ['lunch', 'dinner']) {
    const date = addDays(TODAY, i);
    const o = c.db.prepare('SELECT * FROM orders WHERE customer_id = ? AND date = ? AND meal = ?').get(cu.id, date, meal);
    if (!o) continue;
    const g = getOrder(c.db, c.kitchen.id, cu, date, meal);
    out.push(`${cu.name}|${date}|${meal}|d${g.dabbas}|x${g.dabbas ? g.extra : 0}|n${(g.note ?? '').toLowerCase()}`);
  }
  return out.sort();
}
function expectedEffect(exp) {
  return finalState(bn => ({ intent: 'changes', changes: exp.map(([who, start, end, meals, ops]) => {
    if (!bn[who]) throw new Error('bad expected name ' + who);
    return { customer_id: bn[who].id, start, end, meals, ...ops };
  }) }));
}

const tally = { correct: 0, asked: 0, wrong: 0 };
const wrong = [], asked = [];
for (const [id, text, exp, opts = {}] of cases) {
  const raw = parseRules(text, ctx.customers, { today: TODAY, contextDate: opts.ctxDate ?? CTX, contextMeal: opts.ctxMeal });
  const p = prepareProposal(ctx.db, ctx.kitchen, raw, TODAY);
  const got = p.ready ? finalState(() => raw) : [];
  const summary = raw.intent !== 'changes' ? `${raw.intent}/${raw.question}` :
    raw.changes.map(c => `${c.who} ${c.start}..${c.end} ${JSON.stringify(c.meals)} d=${JSON.stringify(c.dabbas)} x=${JSON.stringify(c.extra)} n=${JSON.stringify(c.note)}`).join(' ;; ') +
    `  ready=${p.ready} issues=${JSON.stringify(p.changes.map(c => c.issues))}`;
  if (!p.ready) {
    if (exp === 'ask') tally.correct++; else { tally.asked++; asked.push(`${id}: ${text}\n    ${summary}`); }
    continue;
  }
  const alts = exp === 'ask' ? [] : (exp.alts ?? [exp]);
  const ok = alts.some(e => JSON.stringify(expectedEffect(e)) === JSON.stringify(got));
  if (ok) tally.correct++;
  else { tally.wrong++; wrong.push(`${id}: ${text}\n    GOT ${summary}\n    EFF ${got.join(' ; ')}\n    EXP ${exp === 'ask' ? 'ASK' : expectedEffect(alts[0]).join(' ; ')}`); }
}
console.log(cases.length, tally);
console.log('\n=== SILENTLY WRONG ===\n' + wrong.join('\n'));
if (process.argv[2] === '-a') console.log('\n=== ASKED ===\n' + asked.join('\n'));
