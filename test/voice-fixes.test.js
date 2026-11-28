// Fixes from the 24 real recordings (29 Nov): the exact Sarvam transcripts, plus the cases that must still ask.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import * as D from '../server/domain.js';
import { parseRules, latinName } from '../server/parser-rules.js';

const TODAY = '2026-11-28', KAL = '2026-11-29';   // a Saturday, so "Sunday" is unambiguous
const db = openDb(':memory:'); const id = D.createKitchen(db, { name: 'T', isDemo: true }); D.seedDemoRoster(db, id);
const k = db.prepare('SELECT * FROM kitchens WHERE id = ?').get(id); const cs = D.listCustomers(db, id);
const prep = (text) => D.prepareProposal(db, k, parseRules(text, cs, { today: TODAY, contextDate: KAL }), TODAY);
const one = (text) => { const p = prep(text); assert.equal(p.ready, true, `${text} → should be ready`); assert.equal(p.changes.length, 1); return p.changes[0]; };

test('C23: a Hindi-script sender plus "no change" is no change', () => {
  assert.equal(prep('Aunty, the पनीर yesterday was amazing. Priya बोल रही हूँ. No change for tomorrow.').intent, 'no_change');
});
test('C16: a lone "ठीक?" after the request is a tag, not a question; a real question still asks', () => {
  const c = one('नमस्ते जी, मैं प्रिया की मम्मी बोल रही हूँ। प्रिया कल से 3 दिन के लिए घर आ रही है। तो उसके लिए खाना मत भेजिएगा। ठीक?');
  assert.equal(c.customer.name, 'Priya'); assert.equal(c.start, KAL); assert.equal(c.end, '2026-12-01'); assert.deepEqual(c.meals, ['lunch', 'dinner']);
  assert.equal(prep('kal lunch cancel ho gaya theek?').ready, false);
  assert.equal(prep('Neha ka kal lunch cancel kar du? ok?').ready, false);
});
test('A10: "Sana\'s afternoon lunch" is Sana\'s lunch', () => {
  const c = one("Cancel Sana's afternoon lunch for tomorrow.");
  assert.equal(c.customer.name, 'Sana'); assert.deepEqual(c.meals, ['lunch']); assert.equal(c.dabbas.value, 0);
});
test('A08: a new customer said in Hindi script, name written in Latin; anything else in the breath still asks', () => {
  const p = prep('नया customer add करो, अमित। lunch और dinner दोनों, 1 रोटी extra, ₹80 per meal।');
  assert.equal(p.intent, 'add_customer'); assert.equal(p.ready, true);
  assert.deepEqual({ ...p.new_customer, issues: undefined, price_missing: undefined }, { name: 'Amit', lunch: 1, dinner: 1, extra: 1, price: 80, issues: undefined, price_missing: undefined });
  assert.equal(prep('नया customer अमित, कल से lunch बंद').ready, false);
  assert.equal(prep('नया customer अमित और नेहा का dinner cancel').ready, false);
  assert.equal(latinName('राहुल'), 'Rahul'); assert.equal(latinName('संजय कुमार'), 'Sanjay Kumar');
});
test('A12: reported speech in Hindi script reads like Latin; past events still ask', () => {
  const c = one('हाँ तो सुनो वो नेहा का phone आया था बोल रही थी कल lunch नहीं चाहिए office में party है।');
  assert.equal(c.customer.name, 'Neha'); assert.equal(c.start, KAL); assert.deepEqual(c.meals, ['lunch']); assert.equal(c.dabbas.value, 0);
  assert.equal(prep('नेहा का कल lunch नहीं आया था').ready, false, 'a complaint about a past dabba');
  assert.equal(prep('कल नेहा का dinner cancel हुआ था').ready, false, 'a past event');
});
test('C22: "rehne dijiye" on a weekday is a cancel for the coming Sunday', () => {
  const c = one('हाँ जी, ईशा की मम्मी बोल रही हूँ। ईशा का Sunday का dinner रहने दीजिए।');
  assert.equal(c.customer.name, 'Isha'); assert.equal(c.start, KAL); assert.deepEqual(c.meals, ['dinner']); assert.equal(c.dabbas.value, 0);
});

test('held-out #53: "1 extra roti" in a new customer is 1 extra roti (was saved as 0)', () => {
  const p = prep('Add new customer Anita, only lunch, 1 extra roti, 85 rupees each.');
  assert.equal(p.intent, 'add_customer'); assert.equal(p.new_customer.extra, 1); assert.equal(p.new_customer.lunch, 1); assert.equal(p.new_customer.dinner, 0);
  assert.equal(prep('naya customer Ravi, lunch aur dinner, ek roti extra, 90 rupaye').new_customer.extra, 1);
});
