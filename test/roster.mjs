// Stress check with a realistic 41-customer roster (long, Hindi and duplicate first names): matching, name search, no JS errors.
// Start a server, then: BASE=http://localhost:3077 node test/roster.mjs <outDir>
import { Chrome } from './chrome.mjs';
const OUT = process.argv[2] || 'test/screens';
import { mkdir } from 'node:fs/promises'; await mkdir(OUT, { recursive: true });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const names = ['Venkataramanan Subramaniam', 'श्रीमती कमला देवी', 'Mohammed Arif Qureshi', 'Gurpreet Kaur Sandhu', 'राजेश कुमार', 'Anjali (Hostel B, Room 214)', 'Dr. Sushmita Bhattacharya', 'Rahul', 'Rahul Jain', 'Rahul Mehta', 'Pooja', 'Fatima Sheikh', 'Siddharth Kulkarni', 'Lakshmi Narayanan', 'Arjun', 'Kavya', 'Harsh', 'Nidhi', 'Tanvi', 'Yash', 'Ritika', 'Om', 'Ira', 'Zoya', 'Kabir', 'Riya', 'Aditya', 'Simran', 'Varun', 'Megha'];
const c = await Chrome.start();
try {
  await c.viewport(360, 740, true);
  await c.navigate((process.env.BASE || 'http://localhost:3077'));
  await c.click('[data-lang="hinglish"]');
  await c.wait('Boolean(document.querySelector("[data-action=demo]"))');
  await c.click('[data-action=demo]');
  await c.wait('Boolean(document.querySelector(".hero .big"))');
  const t0 = Date.now();
  console.log(await c.evaluate(`(async () => { const names = ${JSON.stringify(names)}; let ok = 0;
    for (const [i, n] of names.entries()) { const r = await fetch('/api/customers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: n, lunch: 1, dinner: i % 3 ? 1 : 0, extra: i % 5 === 0 ? 2 : 0, price: 70 + (i % 4) * 10 }) }); ok += r.ok; if (!r.ok) console.log(await r.text()); }
    return 'added ' + ok; })()`));
  for (const text of ['Venkataramanan ka kal lunch cancel', 'कमला देवी का कल डिनर नहीं', 'Rahul ka kal dinner cancel', 'Anjali ko kal do roti extra', 'Gurpreet ji ka parson tak lunch band']) {
    const p = await c.evaluate(`fetch('/api/parse', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: ${JSON.stringify(text)} }) }).then(r => r.json()).then(p => JSON.stringify(p.changes?.map(ch => ({ who: ch.customer?.name || ch.who, cands: ch.candidates?.map(x => x.name), issues: ch.issues })) ))`);
    console.log(text, '→', p);
  }
  for (const v of ['board', 'packer', 'ledger', 'customers']) {
    const s = Date.now();
    await c.evaluate(`document.querySelector('[data-view=${v}]').click()`); await sleep(1000);
    console.log(v, 'rows', await c.evaluate('document.querySelectorAll(".row, .rows li, .ledger li").length'));
    await c.screenshot(`${OUT}/roster-${v}.png`);
  }
  for (const v of ['customers', 'board', 'packer', 'ledger']) {
    await c.evaluate(`document.querySelector('[data-view=${v}]').click()`); await sleep(900);
    await c.evaluate('(() => { const i = document.querySelector("[data-find]"); i.focus(); i.value = "rah"; i.dispatchEvent(new Event("input", { bubbles: true })); })()');
    await sleep(200);
    console.log('find', v, await c.evaluate('[...document.querySelectorAll("#view .rows > li:not([hidden]), #view .ledger > li:not([hidden])")].map(li => li.querySelector(".t b, summary b")?.textContent).join(" | ")'));
    if (v === 'packer') await c.screenshot(`${OUT}/roster-find.png`);
  }
  await c.evaluate('(() => { const i = document.querySelector("[data-find]"); i.value = "zzz"; i.dispatchEvent(new Event("input", { bubbles: true })); })()'); await sleep(200);
  console.log('none msg', await c.evaluate('document.getElementById("find-empty")?.textContent'));
  console.log('errors', c.errors.length);
} finally { await c.close(); }
