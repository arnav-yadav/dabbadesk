// Random messages built from the parser's own vocabulary: it must never crash and never be slow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRules } from '../server/parser-rules.js';
import { openDb } from '../server/db.js';
import * as D from '../server/domain.js';

test('fuzz: 1,500 random messages never crash the parser or the checks, 99% under 100 ms, none over 500 ms', () => {
  const db = openDb(':memory:'); const id = D.createKitchen(db, { name: 'F', isDemo: true }); D.seedDemoRoster(db, id);
  const k = db.prepare('SELECT * FROM kitchens WHERE id = ?').get(id); const cs = D.listCustomers(db, id);
  const V = ('neha aman rohit sharma verma priya kunal meera dev isha sana vivek kal aaj parson monday friday se tak lunch dinner khana tiffin dabba roti chawal dal ' +
    'cancel band mat nahi na do teen ek double extra kam sirf total aur , . ? bhej dena chahiye bol rahi hoon here ji aunty sorry actually shayad agar tha kya note hata ' +
    'wapas normal theek hai dono bhi mera main hum ke saath 2 30 ko december नेहा कल लंच नहीं रोटी क्या jain kam teekha from tomorrow \' " ( ) / *').split(' ');
  parseRules('Neha ka kal lunch cancel, नेहा को दो रोटी extra', cs, { today: '2026-11-28' }); // warm-up: the first call compiles the patterns (~150 ms), not what we time
  const times = [];
  let seed = 5; const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  for (let i = 0; i < 1500; i++) {
    const text = Array.from({ length: 1 + rnd(i % 10 === 0 ? 250 : 20) }, () => V[rnd(V.length)]).join(rnd(5) ? ' ' : '').slice(0, 1500);
    const t0 = performance.now();
    const raw = parseRules(text, cs, { today: '2026-11-28', contextDate: '2026-11-29' });
    D.prepareProposal(db, k, raw, '2026-11-28');
    const ms = performance.now() - t0; times.push(ms);
    assert.ok(ms < 500, `runaway: ${text.slice(0, 80)} took ${ms.toFixed(0)} ms`); // a runaway pattern takes seconds
  }
  // shortcut: p99 not max, so a busy machine's scheduling blip doesn't fail the build
  times.sort((a, b) => a - b);
  assert.ok(times[Math.floor(times.length * 0.99)] < 100, `p99 ${times[Math.floor(times.length * 0.99)].toFixed(0)} ms`);
});
