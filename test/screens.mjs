// Capture key screens (light + dark) for review, README and the pitch deck.
// Start a server, then: BASE=http://localhost:3077 node test/screens.mjs <outDir> [light|dark|both]
import { Chrome } from './chrome.mjs';
import { mkdir, writeFile } from 'node:fs/promises';

const BASE = process.env.BASE || 'http://localhost:3077';
const OUT = process.argv[2] || 'test/screens';
const MODES = (process.argv[3] || 'both') === 'both' ? ['light', 'dark'] : [process.argv[3]];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
await mkdir(OUT, { recursive: true });

for (const mode of MODES) {
  const c = await Chrome.start();
  try {
    await c.viewport(390, 844, true);
    await c.page('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] });
    await c.navigate(`${BASE}/app`);
    await c.click('[data-lang="hinglish"]');
    await c.wait('Boolean(document.querySelector("[data-action=demo]"))');
    await sleep(500); await c.screenshot(`${OUT}/${mode}-01-welcome.png`);
    await c.click('[data-action=demo]');
    await c.wait('Boolean(document.querySelector(".hero .big"))');
    // seed a realistic state: a packed dabba cancelled late, a voice change for tomorrow
    await c.evaluate(`(async () => {
      const b = await (await fetch('/api/board?date=' + document.querySelector('[data-action=date]').dataset.date)).json();
      const neha = b.meals.lunch.rows.find(r => r.name === 'Neha');
      const aman = b.meals.lunch.rows.find(r => r.name === 'Aman');
      for (const r of [neha, aman]) await fetch('/api/pack', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ customer_id: r.customer_id, date: b.date, meal: 'lunch', revision: r.revision }) });
      const p = await (await fetch('/api/parse', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Neha ka aaj lunch cancel' }) })).json();
      await fetch('/api/apply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note_id: 'screens-p', raw: p.raw, text: 'Aunty, Neha here, aaj ka lunch cancel kar do please', source: 'voice_note' }) });
      const q = await (await fetch('/api/parse', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Rohit Sharma ka kal lunch cancel, aur Dev ko kal lunch mein do roti extra' }) })).json();
      await fetch('/api/apply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note_id: 'screens-q', raw: q.raw, text: 'Rohit Sharma ka kal lunch cancel, aur Dev ko kal lunch mein do roti extra', source: 'voice' }) });
    })()`);
    await c.evaluate('document.querySelectorAll("[data-action=date]")[1].click()');
    await sleep(700); await c.click('[data-meal=lunch]'); await sleep(200);
    await c.screenshot(`${OUT}/${mode}-02-home.png`);
    await c.click('[data-view=speak]');
    await c.wait('Boolean(document.querySelector("form[data-form=type]"))');
    await sleep(400); await c.screenshot(`${OUT}/${mode}-03-speak.png`);
    await c.input('form[data-form=type] textarea', 'Neha ko parson dinner mein do roti extra, aur Aman ka kal dinner nahi jayega');
    await c.evaluate('document.querySelector("form[data-form=type]").requestSubmit()');
    await c.wait('Boolean(document.querySelector(".sheet .change"))');
    await sleep(500); await c.screenshot(`${OUT}/${mode}-04-change-card.png`);
    await c.click('[data-action=close-sheet]');
    await c.input('form[data-form=type] textarea', 'Rohit ka kal dinner cancel kar do');
    await c.evaluate('document.querySelector("form[data-form=type]").requestSubmit()');
    await c.wait('Boolean(document.querySelector(".sheet [data-action=pick-who]"))');
    await sleep(500); await c.screenshot(`${OUT}/${mode}-05-which-rohit.png`);
    await c.click('[data-action=close-sheet]');
    await c.click('[data-view=packer]');
    await c.wait('Boolean(document.querySelector(".segbar"))');
    await c.evaluate('document.querySelectorAll("[data-action=date]")[0].click()');
    await sleep(700); await c.click('[data-meal=lunch]'); await sleep(200);
    await c.screenshot(`${OUT}/${mode}-06-packing.png`);
    await c.click('[data-view=ledger]');
    await c.wait('Boolean(document.querySelector(".ledger"))');
    await sleep(300); await c.screenshot(`${OUT}/${mode}-07-ledger.png`);
    await c.click('[data-view=customers]');
    await c.wait('Boolean(document.querySelector(".cust-actions"))');
    await sleep(300); await c.screenshot(`${OUT}/${mode}-08-customers.png`);
    if (c.errors.length) console.log('JS errors:', c.errors.map(e => e.exception?.description || e.text));
    console.log(`captured ${mode}`);
  } catch (e) {
    console.log(`failed ${mode}: ${e.message}`);
    await c.screenshot(`${OUT}/${mode}-zz-failure.png`).catch(() => {});
  } finally { await c.close(); }
}

// contact sheet for quick review
const { readdir } = await import('node:fs/promises');
const files = (await readdir(OUT)).filter(f => f.endsWith('.png') && !f.startsWith('sheet')).sort();
await writeFile(`${OUT}/index.html`, `<html><body style="margin:0;background:#777;display:flex;flex-wrap:wrap;gap:10px;padding:10px">${files.map(f => `<div style="width:390px"><img src="${f}" width="390"><div style="font:12px sans-serif;color:#fff">${f}</div></div>`).join('')}</body></html>`);
