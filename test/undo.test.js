// Undo ("Wapas lo"): one tap puts back exactly what a saved change replaced, never over a later change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createKitchen, seedDemoRoster, listCustomers, applyProposal, undoChange, getOrder, markPacked, board, ledger } from '../server/domain.js';
import { todayIST, addDays } from '../server/dates.js';

function setup() {
  const db = openDb(':memory:');
  const id = createKitchen(db, { name: 'T', isDemo: true });
  seedDemoRoster(db, id);
  const k = db.prepare('SELECT * FROM kitchens WHERE id = ?').get(id);
  const by = n => listCustomers(db, k.id).find(c => c.name === n);
  return { db, k, by, day: addDays(todayIST(), 1) };
}
const change = (c, day, meal, dabbas, extra) => ({ intent: 'changes', changes: [{ customer_id: c.id, start: day, end: day, meals: [meal], ...(dabbas !== undefined ? { dabbas } : {}), ...(extra !== undefined ? { extra } : {}) }] });

test('undo puts back a cancel and the board, ledger and history agree', () => {
  const { db, k, by, day } = setup();
  const aman = by('Aman');
  const before = getOrder(db, k.id, aman, day, 'lunch');
  const ledgerBefore = ledger(db, k, day.slice(0, 7)).rows.find(r => r.name === 'Aman');
  const res = applyProposal(db, k, change(aman, day, 'lunch', { op: 'set', value: 0 }));
  assert.ok(res.event_id);
  assert.equal(getOrder(db, k.id, aman, day, 'lunch').dabbas, 0);
  const u = undoChange(db, k, res.event_id);
  assert.equal(u.undone.length, 1);
  const after = getOrder(db, k.id, aman, day, 'lunch');
  assert.equal(after.dabbas, before.dabbas);
  assert.equal(after.extra, before.extra);
  assert.deepEqual(ledger(db, k, day.slice(0, 7)).rows.find(r => r.name === 'Aman'), ledgerBefore);
  assert.equal(board(db, k, day).meals.lunch.rows.find(r => r.name === 'Aman').dabbas, before.dabbas);
});

test('undo twice is refused', () => {
  const { db, k, by, day } = setup();
  const res = applyProposal(db, k, change(by('Aman'), day, 'lunch', undefined, { op: 'add', value: 2 }));
  undoChange(db, k, res.event_id);
  assert.throws(() => undoChange(db, k, res.event_id), e => e.code === 'already_undone');
});

test('undo never overwrites a later change to the same dabba (all or nothing)', () => {
  const { db, k, by, day } = setup();
  const aman = by('Aman'), neha = by('Neha');
  const first = applyProposal(db, k, { intent: 'changes', changes: [
    { customer_id: aman.id, start: day, end: day, meals: ['lunch'], extra: { op: 'add', value: 1 } },
    { customer_id: neha.id, start: day, end: day, meals: ['lunch'], extra: { op: 'add', value: 1 } }] });
  applyProposal(db, k, change(aman, day, 'lunch', undefined, { op: 'add', value: 2 })); // Aman changed again
  const nehaNow = getOrder(db, k.id, neha, day, 'lunch').extra;
  assert.throws(() => undoChange(db, k, first.event_id), e => e.code === 'changed_since' && /Aman/.test(e.message));
  assert.equal(getOrder(db, k.id, neha, day, 'lunch').extra, nehaNow, 'Neha untouched');
});

test('undo after packing flags the packer to check', () => {
  const { db, k, by, day } = setup();
  const aman = by('Aman');
  const res = applyProposal(db, k, change(aman, day, 'lunch', undefined, { op: 'add', value: 2 }));
  const rev = getOrder(db, k.id, aman, day, 'lunch').revision;
  markPacked(db, k, aman.id, day, 'lunch', 'packer', rev);
  // packing does not bump the revision, so the undo is still allowed and the packer must re-check
  const u = undoChange(db, k, res.event_id);
  assert.equal(u.undone[0].needs_check, true);
  assert.equal(getOrder(db, k.id, aman, day, 'lunch').needs_check, 1);
});

test('undo is kitchen-scoped and only for saved changes', () => {
  const a = setup();
  const otherId = createKitchen(a.db, { name: 'Other' });
  const other = a.db.prepare('SELECT * FROM kitchens WHERE id = ?').get(otherId);
  const res = applyProposal(a.db, a.k, change(a.by('Aman'), a.day, 'lunch', { op: 'set', value: 0 }));
  assert.throws(() => undoChange(a.db, other, res.event_id), e => e.code === 'not_found');
  assert.equal(getOrder(a.db, a.k.id, a.by('Aman'), a.day, 'lunch').dabbas, 0, 'still cancelled');
  assert.throws(() => undoChange(a.db, a.k, 999999), e => e.code === 'not_found');
});
