// Regression tests for the backend audit (28 Nov, afternoon).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createKitchen, seedDemoRoster, listCustomers, applyProposal, prepareProposal, updateCustomer, markPacked, confirmCheck, getOrder, ledger } from '../server/domain.js';
import { todayIST, addDays } from '../server/dates.js';

function setup() {
  const db = openDb(':memory:');
  const id = createKitchen(db, { name: 'T', isDemo: true });
  seedDemoRoster(db, id);
  const k = db.prepare('SELECT * FROM kitchens WHERE id = ?').get(id);
  return { db, k, by: n => listCustomers(db, k.id).find(c => c.name === n), today: todayIST(), day: addDays(todayIST(), 1) };
}

test('packing early does not freeze the plan: a plan edit reaches the packed dabba, flags it, and bills right', () => {
  const { db, k, by, day } = setup();
  const aman = by('Aman');
  markPacked(db, k, aman.id, day, 'lunch', 'packer', getOrder(db, k.id, aman, day, 'lunch').revision);
  updateCustomer(db, k.id, aman.id, { lunch: 0 });
  const o = getOrder(db, k.id, by('Aman'), day, 'lunch');
  assert.equal(o.dabbas, 0, 'follows the new plan');
  assert.equal(o.needs_check, 1, 'packer told to take it out');
  const row = ledger(db, k, day.slice(0, 7)).rows.find(r => r.name === 'Aman');
  assert.ok(row, 'still in the ledger');
});

test('plan edit that matches what was packed does not flag', () => {
  const { db, k, by, day } = setup();
  const aman = by('Aman');
  markPacked(db, k, aman.id, day, 'lunch', 'packer', getOrder(db, k.id, aman, day, 'lunch').revision);
  updateCustomer(db, k.id, aman.id, { price: 999 });
  assert.equal(getOrder(db, k.id, by('Aman'), day, 'lunch').needs_check, 0);
});

test('check tap needs the revision the packer saw', () => {
  const { db, k, by, day } = setup();
  const aman = by('Aman');
  markPacked(db, k, aman.id, day, 'lunch', 'packer', getOrder(db, k.id, aman, day, 'lunch').revision);
  applyProposal(db, k, { intent: 'changes', changes: [{ customer_id: aman.id, start: day, end: day, meals: ['lunch'], extra: { op: 'add', value: 2 } }] });
  const seen = getOrder(db, k.id, aman, day, 'lunch').revision;
  applyProposal(db, k, { intent: 'changes', changes: [{ customer_id: aman.id, start: day, end: day, meals: ['lunch'], extra: { op: 'add', value: 1 } }] });
  assert.throws(() => confirmCheck(db, k, aman.id, day, 'lunch', 'packer', seen), e => e.status === 409);
  assert.throws(() => confirmCheck(db, k, aman.id, day, 'lunch', 'packer'), e => e.status === 409);
  confirmCheck(db, k, aman.id, day, 'lunch', 'packer', getOrder(db, k.id, aman, day, 'lunch').revision);
  assert.equal(getOrder(db, k.id, aman, day, 'lunch').packed_extra, 3);
});

test('pack refuses far dates, empty dabbas and a missing revision', () => {
  const { db, k, by, day, today } = setup();
  const aman = by('Aman');
  assert.throws(() => markPacked(db, k, aman.id, '2099-01-01', 'lunch', 'packer', 0), e => e.code === 'invalid');
  assert.throws(() => markPacked(db, k, aman.id, day, 'lunch', 'packer'), e => e.status === 409);
  applyProposal(db, k, { intent: 'changes', changes: [{ customer_id: aman.id, start: day, end: day, meals: ['lunch'], dabbas: { op: 'set', value: 0 } }] });
  assert.throws(() => markPacked(db, k, aman.id, day, 'lunch', 'packer', getOrder(db, k.id, aman, day, 'lunch').revision), e => e.code === 'nothing_to_pack');
  markPacked(db, k, aman.id, today, 'lunch', 'packer', getOrder(db, k.id, aman, today, 'lunch').revision); // today is fine
});

test('an identical change listed twice is one change (Sarvam AI output on real voice note C14)', () => {
  const { db, k, by, day } = setup();
  const ch = { who: 'Neha', start: day, end: addDays(day, 1), meals: ['dinner'], dabbas: { op: 'set', value: 0 }, extra: null, note: '' };
  const p = prepareProposal(db, k, { intent: 'changes', changes: [ch, { ...ch }] });
  assert.equal(p.changes.length, 1);
  const other = prepareProposal(db, k, { intent: 'changes', changes: [ch, { ...ch, meals: ['lunch'] }] });
  assert.equal(other.changes.length, 2, 'different changes stay');
});

test('browser edge cases: rename to an existing name is refused; a past-day change says the day has passed', () => {
  const { db, k, by, today } = setup();
  assert.throws(() => updateCustomer(db, k.id, by('Sana').id, { name: 'neha' }), e => e.code === 'duplicate');
  updateCustomer(db, k.id, by('Sana').id, { name: 'Sana Khan' });   // a new name is fine
  const past = addDays(today, -3);
  assert.throws(() => applyProposal(db, k, { intent: 'changes', changes: [{ customer_id: by('Aman').id, start: past, end: past, meals: ['lunch'], dabbas: { op: 'set', value: 0 } }] }), e => e.code === 'date_past');
});
