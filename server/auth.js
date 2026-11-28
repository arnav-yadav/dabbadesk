// Accounts: owner phone + 6-digit PIN, one-time recovery code, packer invite codes, demo kitchens.
import crypto from 'node:crypto';
import { createKitchen, seedDemoRoster, newId, DomainError, logEvent } from './domain.js';
import { bumpVersion } from './db.js';

export const COOKIE = 'dd_session';
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const INVITE_MS = 15 * 60 * 1000;
const DEMO_TTL_MS = 24 * 60 * 60 * 1000;
const nowIso = () => new Date().toISOString();

// ---------- hashing ----------
export function hashSecret(secret) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(secret), salt, 32);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export function verifySecret(secret, stored) {
  if (!stored) return false;
  const [, saltB64, hashB64] = stored.split('$');
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(String(secret), Buffer.from(saltB64, 'base64'), expected.length);
  return crypto.timingSafeEqual(expected, actual);
}
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// ---------- rate limiting (in memory; fine for one server process) ----------
const fails = new Map();
setInterval(() => { const t = Date.now(); for (const [k, f] of fails) if (f.until < t && f.count === 0) fails.delete(k); if (fails.size > 50000) fails.clear(); }, 10 * 60 * 1000).unref();
function checkLock(key) {
  const f = fails.get(key);
  if (f && f.until > Date.now()) throw new DomainError('locked', 'Too many wrong tries. Please wait 15 minutes.', 429);
}
function recordFail(key, max = MAX_FAILS) {
  const f = fails.get(key) ?? { count: 0, until: 0 };
  f.count += 1;
  if (f.count >= max) { f.until = Date.now() + LOCK_MS; f.count = 0; }
  fails.set(key, f);
}
// Lock a target per device/IP (5 tries), plus a per-target ceiling (30 wrong tries / 15 min from anywhere).
// The ceiling blocks every login for that phone while it lasts, correct PIN included: a guesser on many IPs
// would otherwise learn the PIN from the one answer that succeeds. Phones already logged in keep working.
const GLOBAL_FAILS = 30;
function guard(target, ip) { checkLock(`${target}|${ip}`); checkLock(`ip:${ip}`); checkLock(`${target}|*`); }
function fail(target, ip) { recordFail(`${target}|${ip}`); recordFail(`${target}|*`, GLOBAL_FAILS); recordFail(`ip:${ip}`, 20); }
function ok(target, ip) { clearFails(`${target}|${ip}`); }
const clearFails = (key) => fails.delete(key);

// ---------- validation ----------
export function normalizePhone(input) {
  let d = String(input ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (!/^[6-9]\d{9}$/.test(d)) throw new DomainError('phone', 'Enter a 10-digit Indian mobile number.');
  return d;
}
function checkPin(pin) {
  if (!/^\d{6}$/.test(String(pin ?? ''))) throw new DomainError('pin', 'PIN must be exactly 6 digits.');
  if (/^(\d)\1{5}$/.test(pin) || pin === '123456' || pin === '654321') throw new DomainError('pin', 'Choose a PIN that is harder to guess.');
  return String(pin);
}
function recoveryCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(12);
  const chars = [...bytes].map(b => alphabet[b % alphabet.length]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

// ---------- sessions ----------
export const SESSION_MS = 180 * 24 * 60 * 60 * 1000;
export function createSession(db, kitchenId, role, packerId = null) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, kitchen_id, role, packer_id, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(sha(token), kitchenId, role, packerId, nowIso());
  return token;
}
export function readSession(db, token) {
  if (!token) return null;
  const s = db.prepare(`SELECT s.*, k.name AS kitchen_name, k.lang, k.is_demo, k.phone, p.name AS packer_name, p.revoked_at
    FROM sessions s JOIN kitchens k ON k.id = s.kitchen_id LEFT JOIN packers p ON p.id = s.packer_id WHERE s.token_hash = ?`).get(sha(token));
  if (!s || s.revoked_at) return null;
  if (Date.parse(s.created_at) < Date.now() - SESSION_MS) { destroySession(db, token); return null; } // same 180 days as the cookie
  return s;
}
export function destroySession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
}

// ---------- flows ----------
export function signup(db, { phone, pin, name, lang }) {
  const p = normalizePhone(phone);
  checkPin(pin);
  if (db.prepare('SELECT 1 FROM kitchens WHERE phone = ?').get(p)) throw new DomainError('exists', 'This number already has a kitchen. Please log in.', 409);
  const recovery = recoveryCode();
  const kitchenName = String(name ?? '').trim().slice(0, 60) || 'Meri Rasoi';
  const id = createKitchen(db, { name: kitchenName, phone: p, pinHash: hashSecret(pin), recoveryHash: hashSecret(recovery), lang: safeLang(lang) });
  return { kitchenId: id, recovery };
}

export function login(db, { phone, pin }, ip) {
  const p = normalizePhone(phone);
  const key = `login:${p}`;
  guard(key, ip);
  const k = db.prepare('SELECT * FROM kitchens WHERE phone = ?').get(p);
  if (!k || !verifySecret(String(pin ?? ''), k.pin_hash)) {
    fail(key, ip);
    throw new DomainError('bad_login', 'Phone number or PIN is wrong.', 401);
  }
  ok(key, ip);
  return k.id;
}

export function recover(db, { phone, recovery, pin }, ip) {
  const p = normalizePhone(phone);
  const key = `recover:${p}`;
  guard(key, ip);
  checkPin(pin);
  const k = db.prepare('SELECT * FROM kitchens WHERE phone = ?').get(p);
  const code = String(recovery ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.{4})(.{4})(.{4})/, '$1-$2-$3');
  if (!k || !verifySecret(code, k.recovery_hash)) {
    fail(key, ip);
    throw new DomainError('bad_recovery', 'Recovery code does not match.', 401);
  }
  const fresh = recoveryCode();
  db.prepare('UPDATE kitchens SET pin_hash = ?, recovery_hash = ? WHERE id = ?').run(hashSecret(pin), hashSecret(fresh), k.id);
  db.prepare('DELETE FROM sessions WHERE kitchen_id = ? AND role = ?').run(k.id, 'owner');
  ok(key, ip);
  return { kitchenId: k.id, recovery: fresh };
}

export function createDemoKitchen(db, lang) {
  const id = createKitchen(db, { name: 'Sunita Aunty ki Rasoi', lang: safeLang(lang), isDemo: true });
  seedDemoRoster(db, id);
  return id;
}

export function cleanupDemoKitchens(db) {
  const cutoff = new Date(Date.now() - DEMO_TTL_MS).toISOString();
  return db.prepare('DELETE FROM kitchens WHERE is_demo = 1 AND created_at < ?').run(cutoff).changes;
}

export function createInvite(db, kitchenId, packerName) {
  const name = String(packerName ?? '').trim().slice(0, 40) || 'Packer';
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  db.prepare('DELETE FROM invites WHERE kitchen_id = ? AND (used_at IS NOT NULL OR expires_at < ?)').run(kitchenId, nowIso());
  db.prepare('INSERT INTO invites (code_hash, kitchen_id, packer_name, expires_at) VALUES (?, ?, ?, ?)')
    .run(sha(`${kitchenId}:${code}`), kitchenId, name, new Date(Date.now() + INVITE_MS).toISOString());
  return { code, expires_in_minutes: 15, packer_name: name };
}

export function joinAsPacker(db, { kitchen, phone, code }, ip) {
  let kitchenId = kitchen;
  if (!kitchenId && phone) kitchenId = db.prepare('SELECT id FROM kitchens WHERE phone = ?').get(normalizePhone(phone))?.id;
  const key = `join:${kitchenId ?? phone}`;
  guard(key, ip);
  const inv = kitchenId && db.prepare('SELECT * FROM invites WHERE code_hash = ?').get(sha(`${kitchenId}:${String(code ?? '').replace(/\D/g, '')}`));
  if (!inv || inv.used_at || inv.expires_at < nowIso()) {
    fail(key, ip);
    throw new DomainError('bad_invite', 'This code is wrong or has expired. Ask for a new one.', 401);
  }
  db.prepare('UPDATE invites SET used_at = ? WHERE code_hash = ?').run(nowIso(), inv.code_hash);
  const packerId = newId('p');
  db.prepare('INSERT INTO packers (id, kitchen_id, name, created_at) VALUES (?, ?, ?, ?)').run(packerId, kitchenId, inv.packer_name, nowIso());
  logEvent(db, kitchenId, inv.packer_name, 'packer_joined', 'invite', null, { name: inv.packer_name });
  bumpVersion(db, kitchenId);
  ok(key, ip);
  return { kitchenId, packerId };
}

export function listPackers(db, kitchenId) {
  return db.prepare('SELECT id, name, created_at FROM packers WHERE kitchen_id = ? AND revoked_at IS NULL ORDER BY created_at').all(kitchenId);
}

export function revokePacker(db, kitchenId, packerId) {
  const p = db.prepare('SELECT * FROM packers WHERE id = ? AND kitchen_id = ?').get(packerId, kitchenId);
  if (!p) throw new DomainError('not_found', 'Packer not found.', 404);
  db.prepare('UPDATE packers SET revoked_at = ? WHERE id = ?').run(nowIso(), packerId);
  db.prepare('DELETE FROM sessions WHERE packer_id = ?').run(packerId);
  logEvent(db, kitchenId, 'owner', 'packer_removed', 'tap', null, { name: p.name });
  bumpVersion(db, kitchenId);
}

export function safeLang(lang) {
  return ['hi', 'hinglish', 'en'].includes(lang) ? lang : 'hinglish';
}
