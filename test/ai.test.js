// AI layer behaviour with mocked network calls (no real keys needed).
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { interpret, transcribe, keyStatus, parserProvider, termEcho } from '../server/ai.js';

const customers = [
  { id: 'c1', name: 'Rohit Sharma', aliases: [], lunch: 1, dinner: 1, extra_lunch: 0, extra_dinner: 0 },
  { id: 'c2', name: 'Neha', aliases: ['नेहा'], lunch: 1, dinner: 1, extra_lunch: 0, extra_dinner: 0 },
];
const TODAY = '2026-11-28';
const realFetch = globalThis.fetch;
const saved = {};
const KEYS = ['SARVAM_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY', 'PARSER'];
beforeEach(() => { for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; } });
afterEach(() => { globalThis.fetch = realFetch; for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

const jsonRes = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

test('no keys → rules parser, nothing sent over the network', async () => {
  globalThis.fetch = () => { throw new Error('network must not be used'); };
  assert.equal(parserProvider(), 'rules');
  const r = await interpret('Neha ka kal lunch cancel', customers, { today: TODAY });
  assert.equal(r.parser, 'rules');
  assert.equal(r.raw.changes[0].who, 'Neha');
});

test('gemini key → gemini used, JSON parsed (even inside code fences)', async () => {
  process.env.GEMINI_API_KEY = 'test';
  let called = null;
  globalThis.fetch = async (url, opts) => {
    called = { url: String(url), headers: opts.headers, body: JSON.parse(opts.body) };
    return jsonRes({ candidates: [{ content: { parts: [{ text: '```json\n{"intent":"changes","changes":[{"who":"Rohit Sharma","start":"2026-11-29","end":"2026-11-29","meals":["lunch"],"dabbas":{"op":"set","value":0},"extra":null}]}\n```' }] } }] });
  };
  const r = await interpret('Rohit Sharma ka kal lunch cancel', customers, { today: TODAY });
  assert.equal(r.parser, 'gemini');
  assert.match(called.url, /generativelanguage\.googleapis\.com/);
  assert.equal(called.headers['x-goog-api-key'], 'test');
  assert.match(called.body.contents[0].parts[0].text, /2026-11-29 = Sunday \(tomorrow \/ kal\)/);
  assert.equal(r.raw.changes[0].who, 'Rohit Sharma');
});

test('retired Gemini model name (404) → retries the rolling alias', async () => {
  process.env.GEMINI_API_KEY = 'test';
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (urls.length === 1) return new Response('model not found', { status: 404 });
    return jsonRes({ candidates: [{ content: { parts: [{ text: '{"intent":"no_change","changes":[]}' }] } }] });
  };
  const r = await interpret('kuch nahi', customers, { today: TODAY });
  assert.equal(r.parser, 'gemini');
  assert.match(urls[0], /gemini-3\.8-flash:generateContent/);
  assert.match(urls[1], /gemini-flash-latest:generateContent/);
});

test('LLM error → falls back to rules with a reason', async () => {
  process.env.OPENAI_API_KEY = 'test';
  globalThis.fetch = async () => new Response('rate limited', { status: 429 });
  const r = await interpret('Neha ka kal lunch cancel', customers, { today: TODAY });
  assert.equal(r.parser, 'rules');
  assert.match(r.fallback_reason, /429/);
  assert.equal(r.raw.changes[0].who, 'Neha');
});

test('LLM returns junk → falls back to rules', async () => {
  process.env.OPENAI_API_KEY = 'test';
  globalThis.fetch = async () => jsonRes({ choices: [{ message: { content: 'Sure! Here is what I think…' } }] });
  const r = await interpret('Neha ka kal lunch cancel', customers, { today: TODAY });
  assert.equal(r.parser, 'rules');
});

test('PARSER=sarvam forces Sarvam chat when its key exists', async () => {
  process.env.SARVAM_API_KEY = 's'; process.env.GEMINI_API_KEY = 'g'; process.env.PARSER = 'sarvam';
  let url;
  globalThis.fetch = async (u) => { url = String(u); return jsonRes({ choices: [{ message: { content: '{"intent":"no_change","changes":[]}' } }] }); };
  const r = await interpret('Vivek here, no change', customers, { today: TODAY });
  assert.equal(r.parser, 'sarvam');
  assert.match(url, /api\.sarvam\.ai\/v1\/chat\/completions/);
  assert.equal(keyStatus().parser, 'sarvam');
});

test('transcribe without key → clear "key not set" error', async () => {
  await assert.rejects(() => transcribe(Buffer.from('x'), 'audio/webm', customers), (e) => e.code === 'key_not_set' && e.status === 503);
});

test('transcribe sends multipart with model/mode and retries without key terms on 400', async () => {
  process.env.SARVAM_API_KEY = 'k';
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), form: opts.body, headers: opts.headers });
    if (calls.length === 1) return new Response('{"error":"unknown field keyterms"}', { status: 400 });
    return jsonRes({ transcript: 'Neha ka kal lunch cancel', language_code: 'hi-IN' });
  };
  const r = await transcribe(Buffer.from('fake-audio'), 'audio/ogg', customers);
  assert.equal(r.transcript, 'Neha ka kal lunch cancel');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].headers['api-subscription-key'], 'k');
  assert.equal(calls[0].form.get('model'), 'saaras:v4');
  assert.equal(calls[0].form.get('mode'), 'codemix');
  assert.ok(JSON.parse(calls[0].form.get('keyterms')).includes('Rohit Sharma'));
  assert.equal(calls[0].form.getAll('keyterms').length, 1);
  assert.equal(calls[1].form.getAll('keyterms').length, 0);
  assert.equal(calls[0].form.get('file').name, 'note.ogg');
});

test('transcribe with empty transcript → friendly retry message', async () => {
  process.env.SARVAM_API_KEY = 'k';
  globalThis.fetch = async () => jsonRes({ transcript: '  ' });
  await assert.rejects(() => transcribe(Buffer.from('a'), 'audio/webm', customers), (e) => e.code === 'stt_empty');
});

test('STT: when Sarvam echoes the hint words instead of speech, ask again without hints (real recording C18)', async () => {
  process.env.SARVAM_API_KEY = 'k';
  const sent = [];
  globalThis.fetch = async (url, opts) => {
    const withTerms = opts.body.has('keyterms'); sent.push(withTerms);
    const transcript = withTerms ? 'Aman, Neha, dabba, tiffin, lunch, dinner.' : 'Aunty, Kunal here. कल से lunch फिर से start कर दो।';
    return new Response(JSON.stringify({ transcript, language_code: 'hi-IN' }), { status: 200 });
  };
  const r = await transcribe(Buffer.from('x'), 'audio/ogg', [{ name: 'Aman' }, { name: 'Neha' }]);
  assert.match(r.transcript, /Kunal/);
  assert.deepEqual(sent, [true, false]);
});

test('STT: a real message that uses names and dabba words is never treated as an echo', () => {
  const terms = ['Aman', 'Neha', 'Rohit Sharma', 'dabba', 'roti', 'tiffin', 'lunch', 'dinner'];
  assert.equal(termEcho('Aman, Neha, dabba, tiffin, lunch, dinner.', terms), true);
  assert.equal(termEcho('Neha ka lunch cancel', terms), false);
  assert.equal(termEcho('Rohit Sharma lunch', terms), true, 'only hint words: one harmless retry without hints, which still hears the speech');
  assert.equal(termEcho('Neha lunch', terms), false, 'two words is too short to call');
});

test('a Sarvam key alone keeps the rule parser (Sarvam chat is opt-in)', () => {
  process.env.SARVAM_API_KEY = 's'; delete process.env.GEMINI_API_KEY; delete process.env.OPENAI_API_KEY; delete process.env.PARSER;
  assert.equal(parserProvider(), 'rules');
});

test('STT: a regional-language note (Gujarati) is sent back for English, keeping the original', async () => {
  process.env.SARVAM_API_KEY = 'k';
  const modes = [];
  globalThis.fetch = async (url, opts) => {
    const mode = opts.body.get('mode'); modes.push(mode);
    const body = mode === 'translate' ? { transcript: "Cancel Sana's lunch tomorrow.", language_code: 'gu-IN' } : { transcript: 'આવતીકાલે સનાનું બપોરનું જમવાનું cancel કરી દો.', language_code: 'gu-IN' };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const r = await transcribe(Buffer.from('x'), 'audio/ogg', [{ name: 'Sana' }]);
  assert.equal(r.transcript, "Cancel Sana's lunch tomorrow.");
  assert.match(r.original, /સનાનું/);
  assert.deepEqual(modes, ['codemix', 'translate']);
});

test('STT: Hindi and English notes are never translated', async () => {
  process.env.SARVAM_API_KEY = 'k';
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ transcript: 'नेहा का कल lunch cancel', language_code: 'hi-IN' }), { status: 200 }); };
  const r = await transcribe(Buffer.from('x'), 'audio/ogg', [{ name: 'Neha' }]);
  assert.equal(r.transcript, 'नेहा का कल lunch cancel'); assert.equal(calls, 1);
});

test('STT: the recorder\'s codec suffix is dropped ("audio/webm;codecs=opus" → "audio/webm"), which Sarvam requires', async () => {
  process.env.SARVAM_API_KEY = 'k';
  let type;
  globalThis.fetch = async (url, opts) => { type = opts.body.get('file').type; return new Response(JSON.stringify({ transcript: 'Neha ka kal lunch cancel', language_code: 'hi-IN' }), { status: 200 }); };
  await transcribe(Buffer.from('x'), 'audio/webm;codecs=opus', [{ name: 'Neha' }]);
  assert.equal(type, 'audio/webm');
  await transcribe(Buffer.from('x'), 'audio/ogg; codecs=opus', [{ name: 'Neha' }]);
  assert.equal(type, 'audio/ogg');
});
