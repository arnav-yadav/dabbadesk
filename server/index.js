// DabbaDesk HTTP server. Node standard library only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, getVersion, bumpVersion } from './db.js';
import { todayIST, isDate, addDays } from './dates.js';
import * as D from './domain.js';
import * as A from './auth.js';
import { keyStatus, transcribe, speak, interpret, AiError } from './ai.js';

loadDotEnv();
const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const db = openDb();
A.cleanupDemoKitchens(db);
setInterval(() => A.cleanupDemoKitchens(db), 60 * 60 * 1000).unref();

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

// ---------- simple in-memory rate limits (protect paid API credits on a public link) ----------
const buckets = new Map();
function limit(key, max, windowMs) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) { buckets.set(key, { n: 1, reset: now + windowMs }); return; }
  if (++b.n > max) throw new D.DomainError('rate_limited', 'Too many requests. Please wait a few minutes and try again.', 429);
}
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k); }, 10 * 60 * 1000).unref();
const HOUR = 60 * 60 * 1000;
const ledgerCache = new Map();
// applied note ids live in the DB (survive restarts); keep two days of them
setInterval(() => { db.prepare('DELETE FROM applied_notes WHERE at < ?').run(new Date(Date.now() - 2 * 86400e3).toISOString()); }, 60 * 60 * 1000).unref();

// ---------- helpers ----------
function loadDotEnv() {
  try {
    for (const line of fs.readFileSync('.env', 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* no .env: keyless mode */ }
}
function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  res.writeHead(status, { 'content-type': isBuf ? 'application/octet-stream' : 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(isBuf ? body : JSON.stringify(body));
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    let over = false;
    req.on('data', c => { if (over) return; size += c.length; if (size > limit) { over = true; reject(new D.DomainError('too_large', 'Request too large.', 413)); req.resume(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function json(req) {
  // JSON only (a cross-site form or text/plain post is refused), and same-origin when the browser says where it came from
  if (!/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) throw new D.DomainError('content_type', 'Send JSON.', 415);
  checkOrigin(req);
  const buf = await readBody(req, 64 * 1024);
  if (!buf.length) return {};
  let v;
  try { v = JSON.parse(buf.toString('utf8')); } catch { throw new D.DomainError('bad_json', 'Invalid JSON body.'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new D.DomainError('bad_json', 'Expected a JSON object.');
  return v;
}
function cookies(req) {
  const safe = (v) => { try { return decodeURIComponent(v); } catch { return ''; } };
  return Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, safe(v.join('='))]));
}
function setCookie(req, res, token) {
  const secure = process.env.COOKIE_SECURE === '1' || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('set-cookie', `${A.COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? A.SESSION_MS / 1000 : 0}${secure ? '; Secure' : ''}`);
}
// Client IP for rate limits. Behind a hosting proxy either:
//  CLIENT_IP_HEADER=fly-client-ip | x-real-ip   — a header the host's edge always overwrites (preferred), or
//  TRUST_PROXY=N  — take the N-th address from the right of X-Forwarded-For (1 = the hop your host's proxy appended).
// Without either, X-Forwarded-For is ignored (a client could fake it).
const ip = (req) => {
  const hdr = String(process.env.CLIENT_IP_HEADER || '').toLowerCase().trim();
  if (hdr && req.headers[hdr]) return String(req.headers[hdr]).split(',')[0].trim();
  const hops = Number.parseInt(process.env.TRUST_PROXY || '0', 10);
  const xff = req.headers['x-forwarded-for'];
  if (hops > 0 && xff) { const list = String(xff).split(',').map(x => x.trim()).filter(Boolean); return list[Math.max(0, list.length - hops)] || ''; }
  return String(req.socket.remoteAddress || '');
};
function kitchenOf(session) { return db.prepare('SELECT * FROM kitchens WHERE id = ?').get(session.kitchen_id); }
function checkOrigin(req) {
  const origin = req.headers.origin;
  if (origin) { try { if (new URL(origin).host !== req.headers.host) throw new Error(); } catch { throw new D.DomainError('origin', 'Cross-site request refused.', 403); } }
}
function requireSession(req, role) {
  if (req.method !== 'GET') checkOrigin(req); // also covers raw-body routes (/api/stt) and logout
  const s = A.readSession(db, cookies(req)[A.COOKIE]);
  if (!s) throw new D.DomainError('auth', 'Please log in.', 401);
  if (role === 'owner' && s.role !== 'owner') throw new D.DomainError('forbidden', 'Only the kitchen owner can do this.', 403);
  return s;
}
const actorOf = (s) => (s.role === 'owner' ? 'owner' : s.packer_name || 'packer');
function me(s) {
  const k = kitchenOf(s);
  return { role: s.role, kitchen: { id: k.id, name: k.name, lang: k.lang, is_demo: Boolean(k.is_demo), roti_per_dabba: k.roti_per_dabba, roti_lunch: D.rotiPer(k, 'lunch'), roti_dinner: D.rotiPer(k, 'dinner'), roti_price: k.roti_price ?? 10, phone_last4: k.phone ? k.phone.slice(-4) : null },
    packer: s.packer_name ?? null, today: todayIST(), keys: keyStatus() };
}

// ---------- routes ----------
const routes = {
  // SHOW_CLIENT_IP=1 (temporarily, after deploying) shows which IP the rate limits see — check it is yours, not the proxy's
  'GET /api/health': (req) => ({ ok: true, today: todayIST(), keys: keyStatus(), ...(process.env.SHOW_CLIENT_IP === '1' ? { client_ip: ip(req) } : {}) }),

  'POST /api/auth/signup': async (req, res) => {
    limit(`signup:${ip(req)}`, 10, HOUR); limit('signup:all', 300, HOUR);
    const body = await json(req);
    const { kitchenId, recovery } = A.signup(db, body);
    setCookie(req, res, A.createSession(db, kitchenId, 'owner'));
    return { recovery };
  },
  'POST /api/auth/login': async (req, res) => {
    limit(`login:${ip(req)}`, 40, HOUR);
    const id = A.login(db, await json(req), ip(req));
    setCookie(req, res, A.createSession(db, id, 'owner'));
    return { ok: true };
  },
  'POST /api/auth/recover': async (req, res) => {
    limit(`recover:${ip(req)}`, 10, HOUR);
    const { kitchenId, recovery } = A.recover(db, await json(req), ip(req));
    setCookie(req, res, A.createSession(db, kitchenId, 'owner'));
    return { recovery };
  },
  'POST /api/auth/demo': async (req, res) => {
    limit(`demo:${ip(req)}`, 20, HOUR); limit('demo:all', 1500, HOUR);
    const body = await json(req);
    setCookie(req, res, A.createSession(db, A.createDemoKitchen(db, body.lang), 'owner'));
    return { ok: true };
  },
  'POST /api/auth/join': async (req, res) => {
    limit(`join:${ip(req)}`, 20, HOUR);
    const { kitchenId, packerId } = A.joinAsPacker(db, await json(req), ip(req));
    setCookie(req, res, A.createSession(db, kitchenId, 'packer', packerId));
    return { ok: true };
  },
  'POST /api/auth/logout': async (req, res) => {
    checkOrigin(req);
    A.destroySession(db, cookies(req)[A.COOKIE]);
    setCookie(req, res, '');
    return { ok: true };
  },
  'GET /api/me': (req) => me(requireSession(req)),

  'POST /api/settings': async (req) => {
    const s = requireSession(req, 'owner');
    const body = await json(req);
    // roti in a normal dabba (all meals, or lunch / dinner separately) and price per extra roti
    // validate everything first, then write: a bad value never leaves half the settings saved
    const ints = [['roti_per_dabba', 20, 'Roti per dabba'], ['roti_lunch', 20, 'Lunch roti per dabba'], ['roti_dinner', 20, 'Dinner roti per dabba'], ['roti_price', 200, 'Price per extra roti']]
      .filter(([key]) => body[key] !== undefined).map(([key, max, label]) => {
        const n = Number(body[key]);
        if (!Number.isInteger(n) || n < 0 || n > max) throw new D.DomainError('invalid', `${label} must be 0–${max}.`);
        return [key, n];
      });
    if (body.lang) db.prepare('UPDATE kitchens SET lang = ? WHERE id = ?').run(A.safeLang(body.lang), s.kitchen_id);
    if (body.name) db.prepare('UPDATE kitchens SET name = ? WHERE id = ?').run(String(body.name).trim().slice(0, 60), s.kitchen_id);
    for (const [key, n] of ints) db.prepare(`UPDATE kitchens SET ${key} = ? WHERE id = ?`).run(n, s.kitchen_id);
    if (['roti_per_dabba', 'roti_lunch', 'roti_dinner', 'roti_price'].some(k => body[k] !== undefined)) bumpVersion(db, s.kitchen_id); // other phones refresh counts
    return me(s);
  },

  'GET /api/version': (req) => ({ version: getVersion(db, requireSession(req).kitchen_id), today: todayIST() }),
  'GET /api/board': (req, res, url) => {
    const s = requireSession(req);
    const date = url.searchParams.get('date') || todayIST();
    return { ...D.board(db, kitchenOf(s), date), version: getVersion(db, s.kitchen_id) };
  },
  'GET /api/customers': (req) => ({ customers: D.listCustomers(db, requireSession(req, 'owner').kitchen_id) }),
  'POST /api/customers': async (req) => {
    const s = requireSession(req, 'owner');
    limit(`cust:${s.kitchen_id}`, 300, HOUR);
    return { id: D.addCustomer(db, s.kitchen_id, await json(req)) };
  },
  'POST /api/customers/import': async (req) => {
    const s = requireSession(req, 'owner');
    limit(`import:${s.kitchen_id}`, 20, HOUR);
    return D.importContacts(db, s.kitchen_id, (await json(req)).contacts);
  },
  'GET /api/history': (req) => ({ events: D.history(db, requireSession(req, 'owner').kitchen_id) }),
  'GET /api/ledger': (req, res, url) => {
    const s = requireSession(req, 'owner');
    limit(`ledger:${s.kitchen_id}`, 240, HOUR);
    // cached per kitchen version: the ledger only changes when something is saved
    const month = url.searchParams.get('month') || todayIST().slice(0, 7);
    const key = `${s.kitchen_id}:${month}:${getVersion(db, s.kitchen_id)}`;
    const hit = ledgerCache.get(key);
    if (hit) return hit;
    const L = D.ledger(db, kitchenOf(s), month);
    if (ledgerCache.size > 500) ledgerCache.clear();
    ledgerCache.set(key, L);
    return L;
  },

  'POST /api/stt': async (req) => {
    const s = requireSession(req, 'owner');
    limit(`stt:${s.kitchen_id}`, 60, HOUR); limit(`stt-ip:${ip(req)}`, 150, HOUR); limit('stt:all', 240, HOUR);
    const audio = await readBody(req, 8 * 1024 * 1024);
    return transcribe(audio, String(req.headers['content-type'] || 'audio/webm'), D.listCustomers(db, s.kitchen_id));
  },
  'POST /api/parse': async (req) => {
    const s = requireSession(req, 'owner');
    limit(`parse:${s.kitchen_id}`, 150, HOUR); limit(`parse-ip:${ip(req)}`, 400, HOUR);
    const body = await json(req);
    const text = String(body.text ?? '').trim();
    if (!text) throw new D.DomainError('empty', 'Say or type a change first.');
    if (text.length > 1500) throw new D.DomainError('too_long', 'Please keep it to a short message.');
    const today = todayIST();
    const customers = D.listCustomers(db, s.kitchen_id);
    const contextDate = isDate(body.date) && body.date >= today ? body.date : addDays(today, 1);
    const { raw, parser, fallback_reason } = await interpret(text, customers, { today, contextDate, contextMeal: body.meal, budgetKey: s.kitchen_id });
    if (fallback_reason) console.warn('parser fallback:', fallback_reason);   // details stay in the server log
    return { ...D.prepareProposal(db, kitchenOf(s), raw, today), raw, parser, fallback_reason: fallback_reason ? 'AI unavailable; used the built-in parser' : undefined, text };
  },
  'POST /api/prepare': async (req) => {
    const s = requireSession(req, 'owner');
    const body = await json(req);
    return D.prepareProposal(db, kitchenOf(s), body.raw, todayIST());
  },
  'POST /api/apply': async (req) => {
    const s = requireSession(req, 'owner');
    limit(`apply:${s.kitchen_id}`, 600, HOUR);
    const body = await json(req);
    const source = ['voice', 'voice_note', 'typed', 'browser_mic'].includes(body.source) ? body.source : 'typed';
    // every save needs a note id (the app makes one per card) so a double tap or retry is applied once
    const noteId = typeof body.note_id === 'string' || typeof body.note_id === 'number' ? String(body.note_id).slice(0, 64) : '';
    if (!noteId) throw new D.DomainError('invalid', 'Missing note_id.');
    const seen = db.prepare('SELECT result FROM applied_notes WHERE kitchen_id = ? AND note_id = ?').get(s.kitchen_id, noteId);
    if (seen) return { ...JSON.parse(seen.result), repeated: true };
    // apply and remember it together (synchronous, so no second request can slip in between)
    const result = D.applyProposal(db, kitchenOf(s), body.raw, { actor: 'owner', source, transcript: typeof body.text === 'string' ? body.text : null });
    db.prepare('INSERT OR REPLACE INTO applied_notes (kitchen_id, note_id, result, at) VALUES (?, ?, ?, ?)').run(s.kitchen_id, noteId, JSON.stringify(result), new Date().toISOString());
    return result;
  },
  'POST /api/undo': async (req) => {
    const s = requireSession(req, 'owner');
    limit(`undo:${s.kitchen_id}`, 300, HOUR);
    return D.undoChange(db, kitchenOf(s), (await json(req)).event_id);
  },
  'POST /api/pack': async (req) => {
    const s = requireSession(req);
    limit(`pack:${s.kitchen_id}`, 2000, HOUR);
    const b = await json(req);
    D.markPacked(db, kitchenOf(s), String(b.customer_id ?? ''), b.date, b.meal, actorOf(s), b.revision);
    return { ok: true };
  },
  'POST /api/check': async (req) => {
    const s = requireSession(req);
    limit(`check:${s.kitchen_id}`, 2000, HOUR);
    const b = await json(req);
    D.confirmCheck(db, kitchenOf(s), String(b.customer_id ?? ''), b.date, b.meal, actorOf(s), b.revision);
    return { ok: true };
  },
  'POST /api/tts': async (req) => {
    const s = requireSession(req);
    limit(`tts:${s.kitchen_id}`, 60, HOUR); limit(`tts-ip:${ip(req)}`, 150, HOUR); limit('tts:all', 120, HOUR);
    const b = await json(req);
    if (!String(b.text ?? '').trim()) throw new D.DomainError('empty', 'Nothing to read aloud.');   // don't spend a Sarvam call on nothing
    const audio = await speak(String(b.text ?? ''), b.lang === 'en' ? 'en-IN' : 'hi-IN');
    return { __audio: audio };
  },
  'GET /api/packers': (req) => ({ packers: A.listPackers(db, requireSession(req, 'owner').kitchen_id) }),
  'POST /api/packers/invite': async (req) => {
    const s = requireSession(req, 'owner');
    const inv = A.createInvite(db, s.kitchen_id, (await json(req)).name);
    return { ...inv, kitchen: s.kitchen_id };
  },
};

function routeFor(method, pathname) {
  const key = `${method} ${pathname}`;
  if (routes[key]) return { handler: routes[key] };
  let m;
  if ((m = pathname.match(/^\/api\/customers\/([\w-]+)$/))) {
    if (method === 'PATCH') return { handler: async (req) => { const s = requireSession(req, 'owner'); D.updateCustomer(db, s.kitchen_id, m[1], await json(req)); return { ok: true }; } };
    if (method === 'DELETE') return { handler: (req) => { const s = requireSession(req, 'owner'); D.removeCustomer(db, s.kitchen_id, m[1]); return { ok: true }; } };
  }
  if ((m = pathname.match(/^\/api\/packers\/([\w-]+)$/)) && method === 'DELETE')
    return { handler: (req) => { const s = requireSession(req, 'owner'); A.revokePacker(db, s.kitchen_id, m[1]); return { ok: true }; } };
  return null;
}

function serveStatic(req, res, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return send(res, 400, { error: 'bad_path' }); }
  if (decoded === '/') decoded = '/landing.html'; // the landing page is the front door; the app lives at /app
  let file = path.normalize(path.join(PUBLIC, decoded));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, { error: 'forbidden' });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, 'index.html'); // SPA routes like /join
  const ext = path.extname(file);
  res.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream', 'cache-control': ext === '.html' || file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=300' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return send(res, 400, { error: 'bad_request' }); }
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'same-origin');
  res.setHeader('permissions-policy', 'microphone=(self), contacts=(self)');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'");
  if (!url.pathname.startsWith('/api/')) {
    try { return serveStatic(req, res, url.pathname); } catch { return send(res, 500, { error: 'server_error' }); }
  }
  const route = routeFor(req.method, url.pathname);
  if (!route) return send(res, 404, { error: 'not_found', message: 'Unknown endpoint.' });
  try {
    const result = await route.handler(req, res, url);
    if (result?.__audio) return send(res, 200, result.__audio, { 'content-type': 'audio/wav' });
    send(res, 200, result ?? { ok: true });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500 && !(err instanceof AiError)) console.error(err);
    // the provider's own error text stays in the log; our own messages ("Could not hear any words…", "key not set") reach the user
    const UPSTREAM = { stt_failed: 'Could not understand the audio. Please try again.', tts_failed: 'Could not read it aloud right now.', llm_failed: 'AI is unavailable right now.' };
    if (err instanceof AiError && UPSTREAM[err.code]) { console.warn(err.code, err.message); err.message = UPSTREAM[err.code]; }
    send(res, status, { error: err.code || 'server_error', message: status === 500 ? 'Something went wrong. Please try again.' : err.message });
  }
});

process.on('unhandledRejection', (e) => console.error('unhandled', e));
process.on('uncaughtException', (e) => console.error('uncaught', e));

// Hosts stop containers with SIGTERM: finish in-flight requests, checkpoint SQLite, exit.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.once(sig, () => {
    console.log(`${sig}: shutting down`);
    server.close(() => { try { db.close(); } catch { /* already closed */ } process.exit(0); });
    server.closeIdleConnections?.();
    setTimeout(() => process.exit(0), 5000).unref();
  });
}

server.listen(PORT, () => {
  const k = keyStatus();
  console.log(`DabbaDesk running on http://localhost:${PORT}`);
  console.log(`Speech (Sarvam): ${k.sarvam ? 'on' : 'key not set → browser mic / typing'} · Parser: ${k.parser}`);
});
