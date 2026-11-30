// Two phones, two logins: the owner changes a dabba; the packer's open screen must update on its own.
// Start a server, then: BASE=http://localhost:3077 node test/two-phones.mjs
import { Chrome } from './chrome.mjs';
const BASE = process.env.BASE || 'http://localhost:3077';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ` — ${info}` : ''}`); };
const post = (path, body) => `fetch(${JSON.stringify(path)}, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(${JSON.stringify(body)}) }).then(r => r.json())`;

const owner = await Chrome.start();
const packer = await Chrome.start();
try {
  for (const c of [owner, packer]) await c.viewport(390, 844, true);
  // owner phone: demo kitchen, invite a packer
  await owner.navigate(`${BASE}/app`);
  await owner.click('[data-lang="hinglish"]');
  await owner.wait('Boolean(document.querySelector("[data-action=demo]"))');
  await owner.click('[data-action=demo]');
  await owner.wait('Boolean(document.querySelector(".hero .big"))');
  const me = await owner.evaluate('fetch("/api/me").then(r => r.json())');
  const inv = await owner.evaluate(post('/api/packers/invite', { name: 'Ramesh' }));
  check('owner creates a packer code', /^\d{6}$/.test(inv.code));

  // packer phone: join with the code, open today's lunch list
  await packer.navigate(`${BASE}/join?k=${encodeURIComponent(me.kitchen.id)}&c=${inv.code}`);
  if (await packer.evaluate('Boolean(document.querySelector("[data-lang=hinglish]"))')) await packer.click('[data-lang="hinglish"]');
  await packer.wait('Boolean(document.querySelector("form[data-form=packer]"))');
  await packer.evaluate('document.querySelector("form[data-form=packer]").requestSubmit()');
  await packer.wait('Boolean(document.querySelector(".rows.pack"))');
  await packer.click('[data-meal=lunch]');   // the packer opens on dinner after 15:00; this test is about lunch
  await sleep(500);
  const before = await packer.evaluate('document.querySelector(".rows.pack")?.textContent || ""');
  check('packer sees today\'s packing list', /Neha/.test(before));

  // packer packs Neha; owner then cancels Neha's lunch today
  await packer.evaluate('[...document.querySelectorAll(".rows.pack li")].find(li => /Neha/.test(li.textContent))?.querySelector("[data-action=pack]")?.click()');
  await packer.wait('[...document.querySelectorAll(".rows.pack li.done")].some(li => /Neha/.test(li.textContent))');
  check('packer ticks Neha as packed', true);
  const p = await owner.evaluate(post('/api/parse', { text: 'Neha ka aaj lunch cancel' }));
  const t0 = Date.now();
  await owner.evaluate(post('/api/apply', { raw: p.raw, text: 'Neha ka aaj lunch cancel', source: 'voice', note_id: 'two-phones-1' }));

  // the packer's screen should show "Neha ka dabba nikaalo" by itself (it polls every 3 s)
  let seen = false;
  for (let i = 0; i < 20 && !seen; i++) { await sleep(500); seen = await packer.evaluate('/Neha/.test(document.querySelector(".alerts")?.textContent || "")'); }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  check('packer screen shows "Neha ka dabba nikaalo" without a reload', seen, `${secs} s`);
  check('…within 5 seconds', seen && Number(secs) <= 5, `${secs} s`);

  // packer confirms the check; owner's list clears the warning
  await packer.evaluate('document.querySelector(".alerts [data-action=check]")?.click()');
  await packer.wait('!document.querySelector(".alerts")');
  let cleared = false;
  for (let i = 0; i < 16 && !cleared; i++) { await sleep(500); cleared = await owner.evaluate('fetch("/api/board").then(r => r.json()).then(b => !b.meals.lunch.rows.find(r => r.name === "Neha").needs_check)'); }
  check('packer "Ho gaya" clears the check for the owner too', cleared);

  // revoking the packer logs that phone out
  const list = await owner.evaluate('fetch("/api/packers").then(r => r.json())');
  await owner.evaluate(`fetch("/api/packers/${list.packers[0].id}", { method: "DELETE" })`);
  const status = await packer.evaluate('fetch("/api/board").then(r => r.status)');
  check('removed packer can no longer read the list', status === 401, `status ${status}`);
  check('no JS errors on either phone', owner.errors.length === 0 && packer.errors.length === 0, [...owner.errors, ...packer.errors].map(e => e.exception?.description || e.text).join(' | ').slice(0, 300));
} catch (e) {
  check('flow completed', false, e.message);
} finally { await owner.close(); await packer.close(); }
console.log(`\n${results.filter(Boolean).length}/${results.length} two-phone checks passed`);
process.exitCode = results.every(Boolean) ? 0 : 1;
