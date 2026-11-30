import { LANGS, setLang, lang, t, dateWords, shortDate, mealName, dabbaCount } from './i18n.js';

// ---------------- state ----------------
const S = {
  me: null, view: 'board', date: null, meal: defaultMeal(), board: null, version: -1,
  online: true, lastSync: null, proposal: null, busy: false, ledgerMonth: null, ledger: null,
  customers: null, history: null, packers: null, invite: null, recording: null, authTab: 'login',
};
const $app = document.getElementById('app');
const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

function defaultMeal() { return new Date().getHours() >= 15 ? 'dinner' : 'lunch'; }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const addDays = (date, n) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const noteId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const icon = (name, weight = 'bold') => `<i class="ph${weight === 'regular' ? '' : `-${weight}`} ph-${name}" aria-hidden="true"></i>`;
const initial = (name) => esc(String(name || '?').trim()[0] || '?').toUpperCase();
// "+2 roti" / "−1 roti"; notes shown as a chip (standing note first, then today's note)
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const rotiTxt = (n) => (n ? `${signed(n)} ${t('roti')}` : '');
const noteOf = (r) => [r.standing_note, r.note].filter(Boolean).join(' · ');
const noteChip = (text, cls = '') => (text ? `<span class="note-chip ${cls}">${icon('note-pencil', 'regular')}<span>${esc(text)}</span></span>` : '');
const relDay = (date) => dateWords(date, S.me.today).split(' · ')[0];
function greeting() { const h = new Date().getHours(); return t(h < 12 ? 'good_morning' : h < 17 ? 'good_afternoon' : 'good_evening'); }

// ---------------- api ----------------
async function api(path, { method = 'GET', body, raw, type } = {}) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (raw) { opts.body = raw; opts.headers['content-type'] = type || 'application/octet-stream'; }
  else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['content-type'] = 'application/json'; }
  let res;
  try { res = await fetch(path, opts); } catch { setOnline(false); throw Object.assign(new Error(t('offline')), { offline: true }); }
  setOnline(true);
  if (res.headers.get('content-type')?.startsWith('audio/')) return res.blob();
  const data = await res.json().catch(() => ({}));
  // the server's messages are English; show ours in her language when we have one (err_<code> in i18n.js)
  const ek = `err_${data.error}`;
  if (!res.ok) throw Object.assign(new Error((data.error && t(ek) !== ek ? t(ek) : data.message) || t('error')), { status: res.status, code: data.error });
  return data;
}
function setOnline(on) {
  if (S.online === on) return;
  S.online = on;
  document.body.classList.toggle('offline', !on);
  renderBanner();
}

// ---------------- toast ----------------
let toastTimer;
// action: optional { label, run } — a button in the toast (e.g. "Wapas lo"); stays up longer so she can reach it
function toast(msg, kind = '', action = null) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.className = `toast show ${kind}${action ? ' act' : ''}`;
  if (action) {
    const b = document.createElement('button');
    b.className = 'tbtn'; b.type = 'button'; b.textContent = action.label;
    b.onclick = () => { b.disabled = true; el.className = 'toast'; action.run(); };
    el.append(b);
  }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = 'toast'; toastTimer = setTimeout(() => { el.textContent = ''; }, 300); }, action ? 8000 : 3000);
}

async function undoSaved(eventId) {
  try {
    await api('/api/undo', { method: 'POST', body: { event_id: eventId } });
    toast(t('undone'), 'ok');
  } catch (e) { toast(e.code === 'changed_since' ? t('undo_moved') : e.message, 'bad'); }
  S.customerList = null;
  await loadView();
}

// ---------------- boot ----------------
async function boot() {
  const saved = LS.get('dd_lang');
  setLang(saved || 'hinglish');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  const params = new URLSearchParams(location.search);
  if (location.pathname === '/join') { S.authTab = 'packer'; S.joinPrefill = { kitchen: params.get('k'), code: params.get('c') || '' }; }
  try { S.me = await api('/api/me'); LS.set('dd_me', JSON.stringify(S.me)); }
  catch (e) {
    S.me = null;
    // offline: show the last list we saw, read-only, instead of the login screen
    const cachedMe = e.offline && LS.get('dd_me'), cachedBoard = e.offline && LS.get('dd_board');
    if (cachedMe && cachedBoard) {
      S.me = JSON.parse(cachedMe); S.board = JSON.parse(cachedBoard); S.date = S.board.date;
      setLang(saved || S.me.kitchen.lang); if (S.me.role === 'packer') S.view = 'packer';
      render(); setOnline(false); startSync(); return;
    }
  }
  if (!saved && !S.me) return renderLangPicker();
  if (S.me) await enterApp(params.get('shared') === '1');
  else renderAuth();
}

async function enterApp(shared = false) {
  LS.set('dd_me', JSON.stringify(S.me));
  setLang(LS.get('dd_lang') || S.me.kitchen.lang);
  S.date = S.date || S.me.today;
  if (S.me.role === 'packer') S.view = 'packer';
  if (location.pathname === '/join' || location.search) history.replaceState(null, '', '/app');
  render();
  await loadView();
  startSync();
  if (shared) handleSharedAudio();
}

// ---------------- onboarding ----------------
const markHtml = () => `<div class="mark"><span class="logo"><span class="tiffin"><i></i><i></i><i></i><i></i></span></span><b>DabbaDesk</b></div>`;

function renderLangPicker() {
  $app.innerHTML = `
  <main class="screen">
    ${markHtml()}
    <div>
      <h1>भाषा चुनें.<br>Choose language.</h1>
      <p class="lead" style="margin-top:12px">${esc(t('pick_lang_note'))} — हिंदी, Hinglish, English, मराठी, বাংলা, தமிழ்…</p>
    </div>
    <div class="lang-list">${LANGS.map(l => `<button class="lang-btn" data-action="pick-lang" data-lang="${l.id}"><div><b>${l.label}</b><span>${esc(l.sample)}</span></div>${icon('arrow-right')}</button>`).join('')}</div>
  </main>`;
}

function renderAuth() {
  const tab = S.authTab;
  const tabs = [['login', t('login')], ['signup', t('signup')], ['packer', t('packer_join')]];
  const pinInput = (ac) => `<label>${t('pin')}<input name="pin" type="password" inputmode="numeric" maxlength="6" pattern="\\d{6}" autocomplete="${ac}" required></label>`;
  const phoneInput = (label = t('phone')) => `<label>${label}<input name="phone" inputmode="numeric" autocomplete="tel" maxlength="13" placeholder="98765 43210" required></label>`;
  let form = '';
  if (tab === 'login') form = `${phoneInput()}${pinInput('current-password')}
    <button class="btn primary wide" type="submit"><span>${t('login')}</span></button>
    <button class="link" type="button" data-action="auth-tab" data-tab="recover">${t('forgot_pin')}</button>`;
  if (tab === 'signup') form = `<label>${t('kitchen_name')}<input name="name" maxlength="60" placeholder="Sunita ki Rasoi"></label>${phoneInput()}${pinInput('new-password')}
    <button class="btn primary wide" type="submit"><span>${t('create_kitchen')}</span></button>`;
  if (tab === 'recover') form = `${phoneInput()}
    <label>${t('recovery_code')}<input name="recovery" autocapitalize="characters" placeholder="ABCD-EFGH-JKLM" required></label>
    <label>${t('new_pin')}<input name="pin" type="password" inputmode="numeric" maxlength="6" pattern="\\d{6}" required></label>
    <button class="btn primary wide" type="submit"><span>${t('reset_pin')}</span></button>`;
  if (tab === 'packer') form = `${S.joinPrefill?.kitchen ? `<input type="hidden" name="kitchen" value="${esc(S.joinPrefill.kitchen)}">` : phoneInput(t('owner_phone'))}
    <label>${t('invite_code')}<input name="code" class="code-input" inputmode="numeric" maxlength="6" pattern="\\d{6}" value="${esc(S.joinPrefill?.code || '')}" required></label>
    <button class="btn primary wide" type="submit"><span>${t('join')}</span></button>`;
  $app.innerHTML = `
  <main class="screen auth">
    <div style="display:flex;justify-content:space-between;align-items:center">${markHtml()}<button class="chip" data-action="change-lang">${icon('translate')}${LANGS.find(l => l.id === lang()).label}</button></div>
    <div>
      <h1>${esc(t('welcome_title'))}</h1>
      <p class="lead" style="margin-top:12px">${esc(t('welcome_sub'))}</p>
    </div>
    <button class="btn primary wide" data-action="demo" style="min-height:62px">${icon('play')}<span>${t('try_demo')}</span></button>
    <p class="muted small" style="text-align:center;margin-top:-12px">${t('try_demo_note')}</p>
    <div class="auth-card card">
      <div class="tabs">${tabs.map(([id, label]) => `<button class="tab ${tab === id || (tab === 'recover' && id === 'login') ? 'on' : ''}" data-action="auth-tab" data-tab="${id}">${label}</button>`).join('')}</div>
      <form class="auth-card" data-form="${tab}">${form}<p class="form-error" role="alert"></p></form>
    </div>
  </main>`;
}

async function submitAuth(kind, form) {
  const data = Object.fromEntries(new FormData(form));
  const errEl = form.querySelector('.form-error');
  errEl.textContent = '';
  try {
    if (kind === 'login') await api('/api/auth/login', { method: 'POST', body: data });
    if (kind === 'signup') { const r = await api('/api/auth/signup', { method: 'POST', body: { ...data, lang: lang() } }); return showRecovery(r.recovery); }
    if (kind === 'recover') { const r = await api('/api/auth/recover', { method: 'POST', body: data }); return showRecovery(r.recovery); }
    if (kind === 'packer') await api('/api/auth/join', { method: 'POST', body: data });
    S.me = await api('/api/me'); await enterApp();
  } catch (e) { errEl.textContent = { bad_invite: t('err_bad_invite'), bad_login: t('err_bad_login'), locked: t('err_locked') }[e.code] || e.message; }
}

function showRecovery(code) {
  $app.innerHTML = `
  <main class="screen">
    ${markHtml()}
    <h1 style="font-size:34px">${t('recovery_title')}</h1>
    <p class="recovery-code">${esc(code)}</p>
    <p class="lead">${t('recovery_note')}</p>
    <button class="btn primary wide" style="margin-top:auto" data-action="recovery-done"><span>${t('done')}</span></button>
  </main>`;
}

// ---------------- shell ----------------
function render() {
  if (!S.me) return renderAuth();
  const owner = S.me.role === 'owner';
  document.body.classList.toggle('has-nav', owner);
  const nav = [['board', 'house', t('nav_board')], ['packer', 'package', t('packer_mode')], ['speak', 'microphone', t('nav_speak')], ['ledger', 'currency-inr', t('nav_ledger')], ['customers', 'users-three', t('nav_customers')]];
  const who = owner
    ? `<small>${greeting()}</small><b><span class="nm">${esc(S.me.kitchen.name.replace(/\s*\(demo\)\s*$/i, ''))}</span>${S.me.kitchen.is_demo ? `<span class="demo-pill">${t('demo_badge')}</span>` : ''}</b>`
    : `<small>${t('packer_mode')} · ${esc(S.me.packer || '')}</small><b><span class="nm">${esc(S.me.kitchen.name)}</span></b>`;
  $app.innerHTML = `
  <header class="top">
    <button class="lid" ${owner ? 'data-action="nav" data-view="more"' : ''} aria-label="${t('settings')}">${initial(owner ? S.me.kitchen.name : S.me.packer)}</button>
    <div class="who">${who}</div>
    <div class="right"><span class="sync" id="sync"></span>${owner ? '' : `<button class="btn icon soft" data-action="logout" aria-label="${t('logout')}">${icon('sign-out')}</button>`}</div>
  </header>
  <div id="banner"></div>
  <main id="view" class="view"></main>
  ${owner ? `<nav class="bottom">${nav.map(([id, ic, label]) => id === 'speak'
    ? `<button class="nav mic-nav" data-action="nav" data-view="speak" aria-label="${label}"><span class="flame ${S.view === 'speak' ? 'lit' : ''}">${icon('microphone', 'fill')}</span><small>${label}</small></button>`
    : `<button class="nav ${S.view === id ? 'on' : ''}" data-action="nav" data-view="${id}">${icon(ic, S.view === id ? 'fill' : 'regular')}<small>${label}</small></button>`).join('')}</nav>` : ''}
  <div id="sheet" class="sheet-wrap" hidden></div>`;
  renderBanner();
  renderView();
}

function renderBanner() {
  const el = document.getElementById('banner');
  if (!el || !S.me) return;
  el.innerHTML = S.online ? '' : `<div class="banner warn">${icon('wifi-slash')}<span>${t('offline')}${S.lastSync ? ` · ${t('updated')} ${S.lastSync}` : ''}</span></div>`;
  const sync = document.getElementById('sync');
  if (sync) {
    sync.textContent = S.online ? t('live') : (S.lastSync || '');
    sync.title = S.lastSync ? `${t('updated')} ${S.lastSync}` : '';
    sync.className = `sync ${S.online ? '' : 'bad'}`;
    sync.style.display = S.lastSync ? '' : 'none';
  }
}

async function loadView() {
  try {
    if (['board', 'packer'].includes(S.view)) { S.board = await api(`/api/board?date=${S.date}`); LS.set('dd_board', JSON.stringify(S.board)); }
    if (S.view === 'speak') { S.history = (await api('/api/history')).events.slice(0, 5); }
    if (S.view === 'ledger') S.ledger = await api(`/api/ledger?month=${S.ledgerMonth || S.me.today.slice(0, 7)}`);
    if (S.view === 'customers') S.customers = (await api('/api/customers')).customers;
    if (S.view === 'more') {
      S.packers = (await api('/api/packers')).packers; S.history = (await api('/api/history')).events;
      if (S.invite && S.packers.length > (S.invite.packersBefore ?? 0)) S.invite = null;   // the code was used: don't keep showing it
    }
    if (S.board) S.version = S.board.version;
    S.lastSync = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch (e) {
    if (e.status === 401) { S.me = null; return renderAuth(); }
    if (!e.offline) toast(e.message, 'bad');
  }
  renderBanner();
  renderView();
}

function renderView() {
  const el = document.getElementById('view');
  if (!el) return;
  const views = { board: viewBoard, packer: viewPacker, speak: viewSpeak, ledger: viewLedger, customers: viewCustomers, more: viewMore };
  el.className = `view ${S.view === 'packer' ? 'packer-view' : ''}`;
  const hadFocus = document.activeElement?.matches?.('[data-find]');
  el.innerHTML = (views[S.view] || viewBoard)();
  applyFind(hadFocus);
  if (el.querySelector('.flame-cv')) startFlameRing();
}

// Name search for long lists (shown only above 12 rows). The query survives re-renders from sync.
const FIND_MIN = 12;
function findBox(count) {
  if (count <= FIND_MIN) return '';
  return `<label class="find">${icon('magnifying-glass', 'regular')}<input type="search" data-find value="${esc(S.find || '')}" placeholder="${t('find_name')}" aria-label="${t('find_name')}" autocomplete="off" enterkeyhint="search"></label>`;
}
function applyFind(refocus = false) {
  const input = document.querySelector('[data-find]');
  if (!input) S.find = '';                       // the box isn't shown (short list): never keep filtering invisibly
  const q = (S.find || '').trim().toLowerCase();
  let shown = 0;
  document.querySelectorAll('#view .rows > li, #view .ledger > li').forEach(li => {
    const name = (li.querySelector('.t b, summary b')?.textContent || li.textContent).toLowerCase();
    const hit = !q || name.includes(q);
    li.hidden = !hit; shown += hit;
  });
  document.getElementById('find-empty')?.remove();
  if (input && q && !shown) input.closest('.find').insertAdjacentHTML('afterend', `<p class="empty small" id="find-empty">${t('find_none')}</p>`);
  if (input && refocus) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
}

// ---------------- sync (poll) ----------------
let syncTimer;
function startSync() {
  clearInterval(syncTimer);
  syncTimer = setInterval(async () => {
    if (document.hidden || S.busy || !S.me) return;
    try {
      const { version, today } = await api('/api/version');
      if (today && S.me && today !== S.me.today) { // midnight passed while the app was open
        const wasToday = S.date === S.me.today; S.me.today = today; if (wasToday || S.date < today) S.date = today; await loadView(); return;
      }
      S.lastSync = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
      if (version !== S.version && ['board', 'packer'].includes(S.view) && document.getElementById('sheet')?.hidden !== false) await loadView();
      else renderBanner();
    } catch (e) { if (e.status === 401) location.reload(); }
  }, 3000);
}

// ---------------- shared pieces ----------------
function dayRow() {
  const today = S.me.today;
  const chips = [0, 1, 2].map(n => { const d = addDays(today, n); return `<button class="chip ${S.date === d ? 'on' : ''}" data-action="date" data-date="${d}">${[t('today'), t('tomorrow'), t('day_after')][n]}</button>`; }).join('');
  const custom = ![0, 1, 2].some(n => addDays(today, n) === S.date);
  return `<div class="dayrow">${chips}
    <span class="date-wrap ${custom ? 'custom' : ''}">${custom ? esc(shortDate(S.date)) : icon('calendar-blank')}<input type="date" class="date-input" value="${S.date}" min="${addDays(today, -31)}" data-action="date-input" aria-label="date"></span>
  </div>`;
}

const mealSeg = () => `<span class="seg">${['lunch', 'dinner'].map(m => `<button class="${S.meal === m ? 'on' : ''}" data-action="meal" data-meal="${m}">${mealName(m)}</button>`).join('')}</span>`;

function rowState(r) {
  if (r.needs_check) return 'check';
  if (r.packed && r.dabbas > 0) return 'done';
  if (r.dabbas < r.default_dabbas) return 'cut';
  if (r.dabbas > r.default_dabbas || r.extra !== r.default_extra || r.note) return 'add';
  return null;
}
function rowSub(r) {
  if (r.needs_check) return r.dabbas === 0 ? `${t('needs_check_note')}` : `${t('needs_check_note')}`;
  if (r.packed && r.dabbas > 0) return `✓ ${t('packed')}`;
  if (r.dabbas === 0 && r.default_dabbas > 0) return `${mealName(S.meal)} ${t('op_cancel')}`;
  if (r.extra !== r.default_extra) return rotiTxt(r.extra - r.default_extra);
  if (r.dabbas !== r.default_dabbas) return `${r.default_dabbas} → ${r.dabbas} ${t('dabba')}`;
  return t('to_pack').toLowerCase();
}

function ownerRow(r) {
  const st = rowState(r);
  const per = S.board?.meals[S.meal]?.totals.roti_per_dabba ?? 4;
  const qty = r.dabbas > 0 ? `<b>${dabbaCount(r.dabbas)}</b>${r.extra ? `<small>${Math.max(0, r.dabbas * per + r.extra)} ${t('roti')}</small>` : ''}` : `<b class="c-cut">0</b><small>${t('no_meal')}</small>`;
  let act;
  if (r.needs_check) act = `<button class="round-act check" data-action="check" data-id="${r.customer_id}" aria-label="${t('checked')}: ${esc(r.name)}">${icon('check')}</button>`;
  else if (r.dabbas > 0 && !r.packed) act = `<button class="round-act" data-action="pack" data-id="${r.customer_id}" aria-label="${t('pack')}: ${esc(r.name)}">${icon('package', 'regular')}</button>`;
  else if (r.packed && r.dabbas > 0) act = `<span class="round-act done" aria-label="${t('packed')}">${icon('check')}</span>`;
  else act = `<span class="round-act idle">${icon('minus', 'regular')}</span>`;
  return `<li class="row ${r.needs_check ? 'needs' : ''} ${r.dabbas === 0 ? 'off' : ''} ${r.packed && !r.needs_check ? 'done' : ''}" data-action="quick-edit" data-id="${r.customer_id}" tabindex="0" role="button" aria-label="${esc(r.name)}: ${t('edit')}">
    <span class="lid" ${st ? `data-state="${st}"` : ''}>${initial(r.name)}</span>
    <div class="t"><b>${esc(r.name)}</b><small>${esc(rowSub(r))}</small>${r.dabbas > 0 ? noteChip(noteOf(r)) : ''}</div>
    <div class="v">${qty}</div>
    ${act}</li>`;
}

// ---------------- views ----------------
function viewBoard() {
  if (!S.board) return `<p class="empty">…</p>`;
  if (!S.board.meals.lunch.rows.length && !S.board.meals.dinner.rows.length) return `
  <section class="hero">
    <p class="label"><span>${esc(t('welcome_title'))}</span></p>
    <h2 style="font:800 38px/1.05 var(--display);letter-spacing:-.04em;margin-top:8px">${t('first_title')}</h2>
    <p class="lead" style="font:500 16px var(--text);color:var(--ink-2);margin-top:10px">${t('first_sub')}</p>
  </section>
  <div class="actions-grid cust-actions">
    <button class="action-tile hot" data-action="add-by-voice">${icon('microphone', 'fill')}${t('add_by_voice')}</button>
    <button class="action-tile" data-action="add-customer-form">${icon('user-plus', 'regular')}${t('add_customer')}</button>
    <button class="action-tile" data-action="import-contacts" ${'contacts' in navigator ? '' : 'disabled'}>${icon('address-book', 'regular')}${t('import_contacts')}</button>
  </div>
  <p class="muted small pad">${esc(t('add_by_voice_hint'))}</p>`;
  const m = S.board.meals[S.meal], other = S.meal === 'lunch' ? 'dinner' : 'lunch', o = S.board.meals[other].totals;
  const rows = [...m.rows].sort((a, b) => (b.needs_check - a.needs_check) || (Boolean(rowState(b)) - Boolean(rowState(a))) || ((b.dabbas > 0) - (a.dabbas > 0)) || a.name.localeCompare(b.name));
  return `${dayRow()}
  <section class="hero">
    <p class="label"><span>${esc(relDay(S.date))} ${mealName(S.meal).toLowerCase()} ${t('hero_in')}</span>${mealSeg()}</p>
    <div class="big"><b>${m.totals.dabbas}</b><div class="unit"><span class="tiffin"><i></i><i></i><i></i><i></i></span><span>${t('hero_dabbe')}</span></div></div>
    <p class="date-words">${esc(dateWords(S.date, S.me.today))}</p>
  </section>
  <div class="duo">
    <button class="card" data-action="meal" data-meal="${other}"><small>${icon(other === 'dinner' ? 'moon' : 'sun', 'regular')}${mealName(other)}</small><b>${o.dabbas}</b><em>${t('hero_dabbe')}</em></button>
    <div class="card ${m.totals.needs_check ? 'alert' : ''}"><small>${icon('circle-dashed', 'regular')}${t('roti_banani')}</small><b>${m.totals.roti}</b><em>${m.totals.dabbas} ${t('dabbe')} × ${m.totals.roti_per_dabba ?? S.board.roti_per_dabba}${m.totals.extra_roti ? ` ${m.totals.extra_roti > 0 ? '+' : '−'} ${Math.abs(m.totals.extra_roti)} ${t('extra_word')}` : ''}</em></div>
  </div>
  <h2 class="sec-title">${t('day_dabbe')}<small>${m.totals.needs_check ? `<span class="c-check">${m.totals.needs_check} ${t('needs_check')}</span> · ` : ''}${m.totals.to_pack} ${t('to_pack').toLowerCase()}</small></h2>
  ${findBox(m.rows.length)}
  <ul class="rows">${rows.length ? rows.map(ownerRow).join('') : `<li class="empty">${icon('bowl-food', 'regular')}${t('empty_board')}</li>`}</ul>`;
}

function viewPacker() {
  if (!S.board) return `<p class="empty">…</p>`;
  const m = S.board.meals[S.meal];
  const going = m.rows.filter(r => r.dabbas > 0);
  const checks = m.rows.filter(r => r.needs_check);
  const list = going.filter(r => !r.needs_check).sort((a, b) => (a.packed - b.packed) || a.name.localeCompare(b.name));
  // counted in dabbas, the same way the List screen counts (a 2-dabba order is 2)
  const totalDabbas = going.reduce((s, r) => s + r.dabbas, 0);
  const left = going.filter(r => !r.packed || r.needs_check).reduce((s, r) => s + r.dabbas, 0);
  const packedN = list.filter(r => r.packed).length;
  return `${dayRow()}
  <section class="hero">
    <p class="label"><span>${t('to_pack_left')}</span>${mealSeg()}</p>
    <div class="big"><b>${left}</b><div class="unit"><span>/ ${totalDabbas} ${t('hero_dabbe')}</span></div></div>
  </section>
  ${list.length > 20
    ? `<div class="segbar solid" role="progressbar" aria-valuemin="0" aria-valuemax="${list.length}" aria-valuenow="${packedN}"><span><i style="width:${list.length ? (packedN / list.length) * 100 : 0}%"></i></span></div>`
    : `<div class="segbar" role="progressbar" aria-valuemin="0" aria-valuemax="${list.length}" aria-valuenow="${packedN}">${list.map((r, i) => `<i class="${i < packedN ? 'f' : ''}"></i>`).join('') || '<i></i>'}</div>`}
  ${checks.length ? `<div class="alerts">${checks.map(r => `<div class="alert-card row needs">${icon('warning-circle', 'fill')}<div class="t"><b>${esc(r.name)} ${r.dabbas === 0 ? t('take_out') : t('recheck')}</b><small>${t('packed_earlier')}: ${dabbaCount(r.packed_dabbas ?? 0)}${r.packed_extra ? ` ${rotiTxt(r.packed_extra)}` : ''} → ${t('changed').toLowerCase()}: ${dabbaCount(r.dabbas)}${r.extra ? ` ${rotiTxt(r.extra)}` : ''}</small>${(r.note ?? null) !== (r.packed_note ?? null) && r.dabbas > 0 ? noteChip(r.note ? r.note : t('note_removed'), 'hot') : ''}</div><button class="btn" data-action="check" data-id="${r.customer_id}">${t('done_btn')}</button></div>`).join('')}</div>` : ''}
  <h2 class="sec-title">${t('day_dabbe')}<small>${packedN}/${list.length}</small></h2>
  ${findBox(list.length)}
  <ul class="rows pack">${list.length ? list.map(r => `<li class="row ${r.packed ? 'done' : ''}">
      ${r.packed ? `<span class="ck done">${icon('check')}</span>` : `<button class="ck" data-action="pack" data-id="${r.customer_id}" aria-label="${t('pack')}: ${esc(r.name)}">${icon('check')}</button>`}
      <div class="t"><b>${esc(r.name)}</b><small>${dabbaCount(r.dabbas)}${r.extra ? ` · ${rotiTxt(r.extra)}` : ''}</small>${noteChip(noteOf(r), 'hot')}</div>
      <div class="v"><b>${r.dabbas}${r.extra ? `<small style="display:inline;margin-left:4px">${signed(r.extra)}</small>` : ''}</b></div></li>`).join('') : `<li class="empty">${icon('check-circle', 'regular')}${t('all_packed')}</li>`}</ul>
  <div class="fixed-cta"><button class="btn primary sunao" data-action="sunao" aria-pressed="${S.speaking ? 'true' : 'false'}">${sunaoInner()}</button></div>`;
}

function viewSpeak() {
  const keys = S.me.keys;
  const hasBrowserMic = 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window;
  const canRecord = keys.sarvam ? Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder) : hasBrowserMic;
  const rec = S.recording;
  const phase = rec?.phase;
  return `
  <section class="speak">
    <h2>${phase === 'listening' ? t('speak_now') : t('speak_title')}</h2>
    <p class="hint">${esc(t('speak_hint'))}</p>
    ${!keys.sarvam ? `<div class="banner subtle" style="margin:14px 0 0;text-align:left">${icon('info')}<span>${t('key_not_set_stt')}</span></div>` : ''}
    ${canRecord ? `
    <div class="mic-stage"><button class="flame ${phase === 'listening' ? 'lit' : ''} ${phase === 'working' ? 'working' : ''}" data-action="mic" aria-label="${phase === 'listening' ? t('tap_to_stop') : t('tap_to_speak')}" ${phase === 'working' ? 'disabled' : ''}><canvas class="flame-cv" aria-hidden="true"></canvas>${icon(phase === 'listening' ? 'stop' : 'microphone', 'fill')}</button></div>
    <p class="mic-label">${phase === 'listening' ? `${t('tap_to_stop')}<b id="mic-timer">${rec.seconds ?? 0}s</b>` : phase === 'working' ? t('transcribing') : t('tap_speak_long')}</p>
    <p class="live">${esc(rec?.live || '')}</p>` : `<div class="banner warn" style="margin:18px 0 0">${icon('microphone-slash')}<span>${t('no_mic')}</span></div>`}
    <div class="speak-alt">
      <form class="type-form" data-form="type">
        <div class="row-in"><textarea name="text" rows="1" maxlength="1500" placeholder="${esc(t('type_instead'))}…" aria-label="${t('type_instead')}"></textarea><button class="send" type="submit" aria-label="${t('understand')}">${icon('arrow-up')}</button></div>
      </form>
      <label class="alt-row ${keys.sarvam ? '' : 'disabled'}"><span class="ico">${icon('whatsapp-logo', 'fill')}</span><div><b>${t('voice_note')}</b><small>${keys.sarvam ? t('voice_note_hint') : t('voice_note_needs_key')}</small></div>
        <input type="file" accept="audio/*,.ogg,.opus,.m4a,.mp3,.aac,.amr,.wav" data-action="upload" hidden ${keys.sarvam ? '' : 'disabled'}></label>
      ${S.me.kitchen.is_demo ? sampleNotes() : ''}
    </div>
  </section>
  ${S.history?.length ? `<h2 class="sec-title">${t('recent')}</h2><ul class="history">${S.history.map(historyItem).join('')}</ul>` : ''}`;
}

// Demo kitchens only: written sample voice notes so anyone (judges running without keys)
// can walk the forwarded-note path — ambiguous name, missing sender, multi-day cancel.
const SAMPLE_NOTES = [
  { from: 'Neha', secs: 9, text: 'Aunty namaste, Neha bol rahi hoon. Kal aur parson lunch mat bhejna, office trip hai.' },
  { from: null, secs: 5, text: 'Hi aunty, kal dinner mein do roti extra bhej dena please' },
  { from: 'Rohit', secs: 6, text: 'Aunty Rohit bol raha hoon, kal ka dinner cancel kar dena' },
];
function sampleNotes() {
  return `<div class="samples"><div class="samples-head"><b>${t('sample_notes')}</b><small>${t('sample_hint')}</small></div>
    ${SAMPLE_NOTES.map((n, i) => `<button class="wa-note" data-action="sample-note" data-i="${i}">
      <span class="wa-play">${icon('waveform', 'bold')}</span>
      <span class="wa-body"><b>${n.from ? esc(n.from) : t('unknown_number')}<em>0:0${n.secs}</em></b><span class="wa-text">“${esc(n.text)}”</span></span>
    </button>`).join('')}</div>`;
}

function historyItem(e) {
  const time = new Date(e.at).toLocaleString('en-IN', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short', hour12: false });
  let what = esc(e.kind);
  const rowsText = (list) => (list || []).map(a => `${esc(a.name)} · ${shortDate(a.date)} ${mealName(a.meal)}: ${a.before.dabbas}→${a.after.dabbas} ${t('dabba')}${a.before.extra !== a.after.extra ? `, ${t('roti')} ${signed(a.before.extra)}→${signed(a.after.extra)}` : ''}${(a.after.note ?? null) !== (a.before.note ?? null) ? ` · “${esc(a.after.note || t('note_removed'))}”` : ''}${a.needs_check ? ' ⚠' : ''}`).join('<br>') || t('nothing_changed');
  if (e.kind === 'changes_applied') what = rowsText(e.detail.applied);
  if (e.kind === 'change_undone') what = `<b>${t('undone')}</b><br>${rowsText(e.detail.applied)}`;
  // a saved change can be taken back from history too (the server refuses if it changed again since)
  const undoBtn = e.kind === 'changes_applied' && e.detail.applied?.length && !e.detail.undone_by && e.detail.applied.every(a => a.rev != null)
    ? `<button class="btn small" data-action="undo" data-id="${e.id}">${icon('arrow-u-up-left', 'bold')}<span>${t('undo')}</span></button>` : '';
  if (e.kind === 'packed') what = `${esc(e.detail.name)} · ${shortDate(e.detail.date)} ${mealName(e.detail.meal)} — ${t('packed')}`;
  if (e.kind === 'checked') what = `${esc(e.detail.name)} — ${t('checked')}`;
  if (e.kind === 'customer_added') what = `${t('new_customer')}: ${esc(e.detail.name)}`;
  if (e.kind === 'packer_joined') what = `${t('packers')}: + ${esc(e.detail.name)}`;
  if (e.kind === 'packer_removed') what = `${t('packers')}: − ${esc(e.detail.name)}`;
  if (e.kind === 'customer_removed') what = `− ${esc(e.detail.name)}`;
  if (e.kind === 'customer_updated') what = `${t('edit')}: ${esc(e.detail.name)}`;
  if (e.kind === 'contacts_imported') what = `+ ${(e.detail.added || []).length} ${t('nav_customers')}`;
  const ic = { voice: 'microphone', voice_note: 'whatsapp-logo', browser_mic: 'microphone', typed: 'keyboard', tap: 'hand-tap', form: 'pencil-simple', invite: 'key', contacts: 'address-book' }[e.source] || 'dot';
  return `<li><span class="h-ico">${icon(ic, 'regular')}</span><div>${what}${e.transcript ? `<q>${esc(e.transcript)}</q>` : ''}<small>${esc(e.actor)} · ${time}${e.detail?.undone_by ? ` · ${t('undone')}` : ''}</small>${undoBtn}</div></li>`;
}

function viewLedger() {
  const L = S.ledger;
  if (!L) return `<p class="empty">…</p>`;
  const [y, m] = L.month.split('-').map(Number);
  const prev = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}`;
  const next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`;
  const rupee = (n) => `${n < 0 ? '−' : n > 0 ? '+' : ''}₹${Math.abs(n).toLocaleString('en-IN')}`;
  const skippedAll = L.rows.reduce((s, r) => s + r.skipped, 0);
  const monthName = shortDate(`${L.month}-01`).split(' ')[1];
  const rows = [...L.rows].sort((a, b) => a.adjustment - b.adjustment || a.name.localeCompare(b.name));
  return `
  <section class="hero ledger-total">
    <p class="label"><span class="ml">${t('month_adjust')}<b>${monthName} ${y}</b></span><span class="month-nav"><button class="btn icon soft" data-action="month" data-month="${prev}" aria-label="${t('prev_month')}">${icon('caret-left')}</button><button class="btn icon soft" data-action="month" data-month="${next}" aria-label="${t('next_month')}">${icon('caret-right')}</button></span></p>
    <div class="big"><b style="font-size:84px">${rupee(L.total_adjustment)}</b></div>
  </section>
  <div class="duo">
    <div class="card"><small>${icon('receipt', 'regular')}${t('bill')}</small><b>₹${L.total_bill.toLocaleString('en-IN')}</b><em>${t('total')}</em></div>
    <div class="card"><small>${icon('prohibit', 'regular')}${t('skipped')}</small><b>${skippedAll}</b><em>${t('ledger_note')}</em></div>
  </div>
  <h2 class="sec-title">${t('nav_customers')}<small>${L.rows.length}</small></h2>
  ${findBox(L.rows.length)}
  <ul class="ledger">${rows.map(r => `
    <li><details><summary>
      <span class="lid" ${r.skipped ? 'data-state="cut"' : ''}>${initial(r.name)}</span>
      <div class="t"><b>${esc(r.name)}</b><small>${r.skipped} ${t('skipped_short')}${r.added ? ` · +${r.added}` : ''}${r.extra_roti ? ` · +${r.extra_roti} ${t('roti')} (₹${r.roti_charge})` : ''} · ₹${r.price} ${t('per_meal')}</small></div>
      <span class="amt ${r.adjustment < 0 ? 'neg' : r.adjustment > 0 ? 'pos' : 'zero'}">${r.adjustment ? rupee(r.adjustment) : '₹0'}</span>
    </summary>
    <div class="more"><span>${t('bill')}: ₹${r.bill.toLocaleString('en-IN')}${r.price ? '' : ` · ${t('price_missing')}`}</span>
    ${r.skip_dates.length ? `<span>${r.skip_dates.map(s => { const [d, meal] = s.split(' '); return `${shortDate(d)} ${mealName(meal)}`; }).join(' · ')}</span>` : ''}</div>
    </details></li>`).join('')}</ul>`;
}

function viewCustomers() {
  const list = S.customers;
  if (!list) return `<p class="empty">…</p>`;
  const contactsOk = 'contacts' in navigator && 'ContactsManager' in window;
  return `
  <div class="actions-grid cust-actions">
    <button class="action-tile hot" data-action="add-by-voice">${icon('microphone', 'fill')}${t('add_by_voice')}</button>
    <button class="action-tile" data-action="add-customer-form">${icon('user-plus', 'regular')}${t('add_customer')}</button>
    <button class="action-tile" data-action="import-contacts" ${contactsOk ? '' : 'disabled'}>${icon('address-book', 'regular')}${t('import_contacts')}</button>
  </div>
  ${contactsOk ? '' : `<p class="muted small pad">${t('import_contacts_na')}</p>`}
  <h2 class="sec-title">${t('nav_customers')}<small>${list.length}</small></h2>
  ${findBox(list.length)}
  <ul class="rows">${list.map(c => `
    <li class="row"><span class="lid">${initial(c.name)}</span><div class="t"><b>${esc(c.name)}</b>
      <small>${[c.lunch ? `${mealName('lunch')} ${c.lunch}` : '', c.dinner ? `${mealName('dinner')} ${c.dinner}` : ''].filter(Boolean).join(' · ')}${c.extra_lunch || c.extra_dinner ? ` · +${Math.max(c.extra_lunch, c.extra_dinner)} ${t('roti')}` : ''}</small>${noteChip(c.note)}</div>
      <div class="v"><b>₹${c.price}</b><small>${t('per_meal')}</small></div>
      <div class="acts"><button class="icon-btn" data-action="edit-customer" data-id="${c.id}" aria-label="${t('edit')}">${icon('pencil-simple', 'regular')}</button></div></li>`).join('')}</ul>`;
}

function viewMore() {
  const inv = S.invite;
  return `
  <section class="settings">
    ${S.me.kitchen.is_demo ? `<div class="banner info" style="margin:0">${icon('info')}<span>${t('demo_note')}</span></div>
    <button class="btn" data-action="demo-reset">${icon('arrow-counter-clockwise', 'regular')}<span>${t('demo_reset')}</span></button>` : ''}
    <div class="card"><h3>${icon('translate', 'regular')}${t('language')}</h3>
      <div class="seg wide">${LANGS.map(l => `<button class="${lang() === l.id ? 'on' : ''}" data-action="set-lang" data-lang="${l.id}">${l.label}</button>`).join('')}</div>
      <p class="muted small" style="margin-top:10px">${t('pick_lang_note')}</p></div>
    <div class="card"><h3>${icon('circle-dashed', 'regular')}${t('roti_per_dabba')}</h3>
      ${[['roti_lunch', mealName('lunch')], ['roti_dinner', mealName('dinner')]].map(([k, label]) => `
      <div class="stepper"><span>${label}</span><div class="ctl"><button data-action="roti" data-k="${k}" data-delta="-1" aria-label="${label} −">${icon('minus')}</button><b>${S.me.kitchen[k]}</b><button data-action="roti" data-k="${k}" data-delta="1" aria-label="${label} +">${icon('plus')}</button></div></div>`).join('')}
      <div class="stepper"><span>${t('roti_price')}</span><div class="ctl"><button data-action="roti" data-k="roti_price" data-delta="-1" aria-label="${t('roti_price')} −">${icon('minus')}</button><b>₹${S.me.kitchen.roti_price}</b><button data-action="roti" data-k="roti_price" data-delta="1" aria-label="${t('roti_price')} +">${icon('plus')}</button></div></div>
      <p class="muted small" style="margin-top:8px">${t('roti_price_note')}</p></div>
    <div class="card"><h3>${icon('users', 'regular')}${t('packers')}</h3>
      <ul class="plain">${(S.packers || []).map(p => `<li><span style="display:flex;gap:10px;align-items:center"><span class="lid" style="width:34px;height:34px;font-size:13px">${initial(p.name)}</span>${esc(p.name)}</span><button class="btn small" data-action="revoke" data-id="${p.id}">${t('remove')}</button></li>`).join('') || `<li class="muted small">${t('no_packers')}</li>`}</ul>
      ${inv ? `
        <div class="invite">
          <p class="muted">${esc(inv.packer_name)}</p>
          <p class="invite-code">${inv.code}</p>
          <p class="muted small">${t('code_valid')}</p>
          <a class="btn primary wide" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`DabbaDesk packing list: ${location.origin}/join?k=${inv.kitchen}&c=${inv.code}\nCode: ${inv.code}`)}">${icon('whatsapp-logo', 'fill')}<span>${t('send_whatsapp')}</span></a>
        </div>` : `
        <form class="inline-form" data-form="invite"><input name="name" placeholder="${t('packer_name')}" maxlength="40"><button class="btn primary" type="submit"><span>${t('make_code')}</span></button></form>`}
    </div>
    <div class="card"><h3>${icon('clock-counter-clockwise', 'regular')}${t('history')}</h3>
      <ul class="history" style="padding:0">${(S.history || []).slice(0, 30).map(historyItem).join('')}</ul></div>
    <button class="btn wide soft" data-action="logout">${icon('sign-out')}${t('logout')}</button>
  </section>
  <p class="meta-line">speech: ${S.me.keys.sarvam ? 'sarvam saaras:v4' : 'browser / typing'} · parser: ${S.me.keys.parser}</p>`;
}

// ---------------- voice capture ----------------
const MAX_SECONDS = 28;
let meter = null;
// ---- the flame ring on the speak screen, seen from above: 24 gas jets around the burner ----
// idle = short jets like the old ring; speaking = jets lick outward, brighter, with a warm glow; working = the ring turns
const JETS = 36;
const jetSeed = Array.from({ length: JETS }, (_, i) => ({ k: 0.75 + ((i * 7919) % 50) / 100, p: i * 1.7 + ((i * 31) % 7) }));
let flameRaf = 0;
function startFlameRing() { if (!flameRaf) flameRaf = requestAnimationFrame(drawFlameRing); }
function drawFlameRing(ts) {
  const cv = document.querySelector('.flame-cv');
  if (!cv) { flameRaf = 0; return; }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = cv.clientWidth;
  if (!W) { flameRaf = requestAnimationFrame(drawFlameRing); return; }
  if (cv.width !== Math.round(W * dpr)) { cv.width = cv.height = Math.round(W * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, W);
  const phase = S.recording?.phase;
  const lvl = phase === 'working' ? 0.2 : flameLevel.cur;
  const t = still ? 0 : ts / 1000;
  const c = W / 2, base = W * 0.33;                    // jets start where the old ring began
  const spin = phase === 'working' && !still ? t * 2.4 : 0;

  // warm glow inside the disc, grows with the voice
  const glow = g.createRadialGradient(c, c, base * 0.6, c, c, W / 2);
  glow.addColorStop(0, 'rgba(255,140,40,0)'); glow.addColorStop(0.55, `rgba(255,120,30,${0.06 + lvl * 0.3})`); glow.addColorStop(1, 'rgba(255,90,20,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, W);

  g.globalCompositeOperation = 'lighter';
  // the burner rim the jets come out of
  g.beginPath(); g.arc(c, c, base, 0, Math.PI * 2);
  g.lineWidth = W * 0.022; g.strokeStyle = `rgba(255,110,30,${0.45 + lvl * 0.4})`; g.stroke();
  for (let i = 0; i < JETS; i++) {
    const s = jetSeed[i];
    const flick = still ? 1 : 0.85 + 0.1 * Math.sin(t * 9.3 + s.p) + 0.07 * Math.sin(t * 17.1 + s.p * 2.1);
    const h = (W * 0.085 + lvl * W * 0.075 * s.k) * flick;  // idle ≈ the old ring's width; loud reaches the rim
    const w = W * 0.034 * (1 + lvl * 0.25);
    const sway = still ? 0 : Math.sin(t * 3.1 + s.p) * w * (0.12 + lvl * 0.3);
    g.save();
    g.translate(c, c); g.rotate((i / JETS) * Math.PI * 2 + spin); g.translate(0, -base);
    const jet = (hh, ww) => {
      g.beginPath(); g.moveTo(-ww / 2, 0);
      g.bezierCurveTo(-ww * 0.75, -hh * 0.4, -ww * 0.3 + sway * 0.5, -hh * 0.8, sway * (hh / h), -hh);
      g.bezierCurveTo(ww * 0.3 + sway * 0.5, -hh * 0.8, ww * 0.75, -hh * 0.4, ww / 2, 0);
      g.closePath();
    };
    const outer = g.createLinearGradient(0, 0, 0, -h);
    outer.addColorStop(0, `rgba(255,${120 + lvl * 30},40,0.95)`);
    outer.addColorStop(0.45, `rgba(255,${170 + lvl * 40},60,${0.75 + lvl * 0.2})`);
    outer.addColorStop(1, 'rgba(255,210,110,0)');
    jet(h, w); g.fillStyle = outer; g.fill();
    const core = g.createLinearGradient(0, 0, 0, -h * 0.5);
    core.addColorStop(0, `rgba(255,236,190,${0.7 + lvl * 0.3})`); core.addColorStop(1, 'rgba(255,220,150,0)');
    jet(h * 0.5, w * 0.45); g.fillStyle = core; g.fill();
    g.restore();
  }
  g.globalCompositeOperation = 'source-over';
  flameRaf = still && !phase ? 0 : requestAnimationFrame(drawFlameRing);
}
// One smoothed level for the flame: rises fast, falls slowly, like a gas knob
const flameLevel = { cur: 0, target: 0, raf: 0, synth: 0 };
function flameLoop() {
  const f = flameLevel;
  if (f.synth > 0) { f.target = Math.max(f.target, f.synth * (0.5 + 0.4 * Math.random())); f.synth *= 0.965; if (f.synth < 0.05) f.synth = 0; }
  f.cur += (f.target - f.cur) * (f.target > f.cur ? 0.45 : 0.1);
  if (!meter) f.target *= 0.9; // browser speech has no audio level: let it settle when nothing new is heard
  document.querySelectorAll('.flame').forEach(el => el.style.setProperty('--lvl', f.cur.toFixed(3)));
  f.raf = requestAnimationFrame(flameLoop);
}
function startFlame() { if (!flameLevel.raf) flameLevel.raf = requestAnimationFrame(flameLoop); }
function stopFlame() {
  cancelAnimationFrame(flameLevel.raf); Object.assign(flameLevel, { cur: 0, target: 0, raf: 0, synth: 0 });
  document.querySelectorAll('.flame').forEach(el => el.style.setProperty('--lvl', 0));
}
async function toggleMic() {
  if (S.recording?.phase === 'listening') return stopMic();
  if (S.me.keys.sarvam) return startRecorder();
  return startBrowserRecognition();
}

function startMeter(stream) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const an = ctx.createAnalyser(); an.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const tick = () => {
      an.getByteTimeDomainData(buf);
      let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      flameLevel.target = Math.min(1, Math.max(0, (peak - 4) / 56)); // ignore room hiss
      meter.raf = requestAnimationFrame(tick);
    };
    meter = { ctx, raf: requestAnimationFrame(tick) };
    startFlame();
  } catch { meter = null; }
}
function stopMeter() {
  if (!meter) return;
  cancelAnimationFrame(meter.raf); meter.ctx.close().catch(() => {}); meter = null;
  stopFlame();
}

async function startRecorder() {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch { return toast(t('no_mic'), 'bad'); }
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(x => MediaRecorder.isTypeSupported(x)) || '';
  const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const chunks = [];
  recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
  recorder.onstop = async () => {
    stream.getTracks().forEach(tr => tr.stop());
    stopMeter();
    clearInterval(S.recording?.timer);
    S.recording = { phase: 'working' }; renderView();
    const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
    await transcribeAndParse(blob, 'voice');
  };
  S.recording = { phase: 'listening', recorder, seconds: 0 };
  S.recording.timer = setInterval(() => {
    S.recording.seconds += 1;
    const el = document.getElementById('mic-timer'); if (el) el.textContent = `${S.recording.seconds}s`;
    if (S.recording.seconds >= MAX_SECONDS) stopMic();
  }, 1000);
  recorder.start();
  renderView();
  startMeter(stream);
}

function startBrowserRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast(t('no_mic'), 'bad');
  const rec = new SR();
  rec.lang = lang() === 'en' ? 'en-IN' : 'hi-IN';
  rec.interimResults = true; rec.continuous = true;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += `${e.results[i][0].transcript} `; else interim += e.results[i][0].transcript;
    }
    S.recording.live = (finalText + interim).trim();
    const el = document.querySelector('.live'); if (el) el.textContent = S.recording.live;
    flameLevel.synth = 1;
  };
  rec.onsoundstart = () => { flameLevel.synth = Math.max(flameLevel.synth, 0.6); };
  rec.onerror = (e) => { if (e.error !== 'aborted') toast(`${t('no_mic')} (${e.error})`, 'bad'); };
  rec.onend = async () => {
    stopFlame();
    clearInterval(S.recording?.timer);
    const text = (S.recording?.live || finalText).trim();
    S.recording = null; renderView();
    if (text) await parseText(text, 'browser_mic');
  };
  S.recording = { phase: 'listening', recognizer: rec, seconds: 0, live: '' };
  S.recording.timer = setInterval(() => { S.recording.seconds += 1; const el = document.getElementById('mic-timer'); if (el) el.textContent = `${S.recording.seconds}s`; if (S.recording.seconds >= MAX_SECONDS) stopMic(); }, 1000);
  rec.start();
  renderView();
  startFlame();
}

function stopMic() {
  const r = S.recording;
  if (!r) return;
  if (r.recorder && r.recorder.state !== 'inactive') r.recorder.stop();
  if (r.recognizer) r.recognizer.stop();
}

async function transcribeAndParse(blob, source) {
  S.busy = true;
  try {
    const { transcript } = await api('/api/stt', { method: 'POST', raw: blob, type: blob.type || 'audio/webm' });
    S.recording = null; renderView();
    await parseText(transcript, source);
  } catch (e) {
    S.recording = null; renderView();
    toast(e.message, 'bad');
  } finally { S.busy = false; }
}

async function handleSharedAudio() {
  try {
    const cache = await caches.open('dd-share');
    const res = await cache.match('/shared-audio');
    if (!res) return;
    await cache.delete('/shared-audio');
    const blob = await res.blob();
    S.view = 'speak'; render(); await loadView();
    toast(t('shared_received'));
    S.recording = { phase: 'working' }; renderView();
    await transcribeAndParse(blob, 'voice_note');
  } catch { /* no shared file */ }
}

// ---------------- parsing + change card ----------------
async function parseText(text, source) {
  S.busy = true;
  try {
    prefetchCustomers();
    const p = await api('/api/parse', { method: 'POST', body: { text, date: S.date, meal: S.meal } });
    S.proposal = { ...p, source };
    renderSheet();
  } catch (e) { toast(e.message, 'bad'); }
  finally { S.busy = false; }
}

function opText(ch) {
  const parts = [];
  if (ch.dabbas?.op === 'set') parts.push(ch.dabbas.value === 0 ? `${ch.meals.map(mealName).join(' + ')} ${t('op_cancel')}` : `${ch.dabbas.value} ${t('dabbe')}`);
  if (ch.dabbas?.op === 'default') parts.push(t('op_default'));
  if (ch.dabbas?.op === 'add') parts.push(`+${ch.dabbas.value} ${t('dabba_extra')}`);
  if (ch.extra?.op === 'add') parts.push(rotiTxt(ch.extra.value));
  if (ch.extra?.op === 'set') parts.push(`${t('op_extra_set')} ${ch.extra.value}`);
  if (ch.extra?.op === 'total') parts.push(`${t('op_total')} ${ch.extra.value} ${t('roti')}`);
  if (ch.note?.op === 'clear') parts.push(t('note_removed'));
  else if (ch.note?.value) parts.push(`“${ch.note.value}”`);
  return parts.join(' · ');
}
const ISSUE_TEXT = () => ({ date: t('issue_date'), date_past: t('issue_date'), date_range: t('issue_date'), meal: t('issue_meal'), quantity: t('issue_quantity'), extra_below_zero: t('issue_below_zero'), note: t('issue_note'), no_dabba: t('issue_no_dabba'), not_taken: t('issue_not_taken'), not_in_plan_add: t('issue_not_in_plan_add') });
function changeState(ch) {
  const r = ch.rows[0];
  if (!r) return null;
  if (ch.rows.every(x => x.before.dabbas === x.after.dabbas && x.before.extra === x.after.extra && (x.before.note ?? null) === (x.after.note ?? null))) return null;   // already so
  if (r.after.dabbas < r.before.dabbas) return 'cut';
  if (r.after.dabbas === r.before.dabbas && (r.after.roti ?? 0) < (r.before.roti ?? 0)) return 'cut';   // fewer roti
  return 'add';
}
function deltaHtml(ch) {
  if (!ch.rows.length) return '';
  // several days/meals: show the total before → after, so "2 → 0" reads the same as a single day
  const sum = (k, side) => ch.rows.reduce((n, x) => n + x[side][k], 0);
  const r = ch.rows.length === 1 ? ch.rows[0]
    : { before: { dabbas: sum('dabbas', 'before'), extra: sum('extra', 'before') }, after: { dabbas: sum('dabbas', 'after'), extra: sum('extra', 'after') } };
  const st = changeState(ch) === 'cut' ? 'c-cut' : 'c-add';
  if (r.before.dabbas !== r.after.dabbas) return `<span class="delta"><s>${r.before.dabbas}</s>${icon('arrow-right', 'regular')}<span class="${st}">${r.after.dabbas}</span></span>`;
  // roti change: show roti in the dabba ("6 → 2 roti"), not the offset from normal
  if (r.before.extra !== r.after.extra) {
    const rb = ch.rows.reduce((n, x) => n + (x.before.roti ?? 0), 0), ra = ch.rows.reduce((n, x) => n + (x.after.roti ?? 0), 0);
    return `<span class="delta"><s>${rb}</s>${icon('arrow-right', 'regular')}<span class="${ra < rb ? 'c-cut' : 'c-add'}">${ra}</span><small>${t('roti')}</small></span>`;
  }
  const changed = ch.rows.filter(x => x.before.dabbas !== x.after.dabbas || x.before.extra !== x.after.extra || (x.before.note ?? null) !== (x.after.note ?? null)).length;
  if (changed && ch.rows.length === 1) return `<span class="delta c-add" aria-label="${t('note')}">${icon('note-pencil', 'regular')}</span>`;
  // e.g. kal 2 → 1 and parson 0 → 1: totals are equal but days do change — say how many
  if (changed) return `<span class="delta">${changed} ${t('changes_word')}</span>`;
  return `<span class="delta muted">${t('already')}</span>`;
}

// After a sheet re-render, put focus back on the same control (date, meal, customer pick) instead of the sheet.
function focusKey(el) {
  if (!el?.closest?.('#sheet') || !el.dataset) return null;
  const a = el.dataset.action || (el.name ? `name:${el.name}` : null);
  return a ? { a, i: el.dataset.i ?? null, meal: el.dataset.meal ?? null } : null;
}
function restoreFocus(key) {
  if (!key) return;
  const sel = key.a.startsWith('name:') ? `#sheet [name="${key.a.slice(5)}"]` : `#sheet [data-action="${key.a}"]${key.i != null ? `[data-i="${key.i}"]` : ''}${key.meal ? `[data-meal="${key.meal}"]` : ''}`;
  document.querySelector(sel)?.focus({ preventScroll: true });
}

function renderSheet() {
  const keep = focusKey(document.activeElement);
  try { renderSheetInner(); } finally { restoreFocus(keep); }
}

function renderSheetInner() {
  const P = S.proposal;
  const sheet = document.getElementById('sheet');
  if (!P) { sheet.hidden = true; sheet.innerHTML = ''; return; }
  const today = P.today || S.me.today;
  let body = '';
  if (P.intent === 'changes') body = P.changes.map((ch, i) => changeBlock(ch, i, today)).join('');
  if (P.intent === 'add_customer') {
    const nc = P.new_customer;
    body = `<div class="change"><div class="nc-grid">
      <div class="ask">${icon('user-plus', 'bold')}${t('new_customer')}</div>
      <label>${t('name')}<input data-nc="name" value="${esc(nc.name)}" maxlength="60"></label>
      <div class="seg wide">${['lunch', 'dinner'].map(m => `<button class="${nc[m] ? 'on' : ''}" data-action="nc-meal" data-meal="${m}">${mealName(m)}</button>`).join('')}</div>
      <div class="two"><label>${t('extra_roti')}<input data-nc="extra" type="number" inputmode="numeric" min="0" max="20" value="${nc.extra}"></label>
      <label>${t('price_per_meal')}<input data-nc="price" type="number" inputmode="numeric" min="0" max="5000" value="${nc.price ?? ''}" class="${nc.price_missing ? 'need' : ''}"></label></div>
      ${nc.price_missing ? `<p class="issue">${icon('warning')}${t('price_missing')}</p>` : ''}
      ${nc.issues.includes('duplicate') ? `<p class="issue warn">${icon('warning')}${esc(nc.name)} ✓</p>` : ''}</div></div>`;
  }
  if (P.intent === 'no_change') body = `<div class="banner info" style="margin:0">${icon('check-circle')}<span>${t('no_change_msg')}</span></div>`;
  if (P.intent === 'unclear') {
    // say WHY it asks, so she knows how to say it again
    const why = { correction: 'q_correction', question: 'q_question', unsure: 'q_unsure', date: 'q_date', two_names: 'q_two_names', who: 'q_who', item: 'q_item', plan: 'q_plan' }[P.question];
    body = `<div class="banner warn" style="margin:0">${icon('question')}<span>${t(why || 'unclear_msg')}</span></div>`;
  }
  const spoken = ['voice', 'voice_note', 'browser_mic'].includes(P.source);
  const actionable = ['changes', 'add_customer'].includes(P.intent);
  sheet.innerHTML = `
  <div class="sheet" role="dialog" aria-modal="true">
    <div class="grab"></div>
    <div class="sheet-head"><h3>${P.source === 'voice_note' ? `${icon('whatsapp-logo', 'fill')}${t('note_said')}` : spoken ? `<span class="wave"><i style="height:6px"></i><i style="height:12px"></i><i style="height:8px"></i><i style="height:14px"></i><i style="height:5px"></i></span>${t('you_said')}` : `${icon('keyboard', 'regular')}${P.parser === 'form' ? t('new_customer') : t('you_typed')}`}</h3>
      <button class="btn icon soft" data-action="close-sheet" aria-label="${t('cancel')}">${icon('x')}</button></div>
    ${P.parser === 'form' ? '' : `<form data-form="reparse" class="heard">
      <textarea name="text" rows="1" class="${(P.text || '').length > 70 ? 'long' : ''}" aria-label="${t('heard')}">${esc(P.text)}</textarea>
      <div class="heard-meta"><span>${parserLabel(P)}</span><button type="submit">${icon('arrows-clockwise')}${t('reparse')}</button></div>
    </form>`}
    ${body}
    <div class="sheet-actions ${actionable ? '' : 'single'}">
      <button class="btn" data-action="close-sheet">${actionable ? t('no_btn') : t('done')}</button>
      ${actionable ? `<button class="btn primary" data-action="confirm" ${P.ready ? '' : 'disabled'}>${icon('check')}<span>${t('yes_confirm')}</span></button>` : ''}
    </div>
  </div>`;
  sheet.hidden = false;
  fitHeard();
}

// the sentence she said must be fully visible, never clipped inside a 2-row box
function fitHeard() {
  const ta = document.querySelector('#sheet .heard textarea');
  if (!ta) return;
  if (CSS.supports?.('field-sizing', 'content')) return; // the browser grows it, including with large phone fonts
  ta.style.height = 'auto';
  ta.style.height = `${ta.scrollHeight}px`;
}

function parserLabel(P) {
  if (P.sample) return `${t('sample_label')} · ${P.parser === 'rules' ? t('via_rules') : t('via_ai')}`;
  if (P.parser === 'rules') return P.fallback_reason ? t('via_rules_fallback') : t('via_rules');
  const name = { anthropic: 'Claude', gemini: 'Gemini', openai: 'OpenAI', sarvam: 'Sarvam' }[P.parser] || P.parser;
  return `${t('via_ai')} · ${esc(name)}`;
}

function changeBlock(ch, i, today) {
  const issues = ch.issues.filter(x => !x.startsWith('customer'));
  const st = changeState(ch);
  const head = ch.customer
    ? `<div class="main"><span class="lid" ${st ? `data-state="${st}"` : ''}>${initial(ch.customer.name)}</span><div class="t"><b>${esc(ch.customer.name)}</b><small>${esc(opText(ch))}</small></div>${deltaHtml(ch)}</div>`
    : `<div class="who-pick"><p class="ask">${icon('question', 'fill')}${ch.candidates.length ? `${t('which_one')} “${esc(ch.who)}”` : ch.who ? `“${esc(ch.who)}” ${t('not_in_list')}` : t('who')}</p>
        ${ch.candidates.length ? `<div class="chips">${ch.candidates.map(c => `<button class="chip" data-action="pick-who" data-i="${i}" data-id="${c.id}">${esc(c.name)}</button>`).join('')}</div>`
        : `<select data-action="pick-who-select" data-i="${i}"><option value="">${t('pick_customer')}…</option>${(S.customerList || []).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>`}
        <p class="muted small" style="margin-top:8px">${esc(opText(ch))}</p></div>`;
  const rangeText = ch.start ? (ch.end && ch.end !== ch.start ? `${dateWords(ch.start, today)} → ${dateWords(ch.end, today)}` : dateWords(ch.start, today)) : '—';
  const packedWarn = ch.rows.some(r => r.packed && (r.before.dabbas !== r.after.dabbas || r.before.extra !== r.after.extra || (r.before.note ?? null) !== (r.after.note ?? null)));
  const previewLine = (r) => [
    r.before.dabbas !== r.after.dabbas ? `${r.before.dabbas}→${r.after.dabbas} ${t('dabba')}` : '',
    r.before.extra !== r.after.extra ? `${r.before.roti ?? signed(r.before.extra)}→${r.after.roti ?? signed(r.after.extra)} ${t('roti')}` : '',
    (r.before.note ?? null) !== (r.after.note ?? null) ? `“${r.after.note || t('note_removed')}”` : '',
  ].filter(Boolean).join(', ') || '=';
  const preview = ch.rows.length > 1 ? `<ul class="preview">${ch.rows.slice(0, 8).map(r => `<li>${shortDate(r.date)} ${mealName(r.meal)}: ${esc(previewLine(r))}${r.packed ? ' ⚠' : ''}</li>`).join('')}${ch.rows.length > 8 ? `<li>+${ch.rows.length - 8}…</li>` : ''}</ul>` : '';
  return `
  <div class="change ${ch.issues.length ? 'has-issue' : ''}">
    ${head}
    <p class="when">${icon('calendar-blank', 'regular')}<span>${esc(rangeText)} · ${ch.meals.map(mealName).join(' + ') || '—'}</span><button class="link" data-action="toggle-when" data-i="${i}">${t('change_it')}</button></p>
    <div class="edit-when" id="ew-${i}" ${ch._open ? '' : 'hidden'}>
      <div class="two"><label>${t('when')}<input type="date" data-action="ch-start" data-i="${i}" value="${ch.start || ''}" min="${today}"></label>
      <label>${t('to')}<input type="date" data-action="ch-end" data-i="${i}" value="${ch.end || ''}" min="${today}"></label></div>
      <div class="seg wide">${['lunch', 'dinner'].map(m => `<button class="${ch.meals.includes(m) ? 'on' : ''}" data-action="ch-meal" data-i="${i}" data-meal="${m}">${mealName(m)}</button>`).join('')}</div>
    </div>
    ${preview}
    ${packedWarn ? `<p class="issue warn">${icon('warning-circle', 'fill')}${t('will_flag')}</p>` : ''}
    ${issues.map(x => `<p class="issue">${icon('warning')}${ISSUE_TEXT()[x] || x}</p>`).join('')}
  </div>`;
}

function rawFromProposal(P) {
  return P.intent === 'add_customer'
    ? { intent: 'add_customer', new_customer: P.new_customer }
    : { intent: 'changes', changes: P.changes.map(ch => ({ who: ch.who, customer_id: ch.customer?.id, start: ch.start, end: ch.end, meals: ch.meals, dabbas: ch.dabbas, extra: ch.extra, note: ch.note })) };
}

async function reprepare() {
  const P = S.proposal;
  const open = P.changes?.map(c => c._open);
  const raw = rawFromProposal(P);
  const prepared = await api('/api/prepare', { method: 'POST', body: { raw } });
  S.proposal = { ...P, ...prepared, raw, text: P.text, parser: P.parser, source: P.source };
  S.proposal.changes?.forEach((c, i) => { c._open = open?.[i]; });
  renderSheet();
}

async function confirmProposal() {
  const P = S.proposal;
  if (!P || P.saving) return;
  P.saving = true; P.noteId ||= noteId();
  document.querySelectorAll('[data-action=confirm]').forEach(b => { b.disabled = true; });
  try {
    const res = await api('/api/apply', { method: 'POST', body: { raw: rawFromProposal(P), text: P.text, source: P.source, note_id: P.noteId } });
    S.proposal = null; renderSheet();
    if (res.added_customer) toast(`${t('saved')}: ${res.added_customer.name}`, 'ok');
    else if (!res.applied.length) toast(t('nothing_changed'));
    else {
      toast(`${t('saved')} · ${res.applied.length}${res.applied.some(a => a.needs_check) ? ` · ${t('needs_check')}` : ''}`, 'ok',
        res.event_id ? { label: t('undo'), run: () => undoSaved(res.event_id) } : null);
      if (['voice', 'voice_note', 'browser_mic'].includes(P.source)) readBack(res.applied);
      S.date = res.applied[0].date; S.meal = res.applied[0].meal;
    }
    S.view = res.added_customer ? 'customers' : 'board';
    S.customerList = null;
    render(); await loadView();
  } catch (e) {
    P.saving = false; toast(e.message, 'bad');
    document.querySelectorAll('[data-action=confirm]').forEach(b => { b.disabled = !P.ready; });
  }
}

// quick manual edit through the same pipeline
function quickEdit(customerId) {
  const row = S.board.meals[S.meal].rows.find(r => r.customer_id === customerId);
  const draft = { dabbas: row.dabbas, extra: row.extra, note: row.note || '' };
  const per = S.board.meals[S.meal].totals.roti_per_dabba ?? 4;
  S.quick = { customerId, draft };
  const sheet = document.getElementById('sheet');
  const draw = () => {
    sheet.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>
      <div class="sheet-head"><div style="display:flex;gap:12px;align-items:center"><span class="lid">${initial(row.name)}</span><div><b style="font:600 18px var(--text)">${esc(row.name)}</b><p class="muted small">${esc(dateWords(S.date, S.me.today))} · ${mealName(S.meal)}</p></div></div><button class="btn icon soft" data-action="close-sheet" aria-label="${t('cancel')}">${icon('x')}</button></div>
      <div class="stepper" style="margin-top:10px"><span>${t('dabbe')}</span><div class="ctl"><button data-action="q" data-k="dabbas" data-d="-1" aria-label="minus">${icon('minus')}</button><b>${draft.dabbas}</b><button data-action="q" data-k="dabbas" data-d="1" aria-label="plus">${icon('plus')}</button></div></div>
      <div class="stepper"><span>${t('roti')}<small class="muted" style="display:block;font-size:12px">${per} + ${t('extra_word')}</small></span><div class="ctl"><button data-action="q" data-k="extra" data-d="-1" aria-label="${t('roti')} −">${icon('minus')}</button><b>${signed(draft.extra)}</b><button data-action="q" data-k="extra" data-d="1" aria-label="${t('roti')} +">${icon('plus')}</button></div></div>
      ${row.standing_note ? `<p class="muted small" style="margin:6px 0 0">${t('always')}: ${esc(row.standing_note)}</p>` : ''}
      <label class="note-field">${t('note')}<input data-q-note value="${esc(draft.note)}" maxlength="80" placeholder="${esc(t('note_ph'))}"></label>
      <div class="sheet-actions"><button class="btn danger" data-action="q-skip">${t('op_cancel')}</button><button class="btn primary" data-action="q-save">${icon('check')}<span>${t('save')}</span></button></div></div>`;
    sheet.hidden = false;
  };
  S.quick.draw = draw; draw();
}

async function saveQuick(skip = false) {
  const q = S.quick;
  if (!q || q.saving) return;
  q.saving = true; q.noteId ||= noteId();
  const noteVal = (document.querySelector('[data-q-note]')?.value ?? q.draft.note).trim();
  const raw = { intent: 'changes', changes: [{ customer_id: q.customerId, start: S.date, end: S.date, meals: [S.meal], dabbas: { op: 'set', value: skip ? 0 : q.draft.dabbas }, extra: { op: 'set', value: skip ? 0 : q.draft.extra }, note: noteVal ? { op: 'set', value: noteVal } : { op: 'clear' } }] };
  try {
    const res = await api('/api/apply', { method: 'POST', body: { raw, source: 'typed', note_id: q.noteId } });
    S.quick = null; document.getElementById('sheet').hidden = true;
    toast(res.applied.length ? t('saved') : t('nothing_changed'), 'ok');
    await loadView();
  } catch (e) { q.saving = false; toast(e.message, 'bad'); }
}

// ---------------- read aloud ----------------
async function sunao() {
  if (S.speaking) return stopSpeech();   // the same button stops it
  const m = S.board.meals[S.meal];
  const L = lang();
  const when = relDay(S.date);
  const checks = m.rows.filter(r => r.needs_check);
  const pending = m.rows.filter(r => r.dabbas > 0 && !r.packed);
  let text;
  if (L === 'en') {
    text = `${when} ${S.meal}: ${m.totals.dabbas} dabbas, ${m.totals.roti} roti in total. `
      + (checks.length ? `Please check: ${checks.map(r => `${r.name}, now ${r.dabbas} dabba`).join('; ')}. ` : '')
      + (pending.length ? `Still to pack: ${pending.map(r => `${r.name} ${r.dabbas}${r.extra > 0 ? ` plus ${r.extra} roti` : r.extra < 0 ? `, ${-r.extra} roti less` : ''}${noteOf(r) ? `, note: ${noteOf(r)}` : ''}`).join(', ')}.` : 'Everything is packed.');
  } else {
    const meal = S.meal === 'lunch' ? 'लंच' : 'डिनर';
    const whenHi = { [t('today')]: 'आज', [t('tomorrow')]: 'कल', [t('day_after')]: 'परसों' }[when] || when;
    text = `${whenHi} ${meal}: कुल ${m.totals.dabbas} डब्बे, ${m.totals.roti} रोटी। `
      + (checks.length ? `ध्यान दीजिए: ${checks.map(r => `${r.name} का डब्बा बदला है, अब ${r.dabbas} डब्बा`).join('। ')}। ` : '')
      + (pending.length ? `अभी पैक करना है: ${pending.map(r => `${r.name} ${r.dabbas}${r.extra > 0 ? `, ${r.extra} रोटी एक्स्ट्रा` : r.extra < 0 ? `, ${-r.extra} रोटी कम` : ''}${noteOf(r) ? `, ध्यान दें: ${noteOf(r)}` : ''}`).join('; ')}।` : 'सब पैक हो गया।');
  }
  await speakText(text, L === 'en' ? 'en' : 'hi', { sunao: true });
}

// one voice at a time: a new read-aloud stops the old one, and a slow Sarvam reply that arrives after a newer tap is dropped
const speech = { audio: null, token: 0 };
const sunaoInner = () => `${icon(S.speaking ? 'stop' : 'speaker-high', 'fill')}<span>${S.speaking ? t('sunao_stop') : t('sunao')}</span>`;
function setSpeaking(on) {
  S.speaking = on;
  document.querySelectorAll('[data-action=sunao]').forEach(b => { b.innerHTML = sunaoInner(); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
}
function stopSpeech() {
  speech.token++;
  if (speech.audio) { speech.audio.pause(); speech.audio = null; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  setSpeaking(false);
}
async function speakText(text, l = 'hi', { quiet = false, sunao = false } = {}) {
  stopSpeech();
  const my = speech.token;
  if (sunao) setSpeaking(true);
  const done = () => { if (my === speech.token) { speech.audio = null; setSpeaking(false); } };
  try {
    if (!S.me?.keys?.sarvam) throw new Error('no key');
    const blob = await api('/api/tts', { method: 'POST', body: { text, lang: l } });
    if (my !== speech.token) return;   // stopped or replaced while Sarvam was preparing the voice
    const audio = new Audio(URL.createObjectURL(blob));
    speech.audio = audio; audio.onended = done; audio.onerror = done;
    await audio.play();
  } catch {
    if (my !== speech.token) return;
    if (!('speechSynthesis' in window)) { done(); if (!quiet) toast(text); return; }
    const u = new SpeechSynthesisUtterance(text); u.lang = l === 'en' ? 'en-IN' : 'hi-IN';
    u.onend = done; u.onerror = done;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
}

// short spoken confirmation after a spoken change (helps users who don't read the screen)
function readBack(applied) {
  if (!applied.length) return;
  const en = lang() === 'en';
  const byPerson = new Map();
  for (const a of applied) { const k = `${a.name}|${a.meal}`; if (!byPerson.has(k)) byPerson.set(k, a); }
  const parts = [...byPerson.values()].slice(0, 4).map(a => {
    const when = relDay(a.date);
    const whenHi = { [t('today')]: 'आज', [t('tomorrow')]: 'कल', [t('day_after')]: 'परसों' }[when] || shortDate(a.date);
    const meal = en ? a.meal : (a.meal === 'lunch' ? 'लंच' : 'डिनर');
    if (a.after.dabbas === 0) return en ? `${a.name}, ${when} ${meal} cancelled` : `${a.name}, ${whenHi} ${meal} बंद`;
    if (a.after.extra !== a.before.extra) { const d = a.after.extra - a.before.extra; return en ? `${a.name}, ${d > 0 ? d + ' extra' : -d + ' fewer'} roti` : `${a.name}, ${Math.abs(d)} रोटी ${d > 0 ? 'ज़्यादा' : 'कम'}`; }
    if ((a.after.note ?? null) !== (a.before.note ?? null)) return en ? `${a.name}, note: ${a.after.note || 'removed'}` : `${a.name}, नोट: ${a.after.note || 'हटा दिया'}`;
    return en ? `${a.name}, ${a.after.dabbas} dabbas` : `${a.name}, ${a.after.dabbas} डब्बे`;
  });
  const more = applied.some(a => a.needs_check) ? (en ? ' The packer will be asked to check.' : ' पैकर को चेक करने को बोल दिया।') : '';
  speakText(`${en ? 'Done.' : 'ठीक है।'} ${parts.join(en ? '. ' : '। ')}।${more}`.replace(/।\./g, '।'), en ? 'en' : 'hi', { quiet: true });
}

// ---------------- events ----------------
// Hold the mic in the bottom bar to talk straight away: recording starts after a short hold (the speak screen shows the
// flames), and letting go stops it and reads the note. A quick tap still just opens the speak screen.
const HOLD_MS = 300;
const hold = { timer: 0, active: false, until: 0 };
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.mic-nav') || S.recording || e.button > 0) return;
  clearTimeout(hold.timer);
  hold.timer = setTimeout(async () => {
    hold.active = true;
    if (S.view !== 'speak') { S.find = ''; S.view = 'speak'; render(); loadView(); }
    await toggleMic();
    if (!hold.active && S.recording?.phase === 'listening') stopMic();   // let go while the mic was still starting
  }, HOLD_MS);
});
const endHold = () => {
  clearTimeout(hold.timer);
  if (!hold.active) return;
  hold.active = false; hold.until = Date.now() + 600;   // swallow the click that follows the release
  if (S.recording?.phase === 'listening') stopMic();
};
window.addEventListener('pointerup', endHold);
window.addEventListener('pointercancel', endHold);
document.addEventListener('contextmenu', (e) => { if (e.target.closest('.mic-nav')) e.preventDefault(); });

document.addEventListener('click', async (e) => {
  if (Date.now() < hold.until && e.target.closest('.mic-nav')) return;
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'INPUT' || el.tagName === 'SELECT') return;
  const a = el.dataset.action;
  const P = S.proposal;
  switch (a) {
    case 'pick-lang': LS.set('dd_lang', el.dataset.lang); setLang(el.dataset.lang); if (S.me) { await api('/api/settings', { method: 'POST', body: { lang: el.dataset.lang } }).catch(() => {}); render(); loadView(); } else renderAuth(); break;
    case 'change-lang': renderLangPicker(); break;
    case 'set-lang': LS.set('dd_lang', el.dataset.lang); setLang(el.dataset.lang); await api('/api/settings', { method: 'POST', body: { lang: el.dataset.lang } }).catch(() => {}); render(); break;
    case 'auth-tab': S.authTab = el.dataset.tab; renderAuth(); break;
    case 'demo-reset': if (!confirm(t('demo_reset_q'))) break; // then falls through to a fresh demo kitchen
      S.view = 'board'; S.board = null; S.ledger = null; S.customers = null; S.find = ''; S.proposal = null;
    // eslint-disable-next-line no-fallthrough
    case 'demo': try { await api('/api/auth/demo', { method: 'POST', body: { lang: lang() } }); S.me = await api('/api/me'); S.date = S.me.today; await enterApp(); } catch (err) { toast(err.message, 'bad'); } break;
    case 'recovery-done': S.me = await api('/api/me'); await enterApp(); break;
    case 'logout': await api('/api/auth/logout', { method: 'POST' }).catch(() => {}); LS.set('dd_me', ''); LS.set('dd_board', ''); S.me = null; S.authTab = 'login'; document.body.classList.remove('has-nav'); renderAuth(); break;
    case 'undo': el.disabled = true; await undoSaved(Number(el.dataset.id)); break;
    case 'nav': if (S.recording) stopMic(); if (S.view !== el.dataset.view) S.find = ''; S.view = el.dataset.view; render(); await loadView(); if (S.view === 'speak') prefetchCustomers(); break;
    case 'date': S.date = el.dataset.date; S.find = ''; await loadView(); break;
    case 'meal': S.meal = el.dataset.meal; S.find = ''; renderView(); break;
    case 'pack': case 'check':
      if (!S.online) return toast(t('offline'), 'bad');
      {
        const row = S.board?.meals[S.meal].rows.find(r => r.customer_id === el.dataset.id);
        el.disabled = true;
        try { await api(`/api/${a}`, { method: 'POST', body: { customer_id: el.dataset.id, date: S.date, meal: S.meal, revision: row?.revision } }); await loadView(); }
        catch (err) { toast(err.message, 'bad'); if (err.status === 409 || err.code === 'customer') await loadView(); else el.disabled = false; }
      }
      break;
    case 'quick-edit': if (S.date < S.me.today) { toast(t('err_date_past'), 'bad'); break; } quickEdit(el.dataset.id); break;
    case 'q': { const k = el.dataset.k; const per = S.board?.meals[S.meal].totals.roti_per_dabba ?? 4; const n = document.querySelector('[data-q-note]'); if (n) S.quick.draft.note = n.value;
      S.quick.draft[k] = Math.max(k === 'dabbas' ? 0 : -per, Math.min(k === 'dabbas' ? 10 : 20, S.quick.draft[k] + Number(el.dataset.d))); S.quick.draw(); break; }
    case 'q-save': saveQuick(false); break;
    case 'q-skip': saveQuick(true); break;
    case 'sample-note': {
      const n = SAMPLE_NOTES[Number(el.dataset.i)];
      if (!n || S.busy) break;
      await parseText(n.text, 'voice_note');
      if (S.proposal) { S.proposal.sample = true; renderSheet(); }
      break;
    }
    case 'mic': if (!S.online) return toast(t('offline'), 'bad'); prefetchCustomers(); toggleMic(); break;
    case 'sunao': sunao(); break;
    case 'close-sheet': S.proposal = null; S.quick = null; document.getElementById('sheet').hidden = true; break;
    case 'confirm': confirmProposal(); break;
    case 'toggle-when': { const ch = P.changes[Number(el.dataset.i)]; ch._open = !ch._open; document.getElementById(`ew-${el.dataset.i}`).hidden = !ch._open; break; }
    case 'pick-who': { const ch = P.changes[Number(el.dataset.i)]; ch.customer = { id: el.dataset.id }; await reprepare(); break; }
    case 'ch-meal': { const ch = P.changes[Number(el.dataset.i)]; const m = el.dataset.meal; ch.meals = ch.meals.includes(m) ? ch.meals.filter(x => x !== m) : [...ch.meals, m]; await reprepare(); break; }
    case 'nc-meal': P.new_customer[el.dataset.meal] = P.new_customer[el.dataset.meal] ? 0 : 1; await reprepare(); break;
    case 'month': S.ledgerMonth = el.dataset.month; await loadView(); break;
    case 'roti': { const k = el.dataset.k || 'roti_lunch'; const n = Math.max(0, Math.min(k === 'roti_price' ? 200 : 20, S.me.kitchen[k] + Number(el.dataset.delta))); S.me = await api('/api/settings', { method: 'POST', body: { [k]: n } }); renderView(); break; }
    case 'revoke': await api(`/api/packers/${el.dataset.id}`, { method: 'DELETE' }); S.invite = null; await loadView(); break;
    case 'add-by-voice': S.view = 'speak'; render(); await loadView(); toast(t('add_by_voice_hint')); break;
    case 'add-customer-form': S.proposal = { intent: 'add_customer', text: '', parser: 'form', source: 'typed', ready: false, new_customer: { name: '', lunch: 1, dinner: 1, extra: 0, price: null, price_missing: true, issues: ['name'] } }; renderSheet(); break;
    case 'edit-customer': editCustomer(el.dataset.id); break;
    case 'remove-customer':
      // two taps: the first asks "Pakka hatao?", the second (within 4 s) removes
      if (el.dataset.armed !== '1') { el.dataset.armed = '1'; el.textContent = t('remove_confirm'); setTimeout(() => { if (el.isConnected) { el.dataset.armed = ''; el.textContent = t('remove'); } }, 4000); break; }
      await api(`/api/customers/${el.dataset.id}`, { method: 'DELETE' }).catch(err => toast(err.message, 'bad'));
      document.getElementById('sheet').hidden = true; S.customerList = null; await loadView(); break;
    case 'import-contacts': importContacts(); break;
    default: break;
  }
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  const a = el.dataset.action;
  if (a === 'date-input' && el.value) { S.date = el.value; await loadView(); }
  if (a === 'upload' && el.files?.[0]) { const f = el.files[0]; prefetchCustomers(); S.recording = { phase: 'working' }; renderView(); await transcribeAndParse(f, 'voice_note'); }
  if (a === 'pick-who-select' && el.value) { S.proposal.changes[Number(el.dataset.i)].customer = { id: el.value }; await reprepare(); }
  if (a === 'ch-start' || a === 'ch-end') {
    const ch = S.proposal.changes[Number(el.dataset.i)];
    if (a === 'ch-start') { ch.start = el.value; if (!ch.end || ch.end < el.value) ch.end = el.value; } else ch.end = el.value;
    await reprepare();
  }
  if (el.dataset.nc) {
    const nc = S.proposal.new_customer;
    nc[el.dataset.nc] = el.dataset.nc === 'name' ? el.value : (el.value === '' ? null : Number(el.value));
    await reprepare();
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const kind = form.dataset.form;
  if (['login', 'signup', 'recover', 'packer'].includes(kind)) return submitAuth(kind, form);
  if (kind === 'type') { const text = form.text.value.trim(); if (text) await parseText(text, 'typed'); }
  if (kind === 'reparse') { const text = form.text.value.trim(); const src = S.proposal?.source || 'typed'; if (text) await parseText(text, src); }
  if (kind === 'invite') { const inv = await api('/api/packers/invite', { method: 'POST', body: { name: form.name.value } }).catch(err => toast(err.message, 'bad')); if (inv) { S.invite = { ...inv, packersBefore: (S.packers || []).length }; renderView(); } }
  if (kind === 'edit-customer') {
    const d = Object.fromEntries(new FormData(form));
    try {
      await api(`/api/customers/${form.dataset.id}`, { method: 'PATCH', body: { name: d.name, lunch: Number(d.lunch), dinner: Number(d.dinner), extra_lunch: Number(d.extra), extra_dinner: Number(d.extra), price: Number(d.price), note: d.note ?? '' } });
      document.getElementById('sheet').hidden = true; S.customerList = null; await loadView();
    } catch (err) { toast(err.message, 'bad'); }
  }
});

// Enter in the type box submits (shift+enter = newline)
document.addEventListener('input', (e) => {
  if (e.target.matches?.('.heard textarea')) fitHeard();
  if (e.target.matches?.('[data-find]')) { S.find = e.target.value; applyFind(); }
});

// Sheet focus: move focus into the card when it opens, Escape closes it, focus returns afterwards.
{
  let returnTo = null, wasOpen = false;
  new MutationObserver(() => {
    const sheetEl = document.getElementById('sheet');
    const open = Boolean(sheetEl && !sheetEl.hidden);
    if (open && !sheetEl.contains(document.activeElement)) {
      if (!wasOpen) returnTo = document.activeElement;
      const box = sheetEl.querySelector('.sheet');
      if (box) { box.tabIndex = -1; box.focus({ preventScroll: true }); }
    } else if (!open && wasOpen && returnTo) {
      if (document.contains(returnTo)) returnTo.focus({ preventScroll: true });
      returnTo = null;
    }
    wasOpen = open;
  }).observe(document.getElementById('app'), { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
}

document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('li[data-action=quick-edit]')) { e.preventDefault(); e.target.click(); return; }
  if (e.key === 'Tab') {
    const sh = document.getElementById('sheet');
    if (sh && !sh.hidden) {
      const f = [...sh.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href]')].filter(x => x.offsetParent !== null);
      if (f.length) {
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && (document.activeElement === first || !sh.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !sh.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
      }
    }
  }
  if (e.key === 'Escape') { const sh = document.getElementById('sheet'); if (sh && !sh.hidden) { e.preventDefault(); S.proposal = null; S.quick = null; sh.hidden = true; return; } }
  if (e.key === 'Enter' && !e.shiftKey && e.target.matches('form[data-form=type] textarea')) { e.preventDefault(); e.target.form.requestSubmit(); }
});

async function prefetchCustomers() {
  if (S.customerList) return;
  try { S.customerList = (await api('/api/customers')).customers; } catch { /* ignore */ }
}

function editCustomer(id) {
  const c = S.customers.find(x => x.id === id);
  const sheet = document.getElementById('sheet');
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>
    <div class="sheet-head"><div style="display:flex;gap:12px;align-items:center"><span class="lid">${initial(c.name)}</span><b style="font:600 18px var(--text)">${esc(c.name)}</b></div><button class="btn icon soft" data-action="close-sheet" aria-label="${t('cancel')}">${icon('x')}</button></div>
    <form class="nc-grid" data-form="edit-customer" data-id="${c.id}" style="margin-top:14px">
      <label>${t('name')}<input name="name" value="${esc(c.name)}" maxlength="60"></label>
      <div class="two" style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><label>${mealName('lunch')} (${t('dabbe')})<input name="lunch" type="number" inputmode="numeric" min="0" max="10" value="${c.lunch}"></label>
      <label>${mealName('dinner')} (${t('dabbe')})<input name="dinner" type="number" inputmode="numeric" min="0" max="10" value="${c.dinner}"></label></div>
      <div class="two" style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><label>${t('extra_roti')}<input name="extra" type="number" inputmode="numeric" min="0" max="20" value="${Math.max(c.extra_lunch, c.extra_dinner)}"></label>
      <label>${t('price_per_meal')}<input name="price" type="number" inputmode="numeric" min="1" max="5000" required value="${c.price || ''}"></label></div>
      <label>${t('always_note')}<input name="note" value="${esc(c.note || '')}" maxlength="80" placeholder="${esc(t('always_note_ph'))}"></label>
      <div class="sheet-actions"><button class="btn danger" type="button" data-action="remove-customer" data-id="${c.id}">${t('remove')}</button><button class="btn primary" type="submit">${icon('check')}<span>${t('save')}</span></button></div>
    </form></div>`;
  sheet.hidden = false;
}

async function importContacts() {
  try {
    const picked = await navigator.contacts.select(['name', 'tel'], { multiple: true });
    const contacts = picked.map(c => ({ name: c.name?.[0], phone: c.tel?.[0] })).filter(c => c.name);
    if (!contacts.length) return;
    const res = await api('/api/customers/import', { method: 'POST', body: { contacts } });
    toast(`+${res.added.length} ${t('nav_customers')}`, 'ok'); S.customerList = null; await loadView();
  } catch (err) { toast(err.message || t('import_contacts_na'), 'bad'); }
}

window.addEventListener('online', () => loadView());
window.addEventListener('offline', () => setOnline(false));

// Phone Back button: close an open card first, then return to the home list; only from there does Back leave the app
history.replaceState({ dd: 'base' }, '');
history.pushState({ dd: 'app' }, '');
window.addEventListener('popstate', () => {
  const sheet = document.getElementById('sheet');
  const home = S.me?.role === 'owner' ? 'board' : 'packer';
  if (sheet && !sheet.hidden) { S.proposal = null; S.quick = null; sheet.hidden = true; }
  else if (S.me && S.view !== home) { if (S.recording) stopMic(); S.find = ''; S.view = home; render(); loadView(); }
  else { history.back(); return; }   // already home with nothing open: leave
  history.pushState({ dd: 'app' }, '');
});
boot();
