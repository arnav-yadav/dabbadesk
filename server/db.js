// SQLite storage using Node's built-in driver (no npm dependencies).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS kitchens (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT UNIQUE,
  pin_hash TEXT,
  recovery_hash TEXT,
  lang TEXT NOT NULL DEFAULT 'hinglish',
  roti_per_dabba INTEGER NOT NULL DEFAULT 4,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  aliases TEXT NOT NULL DEFAULT '[]',
  lunch INTEGER NOT NULL DEFAULT 1,
  dinner INTEGER NOT NULL DEFAULT 1,
  extra_lunch INTEGER NOT NULL DEFAULT 0,
  extra_dinner INTEGER NOT NULL DEFAULT 0,
  price INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  kitchen_id TEXT NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  meal TEXT NOT NULL,
  dabbas INTEGER NOT NULL,
  extra INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  packed_dabbas INTEGER,
  packed_extra INTEGER,
  packed_at TEXT,
  needs_check INTEGER NOT NULL DEFAULT 0,
  checked_at TEXT,
  PRIMARY KEY (kitchen_id, customer_id, date, meal)
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kitchen_id TEXT NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  kind TEXT NOT NULL,
  source TEXT,
  transcript TEXT,
  detail TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS events_kitchen ON events(kitchen_id, id);

CREATE TABLE IF NOT EXISTS packers (
  id TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS invites (
  code_hash TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
  packer_name TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  kitchen_id TEXT NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  packer_id TEXT REFERENCES packers(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

-- plan + price in force from a date (IST), so past months keep the terms they had
CREATE TABLE IF NOT EXISTS plan_history (
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  from_date TEXT NOT NULL,
  lunch INTEGER NOT NULL, dinner INTEGER NOT NULL,
  extra_lunch INTEGER NOT NULL, extra_dinner INTEGER NOT NULL,
  price INTEGER NOT NULL,
  PRIMARY KEY (customer_id, from_date)
);

-- note ids already applied → their result, so a double tap, a network retry or a retry after a restart never applies twice
CREATE TABLE IF NOT EXISTS applied_notes (
  kitchen_id TEXT NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
  note_id TEXT NOT NULL,
  result TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (kitchen_id, note_id)
);

CREATE TABLE IF NOT EXISTS kitchen_version (
  kitchen_id TEXT PRIMARY KEY REFERENCES kitchens(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 0
);
`;

export function openDb(file = process.env.DB_PATH || './data/dabbadesk.db') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  // additive migrations for databases created by earlier builds
  for (const sql of [
    'ALTER TABLE customers ADD COLUMN removed_at TEXT',
    'ALTER TABLE customers ADD COLUMN note TEXT',          // standing note: "Jain", "no onion"
    'ALTER TABLE orders ADD COLUMN note TEXT',             // one-day note: "chawal nahi"
    'ALTER TABLE orders ADD COLUMN packed_note TEXT',
    'ALTER TABLE orders ADD COLUMN roti_price INTEGER',    // price per extra roti when this order last changed
    'ALTER TABLE kitchens ADD COLUMN roti_lunch INTEGER',
    'ALTER TABLE kitchens ADD COLUMN roti_dinner INTEGER',
    'ALTER TABLE kitchens ADD COLUMN roti_price INTEGER NOT NULL DEFAULT 10',
    'ALTER TABLE orders ADD COLUMN follows_plan INTEGER NOT NULL DEFAULT 0',   // counts equal the plan: keep following later plan edits
  ]) { try { db.exec(sql); } catch { /* already there */ } }
  return db;
}

export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function bumpVersion(db, kitchenId) {
  db.prepare(`INSERT INTO kitchen_version (kitchen_id, version) VALUES (?, 1)
    ON CONFLICT(kitchen_id) DO UPDATE SET version = version + 1`).run(kitchenId);
}

export function getVersion(db, kitchenId) {
  return db.prepare('SELECT version FROM kitchen_version WHERE kitchen_id = ?').get(kitchenId)?.version ?? 0;
}
