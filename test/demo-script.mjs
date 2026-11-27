// Rehearse the demo video's exact lines against a fresh demo kitchen (no keys needed).
// Start a server, then: BASE=http://localhost:3077 node test/demo-script.mjs
// Each step prints PASS/FAIL with what the screen would show, so surprises surface before recording.
const BASE = process.env.BASE || 'http://localhost:3077';
let cookie = '';
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ` — ${info}` : ''}`); };
async function api(path, body) {
  const res = await fetch(BASE + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path} ${res.status} ${data.message || ''}`);
  return data;
}
const parse = (text) => api('/api/parse', { text });
const apply = (p, text, source = 'voice') => api('/api/apply', { raw: p.raw, text, source, note_id: `demo-${Math.random()}` });
const row = (b, meal, name) => b.meals[meal].rows.find(r => r.name === name);

await api('/api/auth/demo', { lang: 'hinglish' });
const me = await api('/api/me');
const today = me.today;
const kal = new Date(Date.parse(`${today}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
console.log(`Demo kitchen · today ${today} · kal ${kal}\n`);

// 0:20 Home: "Kal lunch mein 10 dabbe, 43 roti"
let b = await api(`/api/board?date=${kal}`);
check('home: kal lunch 10 dabbe', b.meals.lunch.totals.dabbas === 10, `${b.meals.lunch.totals.dabbas} dabbe`);
check('home: roti count 43', b.meals.lunch.totals.roti === 43, `${b.meals.lunch.totals.roti} roti`);

// 0:35 Speak two changes
const line1 = 'Rohit Sharma ka kal lunch cancel, aur Neha ko do roti extra.';
let p = await parse(line1);
check('speak: two changes, ready to confirm', p.changes?.length === 2 && p.ready, p.changes?.map(c => `${c.customer?.name}: ${c.rows.map(r => `${r.date} ${r.meal} ${r.before.dabbas}→${r.after.dabbas} roti ${r.before.extra}→${r.after.extra}`).join(', ')}`).join(' | '));
await apply(p, line1);
b = await api(`/api/board?date=${kal}`);
check('speak: count drops 10 → 9', b.meals.lunch.totals.dabbas === 9, `${b.meals.lunch.totals.dabbas}`);

// 1:05 forwarded note without a name → asks; pick Rohit Verma
const line2 = 'Aunty, kal lunch mat bhejna please';
p = await parse(line2);
check('voice note: asks "Kiska message hai?"', p.changes?.[0]?.issues.includes('customer_unknown') && !p.ready);
const verma = (await api('/api/customers')).customers.find(c => c.name === 'Rohit Verma');
p = await api('/api/prepare', { raw: { intent: 'changes', changes: [{ ...p.raw.changes[0], customer_id: verma.id }] } });
check('voice note: picking Rohit Verma makes it ready', p.ready, p.changes?.[0]?.rows.map(r => `${r.meal} ${r.before.dabbas}→${r.after.dabbas}`).join(', '));

// 1:30 two Rohits
p = await parse('Rohit ka kal dinner cancel');
check('two Rohits: "Kaun sa?" with both', p.changes?.[0]?.candidates?.map(c => c.name).sort().join(' / ') === 'Rohit Sharma / Rohit Verma');

// 1:45 packer: pack some of today's lunch, then cancel Neha's packed lunch
b = await api(`/api/board?date=${today}`);
for (const name of ['Neha', 'Aman', 'Priya']) {
  const r = row(b, 'lunch', name);
  await api('/api/pack', { customer_id: r.customer_id, date: today, meal: 'lunch', revision: r.revision });
}
b = await api(`/api/board?date=${today}`);
const left = b.meals.lunch.rows.filter(r => r.dabbas > 0 && !r.packed).length;
check('packer: some left to pack', left > 0, `${left}/${b.meals.lunch.rows.filter(r => r.dabbas > 0).length} left (script says 6/9 — update the line to what shows)`);
const line3 = 'Neha ka aaj lunch cancel';
p = await parse(line3);
await apply(p, line3);
b = await api(`/api/board?date=${today}`);
check('packer: Neha needs check ("Neha ka dabba nikaalo")', row(b, 'lunch', 'Neha')?.needs_check === 1 || row(b, 'lunch', 'Neha')?.needs_check === true);

// 2:10 ledger
const month = today.slice(0, 7);
const L = await api(`/api/ledger?month=${month}`);
const adj = (n) => L.rows.find(r => r.name === n)?.adjustment;
check(`ledger ${month}: Neha −₹70 (lunch skipped −₹90, 2 extra roti +₹20)`, adj('Neha') === -70, `${adj('Neha')}`);
check(`ledger ${month}: Rohit Sharma −₹90`, adj('Rohit Sharma') === -90, kal.slice(0, 7) !== month
  ? `kal (${kal}) is in the next month, so Rohit's skip is NOT in ${month} — record before the last day of the month or open the next month`
  : `${adj('Rohit Sharma')}`);

// 2:25 add by voice
const line4 = 'Naya customer Amit, lunch aur dinner, ek roti extra, assi rupaye.';
p = await parse(line4);
check('add by voice: Amit, ₹80, ready', p.intent === 'add_customer' && p.new_customer?.name === 'Amit' && p.new_customer?.price === 80 && p.ready);

console.log(`\n${results.filter(Boolean).length}/${results.length} demo steps OK`);
process.exitCode = results.every(Boolean) ? 0 : 1;
