// Check the recorded eval notes before scoring them.
//   node eval/check-audio.js            → report on eval/audio
//   node eval/check-audio.js --fix      → also rename near-misses (a1.ogg, "A01 - Rohit.opus") to A01.ogg
//   node eval/check-audio.js <folder>   → check another folder
// Reports: missing IDs, unknown/duplicate files, unsupported formats, empty files, and length
// (Sarvam's direct speech-to-text takes up to 30 s). No dependencies: lengths are read from the
// OGG/Opus, MP4/M4A and WAV headers; other formats show "?".
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const FIX = args.includes('--fix');
const DIR = path.resolve(args.find(a => !a.startsWith('--')) || path.join(HERE, 'audio'));
const SUPPORTED = new Set(['ogg', 'opus', 'm4a', 'mp4', 'mp3', 'wav', 'webm', 'aac', 'amr']);
const MAX_SECONDS = 30;

const ids = fs.readFileSync(path.join(HERE, 'expected.csv'), 'utf8').split(/\r?\n/).slice(1)
  .map(l => l.split(',')[0]).filter(id => /^[AC]\d{2}$/.test(id));

// "a1.ogg", "A01 - Rohit.opus", "c_13.m4a" → "A01" / "C13"
export function idFromName(file) {
  const m = path.basename(file, path.extname(file)).match(/^\s*([ac])[\s_-]*0*(\d{1,2})(?!\d)/i);
  return m ? `${m[1].toUpperCase()}${m[2].padStart(2, '0')}` : null;
}

export function durationSeconds(buf, ext) {
  try {
    if (ext === 'wav') {
      const rate = buf.readUInt32LE(28); // byte rate
      let i = 12;
      while (i + 8 <= buf.length) { const id = buf.toString('ascii', i, i + 4); const size = buf.readUInt32LE(i + 4); if (id === 'data') return size / rate; i += 8 + size + (size % 2); }
      return null;
    }
    if (ext === 'ogg' || ext === 'opus') {
      // last page's granule position; Opus always counts at 48 kHz (minus pre-skip)
      const last = buf.lastIndexOf(Buffer.from('OggS'));
      if (last < 0) return null;
      const granule = Number(buf.readBigUInt64LE(last + 6));
      const head = buf.indexOf(Buffer.from('OpusHead'));
      if (head >= 0) return (granule - buf.readUInt16LE(head + 10)) / 48000;
      const vorbis = buf.indexOf(Buffer.from('\x01vorbis', 'latin1'));
      return vorbis >= 0 ? granule / buf.readUInt32LE(vorbis + 12) : null;
    }
    if (ext === 'm4a' || ext === 'mp4' || ext === 'aac') {
      const mvhd = buf.indexOf(Buffer.from('mvhd'));
      if (mvhd < 0) return null;
      const v = buf[mvhd + 4];
      // MP4 boxes are big-endian
      return v === 1 ? Number(buf.readBigUInt64BE(mvhd + 28)) / buf.readUInt32BE(mvhd + 24) : buf.readUInt32BE(mvhd + 20) / buf.readUInt32BE(mvhd + 16);
    }
  } catch { /* fall through */ }
  return null;
}

function main() {
  if (!fs.existsSync(DIR)) { console.error(`No folder ${DIR}`); process.exit(1); }
  const files = fs.readdirSync(DIR).filter(f => !f.startsWith('.'));
  const byId = new Map();
  const problems = [];
  const unknown = [];
  for (const f of files) {
    const id = idFromName(f);
    if (!id || !ids.includes(id)) { unknown.push(f); continue; }
    if (!byId.has(id)) byId.set(id, []);
    byId.get(id).push(f);
  }
  const rows = [];
  for (const id of ids) {
    const found = byId.get(id) || [];
    if (!found.length) { rows.push([id, '—', '', 'MISSING']); continue; }
    if (found.length > 1) problems.push(`${id}: ${found.length} files (${found.join(', ')}) — keep one`);
    let f = found[0];
    const ext = path.extname(f).slice(1).toLowerCase();
    const canonical = `${id}.${ext}`;
    const notes = [];
    if (f !== canonical) {
      if (FIX && found.length === 1 && !fs.existsSync(path.join(DIR, canonical))) { fs.renameSync(path.join(DIR, f), path.join(DIR, canonical)); notes.push(`renamed from "${f}"`); f = canonical; }
      else notes.push(`rename to ${canonical}${FIX ? '' : ' (or run with --fix)'}`);
    }
    const buf = fs.readFileSync(path.join(DIR, f));
    if (!SUPPORTED.has(ext)) notes.push(`format .${ext} not supported`);
    if (buf.length < 2000) notes.push('file is nearly empty');
    const secs = durationSeconds(buf, ext);
    if (secs != null && secs > MAX_SECONDS) notes.push(`too long (${secs.toFixed(1)} s > ${MAX_SECONDS} s) — re-record or trim`);
    if (secs != null && secs < 1) notes.push('under 1 s');
    rows.push([id, f, secs == null ? '?' : `${secs.toFixed(1)} s`, notes.join('; ') || 'ok']);
  }
  const w = [5, Math.max(4, ...rows.map(r => r[1].length)), 8];
  console.log(`Checking ${DIR}\n`);
  for (const r of rows) console.log(`${r[0].padEnd(w[0])} ${r[1].padEnd(w[1])} ${r[2].padStart(w[2])}  ${r[3]}`);
  const missing = rows.filter(r => r[3] === 'MISSING').length;
  const bad = rows.filter(r => r[3] !== 'ok' && r[3] !== 'MISSING' && !/^renamed from "[^"]*"$/.test(r[3])).length;
  if (unknown.length) problems.push(`not matched to a scenario ID: ${unknown.join(', ')}`);
  console.log(`\n${ids.length - missing}/${ids.length} present · ${missing} missing · ${bad} need attention`);
  for (const p of problems) console.log(`! ${p}`);
  const priority = ['A01', 'A02', 'A07', 'A08', 'C13', 'C14', 'C16', 'C20', 'C21', 'C24'].filter(id => rows.find(r => r[0] === id)[3] === 'MISSING');
  if (priority.length) console.log(`Demo-critical still missing: ${priority.join(', ')}`);
  process.exitCode = missing || bad || problems.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
