// End-to-end UI check in headless Chrome at phone size.
// Start a server first, then: BASE=http://localhost:3077 node test/browser.mjs [screenshotDir]
import { Chrome } from './chrome.mjs';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.BASE || 'http://localhost:3077';
const OUT = process.argv[2] || 'test/screens';
await mkdir(OUT, { recursive: true });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ` — ${info}` : ''}`); };
const typeAndSubmit = async (c, text) => {
  await c.input('form[data-form=type] textarea', text);
  await c.evaluate('document.querySelector("form[data-form=type]").requestSubmit()');
};

const c = await Chrome.start();
try {
  await c.viewport(390, 844, true);
  await c.navigate(`${BASE}/app`);
  check('language picker shown on first open', (await c.evaluate('document.querySelectorAll("[data-action=pick-lang]").length')) === 3);
  await c.screenshot(`${OUT}/01-language.png`);
  await c.click('[data-lang="hinglish"]');
  await c.wait('Boolean(document.querySelector("[data-action=demo]"))');
  await c.screenshot(`${OUT}/02-login.png`);
  await c.click('[data-action=demo]');
  await c.wait('Boolean(document.querySelector(".hero .big"))');
  check('demo kitchen opens to board', true);
  // fresh demo from Settings (used between video takes)
  await c.evaluate('window.confirm = () => true; document.querySelector("header .lid").click()'); await sleep(700);
  await c.evaluate('document.querySelector("[data-action=demo-reset]").click()');
  await c.wait('Boolean(document.querySelector(".hero .big")) && !document.querySelector("[data-action=demo-reset]")');
  check('fresh demo from settings returns to the list', true);
  await c.evaluate('document.querySelectorAll("[data-action=date]")[1].click()');
  await c.wait('document.querySelector(".date-words")?.textContent.startsWith("Kal")');
  await c.click('[data-meal=lunch]');
  await c.screenshot(`${OUT}/03-board.png`);
  const before = Number(await c.evaluate('document.querySelector(".hero .big b").textContent'));

  await c.click('[data-view=speak]');
  await c.wait('Boolean(document.querySelector("form[data-form=type]"))');
  await c.screenshot(`${OUT}/04-speak.png`);
  await typeAndSubmit(c, 'Rohit Sharma ka kal lunch cancel kar do, aur Neha ko kal lunch mein do roti extra');
  await c.wait('Boolean(document.querySelector(".sheet .change"))');
  check('change card shows 2 changes', (await c.evaluate('document.querySelectorAll(".sheet .change").length')) === 2);
  check('date shown in words', /Kal ·/.test(await c.text('.sheet .when')));
  await sleep(400); await c.screenshot(`${OUT}/05-change-card.png`);
  await c.click('[data-action=confirm]');
  await c.wait('Boolean(document.querySelector(".hero .big")) && document.querySelector("#sheet").hidden');
  await sleep(300);
  const after = Number(await c.evaluate('document.querySelector(".hero .big b").textContent'));
  check('cook count drops by 1 after cancel', after === before - 1, `${before} → ${after}`);
  await c.screenshot(`${OUT}/06-board-after.png`);

  await c.click('[data-view=speak]');
  await c.wait('Boolean(document.querySelector("form[data-form=type]"))');
  await typeAndSubmit(c, 'Rohit ka kal dinner cancel kar do');
  await c.wait('Boolean(document.querySelector(".sheet .change"))');
  check('ambiguous name asks which one, confirm disabled',
    (await c.evaluate('document.querySelector("[data-action=confirm]").disabled')) && (await c.evaluate('document.querySelectorAll("[data-action=pick-who]").length')) === 2);
  await sleep(400); await c.screenshot(`${OUT}/07-which-rohit.png`);
  await c.click('[data-action=pick-who]');
  await c.wait('!document.querySelector("[data-action=confirm]").disabled');
  check('picking the customer enables confirm', true);
  await c.click('[data-action=close-sheet]');

  await typeAndSubmit(c, 'Aunty, kal lunch mat bhejna please');
  await c.wait('Boolean(document.querySelector(".sheet select[data-action=pick-who-select]"))');
  check('no-name message asks “Kiska message hai?”', /Kiska/.test(await c.text('.sheet .ask')));
  await sleep(400); await c.screenshot(`${OUT}/08-who.png`);
  await c.click('[data-action=close-sheet]');

  // demo kitchen: written sample voice note → multi-day cancel card labelled as a sample
  await sleep(300);
  await c.evaluate('document.querySelectorAll(".wa-note")[0].click()');
  await c.wait('/Namoona/.test(document.querySelector(".sheet .heard-meta")?.textContent || "")');
  check('sample voice note → Neha lunch cancel for 2 days, marked sample',
    /Neha/.test(await c.text('.sheet .change')) && /→/.test(await c.text('.sheet .when')) && /Namoona/.test(await c.text('.sheet .heard-meta')));
  check('sheet takes focus when it opens', await c.evaluate('document.activeElement?.classList.contains("sheet")'));
  await c.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
  await sleep(150);
  check('Escape closes the sheet', await c.evaluate('document.getElementById("sheet").hidden'));

  // Hindi script, as Chrome's hi-IN speech recognition writes it
  await sleep(300);
  await typeAndSubmit(c, 'नमस्ते आंटी मैं विवेक बोल रहा हूं परसों का डिनर कैंसिल कर देना');
  await c.wait('Boolean(document.querySelector(".sheet .change")) && /विवेक/.test(document.querySelector(".sheet .heard textarea")?.value || "")');
  check('Hindi-script voice note → Vivek, parson dinner, ready to confirm',
    /Vivek/.test(await c.text('.sheet .change')) && /Parson|परसों/i.test(await c.text('.sheet .when')) && !(await c.evaluate('document.querySelector("[data-action=confirm]").disabled')));
  await c.click('[data-action=close-sheet]');

  // notes: leaving out an item is a note on the dabba, never a cancel
  await sleep(300);
  await typeAndSubmit(c, 'Neha ko kal chawal mat bhejna');
  await c.wait('/chawal/.test(document.querySelector(".sheet .heard textarea")?.value || "") && Boolean(document.querySelector(".sheet .change"))');
  check('"chawal mat bhejna" → note, dabba not cancelled', /chawal nahi/.test(await c.text('.sheet .change')) && !/band|cancel/i.test(await c.text('.sheet .change .main small')));
  await c.click('[data-action=close-sheet]');

  await typeAndSubmit(c, 'Naya customer add karo, Amit, lunch aur dinner dono, ek roti extra, assi rupaye per meal');
  await c.wait('Boolean(document.querySelector(".sheet [data-nc=name]"))');
  check('new customer parsed', (await c.evaluate('document.querySelector("[data-nc=name]").value')) === 'Amit' && (await c.evaluate('document.querySelector("[data-nc=price]").value')) === '80');
  await sleep(400); await c.screenshot(`${OUT}/09-new-customer.png`);
  await c.click('[data-action=confirm]');
  await c.wait('Boolean(document.querySelector(".cust-actions")) && Boolean(document.querySelector(".rows"))');
  check('Amit appears in customers', /Amit/.test(await c.text('.rows')));

  await c.click('[data-view=board]');
  await c.wait('Boolean(document.querySelector(".hero .big"))');
  await c.evaluate('document.querySelectorAll("[data-action=date]")[0].click()');
  await c.wait('document.querySelector(".date-words")?.textContent.startsWith("Aaj")');
  await c.click('[data-meal=lunch]');
  await c.evaluate('[...document.querySelectorAll(".row")].find(r => r.textContent.includes("Neha")).querySelector("[data-action=pack]").click()');
  await sleep(600);
  await c.click('[data-view=speak]');
  await c.wait('Boolean(document.querySelector("form[data-form=type]"))');
  await typeAndSubmit(c, 'Aunty, Neha here, aaj ka lunch cancel kar do please');
  await c.wait('Boolean(document.querySelector(".sheet .issue.warn"))');
  check('packed warning shown before confirm', true);
  await c.click('[data-action=confirm]');
  await c.wait('Boolean(document.querySelector(".row.needs"))');
  check('board shows Needs check row', /Neha/.test(await c.text('.row.needs')));
  await c.screenshot(`${OUT}/10-needs-check.png`);

  await c.click('[data-view=ledger]');
  await c.wait('Boolean(document.querySelector(".ledger-total"))');
  check('ledger shows negative adjustment', /−₹/.test(await c.text('.ledger-total')));
  await c.screenshot(`${OUT}/11-ledger.png`);

  await c.click('[data-view=more]');
  await c.wait('Boolean(document.querySelector("form[data-form=invite]"))');
  await c.input('form[data-form=invite] input', 'Raju');
  await c.evaluate('document.querySelector("form[data-form=invite]").requestSubmit()');
  await c.wait('Boolean(document.querySelector(".invite-code"))');
  const link = await c.evaluate('decodeURIComponent(document.querySelector(".invite a").href)');
  check('invite link contains code', /join\?k=.+&c=\d{6}/.test(link));
  await c.screenshot(`${OUT}/12-more.png`);

  await c.click('[data-action=set-lang][data-lang=hi]');
  await c.click('[data-view=board]');
  await c.wait('Boolean(document.querySelector(".hero .big"))');
  check('Hindi labels', /में/.test(await c.text('.hero .label')) && /सूची/.test(await c.text('nav.bottom')));
  await c.screenshot(`${OUT}/13-board-hindi.png`);

  await c.click('[data-view=more]');
  await c.wait('Boolean(document.querySelector("[data-action=logout]"))');
  await c.click('[data-action=logout]');
  await c.wait('Boolean(document.querySelector("[data-action=demo]"))');
  const url = new URL(link.match(/https?:\/\/[^\s?]*\/join\S*/)[0]);
  await c.navigate(`${BASE}${url.pathname}${url.search}`);
  await c.wait('Boolean(document.querySelector("form[data-form=packer]"))');
  await c.evaluate('document.querySelector("form[data-form=packer]").requestSubmit()');
  await c.wait('Boolean(document.querySelector(".btn.sunao"))');
  check('packer joins via invite link, no owner nav', !(await c.evaluate('Boolean(document.querySelector("nav.bottom"))')));
  await c.evaluate('document.querySelectorAll("[data-action=date]")[0].click()');
  await sleep(500);
  await c.click('[data-meal=lunch]'); await sleep(300);   // the packer's default meal is dinner after 15:00; Neha's change is lunch
  check('packer sees Needs check for Neha', /Neha/.test(await c.text('.row.needs') || ''));
  await c.screenshot(`${OUT}/14-packer.png`);

  check('no JS exceptions', c.errors.length === 0, c.errors.map(e => e.exception?.description || e.text).join(' | ').slice(0, 300));
} catch (err) {
  check('flow completed', false, err.message);
  await c.screenshot(`${OUT}/zz-failure.png`).catch(() => {});
} finally {
  await c.close();
}
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} browser checks passed`);
process.exit(failed ? 1 : 0);
