// Run: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createKitchen, seedDemoRoster, addCustomer, listCustomers, prepareProposal, applyProposal, markPacked, board, ledger } from '../server/domain.js';
import { parseRules } from '../server/parser-rules.js';
import { todayIST, addDays } from '../server/dates.js';

const TODAY = '2026-11-28'; // Saturday
function setup() {
  const db = openDb(':memory:');
  const id = createKitchen(db, { name: 'Test', isDemo: true });
  seedDemoRoster(db, id);
  const kitchen = db.prepare('SELECT * FROM kitchens WHERE id = ?').get(id);
  return { db, kitchen, customers: listCustomers(db, id) };
}
const parse = (text, customers) => parseRules(text, customers, { today: TODAY });
const prep = (ctx, text) => prepareProposal(ctx.db, ctx.kitchen, parse(text, ctx.customers), TODAY);

const cases = [
  ['A01', 'Rohit Sharma ka kal lunch cancel kar do.', [['Rohit Sharma', '2026-11-29', '2026-11-29', ['lunch'], { dabbas: { op: 'set', value: 0 } }]]],
  ['A02', 'Neha ko kal lunch mein do roti extra dena, aur Aman ka kal dinner nahi jayega.', [['Neha', '2026-11-29', '2026-11-29', ['lunch'], { extra: { op: 'add', value: 2 } }], ['Aman', '2026-11-29', '2026-11-29', ['dinner'], { dabbas: { op: 'set', value: 0 } }]]],
  ['A03', 'प्रिया के लिए परसों डिनर में दो डब्बे भेजने हैं', [['Priya', '2026-11-30', '2026-11-30', ['dinner'], { dabbas: { op: 'set', value: 2 } }]]],
  ['A04', 'Kunal is skipping lunch on Monday.', [['Kunal', '2026-11-30', '2026-11-30', ['lunch'], { dabbas: { op: 'set', value: 0 } }]]],
  ['A05', 'Meera ka Monday se ek hafte ke liye dinner band kar do.', [['Meera', '2026-11-30', '2026-12-06', ['dinner'], { dabbas: { op: 'set', value: 0 } }]]],
  ['A06', 'Dev ka kal lunch mein total teen roti extra kar do.', [['Dev', '2026-11-29', '2026-11-29', ['lunch'], { extra: { op: 'set', value: 3 } }]]],
  ['A09', 'Isha ka aaj ka dinner do dabbe kar do.', [['Isha', TODAY, TODAY, ['dinner'], { dabbas: { op: 'set', value: 2 } }]]],
  ['A12', 'Haan toh sunno, woh Neha ka phone aaya tha, bol rahi thi kal lunch nahi chahiye, office mein party hai.', [['Neha', '2026-11-29', '2026-11-29', ['lunch'], { dabbas: { op: 'set', value: 0 } }]]],
  ['C14', "Hi aunty, this is Neha. I won't need dinner tomorrow and the day after.", [['Neha', '2026-11-29', '2026-11-30', ['dinner'], { dabbas: { op: 'set', value: 0 } }]]],
  ['C15', 'Aunty, Aman bol raha hoon, aaj dinner mein do roti extra bhej dena.', [['Aman', TODAY, TODAY, ['dinner'], { extra: { op: 'add', value: 2 } }]]],
  ['C16', 'नमस्ते जी, मैं प्रिया की मम्मी बोल रही हूं। प्रिया कल से तीन दिन घर आ रही है, तो उसका खाना मत भेजिए।', [['Priya', '2026-11-29', '2026-12-01', ['lunch', 'dinner'], { dabbas: { op: 'set', value: 0 } }]]],
  ['C18', 'Aunty, Kunal here, kal se lunch phir se start kar do.', [['Kunal', '2026-11-29', '2026-11-29', ['lunch'], { dabbas: { op: 'default' } }]]],
  ['C21', 'Aunty, Dev bol raha hoon. Kal lunch cancel, aur dinner mein ek roti kam kar dena.', [['Dev', '2026-11-29', '2026-11-29', ['lunch'], { dabbas: { op: 'set', value: 0 } }], ['Dev', '2026-11-29', '2026-11-29', ['dinner'], { extra: { op: 'add', value: -1 } }]]],
  ['C24', 'Aunty, Neha here, aaj ka lunch cancel kar do please, sorry last minute bata rahi hoon.', [['Neha', TODAY, TODAY, ['lunch'], { dabbas: { op: 'set', value: 0 } }]]],
];

for (const [id, text, expected] of cases) {
  test(`rules ${id}`, () => {
    const { customers } = setup();
    const r = parse(text, customers);
    assert.equal(r.intent, 'changes', JSON.stringify(r));
    assert.equal(r.changes.length, expected.length, JSON.stringify(r.changes));
    expected.forEach(([who, start, end, meals, ops], i) => {
      const c = r.changes[i];
      assert.equal(c.who.toLowerCase(), who.toLowerCase());
      assert.equal(c.start, start); assert.equal(c.end, end);
      assert.deepEqual(c.meals, meals);
      assert.deepEqual(c.dabbas ?? undefined, ops.dabbas);
      assert.deepEqual(c.extra ?? undefined, ops.extra);
    });
  });
}

test('A07 two Rohits → must ask', () => {
  const ctx = setup();
  const p = prep(ctx, 'Rohit ka kal dinner cancel kar do.');
  assert.equal(p.ready, false);
  assert.ok(p.changes[0].issues.includes('customer_ambiguous'));
  assert.deepEqual(p.changes[0].candidates.map(c => c.name).sort(), ['Rohit Sharma', 'Rohit Verma']);
});

test('C13 no name → must ask who', () => {
  const ctx = setup();
  const p = prep(ctx, 'Aunty, kal lunch mat bhejna please.');
  assert.equal(p.ready, false);
  assert.ok(p.changes[0].issues.includes('customer_unknown'));
});

test('C20 vague → unclear, no save', () => {
  const { customers } = setup();
  assert.equal(parse('Aunty, kal thoda kam bhejna.', customers).intent, 'unclear');
});

test('C23 no change', () => {
  const { customers } = setup();
  assert.equal(parse('Aunty, the paneer yesterday was amazing! Vivek here, no change for tomorrow.', customers).intent, 'no_change');
});

test('A08 add customer by voice', () => {
  const { customers } = setup();
  const r = parse('Naya customer add karo, Amit, lunch aur dinner dono, ek roti extra, assi rupaye per meal.', customers);
  assert.equal(r.intent, 'add_customer');
  assert.deepEqual(r.new_customer, { name: 'Amit', lunch: 1, dinner: 1, extra: 1, price: 80 });
});

test('apply, pack, late cancel → needs check; ledger counts skip in rupees', () => {
  const ctx = setup();
  markPacked(ctx.db, ctx.kitchen, ctx.customers.find(c => c.name === 'Neha').id, TODAY, 'lunch', 'packer', 0, TODAY);
  const res = applyProposal(ctx.db, ctx.kitchen, parse('Neha ka aaj lunch cancel', ctx.customers), { today: TODAY });
  assert.equal(res.applied.length, 1);
  assert.equal(res.applied[0].needs_check, true);
  const b = board(ctx.db, ctx.kitchen, TODAY);
  const neha = b.meals.lunch.rows.find(r => r.name === 'Neha');
  assert.equal(neha.needs_check, true); assert.equal(neha.dabbas, 0); assert.equal(neha.packed_dabbas, 1);
  const l = ledger(ctx.db, ctx.kitchen, '2026-11');
  const row = l.rows.find(r => r.name === 'Neha');
  assert.equal(row.skipped, 1); assert.equal(row.adjustment, -90);
});

test('fewer roti go below the usual count but never below zero roti; cancel clears roti', () => {
  const ctx = setup();
  const p = prep(ctx, 'Aman ka kal dinner mein ek roti kam');
  assert.deepEqual(p.changes[0].rows[0].after, { dabbas: 1, extra: -1, note: null, roti: 3 });
  assert.ok(!p.changes[0].issues.includes('extra_below_zero'));
  const tooMany = prep(ctx, 'Aman ka kal dinner mein das roti kam');
  assert.equal(tooMany.changes[0].rows[0].after.extra, -4, 'floor: zero roti in a 4-roti dabba');
  assert.ok(tooMany.changes[0].issues.includes('extra_below_zero'));
  const cancel = prep(ctx, 'Dev ka kal lunch cancel');
  assert.deepEqual(cancel.changes[0].rows[0].after, { dabbas: 0, extra: 0, note: null, roti: 0 });
});

test('"sirf 2 roti" sets the roti in the dabba; "total 3 roti extra" sets the extras', () => {
  const ctx = setup();
  assert.equal(prep(ctx, 'Kunal ko kal dinner mein sirf 2 roti').changes[0].rows[0].after.extra, -2);
  assert.equal(prep(ctx, 'Dev ka kal lunch mein total teen roti extra kar do').changes[0].rows[0].after.extra, 3);
});

test('notes: skipping an item never cancels the dabba; notes join, clear, and flag a packed dabba', () => {
  const ctx = setup();
  const p = prep(ctx, 'Neha ko kal chawal mat bhejna');
  assert.equal(p.ready, true);
  assert.deepEqual(p.changes[0].rows.map(r => [r.meal, r.after.dabbas, r.after.note]), [['lunch', 1, 'chawal nahi'], ['dinner', 1, 'chawal nahi']]);
  assert.deepEqual(prep(ctx, 'Meera ko kal sabzi nahi chahiye').changes[0].rows.map(r => r.meal), ['dinner'], 'only meals she gets');
  assert.deepEqual(prep(ctx, 'Priya ka kal jain khana, pyaaz nahi').changes.map(c => c.rows[0].after.note), ['Jain', 'pyaaz nahi']);
  assert.equal(parse('Dev ko kal do roti extra daal dena', ctx.customers).changes[0].note, null, 'daal = put');
  assert.equal(parse('Rahul Jain ka kal lunch cancel', ctx.customers).changes[0].note, null, 'Jain surname');
  const day = '2026-11-29';
  const neha = ctx.customers.find(c => c.name === 'Neha');
  markPacked(ctx.db, ctx.kitchen, neha.id, day, 'lunch', 'packer', 0, TODAY);
  applyProposal(ctx.db, ctx.kitchen, parse('Neha ko kal lunch mein chawal mat bhejna', ctx.customers), { today: TODAY });
  applyProposal(ctx.db, ctx.kitchen, parse('Neha ko kal lunch mein kam teekha', ctx.customers), { today: TODAY });
  let row = board(ctx.db, ctx.kitchen, day).meals.lunch.rows.find(r => r.name === 'Neha');
  assert.equal(row.note, 'chawal nahi · kam teekha');
  assert.equal(row.needs_check, true, 'note added after packing → packer must re-check');
  applyProposal(ctx.db, ctx.kitchen, parse('Neha ka kal lunch ka note hata do', ctx.customers), { today: TODAY });
  row = board(ctx.db, ctx.kitchen, day).meals.lunch.rows.find(r => r.name === 'Neha');
  assert.equal(row.note, null);
  assert.equal(row.needs_check, false, 'back to what was packed → no check needed');
});

test('roti per dabba can differ for lunch and dinner; extra roti are charged in the ledger at the price when changed', () => {
  const ctx = setup();
  ctx.db.prepare('UPDATE kitchens SET roti_lunch = 4, roti_dinner = 3, roti_price = 10 WHERE id = ?').run(ctx.kitchen.id);
  const k = ctx.db.prepare('SELECT * FROM kitchens WHERE id = ?').get(ctx.kitchen.id);
  const b = board(ctx.db, k, '2026-11-29');
  assert.equal(b.meals.lunch.totals.roti, 10 * 4 + 3, 'lunch: 10 dabbas × 4 + Dev 2 + Vivek 1');
  assert.equal(b.meals.dinner.totals.roti, 10 * 3 + 3);
  applyProposal(ctx.db, k, parse('Neha ko kal lunch mein do roti extra', ctx.customers), { today: TODAY });
  applyProposal(ctx.db, k, parse('Isha ko kal lunch mein ek roti kam', ctx.customers), { today: TODAY });
  ctx.db.prepare('UPDATE kitchens SET roti_price = 15 WHERE id = ?').run(k.id);   // later price change
  const L = ledger(ctx.db, { ...k, roti_price: 15 }, '2026-11');
  const neha = L.rows.find(r => r.name === 'Neha'), isha = L.rows.find(r => r.name === 'Isha'), dev = L.rows.find(r => r.name === 'Dev');
  assert.deepEqual([neha.extra_roti, neha.roti_charge], [2, 20], 'charged at ₹10, the price when it was changed');
  assert.equal(isha.roti_charge, 0, 'fewer roti are not refunded');
  assert.equal(dev.roti_charge, 0, "Dev's usual 2 extra are part of his plan");
});

test('past dates rejected', () => {
  const ctx = setup();
  const raw = { intent: 'changes', changes: [{ who: 'Neha', start: '2026-11-01', end: '2026-11-01', meals: ['lunch'], dabbas: { op: 'set', value: 0 } }] };
  assert.equal(prepareProposal(ctx.db, ctx.kitchen, raw, TODAY).ready, false);
});

// ---------- third review (28 Nov night) ----------
test('review: the headline sentence with a comma gives two changes, same meal for both', () => {
  const ctx = setup();
  const p = prep(ctx, 'Rohit Sharma ka kal lunch cancel, Neha ko do roti extra');
  assert.deepEqual(p.changes.map(c => [c.customer?.name, c.meals.join('+'), c.dabbas?.value ?? null, c.extra?.value ?? null]), [['Rohit Sharma', 'lunch', 0, null], ['Neha', 'lunch', null, 2]]);
  assert.equal(p.ready, true);
});

test('review: item phrasing never cancels a whole dabba; "na" filler, "extra dal dena", lunch wins over khana', () => {
  const ctx = setup();
  const notes = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.meals.join('+'), c.dabbas?.value ?? null, c.note?.value ?? null]);
  assert.deepEqual(notes('Neha ka kal chawal bilkul nahi'), [['Neha', 'lunch+dinner', null, 'chawal nahi']]);
  assert.deepEqual(notes('Neha ko kal extra dal dena na'), [['Neha', 'lunch+dinner', null, 'extra dal']]);
  assert.equal(parse('Dev ko kal do roti extra daal dena', ctx.customers).changes[0].note, null);
  assert.deepEqual(notes('Neha ka kal lunch ka khana mat bhejna'), [['Neha', 'lunch', 0, null]]);
  assert.equal(parse('Neha ko kal dinner nahi, dal chawal lunch mein extra', ctx.customers).intent, 'unclear', 'item without a clear instruction → ask');
});

test('review: "aur Aman ka bhi" and "Neha aur Aman dono" apply to both; a new sentence resets the meal', () => {
  const ctx = setup();
  const who = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.meals.join('+')]);
  assert.deepEqual(who('Neha ka kal lunch mat bhejna aur Aman ka bhi'), [['Neha', 'lunch'], ['Aman', 'lunch']]);
  assert.deepEqual(who('Neha aur Aman dono ka kal lunch cancel'), [['Neha', 'lunch'], ['Aman', 'lunch']]);
  assert.deepEqual(who('Kal Neha ka lunch nahi. Aman ko chawal nahi'), [['Neha', 'lunch'], ['Aman', 'lunch+dinner']]);
});

test('review: quick-edit "set −1 roti" is kept; a note-only dabba follows later plan edits; roti total clamps per dabba', async () => {
  const ctx = setup();
  const { updateCustomer } = await import('../server/domain.js');
  const neha = ctx.customers.find(c => c.name === 'Neha');
  // plan edits take effect from the real today, so this test uses the real calendar, not the fixed TODAY
  const real = todayIST();
  const day = addDays(real, 1);
  const p = prepareProposal(ctx.db, ctx.kitchen, { intent: 'changes', changes: [{ customer_id: neha.id, start: day, end: day, meals: ['lunch'], dabbas: { op: 'set', value: 1 }, extra: { op: 'set', value: -1 }, note: { op: 'set', value: 'kam teekha' } }] }, real);
  assert.equal(p.changes[0].rows[0].after.extra, -1);
  // note-only row then plan edit: the day follows the new plan
  const vivek = ctx.customers.find(c => c.name === 'Vivek');
  applyProposal(ctx.db, ctx.kitchen, parseRules('Vivek ka kal chawal nahi', ctx.customers, { today: real }), { today: real });
  updateCustomer(ctx.db, ctx.kitchen.id, vivek.id, { extra_lunch: 0, extra_dinner: 0 });
  const row = board(ctx.db, ctx.kitchen, day).meals.lunch.rows.find(r => r.name === 'Vivek');
  assert.deepEqual([row.extra, row.note], [0, 'chawal nahi']);
  // per-dabba clamp
  applyProposal(ctx.db, ctx.kitchen, parseRules('Neha ka kal lunch sirf 0 roti', ctx.customers, { today: real }), { today: real });
  ctx.db.prepare('UPDATE kitchens SET roti_lunch = 2 WHERE id = ?').run(ctx.kitchen.id);
  const k = ctx.db.prepare('SELECT * FROM kitchens WHERE id = ?').get(ctx.kitchen.id);
  const rows = board(ctx.db, k, day).meals.lunch.rows.filter(r => r.dabbas > 0);
  const expected = rows.reduce((s, r) => s + Math.max(0, r.dabbas * 2 + r.extra), 0);
  assert.equal(board(ctx.db, k, day).meals.lunch.totals.roti, expected);
});

test('review: a note for a meal she does not get is blocked, not a silent no-op', () => {
  const ctx = setup();
  const p = prep(ctx, 'Meera ka kal lunch chawal nahi');
  assert.ok(p.changes[0].issues.includes('no_dabba'));
  assert.equal(p.ready, false);
});

// ---------- adversarial review (252 utterances, 29 Nov) ----------
test('adversarial: negations, questions, past events and hedges ask instead of saving the opposite', () => {
  const ctx = setup();
  const asks = (t) => { const p = prep(ctx, t); return p.intent === 'unclear' || !p.ready; };
  for (const t of ['Neha ka kal lunch cancel mat karna', 'Aman ka kal dinner cancel hai kya', 'Priya ka kal lunch nahi aaya tha',
    'Kunal ne bola Neha ka kal lunch cancel', 'Rohit Sharma ka nahi, Rohit Verma ka kal lunch cancel', 'Priya ka Monday, nahi Tuesday ka lunch cancel',
    'shayad Isha ka kal lunch cancel', 'Priya aur uski roommate ka kal lunch cancel',
    'Vivek ka kal lunch extra roti mat dena', 'Isha Sana kal lunch cancel']) {
    assert.ok(asks(t), t);
  }
});

test('adversarial: ranges, meals per person, "dono" people, double vs din', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.end, c.meals.join('+'), c.dabbas?.value ?? null]);
  assert.deepEqual(rows('Priya Monday se Friday tak lunch nahi'), [['Priya', '2026-11-30', '2026-12-04', 'lunch', 0]]);
  assert.deepEqual(rows('Kunal double dinner Monday'), [['Kunal', '2026-11-30', '2026-11-30', 'dinner', 2]]);
  assert.deepEqual(rows('Neha ka lunch aur Aman ka dinner kal cancel'), [['Neha', '2026-11-29', '2026-11-29', 'lunch', 0], ['Aman', '2026-11-29', '2026-11-29', 'dinner', 0]]);
  assert.deepEqual(rows('Neha ka kal lunch, Aman ka parson lunch, dono cancel'), [['Neha', '2026-11-29', '2026-11-29', 'lunch', 0], ['Aman', '2026-11-30', '2026-11-30', 'lunch', 0]]);
  assert.deepEqual(rows('Aunty, Monday ko lunch double kar dena, dost aa raha hai'), [[null, '2026-11-30', '2026-11-30', 'lunch', 2]]);
});

test('generalisation round: the instruction\'s own meal/date win; plan changes, timings, status questions, day numbers ask', () => {
  const ctx = setup();
  const asks = (t) => { const p = prep(ctx, t); return p.intent === 'unclear' || !p.ready; };
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.meals.join('+'), c.dabbas?.value ?? null, c.extra?.value ?? null]);
  assert.deepEqual(rows('Neha ka kal lunch theek hai, dinner cancel kar do'), [['Neha', '2026-11-29', 'dinner', 0, null]]);
  for (const t of ['Priya ka kal lunch aur parso dinner cancel', 'Ab se Sana ka sirf lunch, dinner band', "Aman's dinner tomorrow, not cancelled, just 2 extra roti",
    'Sana ka kal lunch cancel hua ki nahi', 'Kunal ka 30 ko lunch cancel', 'Sana ka kal lunch time pe mat bhejna, 2 baje bhejna', 'Dev ka kal chawal nahi roti zyada',
    'Vivek ka aaj lunch already pack ho gaya, dinner cancel kar do']) assert.ok(asks(t), t);
  assert.deepEqual(rows('Priya needs two tiffins for dinner tomorrow'), [['Priya', '2026-11-29', 'dinner', 2, null]]);
  assert.deepEqual(rows('Neha Aman dono ka kal lunch cancel').map(r => r[0]).sort(), ['Aman', 'Neha']);
  assert.deepEqual(rows('Isha said she doesnt want lunch tomorrow'), [['Isha', '2026-11-29', 'lunch', 0, null]]);
  assert.deepEqual(rows('Kunal ko kal lunch mein roti 2 kam'), [['Kunal', '2026-11-29', 'lunch', null, -2]]);
});

test('voice notes: chit-chat negations, "kar do", same-as-usual, two days, questions, friends in reasons, "mera aur X"', () => {
  const ctx = setup();
  const asks = (t) => { const p = prep(ctx, t); return p.intent === 'unclear' || !p.ready; };
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.meals.join('+'), c.dabbas?.value ?? null, c.extra?.value ?? null]);
  assert.deepEqual(rows('Isha bol rahi hoon please cancel kar do lunch kal ka'), [['Isha', '2026-11-29', 'lunch', 0, null]]);
  assert.deepEqual(rows('Neha bol rahi hoon kal dinner cancel kar do lunch theek hai'), [['Neha', '2026-11-29', 'dinner', 0, null]]);
  assert.deepEqual(rows('Neha here kal lunch cancel, dinner same as usual'), [['Neha', '2026-11-29', 'lunch', 0, null]]);
  assert.deepEqual(rows('Neha bol rahi hoon kal lunch mein do roti extra dena aur aunty tension mat lena'), [['Neha', '2026-11-29', 'lunch', null, 2]]);
  assert.deepEqual(rows('Neha here aaj aur kal dinner cancel').map(r => [r[1], r[2], r[3]]), [['2026-11-28', 'dinner', 0]]);
  assert.equal(parse('Neha here aaj aur kal dinner cancel', ctx.customers).changes[0].end, '2026-11-29');
  assert.deepEqual(rows('main Aman bol raha hoon mera aur Neha ka kal dinner cancel kar dena').map(r => r[0]).sort(), ['Aman', 'Neha']);
  assert.deepEqual(rows('aunty Sana here kal lunch cancel kar do Rohit Verma ke saath movie ja rahi hoon').map(r => r[0]), ['Sana']);
  for (const t of ['Vivek here kal lunch bhej dena main ghar pe nahi hoon to guard ko de dena', 'aunty Neha here my lunch did not come today',
    'aunty kal lunch cancel kar do sana ke saath movie ja rahi hoon', 'Priya bol rahi hoon kal lunch nahi chahiye lekin dinner zaroor bhejna kal se roz']) assert.ok(asks(t), t);
  assert.deepEqual(rows('Priya bol rahi hoon kal lunch nahi chahiye lekin dinner zaroor bhejna'), [['Priya', '2026-11-29', 'lunch', 0, null]]);
  assert.equal(parse('Vivek here no change for tomorrow, thank you aunty', ctx.customers).intent, 'no_change');
});

test('voice notes round 4: unlisted items are notes, "sirf N roti extra", fragments never silently dropped, "lunch rakhna"', () => {
  const ctx = setup();
  const asks = (t) => { const p = prep(ctx, t); return p.intent === 'unclear' || !p.ready; };
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.end, c.meals.join('+'), c.dabbas?.value ?? null, c.extra?.value ?? null, c.note?.value ?? null]);
  assert.deepEqual(rows('meera bol rahi hu kal dinner mein bhindi mat bhejna allergy hai'), [['Meera', '2026-11-29', '2026-11-29', 'dinner', null, null, 'bhindi nahi']]);
  assert.deepEqual(rows('vivek bol raha hu kal lunch mein sirf ek roti extra aur parson dinner cancel'), [['Vivek', '2026-11-29', '2026-11-29', 'lunch', null, 1, null], ['Vivek', '2026-11-30', '2026-11-30', 'dinner', 0, null, null]]);
  assert.deepEqual(rows('neha hu toh aunty kal aur parson ka dinner bhi nahi chahiye lunch rakhna'), [['Neha', '2026-11-29', '2026-11-30', 'dinner', 0, null, null]]);
  assert.deepEqual(rows('Sana ka parso dinner rehne do'), [['Sana', '2026-11-30', '2026-11-30', 'dinner', 0, null, null]]);
  for (const t of ['dev bol raha hu aaj dinner cancel aur kal lunch aur parson dinner bhi cancel', 'isha here kal se do din ka off hai toh lunch cancel parson bhi',
    'main neha sorry aunty kal dinner cancel kar do lunch rehne do']) assert.ok(asks(t), t);
});

test('explicit dates: "3 december", "chauthi december", "5 tareekh", ranges; impossible or half dates ask', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.end, c.meals.join('+')]);
  const asks = (t) => { const p = prep(ctx, t); return p.intent === 'unclear' || !p.ready; };
  assert.deepEqual(rows('Vivek ka 2 December ko lunch cancel'), [['Vivek', '2026-12-02', '2026-12-02', 'lunch']]);
  assert.deepEqual(rows('Vivek ka chauthi december ko lunch nahi chahiye'), [['Vivek', '2026-12-04', '2026-12-04', 'lunch']]);
  assert.deepEqual(rows('Neha ka 5 tareekh ko dinner nahi'), [['Neha', '2026-12-05', '2026-12-05', 'dinner']]);
  assert.deepEqual(rows('Isha ka 15 jan ko lunch cancel'), [['Isha', '2027-01-15', '2027-01-15', 'lunch']]);
  assert.deepEqual(rows('Priya ka 2 tareekh se 4 tak lunch band'), [['Priya', '2026-12-02', '2026-12-04', 'lunch']]);
  assert.deepEqual(rows('Priya ka 2 se 4 december tak lunch band'), [['Priya', '2026-12-02', '2026-12-04', 'lunch']]);
  for (const t of ['Kunal ka 30 ko lunch cancel', 'Dev ka 31 november ko dinner cancel', 'Neha ko do roti extra 2 december tak']) assert.ok(asks(t), t);
});

test('Hindi script: names in Devanagari match the roster; shared names still ask; no name is invented', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.meals.join('+'), c.dabbas?.value ?? null, c.extra_roti?.value ?? null]);
  assert.deepEqual(rows('नमस्ते आंटी मैं नेहा बोल रही हूं कल का लंच कैंसिल कर देना'), [['Neha', '2026-11-29', 'lunch', 0, null]]);
  assert.deepEqual(rows('रोहित शर्मा का कल लंच कैंसल'), [['Rohit Sharma', '2026-11-29', 'lunch', 0, null]]);
  assert.deepEqual(rows('अमन और नेहा का कल डिनर बंद'), [['Aman', '2026-11-29', 'dinner', 0, null], ['Neha', '2026-11-29', 'dinner', 0, null]]);
  assert.equal(prep(ctx, 'रोहित का कल लंच कैंसल').ready, false, 'two Rohits → which one?');
  assert.equal(prep(ctx, 'कल लंच कैंसल कर दो').ready, false, 'no name → whose?');
  assert.deepEqual(parse('दीदी कल लंच नहीं चाहिए', ctx.customers).changes.map(c => c.who ?? null), [null]);
});

test('two weekdays together: next to each other is a range, any other pair asks', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.end, c.meals.join('+')]);
  assert.deepEqual(rows('Meera ka monday aur tuesday dinner nahi'), [['Meera', '2026-11-30', '2026-12-01', 'dinner']]);
  assert.deepEqual(rows("hello aunty it's meera, I won't need dinner on monday and tuesday"), [['Meera', '2026-11-30', '2026-12-01', 'dinner']]);
  // non-adjacent: two separate days, one change each (one person); carried over, shared or copied with "bhi" → ask
  assert.deepEqual(rows('Meera ka monday aur wednesday dinner nahi'), [['Meera', '2026-11-30', '2026-11-30', 'dinner'], ['Meera', '2026-12-02', '2026-12-02', 'dinner']]);
  assert.deepEqual(rows('sana bol rahi hu budhvar aur shukravar dinner nahi chahiye'), [['Sana', '2026-12-02', '2026-12-02', 'dinner'], ['Sana', '2026-12-04', '2026-12-04', 'dinner']]);
  for (const t of ['kunal here monday aur thursday , lunch cancel', 'Neha aur Aman ka monday aur thursday lunch cancel', 'Neha ka har monday aur thursday lunch cancel',
    'Neha ka monday aur saturday lunch cancel', 'Neha ka monday aur thursday lunch cancel aur Aman ka bhi', 'Neha ka monday ya thursday lunch cancel']) assert.equal(prep(ctx, t).ready, false, t);
});

test('round 5 (unseen): Hindi-script guards, date lists, weekday runs, speaker at the end, "N din baad", today\'s weekday', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.end, c.meals.join('+')]);
  const asks = (t) => { const p = prep(ctx, t); return p.intent === 'unclear' || !p.ready; };
  for (const t of ['सना बोल रही हूं शायद कल लंच नहीं चाहिए पक्का बाद में बताती हूं', 'विवेक बोल रहा हूं कल लंच कैंसल नहीं नहीं रुको डिनर कैंसल करना है',
    'aman bol raha hu 5 ya 6 december ko lunch cancel', 'Meera ka monday ya tuesday dinner nahi', 'isha here agle monday lunch cancel',
    'isha bol rahi hu saturday ko dinner nahi chahiye', 'meera here do din baad dinner cancel karna parso ke baad',
    'aunty main aur meera kal dinner nahi karenge priya bol rahi hu']) assert.ok(asks(t), t);
  assert.deepEqual(rows('vivek here 3 aur 4 december ko dinner cancel'), [['Vivek', '2026-12-03', '2026-12-04', 'dinner']]);
  assert.deepEqual(rows('neha bol rahi hu monday tuesday wednesday teeno din dinner cancel'), [['Neha', '2026-11-30', '2026-12-02', 'dinner']]);
  assert.deepEqual(rows('neha aur priya dono ka kal lunch cancel kar dena aman bol raha hu'), [['Neha', '2026-11-29', '2026-11-29', 'lunch'], ['Priya', '2026-11-29', '2026-11-29', 'lunch']]);
  assert.deepEqual(rows('aunty Neha here no lunch tomorrow, no dinner day after'), [['Neha', '2026-11-29', '2026-11-29', 'lunch'], ['Neha', '2026-11-30', '2026-11-30', 'dinner']]);
  assert.deepEqual(rows('Neha ka exam ke baad kal lunch cancel'), [['Neha', '2026-11-29', '2026-11-29', 'lunch']]);
});

test('code review of the date and Hindi-script changes: every wrong save it found now asks', async () => {
  const ready = (text, { roster = ['Neha', 'Aman', 'Priya'], today = TODAY } = {}) => {
    const db = openDb(':memory:'); const id = createKitchen(db, { name: 'T', isDemo: true });
    for (const name of roster) addCustomer(db, id, { name }, { log: false, fromDate: '2000-01-01' });
    const kitchen = db.prepare('SELECT * FROM kitchens WHERE id = ?').get(id);
    return prepareProposal(db, kitchen, parseRules(text, listCustomers(db, id), { today }), today).ready;
  };
  for (const [t, o] of [
    ['पूजा का कल लंच कैंसल', { roster: ['Pooja', 'Puja'] }], ['सोना का कल लंच कैंसल', { roster: ['Sona', 'Shona'] }],
    ['कमाल है कल लंच कैंसल', { roster: ['Kamal', 'Neha'] }], ['आशा है कल लंच कैंसल', { roster: ['Asha', 'Neha'] }], ['राम राम आंटी कल लंच कैंसल', { roster: ['Ram', 'Neha'] }],
    ['Neha ka 3 december se lunch band'], ['Neha ka 3 december se 5 din lunch cancel'], ['Neha ka 5 tareekh se teen din lunch cancel'], ['Neha ka 3 4 december ko lunch cancel'],
    ['Neha ka december first week lunch cancel'], ['Neha ka 4 december se pehle lunch cancel'], ['har mahine 5 tareekh ko Neha ka lunch cancel'],
    ['Neha ka har monday aur tuesday lunch cancel'], ['Neha ka every monday and tuesday lunch cancel'], ['Neha ka sunday ya monday lunch cancel'],
    ['next week friday and saturday Neha lunch cancel', { today: '2026-12-03' }], ['Neha ka 31 tareekh lunch cancel'],
    ['Neha ka 30 tareekh lunch cancel', { today: '2026-02-10' }], ['Neha ka 27 tareekh lunch cancel'],
  ]) assert.equal(ready(t, o), false, t);
  // and the right readings stay
  const rows = (t, today = TODAY) => parseRules(t, [{ name: 'Neha' }, { name: 'Ram' }], { today }).changes.map(c => [c.who, c.start, c.meals.join('+'), c.extra?.value ?? null]);
  assert.deepEqual(rows('Aunty sun, monday ko Neha ka lunch cancel'), [['Neha', '2026-11-30', 'lunch', null]]);
  assert.deepEqual(rows('Neha ke kal lunch mai 2 roti extra', '2026-04-20'), [['Neha', '2026-04-21', 'lunch', 2]]);
  assert.deepEqual(rows('राम का कल लंच कैंसल'), [['Ram', '2026-11-29', 'lunch', null]]);
});

test('round 5 over-asks: Hindi-script joins, "kam teekha", English ordinals, a range across months, bare "nahi" after both meals', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.end, c.meals.join('+'), c.note?.value ?? null]);
  assert.deepEqual(rows('नेहा बोल रही हूं सोमवार और मंगलवार का लंच कैंसल कर देना'), [['Neha', '2026-11-30', '2026-12-01', 'lunch', null]]);
  assert.deepEqual(rows('अमन बोल रहा हूं कल लंच और डिनर दोनों नहीं चाहिए शहर से बाहर हूं'), [['Aman', '2026-11-29', '2026-11-29', 'lunch+dinner', null]]);
  assert.deepEqual(rows('प्रिया बोल रही हूं कल लंच में कम तीखा बनाना प्लीज'), [['Priya', '2026-11-29', '2026-11-29', 'lunch', 'kam teekha']]);
  assert.deepEqual(rows('hi this is Sana please skip my dinner on the 3rd'), [['Sana', '2026-12-03', '2026-12-03', 'dinner', null]]);
  assert.deepEqual(rows('vivek here on the 6th of december i need two extra rotis at dinner').map(r => r.slice(0, 4)), [['Vivek', '2026-12-06', '2026-12-06', 'dinner']]);
  assert.deepEqual(rows('priya here 29 se 1 december tak dinner cancel'), [['Priya', '2026-11-29', '2026-12-01', 'dinner', null]]);
  assert.deepEqual(rows('Aman ka kal lunch aur dinner nahi'), [['Aman', '2026-11-29', '2026-11-29', 'lunch+dinner', null]]);
  assert.equal(prep(ctx, 'नेहा का सोमवार या मंगलवार लंच कैंसल').ready, false);
});

test('judge simulation: a day count needs a start; a name not on the list is shown, never matched to a friend in a reason', () => {
  const ctx = setup();
  const who = (t) => parse(t, ctx.customers).changes.map(c => c.who ?? null);
  for (const t of ['Dev ka dinner 2 din ke liye band', 'Dev ka dinner ek hafte ke liye band']) assert.equal(prep(ctx, t).ready, false, t);
  assert.deepEqual(parse('Dev ka kal se 2 din dinner band', ctx.customers).changes.map(c => [c.start, c.end]), [['2026-11-29', '2026-11-30']]);
  assert.deepEqual(who('Pooja ka kal lunch cancel'), ['Pooja']);
  assert.equal(prep(ctx, 'Pooja ka kal lunch cancel').ready, false);
  assert.deepEqual(who('aunty kal lunch cancel kar do sana ke saath movie ja rahi hoon'), [null]);
  assert.deepEqual(who('नेहा के साथ जा रही हूं कल लंच मत भेजना'), [null]);
  assert.deepEqual(who('Isha ke ghar mehmaan aa rahe hain kal dinner teen dabbe'), [null]);
  assert.equal(prep(ctx, 'Kal sab ka lunch band hai').ready, false);   // kitchen-wide: not supported yet, asks
});

test('code review 6: exclusions, qualified weekday lists, year-crossing ranges, "the Nth", either-or meals, relatives', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.end, c.meals.join('+'), c.dabbas?.value ?? null, c.note?.value ?? null]);
  for (const t of ['Neha ka monday aur thursday ke alawa lunch cancel', 'Neha ka monday chhod ke lunch cancel', 'Neha ka monday aur friday ke beech lunch cancel',
    'सोमवार और गुरुवार के अलावा नेहा का लंच कैंसल', 'Neha ka monday aur thursday se 3 din lunch cancel', 'Neha ka monday aur thursday tak lunch cancel', 'Neha ka monday tak lunch cancel',
    'Neha ka monday aur thursday dinner cancel, lunch double', 'Neha ka the 6th or 7th lunch cancel', 'Neha ka the 6th tak lunch cancel', 'Neha ka monday the 6th lunch cancel',
    'Neha ka 6th ya 7th december lunch cancel', 'Neha ka kal lunch or dinner nahi', 'Neha ka kal lunch ya dinner nahi', 'Neha ka kal lunch aur dinner mein se ek nahi',
    'नेहा का कल लंच और डिनर में से एक नहीं', 'Kunal ke bhai ka kal lunch cancel', 'Neha ka dabba nahi lautaya kal']) assert.equal(prep(ctx, t).ready, false, t);
  // a weekday token never leaks a digit into the count ("monday aur thursday" once saved 4 dabbas)
  assert.deepEqual(rows('Neha ka monday aur thursday lunch mein kam teekha'), [['Neha', '2026-11-30', '2026-11-30', 'lunch', null, 'kam teekha'], ['Neha', '2026-12-03', '2026-12-03', 'lunch', null, 'kam teekha']]);
  assert.deepEqual(rows('Neha ka monday aur tuesday lunch mein kam teekha'), [['Neha', '2026-11-30', '2026-12-01', 'lunch', null, 'kam teekha']]);
  assert.deepEqual(rows('Neha ka 29 december se 1 january tak lunch cancel'), [['Neha', '2026-12-29', '2027-01-01', 'lunch', 0, null]]);
  assert.deepEqual(rows('Neha ka the 6th to the 8th lunch cancel'), [['Neha', '2026-12-06', '2026-12-08', 'lunch', 0, null]]);
  assert.deepEqual(rows('Priya ko kal double lunch aur uske bhai Kunal ka cancel').map(r => r.slice(0, 5)), [['Priya', '2026-11-29', '2026-11-29', 'lunch', 2], ['Kunal', '2026-11-29', '2026-11-29', 'lunch', 0]]);
});

test('code review 7: guards fire only where they change the meaning; everyday filler still saves', () => {
  const ctx = setup();
  const ready = (t) => prep(ctx, t).ready;
  for (const t of ['Rohit Sharma kal lunch cancel, baaki sab theek', 'Neha kal lunch cancel baki din normal', 'Neha कल लंच कैंसल बाकी सब ठीक',
    'Neha kal lunch cancel, dabba gate pe chhod ke jana', 'Neha kal lunch cancel, uske bhai ki shaadi hai', 'Neha ke mama ke ghar ja rahi kal lunch cancel',
    'Neha monday aur tuesday lunch cancel wo office se bahar hai', 'Kunal bhaiya ka kal lunch cancel', 'Priya ko kal double lunch aur uske bhai Kunal ka cancel']) assert.equal(ready(t), true, t);
  for (const t of ['Neha ka monday chhod ke lunch cancel', 'bhai Aman ke bhai ka kal lunch cancel', 'Neha ki didi ka kal lunch cancel',
    'Neha 29 december se 1 tak lunch cancel', 'Neha kal lunch cancel ya dinner', 'Neha kal lunch cancel, the 2nd dabba bhi']) assert.equal(ready(t), false, t);
  assert.deepEqual(parse('Neha kal se monday tak lunch cancel', ctx.customers).changes.map(c => [c.start, c.end]), [['2026-11-29', '2026-11-30']]);   // read since round 7
});

test('code review 12: exclusions in any shape ask; drop-offs and filler still save', () => {
  const ctx = setup();
  const ready = (t) => prep(ctx, t).ready;
  for (const t of ['Neha ka monday wala chhod ke lunch cancel', 'Neha ka monday ek chhod ke lunch cancel', 'Neha ka monday nahi baaki din cancel', 'Neha ka monday skip karke baaki lunch cancel',
    'Neha ka lunch monday siwa cancel', 'Neha ka monday ko chod kar lunch cancel', 'Neha ka monday chhod lunch cancel', 'सोमवार को छोड़ के नेहा का लंच कैंसल', 'Neha ka lunch monday ke sivay cancel',
    'Neha ke bhai ke ghar ka kal lunch cancel', 'Neha ki behan ka kal lunch cancel', 'Neha monday aur thursday dono din se lunch cancel', 'Neha monday aur thursday ko lunch se cancel',
    'Neha ka kal lunch athva dinner cancel', 'Neha ka kal lunch cancel varna dinner', 'Neha ka lunch cancel monday nahi']) assert.equal(ready(t), false, t);
  assert.deepEqual(parse('Neha ka kal lunch nahi dinner bhejna', ctx.customers).changes.map(c => [c.meals.join('+'), c.dabbas?.value]), [['lunch', 0]]);   // read since round 8: lunch off, dinner as usual
  for (const t of ['Neha kal lunch cancel, dabba gate pe chhod ke jana', 'Rohit Sharma kal lunch cancel, baaki sab theek', 'sana bol rahi hu ekadashi hai kal lunch dinner nahi chahiye',
    'Neha ke mama ke ghar ja rahi kal lunch cancel', 'Neha ka kal dinner cancel kar do lunch theek hai']) assert.equal(ready(t), true, t);
});

test('code review 13: exclusions need a day or meal nearby; everyday "chhodo", "baaki", relatives\' functions save', () => {
  const ctx = setup();
  const ready = (t) => prep(ctx, t).ready;
  for (const t of ['नेहा कल लंच नहीं डिनर भेजो', 'Neha kal lunch band dinner chalu', 'Neha kal chhod do lunch', 'Neha ka lunch cancel monday nahi please', 'Neha ka lunch cancel monday ko nahi',
    'नेहा के भाई के घर का टिफिन कल कैंसल', 'Neha ka lunch cancel kar do warna dinner cancel', 'Neha monday aur friday ke din ke baad lunch cancel', 'Neha monday friday lunch cancel aur aage bhi',
    'Neha ka monday ke bina lunch cancel', 'Neha ka monday ko hata ke lunch cancel', 'Neha ka monday illava lunch cancel', 'Neha ka monday wala chhod ke lunch cancel']) assert.equal(ready(t), false, t);
  for (const t of ['chalo chhodo Neha ka kal lunch cancel', 'Neha kal lunch cancel, naukri chhod di', 'Neha kal lunch cancel baaki kuch nahi', 'Neha kal lunch cancel baaki sab normal',
    'Neha kal lunch cancel baaki paise kal dena', 'Neha ki didi ke ghar ka function hai kal lunch cancel', 'Neha kal lunch cancel, dabba gate pe chhod ke jana', 'Sana kal lunch bina chawal ke']) assert.equal(ready(t), true, t);
});

test('code review 14: a qualifier after the instruction asks; a second full instruction still saves', () => {
  const ctx = setup();
  const ready = (t) => prep(ctx, t).ready;
  for (const t of ['Neha ka lunch cancel sirf monday nahi baaki sab', 'Neha ka monday hata do baaki cancel', 'Neha ka lunch cancel monday ke illawa', 'नेहा का लंच कैंसल सोमवार को छोड़कर',
    'नेहा का लंच कैंसल सोमवार के बिना', 'Neha ka lunch cancel mon ko chhodke', 'Neha ka lunch cancel monday bhi nahi', 'Neha ka lunch cancel monday ko nahi, bas', 'Neha ka lunch cancel parson ke bina',
    'Neha ka kal cancel dinner ke bina', 'Neha ka lunch cancel monday normal rahega', 'Aman ke bina sabka kal lunch cancel', 'Neha ka lunch cancel monday se friday wednesday ko mat',
    'Neha ka lunch cancel monday se friday tak friday nahi', 'Neha ka lunch cancel monday se friday tak sirf friday ko dinner', 'Neha ka monday tuesday lunch cancel ya phir wednesday',
    'Neha monday ko lunch cancel baaki ke din dinner', 'नेहा का लंच कैंसल सोमवार बुधवार शुक्रवार आगे भी', 'Sana aur Isha ka kal dinner cancel Isha ka lunch',
    'Neha ka lunch kal cancel, didi ka bhi', 'Sana aur didi ke liye kal dinner double']) assert.equal(ready(t), false, t);
  for (const t of ['Priya didi ka kal lunch band', 'kunal here lunch monday ko nahi chahiye aur dinner thursday ko nahi chahiye', 'aunty main Isha ki mummy hoon kal Isha ka lunch mat bhejna',
    'main ghar pe nahi hoon kal lunch mat bhejna Neha', 'Sana kal lunch bina chawal ke']) assert.equal(ready(t), true, t);
  assert.deepEqual(parse('Neha ka monday wednesday friday dinner rakho lunch nahi', ctx.customers).changes.map(c => [c.start, c.meals.join('+')]), [['2026-11-30', 'lunch'], ['2026-12-02', 'lunch'], ['2026-12-04', 'lunch']]);
});

test('code review 15: qualifiers depend on what the instruction said (range / no day / one day)', () => {
  const ctx = setup();
  const ready = (t) => prep(ctx, t).ready;
  for (const t of ['Neha ka lunch cancel monday se friday, wednesday ko lunch rakhna', 'Neha ka lunch cancel monday se friday, thursday ko normal lunch',
    'Neha ka lunch cancel kal aur parson, parson ko lunch normal', 'Neha ka dinner band, monday wala dinner normal', 'नेहा का डिनर बंद सोमवार का डिनर नॉर्मल',
    'Neha ka lunch cancel 1 se 5 december, 3 december ko lunch normal', 'Neha ka lunch cancel monday se friday, wednesday ko bhejna', 'Neha ka dinner band kal ya monday',
    'नेहा का लंच कैंसल सोमवार से शुक्रवार, बुधवार को लंच रखना']) assert.equal(ready(t), false, t);
  for (const t of ['Neha ka kal lunch band, monday se normal', 'Neha ka kal lunch cancel aur monday ko dinner nahi chahiye',
    'Neha ka monday cancel, tuesday cancel, wednesday normal', 'Kunal teen din ke liye khana band kar do kal se', 'नेहा का कल लंच बंद सोमवार से फिर चालू']) assert.equal(ready(t), true, t);
});

test('code review 16: abbreviations, bare day numbers, "to" ranges, kal + weekday, "ya monday"; "bhi" second instructions save', () => {
  const ctx = setup();
  const ready = (t) => prep(ctx, t).ready;
  for (const t of ['Neha thu lunch cancel, sat bhi', 'Neha kal lunch band, sat ko nahi', 'Neha kal lunch band, tues ko nahi', 'Neha kal lunch band, budh ko nahi',
    'Neha 3 dec ka lunch cancel, 4 ka bhi', 'Neha kal lunch nahi lengi monday dinner nahi', 'Neha kal lunch nahi chahiye ya monday', 'Neha ka lunch cancel monday bhi nahi',
    'Neha ka lunch cancel monday se friday wednesday ko mat', 'Neha ka lunch cancel monday se friday, wednesday ko lunch rakhna']) assert.equal(ready(t), false, t);
  for (const t of ['Neha kal lunch nahi chahiye, monday ko bhi nahi chahiye', 'Neha kal lunch mat bhejna, monday ko bhi mat bhejna', 'Neha kal aur parson lunch band, tuesday ko bhi',
    'Neha lunch band kal, monday ko normal', 'Neha dinner double kal, monday normal', 'kunal bol raha hu kal sunday hai na lunch mat bhejna', 'Aunty sun, monday ko Neha ka lunch cancel']) assert.equal(ready(t), true, t);
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.start, c.end]);
  assert.deepEqual(rows('Neha mon lunch cancel, thurs ko bhi'), [['2026-11-30', '2026-11-30'], ['2026-12-03', '2026-12-03']]);
  assert.deepEqual(rows('Neha no lunch monday to wednesday'), [['2026-11-30', '2026-12-02']]);
});

test('final check (review 17): every day said reaches the card, and no count is set two ways', () => {
  const ctx = setup();
  const ready = (t) => prep(ctx, t).ready;
  for (const t of ['Neha 3 december 5 december lunch band', 'Neha 3 dec 4 dec lunch band', 'नेहा 5 और 7 दिसंबर लंच कैंसल', 'Neha 1,2,3 dec lunch cancel', 'Neha 5 dec ko lunch cancel 7 dec ko bhi',
    'नेहा 5 तारीख को लंच कैंसल 7 को भी', 'Neha 5 se 7 tak lunch cancel 8 ko bhi', 'Neha 5 december lunch cancel 6 bhi',
    'Neha kal lunch cancel aur monday ko bhi dinner chahiye', 'Neha kal lunch cancel monday se phir chalu aur double']) assert.equal(ready(t), false, t);
  for (const t of ['Neha ka kal lunch band, monday se normal', 'kunal bol raha hu kal sunday hai na lunch mat bhejna',
    'Dev ka kal lunch 1 dabba aur 2 roti extra', 'Neha ko kal lunch mein papad mat dena aur achaar bhi nahi', 'Neha 3 aur 4 december lunch cancel']) assert.equal(ready(t), true, t);
  assert.deepEqual(parse('Neha budh aur shukra lunch cancel', ctx.customers).changes.map(c => c.start), ['2026-12-02', '2026-12-04']);
});

test('code review 18: numeric and Hindi-script dates, festivals, narson, "agle din", behan ka bhi never dropped', () => {
  const ctx = setup();
  const ready = (t) => prep(ctx, t).ready;
  for (const t of ['Neha ka kal lunch cancel aur meri behan ka bhi', 'Neha ka kal lunch cancel aur 5/12 bhi', 'Neha ka kal lunch cancel aur 5-12-2026 ko bhi',
    'Neha ka kal lunch cancel aur diwali pe bhi', 'Neha ka kal lunch cancel aur narson bhi', 'Neha ka parson lunch cancel aur uske agle din bhi',
    'Neha ka kal lunch cancel aur sanivar ko bhi', 'Neha ka kal lunch cancel aur 5 tak bhi', 'Neha ka kal lunch cancel aur dono ka bhi']) assert.equal(ready(t), false, t);
  for (const t of ['Neha ka kal lunch cancel aur 5 december ko bhi', 'Neha ka kal lunch cancel aur ५ दिसम्बर को भी', 'Neha ka kal lunch cancel aur परसों भी', 'hello aunty Isha here I am going home for diwali break from monday for three days no food please', 'Neha aur Aman ka kal lunch cancel aur Priya ka bhi', 'Neha ka kal lunch cancel monday se start'])
    assert.equal(ready(t), true, t);
});

test('a stated reason with its own day is set aside only when it cannot give the instruction its day', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.meals.join('+'), c.dabbas?.value ?? null, c.extra?.value ?? null]);
  assert.deepEqual(rows('Neha ka kal lunch cancel monday ko exam hai'), [['Neha', '2026-11-29', 'lunch', 0, null]]);
  assert.deepEqual(rows('Neha ka kal lunch cancel parson birthday hai'), [['Neha', '2026-11-29', 'lunch', 0, null]]);
  // "kal Sunday hai toh …" gives the next instruction its day: never set aside
  assert.deepEqual(rows('hello aunty Vivek here so aaj dinner nahi chahiye kyunki office mein team dinner hai aur kal Sunday hai toh lunch mein ek roti extra dena'),
    [['Vivek', '2026-11-28', 'dinner', 0, null], ['Vivek', '2026-11-29', 'lunch', null, 1]]);
  assert.equal(prep(ctx, 'Neha ka kal lunch cancel monday ko bhi hai').ready, false);
});

test('code review 19: a "<day> … hai" fragment that carries an instruction is never set aside', () => {
  const ctx = setup();
  for (const t of ['kal Neha ka lunch cancel monday ko stop hai', 'kal Neha ka lunch cancel monday ko ek hi hai', 'kal Neha ka lunch cancel monday ko 3 hai', 'monday ko hold hai kal Neha ka lunch cancel',
    'kal Neha ka lunch cancel monday stop hai', 'kal Neha ka lunch cancel monday ko kam hai', 'monday ko not required hai kal Neha ka lunch cancel']) assert.equal(prep(ctx, t).ready, false, t);
  assert.equal(prep(ctx, 'Neha ka kal lunch cancel monday ko exam hai').ready, true);
});

test('round 6 (unseen everyday): Hindi-script day numbers and kal aur parson, relative-start ranges, payment reasons', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.end, c.meals.join('+')]);
  assert.deepEqual(rows('ईशा बोल रही हूं एक तारीख को लंच नहीं चाहिए'), [['Isha', '2026-12-01', '2026-12-01', 'lunch']]);
  assert.deepEqual(rows('विवेक बोल रहा हूं कल और परसों लंच नहीं चाहिए'), [['Vivek', '2026-11-29', '2026-11-30', 'lunch']]);
  assert.deepEqual(rows('meera bol rahi hu parson se 2 december tak dinner nahi chahiye'), [['Meera', '2026-11-30', '2026-12-02', 'dinner']]);
  assert.deepEqual(rows('मीरा बोल रही हूं परसों से तीन तारीख तक डिनर नहीं चाहिए'), [['Meera', '2026-11-30', '2026-12-03', 'dinner']]);
  assert.deepEqual(rows('रोहित शर्मा बोल रहा हूं परसों डिनर कैंसल पेमेंट एक तारीख को कर दूंगा'), [['Rohit Sharma', '2026-11-30', '2026-11-30', 'dinner']]);
  assert.deepEqual(rows('hi aunty isha here 1 tareekh ko payment kar dungi aur kal lunch cancel kar dena'), [['Isha', '2026-11-29', '2026-11-29', 'lunch']]);
  assert.deepEqual(rows('नमस्ते आंटी मैं नेहा बोल रही हूं कल का लंच कैंसल कर दीजिए सोमवार को टेस्ट है'), [['Neha', '2026-11-29', '2026-11-29', 'lunch']]);
  for (const t of ['नेहा कल लंच कैंसल सोमवार को स्टॉप है', 'नेहा परसों डिनर कैंसल 1 तारीख', 'Neha parson dinner cancel 1 tareekh ko bhi', 'Neha kal se 27 tareekh tak lunch band']) assert.equal(prep(ctx, t).ready, false, t);
});

test('code review 20: a payment date is never the day of the change; "tab tak" and "है तक" ask', () => {
  const ctx = setup();
  for (const t of ['Neha 1 tareekh ko payment aayega tab tak lunch band', 'Neha 1 tareekh ko payment kar dungi lunch bhi cancel', 'Neha 1 tareekh ko payment kar dungi, dinner band',
    'नेहा एक तारीख को पेमेंट कर दूंगी लंच बंद', 'Neha 1 tareekh ko payment kar dungi, Aman ka bhi band', 'नेहा एक तारीख को पेमेंट करूंगी परसों से लंच बंद पांच तक', 'नेहा कल से है तक लंच बंद'])
    assert.equal(prep(ctx, t).ready, false, t);
  assert.equal(prep(ctx, 'hi aunty isha here 1 tareekh ko payment kar dungi aur kal lunch cancel kar dena').ready, true);
});

test('round 7 (unseen everyday): quantities said must reach the card; "aaya hai" is a reason; weekday and relative ranges', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.end, c.meals.join('+'), c.dabbas?.value ?? null, c.note?.value ?? null]);
  for (const t of ['aunty dev bol raha hu parson dinner mein 2 roti aur zyada daal dena bahut bhookh lagti hai',     'Neha ka lunch cancel monday se friday, thursday ko normal lunch', 'Priya ka lunch nahi aaya tha kal'])
    assert.equal(prep(ctx, t).ready, false, t);
  assert.deepEqual(rows('आंटी रोहित शर्मा बोल रहा हूं आज डिनर में दो डब्बे भेज देना भाई आया है'), [['Rohit Sharma', '2026-11-28', '2026-11-28', 'dinner', 2, null]]);
  assert.deepEqual(rows('aunty aman here aaj se Monday tak dinner band rakhiye main pune mein hu'), [['Aman', '2026-11-28', '2026-11-30', 'dinner', 0, null]]);
  assert.deepEqual(rows('Aman ka Wednesday se Friday lunch band'), [['Aman', '2026-12-02', '2026-12-04', 'lunch', 0, null]]);
  assert.deepEqual(rows('नमस्ते आंटी रोहित शर्मा बोल रहा हूं कल लंच कैंसल कर दो डिनर चालू रखना'), [['Rohit Sharma', '2026-11-29', '2026-11-29', 'lunch', 0, null]]);
  assert.deepEqual(rows('Kunal ka kal dinner mein kam tel'), [['Kunal', '2026-11-29', '2026-11-29', 'dinner', null, 'kam tel']]);
});

test('code review 21: delivery complaints are not instructions; a resume that leaves a gap asks; counts and cancels are never dropped', () => {
  const ctx = setup();
  for (const t of ['Priya ka aaj dabba nahi aaya hai, kal ka lunch cancel kar do', 'Isha ka tiffin kal nahi aaya hai, aaj dinner band', 'Neha ka kal dinner aaya hai ya nahi, aaj dinner cancel',
    'Vivek roti 2 rakhna kal, kam tel', 'Neha ka aaj se tuesday tak lunch cancel sirf weekdays', 'Kunal aaj se monday tak lunch cancel 2 din', 'Neha ka monday se monday dinner cancel',
    'Aman aaj cancel, tuesday se phir se chalu', 'Neha kal dinner cancel लंच चालू रखना 2 roti kam',
    'Neha ka kal dinner band, friday ko normal aa jaungi']) assert.equal(prep(ctx, t).ready, false, t);   // does dinner stop Mon-Thu too? ask
  for (const t of ['Neha kal लंच cancel डिनर ठीक है', 'Neha ka kal lunch band, monday se normal', 'hello aunty isha here Sunday ko dinner mein jain khana bana dena mummy aayi hain',
    'आंटी रोहित शर्मा बोल रहा हूं आज डिनर में दो डब्बे भेज देना भाई आया है']) assert.equal(prep(ctx, t).ready, true, t);
});

test('review 22: a signed name at the end is the sender; a meal they do not take explains itself; Hindi-script roti kam / "से बंद" ask', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.meals.join('+'), c.dabbas?.value ?? null]);
  assert.deepEqual(rows('Tomorrow lunch cancel please, Neha'), [['Neha', '2026-11-29', 'lunch', 0]]);
  assert.deepEqual(rows('Kal ka khana band, Neha'), [['Neha', '2026-11-29', 'lunch+dinner', 0]]);
  assert.equal(prep(ctx, 'kal lunch cancel, Rohit').ready, false);   // which Rohit?
  for (const t of ['Meera ka kal lunch band', 'Rohit Verma ka kal dinner band', 'रोहित वर्मा का कल डिनर बंद']) {
    const p = prep(ctx, t); assert.equal(p.ready, false, t); assert.ok(p.changes[0].issues.includes('not_taken'), t);
  }
  assert.equal(prep(ctx, 'Meera ka kal khana band').ready, true);
  for (const t of ['कल लंच में रोटी कम और सब्जी ज्यादा प्रिया', 'अमन परसों से लंच बंद रखना', 'कुणाल का डिनर कल से बंद']) assert.equal(prep(ctx, t).ready, false, t);
});

test('review 23: greetings to a name ask; a trailing name is the sender only when nobody else is named; roti on a meal not taken', () => {
  const ctx = setup();
  for (const t of ['Hi Neha, Aman ka kal lunch band', 'Good morning Neha, kal lunch band, Aman', 'Neha, Aman ka kal lunch band', 'Aman ka kal lunch band, Priya',
    'Neha ke ghar kal lunch band, Aman', 'Kal lunch band, Neha uncle', 'Meera kal lunch mein 2 roti extra']) assert.equal(prep(ctx, t).ready, false, t);
  for (const t of ['Tomorrow lunch cancel please, Neha', 'Neha, kal lunch band', 'Neha, Aman, Priya kal lunch nahi', 'Meera ko kal lunch bhi bhejna ek dabba', 'Meera ka kal khana mein 2 roti extra'])
    assert.equal(prep(ctx, t).ready, true, t);
  assert.ok(prep(ctx, 'Meera kal lunch mein 2 roti extra').changes[0].issues.includes('not_in_plan_add'));
});

test('review 24: "lunch off", owner shorthand and common typos are understood; "kal mera off hai" is a reason', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.meals.join('+'), c.dabbas?.value ?? null]);
  assert.deepEqual(rows('Neha L off kal'), [['Neha', '2026-11-29', 'lunch', 0]]);
  assert.deepEqual(rows('Aman D x2 parso'), [['Aman', '2026-11-30', 'dinner', 2]]);
  assert.deepEqual(rows('Priya lnch cancle tmrw'), [['Priya', '2026-11-29', 'lunch', 0]]);
  assert.deepEqual(rows('नेहा कल लंच ऑफ'), [['Neha', '2026-11-29', 'lunch', 0]]);
  assert.equal(prep(ctx, 'Neha kal mera off hai lunch bhej dena').ready, false);
  assert.equal(prep(ctx, 'Neha kal lunch off nahi karna').ready, false);
});

test('review 25: Hindi-script "don\'t cancel", "kal se" at the end, "kal tak", "double off", back on the cancelled day', () => {
  const ctx = setup();
  for (const t of ['Neha आज लंच ऑफ मत करना', 'Neha आज लंच ऑफ नहीं', 'Neha lunch off kal se', 'Neha d band kal se', 'Neha l x2 kal se', 'Neha l x2 kal tak',
    'Neha lunch double off kal', 'Neha lunch off kal wapas aayegi']) assert.equal(prep(ctx, t).ready, false, t);
  assert.equal(prep(ctx, 'Neha ka kal lunch band, monday se normal').ready, true);
});

test('relative ranges ("kal se parson tak") and a return said with the cancel ("aaj band, kal wapas aa jaungi")', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.end, c.dabbas?.op === 'default' ? 'resume' : c.dabbas?.value ?? null]);
  assert.deepEqual(rows('Neha kal se parson tak lunch band'), [['Neha', '2026-11-29', '2026-11-30', 0]]);
  assert.deepEqual(rows('Neha ka aaj se kal tak lunch band'), [['Neha', '2026-11-28', '2026-11-29', 0]]);
  assert.deepEqual(rows('Neha aaj lunch band kal wapas aa jaungi'), [['Neha', '2026-11-28', '2026-11-28', 0]]);
  assert.deepEqual(rows('आंटी देव बोल रहा हूं कल लंच कैंसल कर दो और परसों से फिर चालू कर देना'), [['Dev', '2026-11-29', '2026-11-29', 0], ['Dev', '2026-11-30', '2026-11-30', 'resume']]);
  for (const t of ['Neha ka parson se kal tak lunch band', 'Neha aaj dinner nahi kal bhi nahi', 'Neha lunch off kal wapas aayegi']) assert.equal(prep(ctx, t).ready, false, t);
});

test('review 26: a negated return is not a return; a note around a return asks; "note:" that saves nothing asks', () => {
  const ctx = setup();
  for (const t of ['Neha aaj lunch band kal wapas nahi aaungi', 'Neha kal wapas nahi aaungi aaj band', 'Neha aaj lunch band kal chalu nahi', 'Neha aaj lunch band kal normal nahi hoga',
    'Neha aaj lunch band kal chalu bina pyaaz', 'Neha aaj dinner band kal wapas aaungi kam teekha', 'Neha ka kal lunch nahi, note: guests']) assert.equal(prep(ctx, t).ready, false, t);
  assert.equal(prep(ctx, 'Neha aaj lunch band kal wapas aa jaungi').ready, true);
});

test('round 8 (unseen everyday): health reasons, "dinner aayega", D/L shorthand, unreadable day tokens, "us din"', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.meals.join('+'), c.dabbas?.value ?? null, c.note?.value ?? null]);
  assert.deepEqual(rows('good morning aunty priya bol rahi hu aaj dinner mein kam teekha banana tabiyat theek nahi'), [['Priya', '2026-11-28', 'dinner', null, 'kam teekha']]);
  assert.deepEqual(rows('priya here aunty aaj lunch nahi lungi meeting hai dinner aayega'), [['Priya', '2026-11-28', 'lunch', 0, null]]);
  assert.deepEqual(rows('Sana ko aaj D mein extra dahi'), [['Sana', '2026-11-28', 'dinner', null, 'extra dahi']]);
  assert.deepEqual(rows('aunty Priya bol rahi hoon kal ke liye do lunch bhej dena'), [['Priya', '2026-11-29', 'lunch', 2, null]]);
  for (const t of ['Sana ka D3 lunch off', 'aunty priya bol rahi hu us din ka khana mat bhejna']) assert.equal(prep(ctx, t).ready, false, t);
});

test('review 27: D/L shorthand only before "mein"; a lone l/d asks; "dabba 2" is never dropped', () => {
  const ctx = setup();
  for (const t of ['Neha D ke liye kal lunch cancel', 'Aman D ko kal lunch cancel', 'Priya D ki taraf se kal lunch cancel', 'Neha ko l nahi d chahiye kal', 'Neha kal lunch cancel dinner chahiye dabba 2'])
    assert.equal(prep(ctx, t).ready, false, t);
  for (const t of ['Sana ko aaj D mein extra dahi', 'Neha L off kal', 'Aman D x2 parso']) assert.equal(prep(ctx, t).ready, true, t);
});

test('"ek dabba extra" / "ek extra dabba" / "एक एक्स्ट्रा डब्बा" add one dabba to what she gets that day; the ledger charges it', () => {
  const ctx = setup();
  const p = prep(ctx, 'hello aunty meera bol rahi hu kal dinner mein ek extra dabba chahiye dost aayegi');
  assert.equal(p.ready, true);
  assert.deepEqual(p.changes[0].rows.map(r => [r.meal, r.before.dabbas, r.after.dabbas]), [['dinner', 1, 2]]);
  assert.deepEqual(prep(ctx, 'Dev ko kal lunch mein ek dabba extra').changes[0].rows.map(r => [r.after.dabbas, r.after.roti]), [[2, 10]]);
  assert.equal(prep(ctx, 'मीरा बोल रही हूं कल डिनर में एक एक्स्ट्रा डब्बा चाहिए दोस्त आ रही है').ready, true);
  assert.deepEqual(prep(ctx, 'आंटी सना बोल रही हूं कल डिनर में एक डब्बा ज्यादा भेजना मेहमान आ रहे हैं').changes[0].rows.map(r => r.after.dabbas), [2]);
  assert.deepEqual(prep(ctx, 'आंटी अमन बोल रहा हूं आज डिनर में एक डब्बा एक्स्ट्रा भेज देना दोस्त आया है').changes[0].rows.map(r => r.after.dabbas), [2]);
  for (const t of ['Neha ko kal extra dabba', 'Neha ka kal lunch ek dabba extra cancel']) assert.equal(prep(ctx, t).ready, false, t);
  applyProposal(ctx.db, ctx.kitchen, parse('Neha ko kal lunch mein ek dabba extra', ctx.customers), { today: TODAY });
  const row = ledger(ctx.db, ctx.kitchen, '2026-11').rows.find(r => r.name === 'Neha');
  assert.equal(row.adjustment, 90);
});

test('review 28: dabba add needs a number >= 1, a meal, one meal per breath, and a meal in the plan; "ek dabba kam" asks', () => {
  const ctx = setup();
  for (const t of ['Neha kal 0 extra dabba lunch', 'Neha kal lunch ek dabba extra dinner ki chhutti', 'Neha kal 1 extra dabba lunch 1 less dinner', 'Neha kal ek tiffin kam',
    'Neha kal 1 extra tiffin', 'Neha kal ek tiffin aur', 'Meera kal ek extra tiffin', 'Meera kal lunch ek dabba extra', 'Rohit Verma kal dinner ek dabba extra']) assert.equal(prep(ctx, t).ready, false, t);
  for (const t of ['Neha kal 1 extra tiffin lunch', 'Neha kal lunch ek dabba extra, dinner off', 'Meera kal dinner ek dabba extra']) assert.equal(prep(ctx, t).ready, true, t);
});

test('round 10 (unseen everyday): "kal raat ka dinner chalega" keeps dinner; "kuch din" asks', () => {
  const ctx = setup();
  assert.deepEqual(parse('विवेक आंटी कल लंच कैंसल कल रात का डिनर चलेगा', ctx.customers).changes.map(c => [c.who, c.meals.join('+'), c.dabbas?.value]), [['Vivek', 'lunch', 0]]);
  assert.equal(prep(ctx, 'neha here aunty kuch din nahi chahiye').ready, false);
});

test('review 29/31: a keep statement about one person never makes them a target; with someone else named, it asks', () => {
  const ctx = setup();
  const rows = (t) => parse(t, ctx.customers).changes.map(c => [c.who, c.meals.join('+'), c.dabbas?.op === 'default' ? 'reset' : c.dabbas?.value ?? null, c.note?.value ?? null]);
  for (const t of ['kal Neha ka lunch rakhna, Aman ka dinner cancel', 'kal Neha ka subah ka lunch chahiye, Aman ka raat ka dinner cancel', 'kal Neha ka dinner chahiye, Aman ka lunch cancel',
    'kal Neha ka lunch chalu rakhna, Aman ka dinner cancel', 'kal Neha ka lunch band, Aman ka dinner chalu rakhna', 'main Neha hoon, kal lunch theek hai, Aman ka dinner cancel',
    'Neha ka kal lunch theek hai cancel', 'Neha ka lunch kal ki tarah, Aman ka cancel']) {
    const p = prep(ctx, t); assert.ok(!p.ready || !p.changes.some(c => c.customer?.name === 'Neha' && c.rows.some(r => r.after.dabbas === 0 && r.meal === 'lunch')), t);
  }
  assert.deepEqual(rows('kal Neha ka raat ka khana theek hai lunch cancel'), [['Neha', 'lunch', 0, null]]);
  assert.deepEqual(rows('Aman ko kal lunch chahiye, chawal nahi bas'), [['Aman', 'lunch', null, 'chawal nahi']]);
  assert.deepEqual(rows('Neha ka lunch aur Aman ka dinner kal cancel'), [['Neha', 'lunch', 0, null], ['Aman', 'dinner', 0, null]]);
  assert.deepEqual(rows('Neha ka kal dinner cancel kar do lunch theek hai'), [['Neha', 'dinner', 0, null]]);
});


test('review 30: a statement about one person ("usual hi", "ठीक है", "lenge") never queues them; a keep-clause meal does not carry to someone else', () => {
  const ctx = setup();
  for (const t of ['Neha ka lunch usual hi, Aman ka cancel kal', 'नेहा का लंच ठीक है, अमन का कल कैंसल', 'Neha aur Aman ka kal lunch rakhna, Priya ka cancel',
    'Neha ka dinner chahiye tha, ab nahi chahiye kal', 'Neha ka kal lunch chahiye, Aman ka cancel']) {
    const p = prep(ctx, t); assert.ok(!p.ready || p.changes.every(c => !['Neha'].includes(c.customer?.name)), t);
  }
  assert.deepEqual(parse('Neha ka lunch aur Aman ka dinner kal cancel', ctx.customers).changes.map(c => c.who), ['Neha', 'Aman']);
});

test('review 32: per-meal counts in one breath, unlisted items with no meal, "ghar pe nahi hu", a listed name dropped, "एक डब्बा और"', () => {
  const ctx = setup();
  for (const t of ['Sana ko kal 3 dabba lunch 2 dabba dinner', 'Neha ko kal lauki mat dena', 'कुणाल को कल भिंडी मत देना', 'Isha ka kal dinner ghar pe nahi hu gate pe rakhna',
    'रोहित शर्मा और वर्मा का परसों लंच बंद']) assert.equal(prep(ctx, t).ready, false, t);
  assert.deepEqual(prep(ctx, 'विवेक का आज डिनर एक डब्बा और').changes[0].rows.map(r => [r.before.dabbas, r.after.dabbas]), [[1, 2]]);
  assert.equal(prep(ctx, 'meera bol rahi hu parson dinner mein paneer mat dena').ready, true);
  assert.equal(prep(ctx, 'Neha Bol rahi hoon aunty kal Priya ki birthday party hai to mera dinner nahi chahiye').ready, true);
});

test('review 33: a bare count that belongs to someone, and several people with both meals in one breath, ask', () => {
  const ctx = setup();
  for (const t of ['Neha ko 2 aur Priya ko 1 dabba kal lunch', 'Neha ka kal lunch cancel Priya ka dinner cancel Aman ka dono cancel']) assert.equal(prep(ctx, t).ready, false, t);
  assert.equal(prep(ctx, 'kal lunch mein Neha ko double aur Aman ko cancel').ready, true);
});

test('review 34: "naya customer" mixed with other instructions, actions we can\'t do, and an unsaved "jain" ask; the demo lines still save', () => {
  const ctx = setup();
  for (const t of ['Naya customer Amit lunch aur Neha ka kal lunch cancel', 'Naya customer Amit aur Sumit, lunch', 'Neha naya customer hai lunch', 'Naya customer Amit, lunch, do dabba, assi rupaye',
    'Rohit Sharma ka kal lunch cancel, aur Neha ko kal lunch mein do roti extra, aur Amit ko hata do', 'Neha ka rate 90 kar do, aur kal lunch cancel',
    'Rohit Sharma ka kal lunch cancel, aur Neha ko kal lunch mein do roti extra, jain', 'Rohit Sharma ka kal lunch cancel aur Neha ko kal do aur Aman ko ek roti extra'])
    assert.notEqual(parse(t, ctx.customers).intent === 'add_customer' || prep(ctx, t).ready, true, t);
  assert.equal(parse('Naya customer Amit, lunch aur dinner, ek roti extra, assi rupaye', ctx.customers).intent, 'add_customer');
  assert.equal(prep(ctx, 'Rohit Sharma ka kal lunch cancel, aur Neha ko kal lunch mein do roti extra').ready, true);
  assert.equal(parse('Neha ka kal lunch ka note hata do', ctx.customers).changes[0].note.op, 'clear');
});

test('review 35: new-customer note/two names, a count with two words before "aur", a cancel next to a note-clear', () => {
  const ctx = setup();
  for (const t of ['naya customer Mohit note: no onion lunch 80', 'naya customer Seema, Geeta lunch 80']) assert.notEqual(parse(t, ctx.customers).intent, 'add_customer', t);
  for (const t of ['Neha ko kal lunch 2 aur Aman cancel', 'Neha ke note hata do kal lunch band']) assert.equal(prep(ctx, t).ready, false, t);
  assert.equal(parse('naya customer Amit, sirf lunch, 80 rupaye', ctx.customers).intent, 'add_customer');
});

test('a new customer\'s plain figure is the price; two figures leave it for her to fill', () => {
  const nc = (t) => parseRules(t, [{ name: 'Neha' }], { today: TODAY }).new_customer;
  assert.equal(nc('naya customer Ravi lunch aur dinner 100').price, 100);
  assert.equal(nc('new customer Pooja dinner only 90').price, 90);
  assert.equal(nc('naya customer Tara lunch 80 dinner 90').price, null);
  assert.equal(nc('Naya customer Amit, lunch aur dinner, ek roti extra, assi rupaye').price, 80);
});

test('two instructions for different days in one breath (no commas in voice notes) are two clauses', () => {
  const ctx = setup();
  const rows = (t) => { const p = prep(ctx, t); return p.ready ? parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.end, c.meals.join('+'), c.dabbas?.value ?? null]) : 'ASK'; };
  assert.deepEqual(rows('main rohit sharma kal dinner cancel kar do parson lunch bhi'), [['Rohit Sharma', '2026-11-29', '2026-11-29', 'dinner', 0], ['Rohit Sharma', '2026-11-30', '2026-11-30', 'lunch', 0]]);
  assert.deepEqual(rows('Kunal ka kal ka lunch cancel kal ka dinner double'), [['Kunal', '2026-11-29', '2026-11-29', 'lunch', 0], ['Kunal', '2026-11-29', '2026-11-29', 'dinner', 2]]);
  assert.deepEqual(rows('Neha kal lunch cancel monday tuesday bhi'), [['Neha', '2026-11-29', '2026-11-29', 'lunch', 0], ['Neha', '2026-11-30', '2026-12-01', 'lunch', 0]]);
  // a send-as-usual day said beside the change is context, not a dropped day
  assert.deepEqual(rows('rohit verma bol raha hu aaj lunch cancel kal lunch dena'), [['Rohit Verma', '2026-11-28', '2026-11-28', 'lunch', 0]]);
  // still asks: a range end, a resume with a gap, a bare "nahi", the Friday decision, "bhi hai"
  for (const t of ['Neha ka kal lunch cancel monday ko bhi hai', 'kal dinner band friday ko normal aa jaungi neha', 'Neha kal lunch nahi parson lunch cancel karna',
    'Neha kal lunch cancel parson tak', 'Neha aaj lunch cancel tuesday se phir chalu']) assert.equal(rows(t), 'ASK', t);
});

test('day split reviews 1-2: a split happens only between two clean stretches; everything else asks', () => {
  const ctx = setup();
  const ready = (t) => prep(ctx, t).ready;
  for (const t of [
    // a "don't" or a bare negation before or after the new day
    'Neha ka kal dinner double parson mat karna', 'Neha ka aaj lunch cancel kal mat karna', 'Neha ka kal mat karo parson cancel karo', 'Neha ka kal lunch cancel nhi karna parson dinner cancel', 'Neha ka kal lunch cancel nhi karna',
    // corrections
    'Neha ka kal lunch cancel ki jagah parson lunch cancel', 'नेहा का कल लंच कैंसल सॉरी परसों लंच कैंसल', 'Neha ka kal lunch cancel oops parson lunch cancel', 'Neha ka kal lunch cancel balki parson lunch cancel',
    // a kept day inside a range; keeps that imply more ("hi", "same", "dono", a time); a meal not in the plan
    'Neha ka monday se friday tak lunch cancel wednesday ko dena', 'Neha ka aaj dinner cancel kal lunch hi dena', 'Neha ka aaj dinner cancel kal same', 'Neha ka aaj lunch cancel kal dono dena',
    'Neha ka aaj dinner cancel kal subah dena', 'Rohit Verma ka kal lunch cancel parson dinner dena', 'Neha ka aaj lunch cancel kal lunch dena parson bhi', 'Neha ka kal lunch dena kal cancel',
    // "bhi" with something else in it; past events and questions
    'Neha ka aaj dinner cancel kal bhi batati hu', 'Neha ka aaj lunch cancel kal bhi bola tha', 'Neha ka kal lunch cancel parson bhi bahar hai', 'Neha ka aaj lunch cancel kal bhi kya',
    'Neha ka aaj dinner cancel kal double bhej diya', 'Neha ka aaj lunch cancel kal double kar sakte ho', 'Neha ka aaj lunch double bhej diya kal lunch cancel',
    // words between the instruction and the new day: every / last / two / mine / a meal / a number
    'Neha ka kal lunch cancel har monday bhi', 'Neha ka kal lunch cancel pichle monday bhi', 'Neha ka kal lunch cancel do monday cancel', 'Neha ka kal lunch cancel mera parson dinner bhi',
    'Neha ka kal lunch cancel dinner monday cancel', 'Neha ka kal lunch cancel 2 parson dinner bhi',
    // several people; a split-off instruction with no meal of its own
    'Neha aur Aman dono ka kal lunch cancel parson bhi', 'Neha ka kal lunch cancel parson cancel', 'Neha ka kal dinner cancel parson 1 roti kam', 'meera bol rahi hu aaj dinner dena kal nahi chahiye',
  ]) assert.equal(ready(t), false, t);
  for (const t of ['Neha ka kal lunch cancel parson dinner bhi', 'Neha ka kal lunch cancel kar do parson dinner double', 'नेहा का कल लंच कैंसल परसों डिनर भी', 'Neha ka aaj lunch cancel kal lunch mat dena'])
    assert.equal(ready(t), true, t);
});

test('round 11 (unseen): "wed-fri" is a range; a slash or three joined weekdays ask (never fall back to tomorrow)', () => {
  const ctx = setup();
  assert.deepEqual(parse('Kunal wed-fri lunch off', ctx.customers).changes.map(c => [c.who, c.start, c.end]), [['Kunal', '2026-12-02', '2026-12-04']]);
  for (const t of ['Kunal mon/tue dinner cancel', 'Neha wed-thu-fri lunch off', 'Neha tue/fri lunch off']) assert.equal(prep(ctx, t).ready, false, t);
});

test('round 11 shorthand: L/D next to a day or count, "name:" sender, "kal off", initials; "sat sun" asks', () => {
  const ctx = setup();
  const rows = (t) => { const p = prep(ctx, t); return p.ready ? parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.meals.join('+'), c.dabbas?.value ?? null, c.extra?.value ?? null]) : 'ASK'; };
  assert.deepEqual(rows('Aman L 2 dabba kal'), [['Aman', '2026-11-29', 'lunch', 2, null]]);
  assert.deepEqual(rows('Neha kal D 1 roti extra'), [['Neha', '2026-11-29', 'dinner', null, 1]]);
  assert.deepEqual(rows('Rohit V parson L cancel'), [['Rohit Verma', '2026-11-30', 'lunch', 0, null]]);
  assert.deepEqual(rows('R Sharma kal off'), [['Rohit Sharma', '2026-11-29', 'lunch+dinner', 0, null]]);
  assert.deepEqual(rows('kunal: friday ko dono time off'), [['Kunal', '2026-12-04', 'lunch+dinner', 0, null]]);
  assert.deepEqual(rows('aman: kal lunch cancel, parso dinner mein 2 dabba'), [['Aman', '2026-11-29', 'lunch', 0, null], ['Aman', '2026-11-30', 'dinner', 2, null]]);
  for (const t of ['meera: sat sun dinner band', 'Neha D ke liye kal lunch cancel', 'kal mera off hai neha lunch bhejna', 'Neha sun ko lunch cancel', 'Rohit kal off']) assert.equal(rows(t), 'ASK', t);
});

test('review 4: "name:" with someone else named, L/D count + cancel in one breath, "kal off" with a hedge, a lone initial in a list ask', () => {
  const ctx = setup();
  for (const t of ['Neha: kal Aman ka lunch cancel mera nahi', 'Aman: meri behen Neha kal lunch cancel', 'Neha parson L 2 D nahi', 'Neha kal L nahi D 2', 'Neha L band D do', 'Neha L kam D band',
    'Neha kal off pakka nahi', 'Neha kal off lagta hai', 'Neha mon off ke baad', 'Rohit S aur V kal lunch cancel']) assert.equal(prep(ctx, t).ready, false, t);
  for (const t of ['Neha kal off kar do', 'Neha ka kal dinner cancel kar do lunch theek hai', 'aman bol raha hu 9 december ko lunch dinner dono band']) assert.equal(prep(ctx, t).ready, true, t);
});

test('review 5: an amount word between two items asks (never pairs it with the wrong one); "dahi extra daal dena" is a put verb', () => {
  const ctx = setup();
  for (const t of ['Neha kal dal thoda zyada chawal kam', 'Neha kal chawal kam dal zyada', 'Neha kal lunch dal extra chawal kam']) assert.equal(prep(ctx, t).ready, false, t);
  assert.deepEqual(parse('kunal here, kal lunch mein dahi extra daal dena', ctx.customers).changes.map(c => c.note?.value), ['extra dahi']);
  assert.deepEqual(parse('प्रिया बोल रही हूं एक से पांच दिसंबर तक खाना बंद', ctx.customers).changes.map(c => [c.start, c.end]), [['2026-12-01', '2026-12-05']]);
  assert.equal(prep(ctx, 'priya parso lunch mein 2 roti zyada aur dinner mein 1 roti kam').ready, true);
});

test('round 12 (unseen): a cancel with no meal never borrows the meal of a note or roti change (two-meal customers ask)', () => {
  const ctx = setup();
  assert.equal(prep(ctx, 'Aman. kal lunch mein bina pyaaz aur parson cancel. thx').ready, false);
  assert.equal(prep(ctx, 'rohit verma bol raha hu kal lunch mein ek extra roti dena aur parson cancel').ready, true);
});

test('round 12 (working set): Hindi number-word dates, डिब्बे, +N roti, LD, a name signed after a full stop', () => {
  const ctx = setup();
  const rows = (t) => { const p = prep(ctx, t); return p.ready ? parse(t, ctx.customers).changes.map(c => [c.who, c.start, c.end, c.meals.join('+'), c.dabbas?.value ?? null, c.extra?.value ?? null]) : 'ASK'; };
  assert.deepEqual(rows('देव दो दिसंबर को डिनर बंद'), [['Dev', '2026-12-02', '2026-12-02', 'dinner', 0, null]]);
  assert.deepEqual(rows('प्रिया दिसंबर एक को लंच कैंसल'), [['Priya', '2026-12-01', '2026-12-01', 'lunch', 0, null]]);
  assert.deepEqual(rows('ईशा कल लंच में दो डिब्बे भेज देना मेहमान आ रहे हैं'), [['Isha', '2026-11-29', '2026-11-29', 'lunch', 2, null]]);
  assert.deepEqual(rows('dev parson D +1 roti'), [['Dev', '2026-11-30', '2026-11-30', 'dinner', null, 1]]);
  assert.deepEqual(rows('rohit sharma kal LD 2 dabba'), [['Rohit Sharma', '2026-11-29', '2026-11-29', 'lunch+dinner', 2, null]]);
  assert.deepEqual(rows('Aunty pls aaj dinner mat bhejna. Isha'), [['Isha', '2026-11-28', '2026-11-28', 'dinner', 0, null]]);
  assert.deepEqual(rows('Neha ka kal lunch cancel aur paanch december bhi'), [['Neha', '2026-11-29', '2026-11-29', 'lunch', 0, null], ['Neha', '2026-12-05', '2026-12-05', 'lunch', 0, null]]);
});

test('review 6: "dal zyada dena" keeps extra dal; two items before an amount ask; "abhi" is never read as tomorrow', () => {
  const ctx = setup();
  assert.deepEqual(parse('Neha kal dal zyada dena chawal kam', ctx.customers).changes.map(c => c.note?.value), ['extra dal · kam chawal']);
  for (const t of ['Neha kal dal chawal extra daal dena', 'Priya abhi lunch cancel']) assert.equal(prep(ctx, t).ready, false, t);
});

test('review 7: a roti change beside a negation asks; ". Priya double" is not a sign-off', () => {
  const ctx = setup();
  for (const t of ['Vivek lunch +1 roti nahi chahiye kal', 'Vivek lunch me 1 roti extra nahi chahiye kal', 'Neha +1 roti kal dinner mat', 'Vivek lunch +1 roti kam kal']) assert.equal(prep(ctx, t).ready, false, t);
  assert.ok(!parse('Neha ka lunch kal band. Priya double', ctx.customers).changes.some(c => c.who === 'Neha' && c.dabbas?.value === 2));
});

test('timing: only "meal + time + send verb" with no negation or question becomes a note; everything else asks', () => {
  const ctx = setup();
  const note = (t) => { const p = prep(ctx, t); return p.ready ? parse(t, ctx.customers).changes.map(c => [c.who, c.meals.join('+'), c.note?.value]) : 'ASK'; };
  assert.deepEqual(note('कुणाल कल लंच एक बजे तक भेज देना'), [['Kunal', 'lunch', '1 baje tak']]);
  assert.deepEqual(note('Aunty hi, Meera. Aaj dinner thoda jaldi 7 baje tak bhejna'), [['Meera', 'dinner', 'jaldi · 7 baje tak']]);
  for (const t of ['Aunty Aman, kal lunch 1 baje tak bhej sakti ho? meeting hai', 'Neha kal lunch 1 baje tak na bhejna', 'Neha kal 9 baje tak bata dungi', 'Neha kal lunch 2 baje tak rukna',
    'Neha kal lunch jaldi bhejna aur dinner cancel', 'Neha kal lunch late dinner na bhejna', 'time pe mat bhejna 2 baje bhejna neha kal lunch']) assert.equal(note(t), 'ASK', t);
});

test('review 8: a timing note only for the last request, one meal, hours 1-12, never "jaldi" with "late"', () => {
  const ctx = setup();
  for (const t of ['Neha kal lunch 1 baje tak bhejna aur dinner bhi', 'Neha lunch aur dinner 8 baje bhejna', 'Neha lunch / dinner 8 baje bhejna', 'Neha lunch 15 baje bhejna', 'Neha dinner jaldi late bhejna']) assert.equal(prep(ctx, t).ready, false, t);
});

test('round 13 (unseen): resuming never adds a meal outside the plan; a Hindi name before दोनों is a name; an unknown name in a list asks', () => {
  const ctx = setup();
  const p = prep(ctx, 'रोहित वर्मा कल से टिफिन फिर शुरू कर दो');
  assert.ok(!p.changes.some(c => c.rows.some(r => r.meal === 'dinner' && r.after.dabbas > 0)));
  assert.deepEqual(parse('नेहा और आमन दोनों कल लंच नहीं लेंगे', ctx.customers).changes.map(c => c.who), ['Neha', 'Aman']);
  assert.equal(prep(ctx, 'Neha aur Amann dono kal lunch cancel').ready, false);
});

test('judge simulation: "ek dabba aur bhej dena" adds one dabba; "lunch nahi lega, dinner de dena" keeps dinner', () => {
  const ctx = setup();
  assert.deepEqual(parse('Neha ko ek dabba aur bhej dena kal dinner', ctx.customers).changes.map(c => [c.who, c.meals.join('+'), c.dabbas]), [['Neha', 'dinner', { op: 'add', value: 1 }]]);
  assert.deepEqual(parse('Aman kal lunch nahi lega, dinner de dena', ctx.customers).changes.map(c => [c.who, c.meals.join('+'), c.dabbas?.value]), [['Aman', 'lunch', 0]]);
  for (const t of ['Neha ko ek dabba aur 2 roti kal lunch', 'Rohit Verma kal lunch nahi, dinner de dena', 'Aman kal lunch nahi chahiye, lunch bhejna']) assert.equal(prep(ctx, t).ready, false, t);
});

test('review 10: "ek dabba aur dena," before a comma adds one; a cancel plus a keep of the same meal asks however many keeps follow', () => {
  const ctx = setup();
  assert.deepEqual(parse('Neha kal lunch ek dabba aur dena, dinner de dena', ctx.customers).changes.map(c => c.dabbas), [{ op: 'add', value: 1 }]);
  for (const t of ['Neha kal lunch cancel, lunch de dena, dinner de dena', 'Neha kal dinner cancel, dinner de dena, lunch de dena']) assert.equal(prep(ctx, t).ready, false, t);
});
