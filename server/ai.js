// External AI services. Every function degrades gracefully when its key is missing.
import { addDays, weekday } from './dates.js';
import { parseRules } from './parser-rules.js';

const env = (k) => (process.env[k] || '').trim();
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function keyStatus() {
  return {
    sarvam: Boolean(env('SARVAM_API_KEY')),
    gemini: Boolean(env('GEMINI_API_KEY')),
    openai: Boolean(env('OPENAI_API_KEY')),
    parser: parserProvider(),
  };
}

export function parserProvider() {
  const forced = env('PARSER').toLowerCase();
  const has = { gemini: env('GEMINI_API_KEY'), openai: env('OPENAI_API_KEY'), sarvam: env('SARVAM_API_KEY') };
  if (forced === 'rules') return 'rules';
  if (forced && has[forced]) return forced;
  if (has.gemini) return 'gemini';
  if (has.openai) return 'openai';
  // a Sarvam key alone means Sarvam speech-to-text + the rule parser: on our 24 real recordings (29 Nov)
  // Sarvam's chat model got 7/24 right with 7 saved wrong, the rule parser 17/24 with 0. Opt in with PARSER=sarvam.
  return 'rules';
}

export class AiError extends Error {
  constructor(code, message, status = 502) { super(message); this.code = code; this.status = status; }
}

// ---------- speech to text (Sarvam saaras) ----------
// true when every word of the transcript is one of the hint words (3+ words): an echo of the hints, not speech
export function termEcho(transcript, keyterms) {
  const words = String(transcript ?? '').toLowerCase().split(/[\s,.।!?]+/).filter(Boolean);
  const terms = new Set(keyterms.flatMap(k => String(k).toLowerCase().split(/\s+/)));
  return words.length >= 3 && words.every(w => terms.has(w));
}

export async function transcribe(audio, mimeType, customers = []) {
  const key = env('SARVAM_API_KEY');
  if (!key) throw new AiError('key_not_set', 'Speech key not set (SARVAM_API_KEY). Type the change, or use the browser mic.', 503);
  if (!audio?.length) throw new AiError('empty_audio', 'No audio received.', 400);
  mimeType = String(mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();   // Sarvam refuses "audio/webm;codecs=opus" (Chrome's recorder) but takes "audio/webm"
  const ext = /ogg|opus/.test(mimeType) ? 'ogg' : /mp4|m4a|aac/.test(mimeType) ? 'm4a' : /mpeg|mp3/.test(mimeType) ? 'mp3' : /wav/.test(mimeType) ? 'wav' : 'webm';
  // Sarvam: keyterms = one multipart field holding a JSON array, max 50 items of ≤64 chars (saaras:v4 only)
  const keyterms = [...new Set(customers.flatMap(c => [c.name, ...(c.aliases || [])]).map(x => String(x).slice(0, 64)))].slice(0, 45).concat(['dabba', 'roti', 'tiffin', 'lunch', 'dinner']);
  const attempt = async (withTerms, mode = env('SARVAM_STT_MODE') || 'codemix') => {
    const form = new FormData();
    form.append('file', new Blob([audio], { type: mimeType }), `note.${ext}`);
    form.append('model', env('SARVAM_STT_MODEL') || 'saaras:v4');
    form.append('mode', mode);
    form.append('language_code', 'unknown');
    if (withTerms) form.append('keyterms', JSON.stringify(keyterms));
    return fetch('https://api.sarvam.ai/speech-to-text', {
      method: 'POST', headers: { 'api-subscription-key': key }, body: form, signal: AbortSignal.timeout(45000),
    });
  };
  let res = await attempt(true);
  if (res.status === 400 || res.status === 422) {
    const first = await res.text();
    res = await attempt(false);
    if (!res.ok) throw new AiError('stt_failed', `Speech service rejected the audio: ${first.slice(0, 200)}`, 502);
  }
  if (!res.ok) throw new AiError('stt_failed', `Speech service error ${res.status}: ${(await res.text()).slice(0, 200)}`, 502);
  let data = await res.json();
  // on a short or quiet clip Sarvam can return the hint words themselves ("Aman, Neha, dabba, tiffin, lunch, dinner"):
  // seen on a real recording. Ask once more without hints.
  if (termEcho(data.transcript, keyterms)) { const again = await attempt(false); if (again.ok) data = await again.json(); }
  // Gujarati, Marathi, Tamil…: the rule parser reads Hindi and English, so ask Sarvam for the English meaning.
  // On our recordings this took Gujarati and Marathi lines from "asks" to understood; the original stays for display.
  const lang = data.language_code ?? null;
  if (lang && !/^(hi|en)-IN$/.test(lang) && String(data.transcript ?? '').trim()) {
    const again = await attempt(false, 'translate');
    if (again.ok) { const tr = await again.json(); const en = String(tr.transcript ?? '').trim(); if (en) return { transcript: en, original: String(data.transcript).trim(), language: lang, translated: true }; }
  }
  const transcript = String(data.transcript ?? '').trim();
  if (!transcript) throw new AiError('stt_empty', 'Could not hear any words. Please try again closer to the phone.', 422);
  return { transcript, language: lang };
}

// ---------- text to speech (Sarvam bulbul) ----------
export async function speak(text, lang = 'hi-IN') {
  const key = env('SARVAM_API_KEY');
  if (!key) throw new AiError('key_not_set', 'Voice key not set. Using the phone’s own voice instead.', 503);
  const res = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'api-subscription-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ text: String(text).slice(0, 2400), language_code: lang, speaker: env('SARVAM_TTS_SPEAKER') || 'priya', model: env('SARVAM_TTS_MODEL') || 'bulbul:v3' }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new AiError('tts_failed', `Voice service error ${res.status}: ${(await res.text()).slice(0, 200)}`, 502);
  const data = await res.json();
  const b64 = data.audios?.[0];
  if (!b64) throw new AiError('tts_failed', 'Voice service returned no audio.', 502);
  return Buffer.from(b64, 'base64');
}

// ---------- text to structured change ----------
export function buildPrompt(text, customers, today) {
  const calendar = Array.from({ length: 8 }, (_, i) => {
    const d = addDays(today, i);
    return `${d} = ${DAYS[weekday(d)]}${i === 0 ? ' (today / aaj)' : i === 1 ? ' (tomorrow / kal)' : i === 2 ? ' (day after / parson)' : ''}`;
  }).join('\n');
  // at most 120 customers in the prompt: the ones named in the message first (keeps cost and size bounded)
  const lower = String(text).toLowerCase();
  const named = customers.filter(c => [c.name, ...(c.aliases || [])].some(n => lower.includes(String(n).toLowerCase().split(' ')[0])));
  const shortlist = [...new Set([...named, ...customers])].slice(0, 120);
  const roster = shortlist.map(c => `- ${c.name}${c.aliases?.length ? ` (also: ${c.aliases.join(', ')})` : ''}: lunch ${c.lunch} dabba, dinner ${c.dinner} dabba, extra roti lunch ${c.extra_lunch} / dinner ${c.extra_dinner}${c.note ? `, always: ${c.note}` : ''}`).join('\n');
  return `You convert a home tiffin kitchen's spoken message (Hindi, Hinglish, English or another Indian language) into structured meal changes. The message is either the kitchen owner (aunty) speaking, or a customer's WhatsApp voice note forwarded by her.

Calendar (India time):
${calendar}

Customers:
${roster}

Return ONLY a JSON object, no prose:
{
  "intent": "changes" | "add_customer" | "no_change" | "unclear",
  "changes": [ { "who": string|null, "start": "YYYY-MM-DD", "end": "YYYY-MM-DD", "meals": ["lunch"|"dinner"], "dabbas": {"op":"set","value":int} | {"op":"add","value":int} | {"op":"default"} | null, "extra": {"op":"add"|"set"|"total","value":int} | null, "note": {"op":"add","value":string} | {"op":"clear"} | null } ],
  "new_customer": { "name": string, "lunch": 0|1, "dinner": 0|1, "extra": int, "price": int|null } | null,
  "question": string|null
}

Rules:
- "who": the customer's name exactly as in the list if clearly identified. If only a first name is said and several customers share it, return just that first name (do NOT pick one). If the speaker does not name the customer (e.g. "Aunty, kal lunch mat bhejna"), return null. Never guess.
- Dates: "aaj"/today = today; "kal"/tomorrow = tomorrow; "parson" = day after tomorrow; weekday names = the next such day after today. Ranges ("kal se teen din", "ek hafte", "tomorrow and day after") set start and end. Single day: end = start. Never return past dates.
- Calendar dates: "3 december", "chauthi december", "2 se 4 december tak" = those dates. A day number with no month ("5 tareekh") = this month if still ahead, else next month. Intent unclear instead when the date is impossible ("31 november"), just passed, either-or ("5 ya 6 december", "monday ya tuesday"), open-ended ("3 december se", "2 december tak"), recurring ("har monday", "every"), counted from an unclear point ("do din baad"), "agle monday" (this coming one or the next?), or a weekday name that is today.
- Names may come in Hindi script (नेहा = Neha). A Hindi word is a name only where a name would be ("नेहा का", "मैं नेहा बोल रही हूं"), never an everyday word ("कमाल है", "आशा है"). If it could be two customers (Pooja / Puja), intent unclear.
- Meals: "khana", "dono", "both", or a full-day cancellation with no meal named = ["lunch","dinner"].
- Owner shorthand: "L"/"D" next to a day or a count = lunch/dinner ("Aman L 2 dabba kal", "Meera kal D 2 dabba"); "LD" = both meals; "<day> off" / "full off" / "dono time off" = both meals cancelled; "+1 roti" = 1 roti extra. A name before ":" at the start ("aman: kal lunch cancel") or signed at the end ("…, Neha" / "…. Neha") is the sender. "Rohit V" / "R Sharma" = the one customer whose names fit; if more than one fits, intent unclear.
- Delivery time ("kal lunch 1 baje tak bhej dena", "dinner jaldi bhejna") = a note on that meal ("1 baje tak", "jaldi"), never a cancel. A time that is a reason ("9 baje tak bata dungi", "2 baje tak rukna") or next to a negation = intent unclear.
- Cancel/skip/mat/nahi/band/rehne do = dabbas set 0. "double" = dabbas set 2. "N dabbe/tiffin" = dabbas set N. "ek dabba extra / ek aur dabba" (one MORE than usual) = dabbas add 1. "start again/phir se shuru/resume" = dabbas default.
- Roti: "N roti extra" = extra add N. "N roti kam" = extra add -N (fewer than the normal dabba is allowed). "total N roti" / "sirf N roti" = extra total N.
- Note: anything about WHAT goes in the dabba that is not a count of dabbas or roti: skipping an item ("chawal mat bhejna" → note add "chawal nahi"; it does NOT cancel the dabba), an extra item ("extra dal" → "extra dal"), taste ("kam teekha", "no onion"), packing ("alag dabbe mein sabzi"). Short Hinglish words, max 80 characters. "note hata do" / "normal bhejna" = note clear. Only cancel the dabba when the whole meal is cancelled.
- One change per customer per kind of instruction; split "X ka lunch cancel aur Y ko roti extra" into two changes. Ignore chit-chat and reasons.
- "naya customer ..." = intent add_customer with new_customer filled (price per meal in rupees if said, else null).
- Nothing to change ("no change", only praise) = intent no_change.
- Vague quantity ("thoda kam") or meaning you cannot pin down = intent unclear and a short "question".
- Also intent unclear (never guess) when: the speaker corrects themself ("nahi nahi", "sorry, dinner", "Monday, nahi Tuesday", "actually"); an instruction is negated ("cancel mat karna", "double nahi"); it is a question ("cancel hai kya?") or about the past ("kal lunch nahi aaya tha"); it is conditional or unsure ("shayad", "agar", "ho sakta hai"); a date you cannot map to the calendar above; or the person is a relative of a customer ("Kunal ki wife ka"). Also unclear when a count and a cancel for two meals are said in one breath ("L 2 D nahi"), an amount word sits between two items ("dal zyada chawal kam"), or a roti change is next to a negation ("1 roti extra nahi chahiye").

Message:
"""${String(text).slice(0, 1500)}"""`;
}

function extractJson(s) {
  const m = String(s).replace(/```(?:json)?/g, '').match(/\{[\s\S]*\}/);
  if (!m) throw new AiError('parse_bad_json', 'AI returned no JSON.');
  return JSON.parse(m[0]);
}

async function callLlm(provider, prompt) {
  const timeout = AbortSignal.timeout(30000);
  if (provider === 'gemini') {
    // Try the configured/current model first; if Google has retired or renamed it (404/400),
    // try the rolling alias before giving up (the caller then falls back to the rule parser).
    const models = [...new Set([env('GEMINI_MODEL') || 'gemini-3.8-flash', 'gemini-flash-latest'])];
    let lastErr;
    for (const model of models) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', signal: timeout,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env('GEMINI_API_KEY') },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }),
      });
      if (res.ok) {
        const data = await res.json();
        return data.candidates?.[0]?.content?.parts?.map(p => p.text).join('') ?? '';
      }
      lastErr = new AiError('llm_failed', `Gemini (${model}) error ${res.status}: ${(await res.text()).slice(0, 200)}`);
      if (![400, 404].includes(res.status)) break;
    }
    throw lastErr;
  }
  const isOpenai = provider === 'openai';
  const res = await fetch(isOpenai ? 'https://api.openai.com/v1/chat/completions' : 'https://api.sarvam.ai/v1/chat/completions', {
    method: 'POST', signal: timeout,
    headers: isOpenai
      ? { 'content-type': 'application/json', authorization: `Bearer ${env('OPENAI_API_KEY')}` }
      : { 'content-type': 'application/json', 'api-subscription-key': env('SARVAM_API_KEY'), authorization: `Bearer ${env('SARVAM_API_KEY')}` },
    body: JSON.stringify({
      model: isOpenai ? (env('OPENAI_MODEL') || 'gpt-4.1-mini') : (env('SARVAM_LLM_MODEL') || 'sarvam-105b'),
      temperature: 0,
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' },
    }),
  });
  if (!res.ok) throw new AiError('llm_failed', `${provider} error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? '';
}

// Returns { raw, parser, fallback_reason? }. Falls back to rules on any AI failure.
export async function interpret(text, customers, { today, contextDate, contextMeal, provider = parserProvider() } = {}) {
  if (provider === 'rules') return { raw: parseRules(text, customers, { today, contextDate, contextMeal }), parser: 'rules' };
  try {
    const raw = extractJson(await callLlm(provider, buildPrompt(text, customers, today)));
    return { raw, parser: provider };
  } catch (err) {
    return { raw: parseRules(text, customers, { today, contextDate, contextMeal }), parser: 'rules', fallback_reason: err.message.slice(0, 160) };
  }
}
