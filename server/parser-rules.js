// Keyless rule-based parser for Hinglish / Hindi / English meal changes.
// Used when no LLM key is configured, and as a fallback if the LLM fails.
// Output uses the same raw proposal shape as the LLM parser (see domain.prepareProposal).
import { addDays, nextWeekday, isDate } from './dates.js';
import { normalizeName, nameTokens, TITLES } from './domain.js';

const NUM = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  single: 1, double: 2, ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, panch: 5, paanch: 5, chhe: 6, che: 6, saat: 7, aath: 8, nau: 9, das: 10,
  bees: 20, tees: 30, chalis: 40, chaalis: 40, pachas: 50, pachaas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90, sau: 100,
  'शून्य': 0, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
  'अस्सी': 80, 'सौ': 100, 'साठ': 60, 'सत्तर': 70, 'नब्बे': 90, 'पचास': 50,
};
const NUM_WORD = Object.keys(NUM).sort((a, b) => b.length - a.length).map(escape).join('|');
const NUM_RE = `(\\d+|${NUM_WORD})`;
function escape(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function num(tok) { return /^\d+$/.test(tok) ? Number(tok) : NUM[tok]; }
const wb = (alts) => new RegExp(`(?:^|\\s)(?:${alts})(?=\\s|$)`, 'u');

const DOW = [
  ['sunday|sun|ravivar|itwar|itvaar|रविवार|इतवार|संडे', 0], ['monday|mon|somvar|somwar|सोमवार|मंडे', 1],
  ['tuesday|tue|mangalvar|mangalwar|मंगलवार', 2], ['wednesday|wed|budhvar|budhwar|बुधवार', 3],
  ['thursday|thu|guruvar|guruwar|brihaspativar|गुरुवार', 4], ['friday|fri|shukravar|shukrawar|शुक्रवार|फ्राइडे', 5],
  ['saturday|sat|shanivar|shaniwar|शनिवार|सैटरडे', 6],
];
const LUNCH = wb('lunch|lunches|लंच|dopahar|दोपहर');
const DINNER = wb('dinner|dinners|डिनर|raat|रात|shaam|शाम');
const BOTH = wb('dono|both|khana|khaana|खाना|meals|food|tiffin|टिफिन');
const CANCEL = wb("cancel|cancelled|skip|skipping|mat|matt|nahi|nahin|nai|band|bandh|no|not|don't|dont|won't|wont|rehne|rahne|मत|नहीं|नही|बंद|रहने|कैंसल");
const RESUME = wb('start|shuru|chalu|chaalu|resume|wapas|vapas|फिर|शुरू|चालू|वापस');
const NO_CHANGE = /(no change|koi change nahi|kuch change nahi|koi badlav nahi|same as usual|कोई बदलाव नहीं)/u;
const VAGUE = wb('thoda|thodi|kuch|little|some|zyada|jyada|थोड़ा|थोड़ी');
const NEW_CUSTOMER = /(naya customer|nayi customer|new customer|naye customer|नया कस्टमर|नया ग्राहक)/u;

export function normalizeText(text) {
  return String(text ?? '').normalize('NFKC').toLowerCase()
    .replace(/[०-९]/g, d => String('०१२३४५६७८९'.indexOf(d)))
    .replace(/₹\s*(\d+)/g, '$1 rupaye')
    .replace(/[“”"]/g, ' ').replace(/['’]s(?=\s|$)/g, ' ').replace(/['’]/g, '').replace(/,/g, ' , ').replace(/[?!।]/g, '.').replace(/\s+/g, ' ').trim();
}

export function parseRules(text, customers, { today, contextDate = null, contextMeal = null } = {}) {
  const t = normalizeText(text);
  if (!t) return { intent: 'unclear', changes: [], question: 'empty' };
  if (NEW_CUSTOMER.test(t)) return parseNewCustomer(t);
  if (NO_CHANGE.test(t)) return { intent: 'no_change', changes: [] };

  const protectedText = t
    .replace(/lunch\s*(aur|and|or|\+|&|,)\s*dinner/g, ' both_meals ')
    .replace(/dinner\s*(aur|and|or|\+|&|,)\s*lunch/g, ' both_meals ')
    .replace(/(tomorrow|kal)\s*(and|aur)\s*(the\s*)?(day after( tomorrow)?|parson|parso)/g, ' range_kal_parson ');
  // commas split too ("Rohit ka kal lunch cancel, Neha ko do roti extra"); shared who/date/meal carry over between clauses
  // sentences first; a new person in a NEW sentence doesn't inherit the last person's meals ("Kal Neha ka lunch nahi. Aman ko chawal nahi")
  const clauses = protectedText.split(/[;.\n]+/u).flatMap(sentence => sentence.split(/\s,\s|\s(?:aur|and|also|plus|or phir|फिर|और)\s/u)
    .map((text, i) => ({ text: text.trim(), sentenceStart: i === 0 }))).filter(c => c.text);

  const names = buildNameIndex(customers);
  const changes = [];
  let carry = { who: null, start: null, end: null, meals: null };
  let pending = [];   // names said before the instruction: "Rahul aur Neha dono ka kal lunch cancel"
  let unclearItem = false;
  for (const { text: clause, sentenceStart } of clauses) {
    const who = findWho(clause, names);
    const dates = findDates(clause, today);
    const meals = findMeals(clause);
    const ops = findOps(clause);
    if (!ops && new RegExp(`(?:^|\\s)(?:${ITEM_ALT})(?=\\s|$)`, 'u').test(clause)) unclearItem = true;   // an item with no clear instruction
    if (!ops && !who && !dates) continue;           // filler clause ("haan toh sunno")
    if (!ops) {
      // "… aur Aman ka bhi": same change for another person
      if (who && /(?:^|\s)(?:bhi|too|also|भी)(?=\s|$)/u.test(clause) && changes.length) {
        changes.push({ ...changes[changes.length - 1], who, ...(dates ? { start: dates.start, end: dates.end ?? dates.start } : {}) });
        continue;
      }
      if (who && who !== carry.who) { pending.push(who); if (sentenceStart) carry = { ...carry, meals: null }; }
      carry = { who: who ?? carry.who, start: dates?.start ?? carry.start, end: dates?.end ?? carry.end, meals: meals ?? carry.meals };
      continue;
    }
    if (ops === 'vague') return { intent: 'unclear', changes: [], question: 'quantity' };
    if (ops === 'unclear_item') { unclearItem = true; continue; }
    if (sentenceStart && who && who !== carry.who && !meals) carry = { ...carry, meals: null };
    const people = [...new Set([...pending, ...(who ? [who] : [])])];
    pending = [];
    if (!people.length) people.push(carry.who);
    for (const person of people.slice(0, -1)) changes.push({ who: person, _shared: true });   // filled in below
    const buildChangeWho = people[people.length - 1];
    const change = {
      who: buildChangeWho,
      start: dates?.start ?? carry.start ?? contextDate,
      end: dates?.end ?? (dates ? dates.start : null) ?? carry.end ?? carry.start ?? contextDate,
      // a full-day cancel or a note with no meal named covers both meals (prepare skips meals she doesn't get)
      meals: meals ?? carry.meals ?? ((ops.dabbas?.value === 0 && !ops.extra) || (ops.note && !ops.dabbas && !ops.extra) ? ['lunch', 'dinner'] : contextMeal ? [contextMeal] : []),
      dabbas: ops.dabbas ?? null,
      extra: ops.extra ?? null,
      note: ops.note ?? null,
    };
    if (change.end && change.start && change.end < change.start) change.end = change.start;
    for (const c of changes) if (c._shared) { Object.assign(c, { ...change, who: c.who }); delete c._shared; }
    changes.push(change);
    carry = { who: change.who, start: change.start, end: change.end, meals: change.meals };
  }
  // an item was mentioned but we couldn't tell what to do with it: ask rather than save half of it
  if (unclearItem) return { intent: 'unclear', changes: [], question: 'item' };
  if (!changes.length) return { intent: 'unclear', changes: [], question: 'not_understood' };
  return { intent: 'changes', changes };
}

// Words the parser itself uses: never treat them as part of a customer's name ("Pooja Tiffin" ≠ "kal tiffin mat bhejna").
const COMMAND_WORDS = new Set(['tiffin', 'tifin', 'lunch', 'dinner', 'khana', 'khaana', 'dabba', 'dabbe', 'dabbas', 'roti', 'rotiyan', 'chapati',
  'meal', 'meals', 'double', 'single', 'cancel', 'skip', 'band', 'bandh', 'extra', 'office', 'hostel', 'room', 'please', 'aunty',
  'kal', 'aaj', 'parson', 'nahi', 'nahin', 'bhejna', 'bhejo', 'dena', 'chahiye', 'subah', 'shaam', 'raat', 'week', 'hafte',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'टिफिन', 'लंच', 'डिनर', 'खाना', 'डब्बा', 'डब्बे', 'रोटी', 'कल', 'आज', 'परसों']);

function buildNameIndex(customers) {
  const entries = [];
  for (const c of customers) {
    const full = normalizeName(c.name);
    // a contact saved as just "Aunty" / "Didi" is never matched from speech (customers address her as "aunty"); she picks it by tap
    if (nameTokens(c.name).every(w => TITLES.has(w))) continue;
    entries.push({ form: full, who: c.name, kind: 'full' });
    for (const a of c.aliases ?? []) entries.push({ form: normalizeName(a), who: c.name, kind: 'full' });
    const first = full.split(' ')[0];
    if (first !== full) entries.push({ form: first, who: first, kind: 'first' });
    for (const a of c.aliases ?? []) { const f = normalizeName(a).split(' ')[0]; if (f) entries.push({ form: f, who: f, kind: 'first' }); }
    // later words of the name ("Bhattacharya"): tried only when no full or first name is heard; the matcher then asks to confirm
    for (const w of full.split(' ').slice(1)) if (w.length >= 4 && !/^\d+$/.test(w) && !COMMAND_WORDS.has(w)) entries.push({ form: w, who: w, kind: 'part' });
  }
  const rank = (e) => (e.kind === 'part' ? 1 : 0);
  return entries.filter(e => e.form.length >= 2 && !(e.kind !== 'full' && COMMAND_WORDS.has(e.form)))
    .sort((a, b) => rank(a) - rank(b) || b.form.length - a.form.length);
}

function findWho(clause, names) {
  for (const e of names) if (new RegExp(`(?:^|\\s)${escape(e.form)}(?=\\s|$|,)`, 'u').test(clause)) return e.who;
  return null;
}

function findDates(c, today) {
  if (/range_kal_parson/.test(c)) return { start: addDays(today, 1), end: addDays(today, 2) };
  const iso = c.match(/\d{4}-\d{2}-\d{2}/);
  let start = null;
  if (iso && isDate(iso[0])) start = iso[0];
  else if (wb('parson|parso|parsoon|परसों|परसो').test(c) || /day after tomorrow/.test(c)) start = addDays(today, 2);
  else if (wb('kal|kl|tomorrow|tmrw|कल').test(c)) start = addDays(today, 1);
  else if (wb('aaj|aj|today|tonight|आज').test(c)) start = today;
  else for (const [alts, dow] of DOW) if (wb(alts).test(c)) { start = nextWeekday(today, dow); break; }
  if (!start) return null;
  // durations: "teen din", "3 days", "ek hafte", "one week"
  const dur = c.match(new RegExp(`${NUM_RE}\\s*(din|dino|days?|दिन)`, 'u'));
  if (dur) return { start, end: addDays(start, Math.max(1, Math.min(31, num(dur[1]))) - 1) };
  if (/(hafte|hafta|week|हफ्ते|हफ़्ते)/u.test(c)) return { start, end: addDays(start, 6) };
  return { start, end: start };
}

function findMeals(c) {
  if (/both_meals/.test(c)) return ['lunch', 'dinner'];
  const l = LUNCH.test(c), d = DINNER.test(c);
  if (l && d) return ['lunch', 'dinner'];
  if (l) return ['lunch'];           // a named meal wins over "khana" ("lunch ka khana mat bhejna" = lunch only)
  if (d) return ['dinner'];
  if (BOTH.test(c)) return ['lunch', 'dinner'];
  return null;
}

// Items people add or leave out. Spoken forms → the word written in the note.
const ITEMS = [
  ['chawal', 'chawal|chaawal|chaval|rice|चावल'], ['dal', 'dal|daal|dhal|दाल'], ['sabzi', 'sabzi|sabji|subzi|subji|sabziyan|सब्जी|सब्ज़ी'],
  ['dahi', 'dahi|curd|दही'], ['raita', 'raita|रायता'], ['salad', 'salad|सलाद'], ['meetha', 'meetha|mitha|sweet|sweets|mithai|मीठा|मिठाई'],
  ['papad', 'papad|पापड़|पापड'], ['achaar', 'achaar|achar|pickle|अचार'], ['pyaaz', 'pyaaz|pyaz|piyaz|onion|onions|प्याज़|प्याज'],
  ['lahsun', 'lahsun|lehsun|garlic|लहसुन'], ['ghee', 'ghee|घी'], ['paratha', 'paratha|parantha|पराठा'],
];
const ITEM_ALT = ITEMS.map(([, alt]) => alt).join('|');
const ITEM_NAME = (word) => ITEMS.find(([, alt]) => new RegExp(`^(?:${alt})$`, 'u').test(word))?.[0] ?? word;
const NEG = "nahi|nahin|nai|na|mat|matt|no|not|don't|dont|without|bina|skip|band|मत|नहीं|नही|बिना";

// Notes for things that are not counted: "chawal mat bhejna" → "chawal nahi", "extra dal", "kam teekha", "Jain".
// Returns { notes: [...], rest } where rest has the note phrases removed (so "mat" there doesn't cancel the dabba).
function findNotes(c) {
  const notes = [];
  let rest = c;
  // label() may return null to leave the words alone
  const take = (re, label) => { rest = rest.replace(re, (...m) => { const l = label(m); if (!l) return m[0]; notes.push(l); return ' '; }); };
  const putVerb = /^\s*(dena|de|do|dijiye|dalna|daalna|dal|daal)\b/u;   // "roti extra daal dena": daal = put, not lentils
  // "do roti extra daal dena": daal = put (only when roti were just mentioned); "extra dal dena" = give extra dal
  const extraItem = (m) => (/^(daal|dal)$/u.test(m[1]) && putVerb.test(m.at(-1).slice(m.at(-2) + m[0].length)) && /(roti|rotiyan|chapati|phulka|रोटी)\s+(extra|zyada)\s*$/u.test(m.at(-1).slice(0, m.at(-2) + m[0].length).replace(/(?:daal|dal)\s*$/u, '').trim() + ' ') ? null : `extra ${ITEM_NAME(m[1])}`);
  take(new RegExp(`(?:^|\\s)(?:${NEG})\\s+(${ITEM_ALT})(?=\\s|$)`, 'gu'), m => `${ITEM_NAME(m[1])} nahi`);
  take(new RegExp(`(?:^|\\s)(${ITEM_ALT})\\s+(?:(?:ko|ka|ki|bhi|wala|wali|bilkul|ekdum|toh|to|bhi|mein|me|ke|saath|बिल्कुल|तो)\\s+)*(?:${NEG})(?:\\s+(?:dena|daalna|dalna|bhejna|bhejo|chahiye|karna|rakhna))?(?=\\s|$)`, 'gu'), m => `${ITEM_NAME(m[1])} nahi`);
  take(new RegExp(`(?:^|\\s)(?:extra|zyada|jyada|double|एक्स्ट्रा|ज्यादा)\\s+(${ITEM_ALT})(?=\\s|$)`, 'gu'), extraItem);
  take(new RegExp(`(?:^|\\s)(${ITEM_ALT})\\s+(?:extra|zyada|jyada|double|एक्स्ट्रा|ज्यादा)(?=\\s|$)`, 'gu'), extraItem);
  take(/(?:^|\s)(?:kam|less|halka|halki)\s+(?:teekha|tikha|teekhi|spicy|mirchi|masala|तीखा|मिर्च)(?=\s|$)/gu, () => 'kam teekha');
  take(/(?:^|\s)(?:teekha|tikha|teekhi|spicy|mirchi|masala|तीखा|मिर्च)\s+(?:kam|less|halka|mat|nahi|कम)(?=\s|$)/gu, () => 'kam teekha');
  take(/(?:^|\s)jain\s+(?:khana|khaana|food|wala|wali|style)(?=\s|$)/gu, () => 'Jain');   // bare "Jain" is a surname
  return { notes: [...new Set(notes)], rest };
}

const CLEAR_NOTE = /(?:^|\s)(?:note|notes|नोट)\s+(?:hata|hatao|hata do|clear|remove|mita|mitao|hatana|हटा|हटाओ)(?=\s|$)/u;

function findOps(c) {
  if (CLEAR_NOTE.test(c)) return { note: { op: 'clear' } };
  const { notes, rest } = findNotes(c);
  const ops = findCountOps(rest);
  // "chawal ... nahi" phrased in a way we didn't catch: an item word next to a cancel is never a whole-dabba cancel
  if (ops && ops !== 'vague' && ops.dabbas?.value === 0 && new RegExp(`(?:^|\\s)(?:${ITEM_ALT})(?=\\s|$)`, 'u').test(rest)) return 'unclear_item';
  if (ops === 'vague') return notes.length ? { note: { op: 'add', value: notes.join(' · ') } } : 'vague';
  if (!notes.length) return ops;
  return { ...(ops || {}), note: { op: 'add', value: notes.join(' · ') } };
}

function findCountOps(c) {
  const ops = {};
  const roti = '(roti|rotis|rotiyan|chapati|chapatis|phulka|रोटी|रोटियां)';
  let m;
  // "total 3 roti extra" / "total 3 extra roti" = 3 extra in all; "total 6 roti" / "sirf 2 roti" = roti in the whole dabba
  if ((m = c.match(new RegExp(`(total|kul|कुल)\\s*${NUM_RE}\\s*(?:${roti}\\s*(?:extra|एक्स्ट्रा)|(?:extra|एक्स्ट्रा)\\s*${roti})`, 'u'))))
    ops.extra = { op: 'set', value: num(m[2]) };
  else if ((m = c.match(new RegExp(`(total|kul|sirf|only|bas|कुल|सिर्फ)\\s*${NUM_RE}\\s*${roti}`, 'u'))))
    ops.extra = { op: 'total', value: num(m[2]) };
  else if ((m = c.match(new RegExp(`${NUM_RE}\\s*${roti}\\s*(kam|less|minus|कम)`, 'u'))) || (m = c.match(new RegExp(`${NUM_RE}\\s*(less|fewer)\\s*${roti}`, 'u'))))
    ops.extra = { op: 'add', value: -num(m[1]) };
  else if ((m = c.match(new RegExp(`${NUM_RE}\\s*(extra|zyada|aur|more|एक्स्ट्रा|ज्यादा)\\s*${roti}`, 'u'))) || (m = c.match(new RegExp(`${NUM_RE}\\s*${roti}\\s*(extra|zyada|more|एक्स्ट्रा|ज्यादा)`, 'u'))) || (m = c.match(new RegExp(`(extra|एक्स्ट्रा)\\s*${NUM_RE}\\s*${roti}`, 'u'))))
    ops.extra = { op: 'add', value: num(m[1].match(/^(extra|एक्स्ट्रा)$/) ? m[2] : m[1]) };

  const dabba = '(dabba|dabbe|dabbas|dabbon|tiffin|tiffins|box|boxes|meal|meals|plate|plates|डब्बा|डब्बे|टिफिन)';
  if (/double/.test(c)) ops.dabbas = { op: 'set', value: 2 };
  else if ((m = c.match(new RegExp(`${NUM_RE}\\s*${dabba}`, 'u')))) ops.dabbas = { op: 'set', value: num(m[1]) };
  else if (RESUME.test(c) && !CANCEL.test(c.replace(/phir se/g, ''))) ops.dabbas = { op: 'default' };
  // bare "na" is filler ("dena na"); only "na bhejna / na dena" cancels
  else if ((CANCEL.test(c) || /(?:^|\s)na\s+(?:bhej|bhejna|bhejo|dena|chahiye|aaye|aayega|आए|भेजना)/u.test(c)) && !ops.extra) ops.dabbas = { op: 'set', value: 0 };

  if (!ops.dabbas && !ops.extra) {
    if (VAGUE.test(c) && /(kam|less|zyada|more|कम|ज्यादा)/u.test(c)) return 'vague';
    return null;
  }
  return ops;
}

function parseNewCustomer(t) {
  const m = t.match(/(?:customer|कस्टमर|ग्राहक)\s*(?:add karo|add kar do|jodo)?[\s,:-]*(?:hai|naam|name|is)?[\s,:-]*([\p{L}\p{M}]+(?:\s[\p{L}\p{M}]+)?)/u);
  let name = m ? m[1] : null;
  if (name) name = name.split(/\s(lunch|dinner|aur|and|dono|ek|do|teen)\b/)[0].trim();
  if (name) name = name.replace(/\b\w/g, ch => ch.toUpperCase());
  const meals = findMeals(t) ?? ['lunch', 'dinner'];
  const roti = t.match(new RegExp(`${NUM_RE}\\s*(roti|rotis|रोटी)`, 'u'));
  const price = t.match(new RegExp(`${NUM_RE}(?:\\s*${NUM_RE})?\\s*(rupaye|rupay|rupees|rs|रुपये|रुपए)`, 'u'));
  let priceValue = null;
  if (price) priceValue = price[2] ? num(price[1]) * (num(price[2]) === 100 ? 100 : 1) + (num(price[2]) === 100 ? 0 : num(price[2])) : num(price[1]);
  return {
    intent: 'add_customer',
    new_customer: { name, lunch: meals.includes('lunch') ? 1 : 0, dinner: meals.includes('dinner') ? 1 : 0, extra: roti ? num(roti[1]) : 0, price: priceValue },
  };
}
