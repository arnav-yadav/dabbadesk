// Regression tests for the independent review findings (28 Nov).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db.js';
import { createKitchen, seedDemoRoster, listCustomers, addCustomer, updateCustomer, removeCustomer, markPacked, applyProposal, prepareProposal, board, ledger, getOrder } from '../server/domain.js';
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
  // with the current revision it is accepted, but a cancelled dabba has nothing to pack
  assert.throws(() => markPacked(db, k, aman.id, day, 'lunch', 'packer', fresh), (e) => e.code === 'nothing_to_pack');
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
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, PORT: String(port), DB_PATH: path.join(dir, 't.db'), SARVAM_API_KEY: '', GEMINI_API_KEY: '', OPENAI_API_KEY: '', TRUST_PROXY: '', CLIENT_IP_HEADER: '', SHOW_CLIENT_IP: '' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(`${base}/api/health`); return; } catch { await new Promise(r => setTimeout(r, 100)); } }
});
after(() => srv?.kill());

test('#1 a malformed URL returns 400 and the server keeps running', async () => {
  const r = await fetch(`${base}/%E0%A4%A`);
  assert.equal(r.status, 400);
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
});

test('cross-site writes are refused even on raw-body routes and logout', async () => {
  const res = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '9123456701', pin: '482917', name: 'O' }) });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const evil = { cookie, origin: 'https://evil.example' };
  assert.equal((await fetch(`${base}/api/stt`, { method: 'POST', headers: evil, body: 'x' })).status, 403);
  assert.equal((await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: evil })).status, 403);
  assert.equal((await fetch(`${base}/api/me`, { headers: { cookie } })).status, 200, 'session survived');
});

test('voice errors: our own helpful message reaches the user; an impossible month is refused', async () => {
  const res = await fetch(`${base}/api/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '9123456702', pin: '482918', name: 'P' }) });
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const stt = await (await fetch(`${base}/api/stt`, { method: 'POST', headers: { cookie, 'content-type': 'audio/webm' }, body: '' })).json();
  assert.match(stt.message, /No audio received|key not set/, 'our own message, not the generic voice-service one');   // with or without a key in .env
  assert.equal((await fetch(`${base}/api/ledger?month=2026-13`, { headers: { cookie } })).status, 400);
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

// ---------- long real-world rosters (second review, 28 Nov) ----------
const roster = (names) => names.map((n, i) => (typeof n === 'string' ? { id: `c${i}`, name: n, aliases: [] } : { id: `c${i}`, ...n }));
const whoOf = async (customers, text) => {
  const { matchCustomer } = await import('../server/domain.js');
  const { parseRules } = await import('../server/parser-rules.js');
  const p = parseRules(text, customers, { today: '2026-11-28' });
  return p.changes.map(ch => (ch.who ? matchCustomer(customers, ch.who) : { status: 'unknown', candidates: [] }));
};
const names = (r) => (r.status === 'ok' ? r.customer.name : r.candidates.map(c => c.name));

test('a one-word name shared by several customers asks; an exact full name or unique first name is picked', async () => {
  const { matchCustomer } = await import('../server/domain.js');
  const c = roster(['Rahul', 'Rahul Jain', 'Rahul Mehta', 'श्रीमती कमला देवी', 'Neha']);
  assert.deepEqual(names(matchCustomer(c, 'Rahul')), ['Rahul', 'Rahul Jain', 'Rahul Mehta']);
  assert.equal(matchCustomer(c, 'Rahul Jain').customer.name, 'Rahul Jain');
  assert.equal(matchCustomer(c, 'Neha').customer.name, 'Neha');
  assert.equal(matchCustomer(c, 'कमला देवी').customer.name, 'श्रीमती कमला देवी');
  assert.equal(names((await whoOf(c, 'कमला देवी का कल डिनर नहीं'))[0]), 'श्रीमती कमला देवी');
});

test('review #1: a full name we do not have ("Neha Kapoor", "Rahul Mehta") is offered, never silently mapped', async () => {
  const { matchCustomer } = await import('../server/domain.js');
  const c = roster(['Neha', 'Rahul Jain']);
  assert.equal(matchCustomer(c, 'Neha Kapoor').status, 'ambiguous');
  assert.equal(matchCustomer(c, 'Rahul Mehta').status, 'ambiguous');
});

test('review #2/#5: surname or Devanagari first name shared with another customer asks', async () => {
  const { matchCustomer } = await import('../server/domain.js');
  assert.deepEqual(names(matchCustomer(roster(['Mrs Sharma', 'Rohit Sharma']), 'Sharma ji')).sort(), ['Mrs Sharma', 'Rohit Sharma']);
  assert.equal(matchCustomer(roster(['Gupta Aunty', 'Rakesh Gupta']), 'Gupta uncle').status, 'ambiguous');
  assert.equal(matchCustomer(roster([{ name: 'Rahul', aliases: ['राहुल'] }, { name: 'Rahul Jain', aliases: ['राहुल जैन'] }]), 'राहुल').status, 'ambiguous');
  assert.equal(matchCustomer(roster(['Dr. Sushmita Bhattacharya']), 'Bhattacharya madam').status, 'ambiguous', 'surname alone → one chip to confirm');
});

test('review #3: command words in a saved name ("Pooja Tiffin", "Ravi Lunch") never pick that customer', async () => {
  const c = roster(['Pooja Tiffin', 'Ravi Lunch', 'Neha']);
  assert.equal((await whoOf(c, 'Hi aunty, kal tiffin mat bhejna'))[0].status, 'unknown');
  assert.equal((await whoOf(c, 'Hi aunty, kal lunch mat bhejna'))[0].status, 'unknown');
  const two = await whoOf(c, 'Neha ka kal lunch cancel. parson tiffin double');
  assert.deepEqual(two.map(names), ['Neha', 'Neha']);
});

test('review #4: "Sharma Uncle" can be added next to "Sharma Aunty"', () => {
  const { db, k } = kitchen();
  addCustomer(db, k.id, { name: 'Sharma Aunty', lunch: 1, dinner: 0, price: 80 });
  const p = prepareProposal(db, k, { intent: 'add_customer', new_customer: { name: 'Sharma Uncle', lunch: 1, dinner: 0, price: 80 } });
  assert.ok(!p.new_customer.issues.includes('duplicate'));
  const again = prepareProposal(db, k, { intent: 'add_customer', new_customer: { name: 'sharma  aunty', lunch: 1, dinner: 0, price: 80 } });
  assert.ok(again.new_customer.issues.includes('duplicate'));
});

test('review #6/#7: a contact saved as just "Aunty" is not matched from speech; one-letter slips ask', async () => {
  const { matchCustomer } = await import('../server/domain.js');
  const c = roster(['Aunty', 'Neha', 'Gita']);
  assert.equal(names((await whoOf(c, 'Neha aunty ka kal lunch cancel'))[0]), 'Neha');
  assert.equal((await whoOf(c, 'Aunty kal lunch mat bhejna'))[0].status, 'unknown');
  assert.equal(matchCustomer(c, 'Sita').status, 'ambiguous');
});

test("apostrophes match: D'Souza", async () => {
  assert.equal(names((await whoOf(roster(["Neil D'Souza"]), "D'Souza ka kal lunch cancel"))[0]).join(), "Neil D'Souza");
});

// ---------- security review (29 Nov) ----------
test('security: wrong PINs from many devices lock that phone for everyone, so a distributed guesser cannot find the PIN', async () => {
  const { login, signup } = await import('../server/auth.js');
  const db = openDb(':memory:');
  signup(db, { phone: '9000000002', pin: '482916', name: 'Z' });
  for (let i = 0; i < 35; i++) { try { login(db, { phone: '9000000002', pin: '000001' }, `10.0.0.${i}`); } catch { /* expected */ } }
  assert.throws(() => login(db, { phone: '9000000002', pin: '111222' }, '10.9.9.9'), (e) => e.code === 'locked', 'wrong guesses from a new device are still blocked');
  assert.throws(() => login(db, { phone: '9000000002', pin: '482916' }, '10.9.9.8'), (e) => e.code === 'locked', 'even the right PIN waits out the lock');
});

test('security: a login older than 180 days is refused and removed', async () => {
  const { createSession, readSession, SESSION_MS } = await import('../server/auth.js');
  const { db, k } = kitchen();
  const tok = createSession(db, k.id, 'owner');
  assert.ok(readSession(db, tok));
  db.prepare('UPDATE sessions SET created_at = ?').run(new Date(Date.now() - SESSION_MS - 1000).toISOString());
  assert.equal(readSession(db, tok), null);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sessions').get().n, 0);
});

test('security: aliases capped, customers per kitchen capped, malformed changes ignored', () => {
  const { db, k } = kitchen(true);
  const id = addCustomer(db, k.id, { name: 'Long', aliases: ['a'.repeat(5000), 7], price: 10 });
  assert.equal(JSON.parse(db.prepare('SELECT aliases FROM customers WHERE id = ?').get(id).aliases)[0].length, 60);
  assert.doesNotThrow(() => addCustomer(db, k.id, { name: 'Str', aliases: 'not-an-array' }));
  for (let i = 0; i < 78; i++) addCustomer(db, k.id, { name: `C${i}` });
  assert.throws(() => addCustomer(db, k.id, { name: 'One too many' }), (e) => e.code === 'too_many');
  assert.doesNotThrow(() => prepareProposal(db, k, { intent: 'changes', changes: [null, 5, 'x'] }));
});

test('security: JSON only and same-origin for API writes', async () => {
  assert.equal((await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415);
  assert.equal((await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' })).status, 403);
  const h = await fetch(`${base}/`);
  assert.match(h.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
});
