// Regression tests for the independent review findings (28 Nov).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db.js';
import { createKitchen, seedDemoRoster, listCustomers, addCustomer, updateCustomer, removeCustomer, markPacked, applyProposal, board, ledger, getOrder } from '../server/domain.js';
import { todayIST, addDays } from '../server/dates.js';

function kitchen(demo = false) {
  const db = openDb(':memory:');
  const id = createKitchen(db, { name: 'T', isDemo: demo });
  return { db, k: db.prepare('SELECT * FROM kitchens WHERE id = ?').get(id) };
}

test('#4 packing a dabba that changed since the packer looked → 409, not a silent wrong pack', () => {
  const { db, k } = kitchen(true); seedDemoRoster(db, k.id);
  const aman = listCustomers(db, k.id).find(c => c.name === 'Aman');
  const day = addDays(todayIST(), 1);
  const seen = board(db, k, day).meals.lunch.rows.find(r => r.name === 'Aman').revision; // packer's screen
  applyProposal(db, k, { intent: 'changes', changes: [{ customer_id: aman.id, start: day, end: day, meals: ['lunch'], dabbas: { op: 'set', value: 0 } }] });
  assert.throws(() => markPacked(db, k, aman.id, day, 'lunch', 'packer', seen), (e) => e.status === 409);
  const fresh = board(db, k, day).meals.lunch.rows.find(r => r.name === 'Aman').revision;
  markPacked(db, k, aman.id, day, 'lunch', 'packer', fresh); // with the current revision it works
});

test('#5 editing price/plan later does not rewrite earlier months; removed customers stay in their months', () => {
  const { db, k } = kitchen();
  const id = addCustomer(db, k.id, { name: 'Lata', lunch: 1, dinner: 0, price: 80 }, { fromDate: '2026-11-01' });
  const before = ledger(db, k, '2026-11').rows.find(r => r.name === 'Lata');
  assert.equal(before.bill, 30 * 80);
  // pretend "today" is in December by writing the new plan from 1 Dec
  db.prepare('INSERT INTO plan_history (customer_id, from_date, lunch, dinner, extra_lunch, extra_dinner, price) VALUES (?, ?, 1, 1, 0, 0, 100)').run(id, '2026-12-01');
  db.prepare('UPDATE customers SET dinner = 1, price = 100 WHERE id = ?').run(id);
  assert.equal(ledger(db, k, '2026-11').rows.find(r => r.name === 'Lata').bill, 30 * 80, 'November unchanged');
  assert.equal(ledger(db, k, '2026-12').rows.find(r => r.name === 'Lata').bill, 31 * 2 * 100, 'December uses new plan');
  db.prepare("UPDATE customers SET active = 0, removed_at = '2026-11-20' WHERE id = ?").run(id);
  const nov = ledger(db, k, '2026-11').rows.find(r => r.name === 'Lata');
  assert.ok(nov && nov.removed, 'removed customer still listed in November');
  assert.equal(nov.bill, 20 * 80, 'billed only until removal');
  assert.equal(ledger(db, k, '2026-12').rows.find(r => r.name === 'Lata'), undefined);
});

test('#5b updateCustomer applies new terms from today and keeps older days', () => {
  const { db, k } = kitchen();
  const id = addCustomer(db, k.id, { name: 'Gita', lunch: 1, dinner: 0, price: 70 }, { fromDate: '2026-01-01' });
  updateCustomer(db, k.id, id, { price: 90 });
  const c = listCustomers(db, k.id)[0];
  assert.equal(getOrder(db, k.id, c, '2026-01-05', 'lunch').dabbas, 1);
  const plans = db.prepare('SELECT from_date, price FROM plan_history WHERE customer_id = ? ORDER BY from_date').all(id);
  assert.deepEqual(plans.map(p => p.price), [70, 90]);
  removeCustomer(db, k.id, id);
});

test('#7 a customer added after midnight IST starts that IST day', () => {
  assert.equal(todayIST(new Date('2026-11-30T21:30:00Z')), '2026-12-01');
});

// ---------- live server checks ----------
let srv, base;
before(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dd-test-'));
  const port = 3400 + Math.floor(Math.random() * 400);
  base = `http://127.0.0.1:${port}`;
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, PORT: String(port), DB_PATH: path.join(dir, 't.db'), SARVAM_API_KEY: '', GEMINI_API_KEY: '', OPENAI_API_KEY: '', TRUST_PROXY: '' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${base}/api/health`); return; } catch { await new Promise(r => setTimeout(r, 100)); } }
});
after(() => srv?.kill());

test('#1 a malformed URL returns 400 and the server keeps running', async () => {
  const r = await fetch(`${base}/%E0%A4%A`);
  assert.equal(r.status, 400);
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
});

test('#2 x-forwarded-for is ignored unless TRUST_PROXY=1 (demo limit cannot be dodged)', async () => {
  let last;
  for (let i = 0; i < 22; i++) last = await fetch(`${base}/api/auth/demo`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `9.9.9.${i}` }, body: '{}' });
  assert.equal(last.status, 429);
});

test('#10 non-object JSON bodies get 400, not 500', async () => {
  const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'null' });
  assert.equal(r.status, 400);
});

test('#3 the same note applied twice (double tap / retry) changes the dabba once', async () => {
  // demo creation is rate-limited above, so sign up a real kitchen
  const res = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '9123456780', pin: '482916', name: 'X' }) });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const h = { 'content-type': 'application/json', cookie };
  await fetch(`${base}/api/customers`, { method: 'POST', headers: h, body: JSON.stringify({ name: 'Neha', lunch: 1, dinner: 1, price: 90 }) });
  const day = (await (await fetch(`${base}/api/health`)).json()).today;
  const raw = { intent: 'changes', changes: [{ who: 'Neha', start: day, end: day, meals: ['lunch'], dabbas: null, extra: { op: 'add', value: 2 } }] };
  const body = JSON.stringify({ raw, source: 'voice', note_id: 'n-123' });
  const [a, b] = await Promise.all([1, 2].map(() => fetch(`${base}/api/apply`, { method: 'POST', headers: h, body }).then(r => r.json())));
  assert.ok(a.repeated || b.repeated);
  const bd = await (await fetch(`${base}/api/board?date=${day}`, { headers: h })).json();
  assert.equal(bd.meals.lunch.rows.find(r => r.name === 'Neha').extra, 2);
});

test('#6 wrong PINs from one device do not lock the owner out on another device (without TRUST_PROXY only one IP exists, so check the key logic)', async () => {
  const { login } = await import('../server/auth.js');
  const db = openDb(':memory:');
  const { signup } = await import('../server/auth.js');
  signup(db, { phone: '9000000001', pin: '482916', name: 'Y' });
  for (let i = 0; i < 5; i++) assert.throws(() => login(db, { phone: '9000000001', pin: '000001' }, 'attacker'));
  assert.throws(() => login(db, { phone: '9000000001', pin: '482916' }, 'attacker'), (e) => e.code === 'locked');
  assert.ok(login(db, { phone: '9000000001', pin: '482916' }, 'owner-phone'), 'owner on her own phone still gets in');
});

// ---------- long real-world rosters ----------
test('"Rahul" with Rahul, Rahul Jain and Rahul Mehta asks which one; titles and later name words still match', async () => {
  const { matchCustomer } = await import('../server/domain.js');
  const { parseRules } = await import('../server/parser-rules.js');
  const roster = ['Rahul', 'Rahul Jain', 'Rahul Mehta', 'श्रीमती कमला देवी', 'Dr. Sushmita Bhattacharya', 'Neha'].map((name, i) => ({ id: `c${i}`, name, aliases: [] }));
  const r = matchCustomer(roster, 'Rahul');
  assert.equal(r.status, 'ambiguous');
  assert.deepEqual(r.candidates.map(c => c.name), ['Rahul', 'Rahul Jain', 'Rahul Mehta']);
  assert.equal(matchCustomer(roster, 'Rahul Jain').customer.name, 'Rahul Jain');
  assert.equal(matchCustomer(roster, 'Neha').customer.name, 'Neha');
  assert.equal(matchCustomer(roster, 'कमला देवी').customer.name, 'श्रीमती कमला देवी');
  assert.equal(matchCustomer(roster, 'Bhattacharya madam').customer.name, 'Dr. Sushmita Bhattacharya');
  const p = parseRules('कमला देवी का कल डिनर नहीं', roster, { today: '2026-11-28' });
  assert.equal(matchCustomer(roster, p.changes[0].who).customer.name, 'श्रीमती कमला देवी');
  const q = parseRules('Bhattacharya madam ka kal lunch cancel', roster, { today: '2026-11-28' });
  assert.equal(matchCustomer(roster, q.changes[0].who).customer.name, 'Dr. Sushmita Bhattacharya');
});
