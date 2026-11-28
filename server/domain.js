// Kitchen domain: customers, dated orders, proposals from speech, packing and the month ledger.
// AI only proposes. Everything that changes data goes through this deterministic code.
import crypto from 'node:crypto';
import { tx, bumpVersion } from './db.js';
import { todayIST, isDate, addDays, dateRange, monthDays } from './dates.js';

export const MEALS = ['lunch', 'dinner'];
export const MAX_DAYS_AHEAD = 60;
export const NOTE_MAX = 80;
// roti in a normal dabba for this kitchen and meal (lunch and dinner can differ)
export const rotiPer = (kitchen, meal) => kitchen[`roti_${meal}`] ?? kitchen.roti_per_dabba ?? 4;
const cleanNote = (v) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX); return s || null; };
const nowIso = () => new Date().toISOString();
export const newId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('base64url')}`;

export class DomainError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

// ---------- demo roster (matches r2/recording_pack) ----------
export const DEMO_ROSTER = [
  { name: 'Rohit Sharma', aliases: ['रोहित शर्मा'], lunch: 1, dinner: 1, extra: 0, price: 90 },
  { name: 'Rohit Verma', aliases: ['रोहित वर्मा'], lunch: 1, dinner: 0, extra: 0, price: 80 },
  { name: 'Neha', aliases: ['नेहा'], lunch: 1, dinner: 1, extra: 0, price: 90 },
  { name: 'Aman', aliases: ['अमन'], lunch: 1, dinner: 1, extra: 0, price: 90 },
  { name: 'Priya', aliases: ['प्रिया'], lunch: 1, dinner: 1, extra: 0, price: 90 },
  { name: 'Kunal', aliases: ['कुणाल', 'कुनाल'], lunch: 1, dinner: 1, extra: 0, price: 80 },
  { name: 'Meera', aliases: ['मीरा'], lunch: 0, dinner: 1, extra: 0, price: 80 },
  { name: 'Dev', aliases: ['देव'], lunch: 1, dinner: 1, extra: 2, price: 100 },
  { name: 'Isha', aliases: ['ईशा', 'इशा'], lunch: 1, dinner: 1, extra: 0, price: 90 },
  { name: 'Sana', aliases: ['सना'], lunch: 1, dinner: 1, extra: 0, price: 90 },
  { name: 'Vivek', aliases: ['विवेक'], lunch: 1, dinner: 1, extra: 1, price: 90 },
];

export function createKitchen(db, { name, phone = null, pinHash = null, recoveryHash = null, lang = 'hinglish', isDemo = false }) {
  const id = newId('k');
  db.prepare(`INSERT INTO kitchens (id, name, phone, pin_hash, recovery_hash, lang, is_demo, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, name, phone, pinHash, recoveryHash, lang, isDemo ? 1 : 0, nowIso());
  bumpVersion(db, id);
  return id;
}

export function seedDemoRoster(db, kitchenId) {
  // demo customers have "always" been customers, so the month ledger has a full history to show
  for (const c of DEMO_ROSTER) addCustomer(db, kitchenId, c, { log: false, fromDate: '2000-01-01' });
}

// ---------- customers ----------
function cleanCount(v, max, label) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new DomainError('invalid', `${label} must be a whole number from 0 to ${max}.`);
  return n;
}

export function addCustomer(db, kitchenId, input, { log = true, actor = 'owner', source = 'form', transcript = null, fromDate = todayIST() } = {}) {
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 60) throw new DomainError('invalid', 'Customer name is required (max 60 characters).');
  // a kitchen has at most 400 customers (a demo 80): keeps one account from filling the disk or slowing everyone
  const k = db.prepare('SELECT is_demo FROM kitchens WHERE id = ?').get(kitchenId);
  const count = db.prepare('SELECT COUNT(*) AS n FROM customers WHERE kitchen_id = ? AND active = 1').get(kitchenId).n;
  if (count >= (k?.is_demo ? 80 : 400)) throw new DomainError('too_many', 'Customer limit reached for this kitchen.', 409);
  const dupe = db.prepare('SELECT id FROM customers WHERE kitchen_id = ? AND active = 1 AND lower(name) = lower(?)').get(kitchenId, name);
  if (dupe) throw new DomainError('duplicate', `${name} is already a customer.`);
  const extra = cleanCount(input.extra ?? 0, 20, 'Extra roti');
  const row = {
    id: newId('c'), name,
    phone: input.phone ? String(input.phone).replace(/[^\d+]/g, '').slice(0, 16) : null,
    aliases: JSON.stringify((Array.isArray(input.aliases) ? input.aliases : []).map(a => String(a).slice(0, 60)).slice(0, 5)),
    lunch: cleanCount(input.lunch ?? 1, 10, 'Lunch dabbas'),
    dinner: cleanCount(input.dinner ?? 1, 10, 'Dinner dabbas'),
    price: cleanCount(input.price ?? 0, 5000, 'Price'),
    note: cleanNote(input.note),
  };
  db.prepare(`INSERT INTO customers (id, kitchen_id, name, phone, aliases, lunch, dinner, extra_lunch, extra_dinner, price, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(row.id, kitchenId, row.name, row.phone, row.aliases,
    row.lunch, row.dinner, row.lunch ? extra : 0, row.dinner ? extra : 0, row.price, row.note, nowIso());
  savePlan(db, row.id, fromDate, { lunch: row.lunch, dinner: row.dinner, extra_lunch: row.lunch ? extra : 0, extra_dinner: row.dinner ? extra : 0, price: row.price });
  if (log) logEvent(db, kitchenId, actor, 'customer_added', source, transcript, { name, lunch: row.lunch, dinner: row.dinner, extra, price: row.price });
  bumpVersion(db, kitchenId);
  return row.id;
}

export function updateCustomer(db, kitchenId, customerId, input) {
  const c = getCustomer(db, kitchenId, customerId);
  const next = {
    name: input.name !== undefined ? String(input.name).trim().slice(0, 60) || c.name : c.name,
    lunch: input.lunch !== undefined ? cleanCount(input.lunch, 10, 'Lunch dabbas') : c.lunch,
    dinner: input.dinner !== undefined ? cleanCount(input.dinner, 10, 'Dinner dabbas') : c.dinner,
    extra_lunch: input.extra_lunch !== undefined ? cleanCount(input.extra_lunch, 20, 'Extra roti') : c.extra_lunch,
    extra_dinner: input.extra_dinner !== undefined ? cleanCount(input.extra_dinner, 20, 'Extra roti') : c.extra_dinner,
    price: input.price !== undefined ? cleanCount(input.price, 5000, 'Price') : c.price,
    note: input.note !== undefined ? cleanNote(input.note) : c.note,
  };
  const lower = (x) => String(x).trim().toLowerCase().replace(/\s+/g, ' ');
  if (lower(next.name) !== lower(c.name) && listCustomers(db, kitchenId).some(o => o.id !== c.id && lower(o.name) === lower(next.name)))
    throw new DomainError('duplicate', 'Another customer already has this name.');
  db.prepare(`UPDATE customers SET name = ?, lunch = ?, dinner = ?, extra_lunch = ?, extra_dinner = ?, price = ?, note = ? WHERE id = ? AND kitchen_id = ?`)
    .run(next.name, next.lunch, next.dinner, next.extra_lunch, next.extra_dinner, next.price, next.note, c.id, kitchenId);
  // new terms apply from today; earlier days keep the plan and price they had
  if (!db.prepare('SELECT 1 FROM plan_history WHERE customer_id = ?').get(c.id)) savePlan(db, c.id, istDate(c.created_at), c);
  savePlan(db, c.id, todayIST(), next);
  flagPackedIfChanged(db, kitchenId, c.id);
  logEvent(db, kitchenId, 'owner', 'customer_updated', 'form', null, { name: next.name });
  bumpVersion(db, kitchenId);
}

// After a plan edit: any dabba already packed (today on) whose counts no longer match what was packed
// goes back to the packer as "needs check" (and a new revision, so stale taps and old undos are refused).
export function flagPackedIfChanged(db, kitchenId, customerId) {
  const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND kitchen_id = ?').get(customerId, kitchenId);
  if (!customer) return 0;
  let n = 0;
  for (const r of db.prepare('SELECT date, meal FROM orders WHERE kitchen_id = ? AND customer_id = ? AND date >= ? AND packed_at IS NOT NULL').all(kitchenId, customerId, todayIST())) {
    const o = getOrder(db, kitchenId, customer, r.date, r.meal);
    if (o.dabbas === o.packed_dabbas && o.extra === o.packed_extra) continue;
    db.prepare('UPDATE orders SET needs_check = 1, checked_at = NULL, revision = revision + 1 WHERE kitchen_id = ? AND customer_id = ? AND date = ? AND meal = ?').run(kitchenId, customerId, r.date, r.meal);
    n++;
  }
  return n;
}

export function removeCustomer(db, kitchenId, customerId) {
  const c = getCustomer(db, kitchenId, customerId);
  db.prepare('UPDATE customers SET active = 0, removed_at = ? WHERE id = ? AND kitchen_id = ?').run(todayIST(), c.id, kitchenId);
  logEvent(db, kitchenId, 'owner', 'customer_removed', 'form', null, { name: c.name });
  bumpVersion(db, kitchenId);
}

export function importContacts(db, kitchenId, contacts) {
  if (!Array.isArray(contacts) || !contacts.length) throw new DomainError('invalid', 'No contacts selected.');
  const added = [], skipped = [];
  for (const contact of contacts.slice(0, 100)) {
    const name = String(contact?.name ?? '').trim();
    if (!name) continue;
    try {
      addCustomer(db, kitchenId, { name, phone: contact.phone, lunch: 1, dinner: 1, extra: 0, price: 0 }, { log: false });
      added.push(name);
    } catch { skipped.push(name); }
  }
  logEvent(db, kitchenId, 'owner', 'contacts_imported', 'contacts', null, { added, skipped });
  return { added, skipped };
}

export function listCustomers(db, kitchenId) {
  return db.prepare('SELECT * FROM customers WHERE kitchen_id = ? AND active = 1 ORDER BY name COLLATE NOCASE').all(kitchenId)
    .map(c => ({ ...c, aliases: JSON.parse(c.aliases) }));
}

export function getCustomer(db, kitchenId, customerId) {
  const c = db.prepare('SELECT * FROM customers WHERE id = ? AND kitchen_id = ? AND active = 1').get(String(customerId ?? ''), kitchenId);
  if (!c) throw new DomainError('customer', 'Customer not found.', 404);
  return { ...c, aliases: JSON.parse(c.aliases) };
}

// ---------- plans over time ----------
const istDate = (iso) => todayIST(new Date(iso));
function savePlan(db, customerId, fromDate, p) {
  db.prepare(`INSERT INTO plan_history (customer_id, from_date, lunch, dinner, extra_lunch, extra_dinner, price) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(customer_id, from_date) DO UPDATE SET lunch = excluded.lunch, dinner = excluded.dinner, extra_lunch = excluded.extra_lunch, extra_dinner = excluded.extra_dinner, price = excluded.price`)
    .run(customerId, fromDate, p.lunch, p.dinner, p.extra_lunch, p.extra_dinner, p.price);
}
// The plan in force for a customer on a date, or null if they were not a customer that day.
export function planAt(db, customer, date) {
  if (customer.removed_at && date > customer.removed_at) return null;
  const p = db.prepare('SELECT * FROM plan_history WHERE customer_id = ? AND from_date <= ? ORDER BY from_date DESC LIMIT 1').get(customer.id, date);
  if (p) return p;
  const any = db.prepare('SELECT 1 FROM plan_history WHERE customer_id = ?').get(customer.id);
  if (any) return null; // before they joined
  return date >= istDate(customer.created_at) ? customer : null; // legacy rows without history
}

// ---------- orders ----------
function defaultsAt(db, customer, date, meal) {
  const p = planAt(db, customer, date) ?? { lunch: 0, dinner: 0, extra_lunch: 0, extra_dinner: 0 };
  return { dabbas: p[meal], extra: p[`extra_${meal}`] };
}

export function getOrder(db, kitchenId, customer, date, meal) {
  const row = db.prepare('SELECT * FROM orders WHERE kitchen_id = ? AND customer_id = ? AND date = ? AND meal = ?').get(kitchenId, customer.id, date, meal);
  // a row whose counts matched the plan when written (e.g. it only holds a note) keeps following later plan edits
  if (row) return row.follows_plan ? { ...row, ...defaultsAt(db, customer, date, meal) } : row;
  return { ...defaultsAt(db, customer, date, meal), note: null, packed_note: null, roti_price: null, revision: 0, packed_dabbas: null, packed_extra: null, packed_at: null, needs_check: 0, checked_at: null };
}

function writeOrder(db, kitchenId, customerId, date, meal, values) {
  db.prepare(`INSERT INTO orders (kitchen_id, customer_id, date, meal, dabbas, extra, note, roti_price, follows_plan, revision, packed_dabbas, packed_extra, packed_note, packed_at, needs_check, checked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(kitchen_id, customer_id, date, meal) DO UPDATE SET
      dabbas = excluded.dabbas, extra = excluded.extra, note = excluded.note, roti_price = excluded.roti_price, follows_plan = excluded.follows_plan, revision = excluded.revision,
      packed_dabbas = excluded.packed_dabbas, packed_extra = excluded.packed_extra, packed_note = excluded.packed_note, packed_at = excluded.packed_at,
      needs_check = excluded.needs_check, checked_at = excluded.checked_at`)
    .run(kitchenId, customerId, date, meal, values.dabbas, values.extra, values.note ?? null, values.roti_price ?? null, values.follows_plan ? 1 : 0, values.revision,
      values.packed_dabbas ?? null, values.packed_extra ?? null, values.packed_note ?? null, values.packed_at ?? null, values.needs_check ? 1 : 0, values.checked_at ?? null);
}

export function board(db, kitchen, date) {
  if (!isDate(date)) throw new DomainError('date', 'Invalid date.');
  const customers = listCustomers(db, kitchen.id);
  const meals = {};
  for (const meal of MEALS) {
    const rows = customers.map(c => {
      const o = getOrder(db, kitchen.id, c, date, meal);
      const d = defaultsAt(db, c, date, meal);
      return {
        customer_id: c.id, name: c.name, dabbas: o.dabbas, extra: o.extra, note: o.note ?? null, standing_note: c.note ?? null,
        changed: o.dabbas !== d.dabbas || o.extra !== d.extra || Boolean(o.note), default_dabbas: d.dabbas, default_extra: d.extra,
        packed: Boolean(o.packed_at), packed_dabbas: o.packed_dabbas, packed_extra: o.packed_extra, packed_note: o.packed_note ?? null,
        needs_check: Boolean(o.needs_check), revision: o.revision,
      };
    }).filter(r => r.dabbas > 0 || r.default_dabbas > 0 || r.needs_check || r.packed);
    const dabbas = rows.reduce((s, r) => s + r.dabbas, 0);
    const extra = rows.reduce((s, r) => s + (r.dabbas > 0 ? r.extra : 0), 0);
    const per = rotiPer(kitchen, meal);
    const rotiTotal = rows.reduce((s, r) => s + (r.dabbas > 0 ? Math.max(0, r.dabbas * per + r.extra) : 0), 0);   // clamp each dabba, not the meal
    meals[meal] = {
      rows,
      totals: { dabbas, extra_roti: extra, roti_per_dabba: rotiPer(kitchen, meal), roti: rotiTotal,
        notes: rows.filter(r => r.dabbas > 0 && (r.note || r.standing_note)).length,
        packed: rows.filter(r => r.packed && !r.needs_check && r.dabbas > 0).length,
        to_pack: rows.filter(r => r.dabbas > 0 && !r.packed).length,
        needs_check: rows.filter(r => r.needs_check).length },
    };
  }
  return { date, roti_per_dabba: rotiPer(kitchen, 'lunch'), roti: { lunch: rotiPer(kitchen, 'lunch'), dinner: rotiPer(kitchen, 'dinner'), price: kitchen.roti_price ?? 10 }, meals };
}

// ---------- matching spoken names to customers ----------
// Titles and respect words people add around a name, in Latin and Devanagari script.
export const TITLES = new Set(['ji', 'jee', 'bhaiya', 'bhai', 'didi', 'aunty', 'auntie', 'uncle', 'sir', 'madam', 'mam', 'maam',
  'mr', 'mrs', 'ms', 'miss', 'dr', 'smt', 'shrimati', 'srimati', 'shri', 'shree', 'sri',
  'जी', 'भैया', 'भाई', 'दीदी', 'आंटी', 'अंकल', 'सर', 'मैडम', 'श्रीमती', 'श्री', 'डॉ', 'डॉक्टर']);
export function nameTokens(s) {
  return String(s ?? '').normalize('NFKC').toLowerCase()
    .replace(/['’]/g, '')                         // D'Souza → dsouza (same as the rule parser)
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
}
export function normalizeName(s) {
  const tokens = nameTokens(s);
  const kept = tokens.filter(w => !TITLES.has(w));
  return (kept.length ? kept : tokens).join(' ');
}

function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

// Pick a customer automatically ONLY when it is certain; otherwise return candidates for her to tap.
// (The product's first rule: never save a change to the wrong person without asking.)
export function matchCustomer(customers, who) {
  const q = normalizeName(who);
  if (!q) return { status: 'unknown', candidates: [] };
  const qWords = q.split(' ');
  const info = customers.map(c => {
    const names = [normalizeName(c.name), ...(c.aliases || []).map(normalizeName)].filter(Boolean);
    return { c, names, firsts: names.map(n => n.split(' ')[0]), words: new Set(names.flatMap(n => n.split(' '))) };
  });
  const ask = (list) => (list.length ? { status: 'ambiguous', candidates: list.map(x => x.c) } : null);

  // 1. exact full name or alias
  const exact = info.filter(x => x.names.includes(q));
  if (exact.length > 1) return ask(exact);
  if (exact.length === 1) {
    if (qWords.length > 1) return { status: 'ok', customer: exact[0].c };
    // one word ("Rahul", "Sharma"): anyone else with that word anywhere in their name could be meant
    const others = info.filter(x => x !== exact[0] && x.words.has(q));
    return others.length ? ask([exact[0], ...others]) : { status: 'ok', customer: exact[0].c };
  }
  if (qWords.length === 1) {
    // 2. a first name only one customer has, and nobody has as a later name word
    const byFirst = info.filter(x => x.firsts.includes(q));
    const byWord = info.filter(x => x.words.has(q));
    if (byFirst.length === 1 && byWord.length === 1) return { status: 'ok', customer: byFirst[0].c };
    // surname only, or shared: ask (one chip is still a question, never a silent pick)
    if (byWord.length) return ask(byWord);
  } else {
    // 3. several words, all part of exactly one customer's name ("Kamla Devi" for "Smt Kamla Devi")
    const all = info.filter(x => qWords.every(w => x.words.has(w)));
    if (all.length === 1) return { status: 'ok', customer: all[0].c };
    if (all.length > 1) return ask(all);
    // a full name we don't have ("Neha Kapoor" with only "Neha"): offer, don't assume
    const partial = info.filter(x => qWords.some(w => x.words.has(w)));
    if (partial.length) return ask(partial);
  }
  // 4. one-letter slips ("Sita" vs "Gita") are always a question
  const fuzzy = q.length >= 4 ? info.filter(x => x.names.some(n => lev(q, n) <= 1 || lev(q, n.split(' ')[0]) <= 1)) : [];
  return ask(fuzzy) || { status: 'unknown', candidates: [] };
}

// ---------- proposals ----------
// Raw proposal (from any parser):
// { intent: 'changes'|'add_customer'|'no_change'|'unclear',
//   changes: [{ who, customer_id?, start, end, meals: [...], dabbas: {op:'set'|'default', value?}|null, extra: {op:'set'|'add', value}|null }],
//   new_customer: { name, lunch, dinner, extra, price } | null, question }
export function prepareProposal(db, kitchen, raw, today = todayIST()) {
  const customers = listCustomers(db, kitchen.id);
  const intent = ['changes', 'add_customer', 'no_change', 'unclear'].includes(raw?.intent) ? raw.intent : 'unclear';
  const out = { intent, question: raw?.question ?? null, changes: [], new_customer: null, ready: false, today };

  if (intent === 'add_customer') {
    const nc = raw.new_customer ?? {};
    const issues = [];
    if (!String(nc.name ?? '').trim()) issues.push('name');
    // exact same written name only: "Sharma Aunty" and "Sharma Uncle" are different people
    const lower = (x) => String(x ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (customers.some(c => lower(c.name) === lower(nc.name))) issues.push('duplicate');
    out.new_customer = {
      name: String(nc.name ?? '').trim(), lunch: clampInt(nc.lunch, 1, 10), dinner: clampInt(nc.dinner, 1, 10),
      extra: clampInt(nc.extra, 0, 20), price: clampInt(nc.price, 0, 5000), price_missing: nc.price == null, issues,
    };
    out.ready = issues.length === 0;
    return out;
  }
  if (intent !== 'changes') return out;

  // an identical change listed twice (seen from the AI parser on a real voice note) is one change, not two cards
  const seenChange = new Set();
  const rawChanges = (Array.isArray(raw.changes) ? raw.changes.slice(0, 12) : [])
    .filter(ch => { const k = JSON.stringify(ch); if (seenChange.has(k)) return false; seenChange.add(k); return true; });
  if (!rawChanges.length) { out.intent = 'unclear'; return out; }
  let rowBudget = 120;
  for (const ch of rawChanges) {
    if (!ch || typeof ch !== 'object') continue;   // malformed entries are ignored, never a 500
    const issues = [];
    let customer = null, candidates = [];
    if (ch.customer_id) {
      customer = customers.find(c => c.id === String(ch.customer_id)) ?? null;
      if (!customer) issues.push('customer');
    } else {
      const m = matchCustomer(customers, ch.who);
      if (m.status === 'ok') customer = m.customer;
      else { issues.push(m.status === 'ambiguous' ? 'customer_ambiguous' : 'customer_unknown'); candidates = m.candidates; }
    }
    let start = isDate(ch.start) ? ch.start : null;
    let end = isDate(ch.end) ? ch.end : start;
    if (!start) issues.push('date');
    else if (start < today) issues.push('date_past');
    else if (end < start || end > addDays(today, MAX_DAYS_AHEAD)) issues.push('date_range');
    let meals = Array.isArray(ch.meals) ? [...new Set(ch.meals.filter(m => MEALS.includes(m)))] : [];
    if (!meals.length) issues.push('meal');
    const dabbas = ch.dabbas && ['set', 'default', 'add'].includes(ch.dabbas.op) ? { op: ch.dabbas.op, value: ch.dabbas.op === 'set' ? clampInt(ch.dabbas.value, null, 10) : ch.dabbas.op === 'add' ? clampInt(ch.dabbas.value, null, 5, 1) : null } : null;
    // extra: add ±N, set N extra, or total N roti in the dabba
    const extra = ch.extra && ['set', 'add', 'total'].includes(ch.extra.op)
      ? { op: ch.extra.op, value: clampInt(ch.extra.value, null, ch.extra.op === 'total' ? 40 : 20, ch.extra.op === 'total' ? 0 : -20) } : null;
    // note: add (append) / set (replace) / clear — for items that are not counted ("chawal nahi", "kam teekha")
    const note = ch.note && ['add', 'set', 'clear'].includes(ch.note.op)
      ? { op: ch.note.op, value: ch.note.op === 'clear' ? null : cleanNote(ch.note.value) } : null;
    if (note && note.op !== 'clear' && !note.value) issues.push('note');
    if ((dabbas?.op === 'set' || dabbas?.op === 'add') && dabbas.value === null) issues.push('quantity');
    if (extra && extra.value === null) issues.push('quantity');
    if (!dabbas && !extra && !note) issues.push('quantity');

    const rows = [];
    if (customer && !issues.some(i => i.startsWith('date')) && meals.length) {
      for (const date of dateRange(start, end)) for (const meal of meals) {
        if (rowBudget-- <= 0) { issues.push('too_many'); break; }
        const before = getOrder(db, kitchen.id, customer, date, meal);
        if (note && !dabbas && !extra && before.dabbas === 0) continue;   // a note only matters on a dabba that is going
        const after = applyOps(before, dabbas, extra, defaultsAt(db, customer, date, meal), note, rotiPer(kitchen, meal));
        if (after.clamped) issues.push('extra_below_zero');
        const per = rotiPer(kitchen, meal), roti = (x) => Math.max(0, x.dabbas * per + (x.dabbas > 0 ? x.extra : 0));
        rows.push({ date, meal, roti_per_dabba: per, before: { dabbas: before.dabbas, extra: before.extra, note: before.note ?? null, roti: roti(before) }, after: { dabbas: after.dabbas, extra: after.extra, note: after.note, roti: roti(after) },
          packed: Boolean(before.packed_at), not_in_plan: customer[meal] === 0 && before.dabbas === 0 && (dabbas?.op !== 'set' || dabbas.value === 0) });
      }
    }
    // a note for a meal she doesn't get would save nothing: say so instead of a silent "nothing changed"
    if (customer && note && !dabbas && !extra && !rows.length && !issues.length) issues.push('no_dabba');
    // "Meera ka kal lunch band" when Meera only takes dinner: nothing to cancel — say so instead of a no-op "pehle se" card
    if (customer && dabbas?.op === 'set' && dabbas.value === 0 && rows.length && rows.every(x => x.not_in_plan) && !issues.length) issues.push('not_taken');
    // "Meera kal lunch mein 2 roti extra" (she only takes dinner): roti on a dabba that doesn't go would save nothing → say so
    if (customer && !issues.length && ((extra && !dabbas && rows.every(x => customer[x.meal] === 0 && x.before.dabbas === 0)) || (dabbas?.op === 'add' && rows.some(x => customer[x.meal] === 0 && x.before.dabbas === 0)))) issues.push('not_in_plan_add');
    out.changes.push({
      who: ch.who ?? null, customer: customer ? { id: customer.id, name: customer.name } : null,
      candidates: candidates.map(c => ({ id: c.id, name: c.name })), start, end, meals, dabbas, extra, note,
      issues: [...new Set(issues)], rows,
    });
  }
  const blocking = new Set(['customer', 'customer_ambiguous', 'customer_unknown', 'date', 'date_past', 'date_range', 'meal', 'quantity', 'note', 'no_dabba', 'not_taken', 'not_in_plan_add', 'too_many']);
  out.ready = out.changes.length > 0 && out.changes.every(c => !c.issues.some(i => blocking.has(i)));
  return out;
}

function clampInt(v, fallback, max, min = 0) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  if (!Number.isInteger(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

// extra can be negative ("2 roti kam" → 2 fewer than the normal dabba), but never below zero roti in total.
function applyOps(before, dabbas, extra, def, note = null, perDabba = 4) {
  let d = before.dabbas, e = before.extra, n = before.note ?? null, clamped = false;
  if (dabbas?.op === 'set') d = dabbas.value;
  if (dabbas?.op === 'add') d = Math.min(10, d + dabbas.value);   // "ek dabba extra": one more than she gets that day
  if (dabbas?.op === 'default') { d = def.dabbas ?? 1; e = def.extra; }   // back to the plan: a meal not in the plan stays 0
  if (extra?.op === 'set') e = extra.value;
  if (extra?.op === 'add') e = e + extra.value;
  if (extra?.op === 'total') e = extra.value - perDabba * Math.max(1, d);
  const floor = -perDabba * Math.max(1, d);
  if (e < floor) { e = floor; clamped = true; }
  if (note?.op === 'clear') n = null;
  if (note?.op === 'set') n = note.value;
  if (note?.op === 'add') n = !n ? note.value : n.toLowerCase().includes(note.value.toLowerCase()) ? n : cleanNote(`${n} · ${note.value}`);
  if (d === 0) e = 0; // no dabba, no roti
  return { dabbas: d, extra: e, note: n, clamped };
}

// Apply a prepared, ready proposal. Re-prepares server-side so stale or tampered input is never trusted.
export function applyProposal(db, kitchen, raw, { actor = 'owner', source = 'voice', transcript = null, today = todayIST() } = {}) {
  return tx(db, () => {
    const prepared = prepareProposal(db, kitchen, raw, today);
    if (!prepared.ready) {
      // say what is actually wrong when it is something she can't fix on the card
      const iss = (prepared.changes ?? []).flatMap(c => c.issues ?? []);
      if (iss.includes('date_past')) throw new DomainError('date_past', 'That day has already passed.');
      if (iss.includes('date_range')) throw new DomainError('date_range', 'Changes are only for the next 60 days.');
      if (iss.includes('customer')) throw new DomainError('customer', 'This customer is no longer on the list.');
      throw new DomainError('not_ready', 'Some details are missing. Please complete the highlighted fields.');
    }
    if (prepared.intent === 'add_customer') {
      const nc = prepared.new_customer;
      const id = addCustomer(db, kitchen.id, nc, { actor, source, transcript });
      return { added_customer: { id, name: nc.name }, applied: [] };
    }
    const applied = [];
    for (const ch of prepared.changes) {
      for (const r of ch.rows) {
        const customer = getCustomer(db, kitchen.id, ch.customer.id);
        const current = getOrder(db, kitchen.id, customer, r.date, r.meal);
        const plan = defaultsAt(db, customer, r.date, r.meal);
        const after = applyOps(current, ch.dabbas, ch.extra, plan, ch.note, rotiPer(kitchen, r.meal));
        const curNote = current.note ?? null;
        if (after.dabbas === current.dabbas && after.extra === current.extra && after.note === curNote) continue;
        const packed = Boolean(current.packed_at);
        const differsFromPacked = packed && (after.dabbas !== current.packed_dabbas || after.extra !== current.packed_extra || (after.note ?? null) !== (current.packed_note ?? null));
        writeOrder(db, kitchen.id, customer.id, r.date, r.meal, {
          ...current, dabbas: after.dabbas, extra: after.extra, note: after.note, revision: current.revision + 1,
          follows_plan: after.dabbas === plan.dabbas && after.extra === plan.extra,
          // the extra-roti price is fixed when the roti change is made, so later price changes don't rewrite old months
          roti_price: after.extra !== current.extra || current.roti_price == null ? (kitchen.roti_price ?? 10) : current.roti_price,
          needs_check: differsFromPacked, checked_at: differsFromPacked ? null : current.checked_at,
        });
        applied.push({ name: customer.name, customer_id: customer.id, date: r.date, meal: r.meal, rev: current.revision + 1,
          before: { dabbas: current.dabbas, extra: current.extra, note: curNote }, after: { dabbas: after.dabbas, extra: after.extra, note: after.note }, needs_check: differsFromPacked });
      }
    }
    const logged = logEvent(db, kitchen.id, actor, 'changes_applied', source, transcript, { applied });
    const event_id = applied.length ? logged : null;
    bumpVersion(db, kitchen.id);
    return { applied, event_id };
  });
}

// ---------- undo ----------
// Puts back what one saved change replaced. All or nothing: if any of those dabbas changed again since
// (another change, or Hisaab already moved on), nothing is touched and she is told which ones.
export function undoChange(db, kitchen, eventId, { actor = 'owner' } = {}) {
  return tx(db, () => {
    const ev = db.prepare('SELECT * FROM events WHERE id = ? AND kitchen_id = ?').get(Number(eventId) || 0, kitchen.id);
    if (!ev || ev.kind !== 'changes_applied') throw new DomainError('not_found', 'This change was not found.', 404);
    const detail = JSON.parse(ev.detail);
    if (detail.undone_by) throw new DomainError('already_undone', 'This change was already taken back.', 409);
    const rows = detail.applied ?? [];
    if (!rows.length || rows.some(r => r.rev == null)) throw new DomainError('cannot_undo', 'This change is too old to take back. Please say the correction instead.', 409);
    const plan = [];
    const moved = [];
    for (const r of rows) {
      const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND kitchen_id = ?').get(r.customer_id, kitchen.id);
      if (!customer) { moved.push(r.name); continue; }
      const current = getOrder(db, kitchen.id, customer, r.date, r.meal);
      if (current.revision !== r.rev) { moved.push(`${r.name} (${r.date} ${r.meal})`); continue; }
      plan.push({ r, customer, current });
    }
    if (moved.length) throw new DomainError('changed_since', `Changed again since, so nothing was taken back: ${moved.join(', ')}. Please say the correction instead.`, 409);
    const undone = [];
    for (const { r, customer, current } of plan) {
      const def = defaultsAt(db, customer, r.date, r.meal);
      const back = { dabbas: r.before.dabbas, extra: r.before.extra, note: r.before.note ?? null };
      const packed = Boolean(current.packed_at);
      const differsFromPacked = packed && (back.dabbas !== current.packed_dabbas || back.extra !== current.packed_extra || back.note !== (current.packed_note ?? null));
      writeOrder(db, kitchen.id, customer.id, r.date, r.meal, {
        ...current, ...back, revision: current.revision + 1,
        follows_plan: back.dabbas === def.dabbas && back.extra === def.extra,
        needs_check: differsFromPacked, checked_at: differsFromPacked ? null : current.checked_at,
      });
      undone.push({ name: r.name, customer_id: r.customer_id, date: r.date, meal: r.meal, rev: current.revision + 1,
        before: { dabbas: current.dabbas, extra: current.extra, note: current.note ?? null }, after: back, needs_check: differsFromPacked });
    }
    const undoId = logEvent(db, kitchen.id, actor, 'change_undone', 'tap', null, { of: ev.id, applied: undone });
    db.prepare('UPDATE events SET detail = ? WHERE id = ?').run(JSON.stringify({ ...detail, undone_by: undoId }), ev.id);
    bumpVersion(db, kitchen.id);
    return { undone, event_id: undoId };
  });
}

// ---------- packing ----------
export function markPacked(db, kitchen, customerId, date, meal, actor, expectedRevision, today = todayIST()) {
  if (!MEALS.includes(meal) || !isDate(date)) throw new DomainError('invalid', 'Invalid date or meal.');
  if (date < addDays(today, -1) || date > addDays(today, 60)) throw new DomainError('invalid', 'Packing is only for yesterday to the next 60 days.');
  return tx(db, () => {
    const c = getCustomer(db, kitchen.id, customerId);
    const o = getOrder(db, kitchen.id, c, date, meal);
    if (!(o.dabbas > 0)) throw new DomainError('nothing_to_pack', 'There is no dabba to pack here.', 409);
    // the packer must be packing what they saw; if the order changed meanwhile, make them look again
    checkRevision(expectedRevision, o);
    // a row created by packing still follows the plan (a later plan edit must reach it, and flag it)
    writeOrder(db, kitchen.id, c.id, date, meal, { ...o, follows_plan: o.follows_plan ?? 1, revision: o.revision || 0, packed_dabbas: o.dabbas, packed_extra: o.extra, packed_note: o.note ?? null, packed_at: nowIso(), needs_check: false, checked_at: null });
    logEvent(db, kitchen.id, actor, 'packed', 'tap', null, { name: c.name, date, meal, dabbas: o.dabbas, extra: o.extra });
    bumpVersion(db, kitchen.id);
  });
}

function checkRevision(expected, o) {
  if (expected === undefined || expected === null || Number(expected) !== Number(o.revision || 0))
    throw new DomainError('stale', 'This dabba just changed. Please look at the updated list.', 409);
}

export function confirmCheck(db, kitchen, customerId, date, meal, actor, expectedRevision) {
  return tx(db, () => {
    const c = getCustomer(db, kitchen.id, customerId);
    const o = getOrder(db, kitchen.id, c, date, meal);
    if (!o.needs_check) throw new DomainError('no_check', 'Nothing to check for this dabba.');
    checkRevision(expectedRevision, o); // confirm only what the packer actually saw
    writeOrder(db, kitchen.id, c.id, date, meal, { ...o, packed_dabbas: o.dabbas, packed_extra: o.extra, packed_note: o.note ?? null, packed_at: o.dabbas > 0 ? nowIso() : o.packed_at, needs_check: false, checked_at: nowIso() });
    logEvent(db, kitchen.id, actor, 'checked', 'tap', null, { name: c.name, date, meal, dabbas: o.dabbas, extra: o.extra });
    bumpVersion(db, kitchen.id);
  });
}

// ---------- month ledger ----------
export function ledger(db, kitchen, month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new DomainError('invalid', 'Month must be YYYY-MM.');
  const days = monthDays(month);
  // everyone who was a customer at any point in the month, including people removed during it
  const customers = db.prepare(`SELECT * FROM customers WHERE kitchen_id = ? AND (active = 1 OR (removed_at IS NOT NULL AND removed_at >= ?)) ORDER BY name COLLATE NOCASE`)
    .all(kitchen.id, days[0]).map(c => ({ ...c, aliases: JSON.parse(c.aliases) }));
  const rows = customers.map(c => {
    let planned = 0, skipped = 0, added = 0, bill = 0, adjustment = 0, price = c.price, extraRoti = 0, rotiCharge = 0;
    const skipDates = [];
    for (const date of days) {
      const plan = planAt(db, c, date);
      if (!plan) continue;
      price = plan.price;
      for (const meal of MEALS) {
        const def = plan[meal];
        const o = getOrder(db, kitchen.id, c, date, meal);
        planned += def;
        bill += o.dabbas * plan.price;
        adjustment += (o.dabbas - def) * plan.price;
        if (o.dabbas < def) { skipped += def - o.dabbas; skipDates.push(`${date} ${meal}`); }
        if (o.dabbas > def) added += o.dabbas - def;
        // roti above the customer's usual count are charged; fewer roti are not refunded
        const usual = plan[`extra_${meal}`] ?? 0;
        if (o.dabbas > 0 && o.extra > usual) {
          const n = o.extra - usual, charge = n * (o.roti_price ?? kitchen.roti_price ?? 10);
          extraRoti += n; rotiCharge += charge; bill += charge; adjustment += charge;
        }
      }
    }
    return { customer_id: c.id, name: c.name, price, planned, skipped, added, removed: !c.active, adjustment, bill, extra_roti: extraRoti, roti_charge: rotiCharge, skip_dates: skipDates.slice(0, 40) };
  }).filter(r => r.planned || r.added || r.skipped || r.extra_roti);
  return { month, rows, roti_price: kitchen.roti_price ?? 10, total_adjustment: rows.reduce((s, r) => s + r.adjustment, 0), total_bill: rows.reduce((s, r) => s + r.bill, 0), total_roti_charge: rows.reduce((s, r) => s + r.roti_charge, 0) };
}

// ---------- history ----------
export function logEvent(db, kitchenId, actor, kind, source, transcript, detail) {
  return Number(db.prepare('INSERT INTO events (kitchen_id, at, actor, kind, source, transcript, detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(kitchenId, nowIso(), actor, kind, source, transcript ? String(transcript).slice(0, 2000) : null, JSON.stringify(detail ?? {})).lastInsertRowid);
}

export function history(db, kitchenId, limit = 50) {
  return db.prepare('SELECT * FROM events WHERE kitchen_id = ? ORDER BY id DESC LIMIT ?').all(kitchenId, limit)
    .map(e => ({ ...e, detail: JSON.parse(e.detail) }));
}
