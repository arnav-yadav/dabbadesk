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
  ['sunday|ravivaar|raviwaar|ravivar|itwar|itvaar|रविवार|इतवार|संडे', 0], ['monday|mon|somvaar|somwaar|somvar|somwar|सोमवार|मंडे', 1],
  ['tuesday|tues|tue|mangalvaar|mangalwaar|mangalvar|mangalwar|मंगलवार', 2], ['wednesday|weds|wed|budhvaar|budhwaar|budhvar|budh|budhwar|बुधवार', 3],
  ['thursday|thurs|thur|thu|guruvaar|guruwaar|brihaspatvar|brihaspativaar|guruvar|guruwar|brihaspativar|गुरुवार', 4], ['friday|fri|shukra|shukravaar|shukrawaar|shukravar|shukrawar|शुक्रवार|फ्राइडे', 5],
  ['saturday|shani|shanivaar|shaniwaar|sanivar|shanivar|shaniwar|शनिवार|सैटरडे', 6],
];
const LUNCH = wb('lunch|lunches|launch|lanch|लंच|dopahar|दोपहर|subah|subha|सुबह|morning|afternoon');
const DINNER = wb('dinner|dinners|डिनर|raat|रात|shaam|sham|शाम|night|evening|tonight');
const BOTH = wb('dono|both|khana|khaana|खाना|meals|food|tiffin|टिफिन');
const CANCEL_ALTS = "cancel|cancelled|skip|skipping|mat|matt|nahi|nahin|nai|band|bandh|no|not|don't|dont|won't|wont|doesnt|does not|isnt|rehne|rahne|मत|नहीं|नही|बंद|रहने|कैंसल|कैंसिल|कैन्सल";
const CANCEL = wb(CANCEL_ALTS);
const RESUME = wb('start|shuru|chalu|chaalu|resume|wapas|vapas|फिर|शुरू|चालू|वापस');
const NO_CHANGE = /(no change|koi change nahi|kuch change nahi|koi badlav nahi|same as usual|कोई बदलाव नहीं)/u;
const VAGUE = wb('thoda|thodi|kuch|little|some|zyada|jyada|थोड़ा|थोड़ी');
const NEW_CUSTOMER = /(naya customer|nayi customer|new customer|naye customer|नया कस्टमर|नया ग्राहक|(?:नया|नए|नई|नयी)\s+customer)/u;
// Hindi-script words in a "naya customer" message, as Latin, so the guards and the reader below see them (Sarvam writes Hindi lines in Devanagari)
const NC_DEV = { 'नया': 'naya', 'नए': 'naye', 'नई': 'nayi', 'नयी': 'nayi', 'करो': 'karo', 'कर': 'kar', 'दो': 'do', 'जोड़ो': 'jodo', 'जोडो': 'jodo', 'और': 'aur', 'दोनों': 'dono', 'एक': 'ek', 'लंच': 'lunch', 'डिनर': 'dinner',
  'कल': 'kal', 'आज': 'aaj', 'परसों': 'parson', 'मत': 'mat', 'नहीं': 'nahi', 'नही': 'nahi', 'बंद': 'band', 'कैंसल': 'cancel', 'कैंसिल': 'cancel', 'डब्बा': 'dabba', 'डिब्बा': 'dabba', 'डब्बे': 'dabbe', 'डिब्बे': 'dabbe', 'टिफिन': 'tiffin', 'नोट': 'note' };

const DEV_GUARD = { 'बोल': 'bol', 'रही': 'rahi', 'रहा': 'raha', 'रहे': 'rahe', 'हूँ': 'hoon', 'हूं': 'hoon',
  // reported speech in Hindi script ("नेहा बोल रही थी", "phone आया था") so REPORTED sees it the same as Latin
  'था': 'tha', 'थी': 'thi', 'थे': 'the', 'आया': 'aaya', 'आयी': 'aayi', 'आई': 'aayi', 'कहा': 'kaha', 'बोला': 'bola', 'बोली': 'boli', 'फोन': 'phone', 'मैसेज': 'message', 'कॉल': 'call', 'मैंने': 'maine', 'मैने': 'maine', 'शायद': 'shayad', 'शायद्': 'shayad', 'अगर': 'agar', 'रुको': 'ruko', 'रुकिए': 'ruko', 'रुकिये': 'ruko', 'मतलब': 'matlab', 'सॉरी': 'sorry', 'सोरी': 'sorry',
  'गलती': 'galti', 'गलत': 'galat', 'पता': 'pata', 'बाद': 'baad', 'बताती': 'batati', 'बताता': 'batata', 'बताऊंगी': 'bataungi', 'बताऊँगी': 'bataungi', 'बताऊंगा': 'bataunga', 'बताऊँगा': 'bataunga',
  'में': 'mein', 'पक्का': 'pakka', 'सकता': 'sakta', 'सकती': 'sakti', 'सकते': 'sakte', 'हो': 'ho', 'वेट': 'wait', 'एक्चुअली': 'actually', 'अगले': 'agle', 'अगला': 'agla', 'हफ्ते': 'hafte', 'तारीख': 'tareekh', 'तारिख': 'tareekh', 'तक': 'tak', 'से': 'se', 'या': 'ya', 'ज्यादा': 'zyada', 'ज़्यादा': 'zyada', 'जादा': 'zyada', 'थोड़ा': 'thoda', 'थोडा': 'thoda', 'थोड़ी': 'thodi', 'थोडी': 'thodi', 'वापस': 'wapas', 'आऊंगी': 'aaungi', 'आऊँगी': 'aaungi', 'आऊंगा': 'aaunga', 'आऊँगा': 'aaunga', 'पेमेंट': 'payment', 'दिसंबर': 'december', 'दिसम्बर': 'december', 'नवंबर': 'november', 'नवम्बर': 'november', 'जनवरी': 'january', 'आगे': 'aage', 'हमेशा': 'hamesha', 'बिना': 'bina', 'सिर्फ': 'sirf', 'सिर्फ़': 'sirf', 'बस': 'bas', 'फिर': 'phir', 'नॉर्मल': 'normal', 'रखना': 'rakhna', 'रखो': 'rakho', 'रहेगा': 'rahega', 'चलेगा': 'chalega', 'भाई': 'bhai', 'बहन': 'behen', 'दीदी': 'didi', 'मामा': 'mama', 'मामी': 'mami', 'चाचा': 'chacha', 'चाची': 'chachi', 'भाभी': 'bhabhi', 'दादी': 'dadi', 'नानी': 'nani', 'वाला': 'wala', 'वाले': 'wale', 'वाली': 'wali', 'चालू': 'chalu', 'हां': 'haan', 'हाँ': 'haan', 'साथ': 'saath', 'घर': 'ghar', 'पास': 'paas', 'शादी': 'shaadi', 'बर्थडे': 'birthday', 'पार्टी': 'party' };
// A delivery-time request said plainly ("kal lunch 1 baje tak bhej dena", "dinner thoda jaldi bhejna", "डिनर आठ बजे के बाद भेजना"):
// only a meal + time + send verb, in a message with no negation and no question. Becomes a letters-only marker that findNotes
// turns into a note. Anything else with a time word still asks (it may be a reason: "9 baje tak bata dungi", "2 baje tak rukna").
const T_NUM = { ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12, baarah: 12,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'ग्यारह': 11, 'बारह': 12 };
const T_REL = { tak: 'tak', 'तक': 'tak', 'ke baad': 'baad', 'के बाद': 'baad', 'se pehle': 'pehle', 'से पहले': 'pehle' };
function timingMarkers(s) {
  if (/\?/.test(s) || /(?:^|\s)(?:na|naa|nhi|nahi|nahin|nai|nako|mat|mt|matt|no|not|off|band|bnd|bandh|cancel|skip|rehne|rahne|ruk\S*|rok\S*|hold|sakti|sakte|sakta|kya|न|ना|नहीं|नही|मत|बंद|कैंसल|रुक\S*|क्या)(?=\s|$|[,.])/u.test(s)) return s;
  if (/(?:^|\s)(?:jaldi|जल्दी|early)(?=\s|$)/u.test(s) && /(?:^|\s)(?:late|लेट|der)(?=\s|$)/u.test(s)) return s;   // "jaldi late": which?
  const W = Object.keys(T_NUM).join('|');
  return s.replace(new RegExp(`(?<=^|\\s)(lunch|dinner|लंच|डिनर)\\s+(?:(?:thoda|thodi|थोड़ा|थोडा)\\s+)?(?:(jaldi|late|जल्दी|लेट)\\s+)?(?:(\\d{1,2}(?:[:.]\\d{2})?|${W})\\s*(?:baje|बजे)(?:\\s+(tak|ke\\s+baad|se\\s+pehle|तक|के\\s+बाद|से\\s+पहले))?\\s+)?(?:(jaldi|जल्दी)\\s+)?(bhejna|bhej\\s+dena|bhejo|bhej\\s+do|bhejiye|bhej\\s+dijiye|भेज\\s+देना|भेजना|भेजो|भेज\\s+दो)(?=(?:\\s+(?:please|pls|plz|aunty|aunti|ji|thanks|thx))*\\s*[.,]?\\s*$)`, 'gu'),
    (m, meal, when1, hour, rel, when2, verb, at, str) => {
      if (!when1 && !hour && !when2) return m;
      // only the message's last request, never right after another meal ("lunch aur dinner 8 baje"), hours 1–12 only
      if (/(?:lunch|dinner|लंच|डिनर)\s*(?:aur|and|,|और|&|\/|ya|or)?\s*$/u.test(str.slice(0, at))) return m;
      const hn = hour ? Number(T_NUM[hour] ?? String(hour).split(/[:.]/)[0]) : null;
      if (hour && !(hn >= 1 && hn <= 12)) return m;
      const h = hour ? String(T_NUM[hour] ?? hour).replace(/[:.]/, 'x').replace(/\d/g, d => 'abcdefghij'[d]) : '';
      const w = (when1 || when2) ? (/^(?:late|लेट)$/u.test(when1 ?? '') ? 'late' : 'jaldi') : 'no';
      return `${meal} tnote_${h || 'none'}_${rel ? T_REL[rel.replace(/\s+/g, ' ')] : 'at'}_${w} ${verb}`;
    });
}
export function normalizeText(text) {
  return timingMarkers(String(text ?? '').normalize('NFKC').toLowerCase())
    .replace(/^\s*((?:[\p{L}\p{M}]+\s+){0,2}[\p{L}\p{M}]+)\s*(?::|\s[-–]\s)\s*/u, (m, who) => (/(?:^|\s)(?:kal|aaj|parson|parso|lunch|dinner|note|naya|nayi|new|customer|cancel|aunty|hi|hello|namaste|re|fwd)(?=\s|$)/u.test(who) ? m : `${who} here , `))
    .replace(/\u093c/g, '').replace(/डबल/g, 'double')
    // "Sana's afternoon lunch", "night dinner" (English from Sarvam's translation): the time word is the meal, not part of a name
    .replace(/(?:^|\s)(?:afternoon|noon|evening|night)\s+(?=(?:lunch|dinner)(?:\s|$|[,.!?]))/gu, ' ')
    // Hindi-script words the guards below look for (Chrome's hi-IN speech writes Devanagari)
    .replace(/नहीं\s+नहीं/gu, 'nahi nahi').replace(/[\u0900-\u097f]+/gu, (w) => DEV_GUARD[w] ?? w)
    // chit-chat that contains "mat/nahi/no" but isn't about food: "tension mat lena", "bhoolna mat", "no problem", greetings, "late bata rahi"
    .replace(/(?:^|\s)(?:tension|chinta|fikar|fikr|bura|pareshan|worry|takleef)\s+(?:mat|na|nahi|nahin|not)(?:\s+(?:lena|lijiye|karna|kariye|karo|kijiye|maniye|maano|manna|maaniye))?(?=\s|[,.!?]|$)/gu, ' ')
    .replace(/(?:^|\s)(?:koi\s+baat\s+nahi|koi\s+dikkat\s+nahi|agar\s+late\s+ho\s+jaye|late\s+ho\s+jaye\s+toh\s+bhi\s+chalega)(?=\s|[,.!?]|$)/gu, ' ')
    // polite requests phrased as questions: "cancel ho sakta hai kya?", "kya main 2 roti extra le sakti hoon?"
    .replace(/(?:^|\s)(?:ho\s+sakta\s+hai|ho\s+sakti\s+hai|kar\s+sakti\s+ho|kar\s+sakte\s+ho|kar\s+sakti\s+hain|le\s+sakti\s+hoon|le\s+sakta\s+hoon|mil\s+sakta\s+hai|mil\s+sakti\s+hai)\s+(?:kya)?\s*\??(?=\s|$)/gu, ' please ')
    .replace(/(?:^|\s)kya\s+(?:main|mai|hum|aap)\s+(?=\S)/gu, ' please ')
    .replace(/(?:^|\s)(?:bhool\w*\s+(?:mat|na|nahi)(?:\s+\w+)?|(?:mat|na)\s+bhool\w*)(?=\s|[,.!?]|$)/gu, ' ')
    .replace(/(?:^|\s)no\s+(?:problem|worries|worry|issue|tension)(?=\s|[,.!?]|$)/gu, ' ')
    .replace(/(?:^|\s)good\s+(?:morning|night|evening|afternoon)(?=\s|[,.!?]|$)/gu, ' ')
    .replace(/(?:^|\s)(?:sorry\s+for\s+(?:the\s+)?late\w*|itna\s+late|late\s+(?:message|msg|reply|bata\w*|bol\w*|ho\s+gaya|hua)|sorry\s+late)(?=\s|[,.!?]|$)/gu, ' sorry ')
    .replace(/(?:^|\s)(?:thank\s*you|thanks|thnx|shukriya|dhanyavaad|dhanyawad)(?=\s|[,.!?]|$)/gu, ' ')
    .replace(/[०-९]/g, d => String('०१२३४५६७८९'.indexOf(d)))
    // "ghar pe nahi hu" (not at home) is a reason, not a cancel
    .replace(/(?<=^|\s)(?:main\s+)?(?:ghar|room|flat)\s+(?:pe|par|mein)\s+(?:nahi|nahin)\s+(?:hu|hoon|hun|hogi|hoga|rahungi|rahunga|hai)(?=\s|$|[,.!?])/gu, ' ghar-pe-nahi ')
    // "chalu rakhna" (keep it going) is a keep, not a restart
    .replace(/(?<=^|\s)(?:chalu|chaalu|चालू)\s+(?:rakhna|rakho|rakhiye|rahega|rahegi|rehne\s+do|रखना|रखो|रहेगा)(?=\s|$|[,.!?])/gu, 'rakhna')
    // "tabiyat theek nahi" (not feeling well) is a reason, not a cancel
    .replace(/(?<=^|\s)(?:(?:meri|mera|uski|unki)\s+)?(?:tabiyat|tabiyet|tabeeyat|health|mood|mann|man|तबीयत)\s+(?:theek|thik|thiik|achhi|acchi|sahi|ठीक|अच्छी)\s+(?:nahi|nahin|nai|नहीं)(?:\s+(?:hai|thi|lag\s+rahi|लग\s+रही|है))?(?=\s|$)/gu, ' tabiyat-kharab ')
    // WhatsApp typos and owner shorthand: "cancle", "lnch", "dnr", "prsu"; "Neha L off kal", "Aman D x2 parso"
    .replace(/(?<=^|\s)(?:cancle|cancl|cncl|cancal|cansel|kancel)(?=\s|$)/gu, 'cancel').replace(/(?<=^|\s)(?:lnch|lunh|luch|lanch)(?=\s|$)/gu, 'lunch')
    .replace(/(?<=^|\s)(?:dnr|dinr|dinnr)(?=\s|$)/gu, 'dinner').replace(/(?<=^|\s)(?:prsu|parsu|parsoo)(?=\s|$)/gu, 'parson')
    .replace(/(?<=^|\s)l\s+(off|cancel|band|x2|double)(?=\s|$)/gu, 'lunch $1').replace(/(?<=^|\s)d\s+(off|cancel|band|x2|double)(?=\s|$)/gu, 'dinner $1')
    // owner shorthand "Aman L 2 dabba kal", "Meera kal D 2 dabba", "parson L off, D normal": L/D right after a day or right before a count/instruction
    .replace(new RegExp(`(?<=(?:^|\\s)(?:kal|aaj|parson|parso|${DOW.map(([x]) => x).join('|')})\\s)([ld])(?=\\s|$|,)`, 'gu'), (m, x) => (x === 'l' ? 'lunch' : 'dinner'))
    .replace(/(?<=^|\s)([ld])(?=\s+(?:\d+|ek|do|teen|char|chaar|kam|no|normal|nahi|off|cancel|band)(?:\s|$|,))/gu, (m, x) => (x === 'l' ? 'lunch' : 'dinner'))
    // "Sana parson full off", "friday ko dono time off", "R Sharma kal off": the whole day off ("kal mera off hai" is a reason)
    .replace(new RegExp(`(?<=(?:^|\\s)(?:kal|aaj|parson|parso|${DOW.map(([x]) => x).join('|')})(?:\\s+ko)?\\s)(?:(?:full|pura|poora|puri|dono\\s+time|all\\s+day)\\s+)?off(?=\\s*(?:$|[,.]|(?:please|pls|plz|kar\\s+do|kar\\s+dena|kardo|aunty|aunti|ji)(?:\\s|$|[,.])))`, 'gu'), 'khana cancel')
    .replace(/(?<=^|\s)(lunch|dinner)\s+x2(?=\s|$)/gu, '$1 double')
    .replace(/(?<=^|\s)l\s+(?=(?:mein|me)(?:\s|$))/gu, 'lunch ').replace(/(?<=^|\s)d\s+(?=(?:mein|me)(?:\s|$))/gu, 'dinner ')
    // "lunch off", "off lunch", "लंच ऑफ": a cancel only next to a meal ("kal mera off hai" is a day off, a reason)
    .replace(/(?<=^|\s)(lunch|dinner|khana|tiffin|dabba|लंच|डिनर|खाना|टिफिन)\s+(?:off|ऑफ)(?=\s|$)/gu, '$1 cancel').replace(/(?<=^|\s)(?:off|ऑफ)\s+(lunch|dinner|khana|tiffin|लंच|डिनर)(?=\s|$)/gu, 'cancel $1')
    // "एक तारीख", "teen tareekh": a number word before a date word is a day number
    .replace(/(?:^|\s)(एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|नौ|दस|ek|do|teen|tin|char|chaar|paanch|panch|chhe|saat|aath|nau|das)\s+(तारीख|तारिख|tareekh|tarikh|tarik|तक|tak)(?=\s|$)/gu, (m, n, w) => ` ${({ 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10 })[n]} ${w}`)
    // "wed-fri", "monday-friday": two weekdays joined by a dash are a range ("se … tak"); a slash ("tue/fri": both? either?) or
    // three joined ("wed-thu-fri") can't be read safely → a marker that asks
    .replace(/(?<=^|\s)[a-z\u0900-\u097f]+(?:\s*[-–\/]\s*[a-z\u0900-\u097f]+)+(?=\s|$)/gu, (m) => {
      const parts = m.split(/\s*([-–\/])\s*/u); const words = parts.filter((_, k) => k % 2 === 0); const seps = parts.filter((_, k) => k % 2 === 1);
      const isDow = (w) => DOW.some(([alts]) => new RegExp(`^(?:${alts})$`, 'u').test(w));
      if (!words.some(isDow)) return m;
      return words.length === 2 && words.every(isDow) && seps[0] !== '/' ? `${words[0]} se ${words[1]} tak` : ' dowpair_unread ';
    })
    // "एक से पांच दिसंबर", "ek se paanch december": number words in a date range before a month become digits
    .replace(/(?:^|\s)(एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|नौ|दस|ek|do|teen|tin|char|chaar|paanch|panch|chhe|saat|aath|nau|das|\d{1,2})\s+(से|se)\s+(एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|नौ|दस|ek|do|teen|tin|char|chaar|paanch|panch|chhe|saat|aath|nau|das|\d{1,2})\s+(दिसंबर|दिसम्बर|december|dec|जनवरी|january|jan)(?=\s|$)/gu,
      (m, a, se, b, mon) => { const N = { 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10 }; return ` ${N[a] ?? a} ${se} ${N[b] ?? b} ${mon}`; })
    // "दो दिसंबर को", "दिसंबर एक को": a number word next to a month is a date
    .replace(/(?:^|\s)(एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|नौ|दस|ek|do|teen|tin|char|chaar|paanch|panch|chhe|saat|aath|nau|das)\s+(दिसंबर|दिसम्बर|december|dec|जनवरी|january|jan)(?=\s|$)/gu, (m, n, mon) => ` ${({ 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10 })[n]} ${mon}`)
    .replace(/(?:^|\s)(दिसंबर|दिसम्बर|december|dec)\s+(एक|दो|तीन|चार|पांच|पाँच|छह|सात|आठ|नौ|दस|ek|do|teen|tin|char|chaar|paanch|panch|chhe|saat|aath|nau|das|\d{1,2})\s+(को|ko|ka|का)(?=\s|$)/gu, (m, mon, n, k) => ` ${({ 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10 })[n] ?? n} ${mon} ${k}`)
    // "डिब्बे", "dibba": the same word as dabba; "+1 roti" = one extra roti; "LD" = both meals
    .replace(/डिब्ब/gu, 'डब्ब').replace(/(?<=^|\s)dibb(a|e|on)(?=\s|$)/gu, 'dabb$1')
    .replace(/(?:^|\s)\+\s*(\d{1,2})\s+(roti|rotis|रोटी)(?=\s|$)/gu, ' $1 $2 extra').replace(/(?<=^|\s)ld(?=\s|$)/gu, 'lunch aur dinner')
    // "ek dabba aur bhej dena": one MORE dabba (only right before a send verb; "ek dabba aur 2 roti" stays a list)
    .replace(/(?:^|\s)(ek|1|एक)\s+(dabba|dabbe|tiffin|डब्बा|डब्बे|टिफिन)\s+(?:aur|और)(?=\s+(?:bhej\S*|de|dena|dedo|chahiye|chaiye|भेज\S*|देना|दे|चाहिए)(?:\s|$|[,.]))/gu, ' $1 $2 extra')
    .replace(/₹\s*(\d+)/g, '$1 rupaye')
    .replace(/[“”"]/g, ' ').replace(/['’]s(?=\s|$)/g, ' ').replace(/['’]/g, '').replace(/,/g, ' , ').replace(/[?!।]/g, '.').replace(/\s+/g, ' ').trim()
    .replace(/\s*\.\s*([\p{L}\p{M}]+(?:\s+[\p{L}\p{M}]+)?)\s*\.?$/u, (m, w) => (/(?:^|\s)(?:kal|aaj|parson|parso|lunch|dinner|cancel|band|nahi|mat|please|pls|thanks|thx|ok|okay|ji|aunty|bhi|hai)(?=\s|$)/u.test(w) || w.split(' ').some(x => COMMAND_WORDS.has(x) || NUM[x] !== undefined || /\d/.test(x)) ? m : ` , ${w}`));
}

// Guards: when a sentence corrects itself, negates an instruction, asks a question, talks about the past, hedges,
// or names a date we can't read, the rule parser asks instead of guessing. (Asking is always safe; a wrong save is not.)
const CORRECTION = /(?:^|\s)(nahi nahi|nahin nahin|no no|galti se|galat bola|i mean|wait|ruko|arre nahi|ignore karna|ignore kar do|ignore kijiye)(?=\s|$)|(?:cancel|band|mat|nahi|extra|double|lunch|dinner)\b.*\sactually\s+(?:\S+\s+){0,2}(?:lunch|dinner|kal|aaj|parson|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d+)(?=\s|$)|(?:^|\s)(?:ka|ki|ke)\s+nahi\s*[,.]|[,.]\s*(?:nahi|nahin|no)\s+(?!chahiye|bhejna|bhejo|dena|lunch|dinner|khana|roti|chawal|dal|sabzi|tiffin|dabba|meal|change|badlav)\S|(?:^|[,.]\s*)(?:nahi|no)\s+(?:rehne do|rahne do|chhodo|chodo)/u;
// "sorry" is an apology ("sorry last minute") unless a name, meal, day or number follows it ("lunch, sorry dinner")
const SORRY_FIX = /(?:^|\s)(?:sorry|matlab)\s*,?\s+(?:lunch|dinner|kal|aaj|parson|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d+|ek|do|teen|char|chaar)(?=\s|$)/u;
// reported speech is not a past event: "Neha bol rahi thi kal lunch nahi" = Neha said …
const REPORTED = /(?<!(?:maine|mene|maine pehle|i)\s(?:\S+\s){0,2})(?:^|\s)(bol rahi thi|bol raha tha|bol rahe the|keh rahi thi|keh raha tha|bola tha|boli thi|kaha tha|kahi thi|phone aaya tha|phone aayi thi|message aaya tha|call aaya tha)(?=\s|$)/gu;
const DONT = /(?:^|\s)(?:not\s+cancel\w*|(?:no|not)\s+(?:band|skip\w*)|(?:cancel|band|bandh|skip|rok\w*|mana|double|bhejna band|कैंसल|बंद)\s+(?:mat|nahi|nahin|na|not|mt|nhi|nai|naa|matt|mut|मत|नहीं|ना|नही|नहि|न)|(?:don'?t|dont|do not|mat|na|nhi|matt|mut|naa)\s+(?:cancel|band|skip|rok\w*|mana))(?=\s|$)/u;
const HEDGE = /(?:^|\s)(shayad|shaayad|agar|maybe|ho sakta|pata nahi|poochna|puchna|confirm karke|baad mein bata\w*|bataungi|bataunga|dekhte hain|sochke|soch ke|jab woh|jab wo)(?=\s|$)/u;
const QUESTION_WORD = /(?:^|\s)(kya|kyun|kab|kaise|kaisa|kaisi|why|is my|are you|will there|is there|will you|do you|क्या|कैसा|कैसी|क्यों|कब)(?=\s|$)/u;
const EXCEPT_DAY = '(?:kal|aaj|parson|parso|mon|tue|wed|thu|fri|monday|tuesday|wednesday|thursday|friday|saturday|sunday|somvar|mangalvar|budhvar|guruvar|shukravar|shanivar|ravivar|lunch|dinner|din|dino|tareekh|tarikh|\\d{1,2}(?:st|nd|rd|th)?|dowlist_[a-g]+|range_dow_[a-h]+|both_meals|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|रविवार|लंच|डिनर|कल|आज|परसों)';
// "ke alawa", "except", "mein se ek": the opposite or a subset → ask. "chhod ke", "beech", "between", "baaki" only right
// after a day or meal ("monday chhod ke", "monday aur friday ke beech") — "gate pe chhod ke jana", "baaki sab theek" are fine
const EXCEPT_DAY_ONLY = EXCEPT_DAY.replace(/lunch\|dinner\||\|both_meals|\|लंच\|डिनर/g, '');   // "lunch bina chawal" is a note, not an exclusion
const CHHOD = '(?:(?:chhod|chod|chhor|chor)(?:o|na|ne|kar|kr|ke|ker|de|do|di|iye|kar\\s+ke)?|छोड\\S*)(?:\\s+(?:ke|kar|kr|के|कर|do|dena|दो|देना))?';
const EXCEPT = new RegExp([
  // always: "ke alawa", "except", "mein se ek", "atirikt"
  `(?:^|\\s)(?:(?:ke\\s+)?(?:alawa|alava|alaawa|alaava|aalava|aalawa|elawa|illava|illawa|ilawa|ilava|ilaava)|(?:ke\\s+)?(?:sivah|siwah)|except|excluding|exclude\\S*|atirikt|(?:mein|me|में)\\s+(?:se|से)\\s+(?:ek|एक|koi|कोई)|one of|के\\s+अलावा|अलावा|सिवा|सिवाय|अतिरिक्त)(?=\\s|$)`,
  // "monday chhod ke", "monday wala chhod ke", "chhod do lunch" — a day or meal within 2 words; a drop-off ("chhod ke jana") is fine
  `(?:^|\\s)${EXCEPT_DAY}\\s+(?:\\S+\\s+){0,2}${CHHOD}(?!\\s+(?:jana|jaana|jaiye|jao|jaao|aana|aao|aaiye|जाना|आना))(?=\\s|$)`,
  `(?:^|\\s)${CHHOD}\\s+(?:\\S+\\s+)?${EXCEPT_DAY}(?=\\s|$)`,
  // "monday ke bina", "monday ko hata ke / nikal ke"
  `(?:^|\\s)(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|somvar|mangalvar|budhvar|guruvar|shukravar|shanivar|ravivar|dowlist_[a-g]+|range_dow_[a-h]+|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|रविवार)\\s+(?:(?:ke|ko|wala|wale)\\s+)?bina(?=\\s|$)`,
  `(?:^|\\s)${EXCEPT_DAY_ONLY}\\s+(?:\\S+\\s+){0,2}(?:hata\\s*(?:ke|kar|kr)|hatake|hatakar|nikal\\s*(?:ke|kar|kr)|nikaal\\s*(?:ke|kar|kr)|nikalke)(?=\\s|$)`,
  // "siwa" after "ke" or a day ("monday ke siwa", "monday siwaay")
  `(?:^|\\s)(?:ke|के|${EXCEPT_DAY})\\s+(?:\\S+\\s+)?(?:siwa|siva|siwaay|sivay|sivaay|siwai)(?=\\s|$)`,
  // "baaki din cancel", "baaki sab band" (but "baaki sab theek", "baaki kuch nahi", "baaki paise" are filler)
  `(?:^|\\s)(?:baaki|baki|बाकी)\\s+(?:sab\\s+|सब\\s+)?(?:din|dino|days|hafta|hafte|lunch|dinner|meals?|khana|दिन|लंच|डिनर)\\s+(?:\\S+\\s+){0,2}(?:cancel|band|bandh|mat|nahi|nahin|skip|double|कैंसल|बंद|नहीं|मत)(?=\\s|$)`,
  `(?:^|\\s)(?:baaki|baki|बाकी)\\s+(?:(?:sab|सब)\\s+)?(?:cancel|band|bandh|skip|कैंसल|बंद)(?=\\s|$)`,
  // "monday aur friday ke beech", "between monday and friday"
  `(?:^|\\s)${EXCEPT_DAY}\\s+(?:\\S+\\s+){0,2}(?:beech|bich|darmiyan|between|बीच)(?=\\s|$)|(?:^|\\s)between\\s+(?:\\S+\\s+){0,2}${EXCEPT_DAY}(?=\\s|$)`,
].join('|'), 'u');
const PAST = /(?:^|\s)(did not|didnt|not come|not coming|lautaya|lautayi|lautaye|lautana|returned|was|था|थी|थे|आया|आई|हुआ|गया|गई|tha|thi|hua|hui|ho gaya|ho gayi|kiya|kiye|aaya|aayi|aaye|khaya|khayi|mila|mili|gaya|gayi|bheja|accha tha|achha tha)(?=\s|$)/u;
const OK_WORDS = /(?:^|\s)(theek hai|thik hai|normal|as usual|same as usual|same rahega|wahi rahega|chalega|ok hai|zaroor bhejna|bhejna zaroor)(?=\s|$)|^(?:just|sirf|only|bas)\s+(?:lunch|dinner)(?:\s+(?:bhejna|bhejo|chahiye|dena))?$/u;
// plan changes ("ab se sirf lunch", "from now only dinner") are not one-day changes → ask
const PLAN = /(?:^|\s)(ab se|aaj se hamesha|hamesha|from now|from now on|permanently|sirf lunch|sirf dinner|only lunch|only dinner|bas lunch|bas dinner)(?=\s|$)/u;
// timing requests ("time pe mat bhejna, 2 baje bhejna") are not cancels → ask
const TIMING = /(?:^|\s)(\d{1,2}\s*baje|time pe|time par|late|jaldi|der se|early|der)(?=\s|$)/u;
const DATE_UNREAD = /(?:^|\s)sat(?=\s|$)|(?:^|\s)sun\s+(?:ko|ka|ki|lunch|dinner|dono|band|off|cancel|sat|bhi)(?=\s|$)|(?:^|\s)(?:sat|fri|thu|wed|tue|mon)\s+sun(?=\s|$)|(?:^|\s)\d{1,2}\s*[\/-]\s*\d{1,2}(?:\s*[\/-]\s*\d{2,4})?(?=\s|$)|(?:^|\s)(?:diwali|deepawali|dhanteras|holi|christmas|xmas|new\s+year|eid|rakhi|raksha\s+bandhan|navratri|dussehra|dashehra|chhath|lohri|pongal|onam|narak\s+chaturdashi)\s+(?:pe|par|ko|tak|se|on|ke\s+din|wale\s+din|ke\s+baad|ke\s+pehle|ke\s+agle\s+din)(?=\s|$)|(?:^|\s)[a-z]\d{1,2}(?=\s|$)|(?:^|\s)(?:kuch|kuchh|kai|few|some|कुछ|कई)\s+(?:din|dino|days|दिन)(?=\s|$)|(?:^|\s)(?:us\s+din|usi\s+din|that\s+day|उस\s+दिन|उसी\s+दिन)(?=\s|$)|(?:^|\s)(?:sirf\s+)?(?:weekdays|weekday|weekends|working\s+days|office\s+wale\s+din)(?=\s|$)|(?:^|\s)(?<!(?:^|\s)(?:se|from)\s(?:\S+\s)?)(?:kal|aaj|parson|parso|कल|आज|परसों)\s+(?:tak|till)(?=\s|$)|(?:^|\s)(?:double|x2|extra|cancel)\s+off(?=\s|$)|(?:^|\s)(?:tab\s+tak|jab\s+tak|तब\s+तक|जब\s+तक|hai\s+tak|है\s+(?:तक|tak))(?=\s|$)|(?:^|\s)(?:narson|narsoon|narso|tarson|tarsoon|tarso|agle\s+din|agla\s+din|next\s+day)(?=\s|$)|(?:^|\s)\d{1,2}\s*(?:ko|ka|ki|ke|th|st|nd|rd)(?=\s|$)|(?:^|\s)(tarikh|tareekh|tarik|date|december|dec|january|jan|february|feb|november|nov|till|until|upto|agle hafte|agla hafta|next week|is hafte|this week|roz|rozana|daily|har din|everyday|every day|weekend|mahine|month)(?=\s|$)/u;

// Devanagari names: Chrome's Hindi speech recognition writes "नेहा", the roster says "Neha".
// Each Devanagari word becomes a loose Latin pattern (the inherent "a" optional, as Hindi drops it: कमला = Kamla);
// it is replaced by a customer's name word only when it matches that word completely. Keywords are left alone.
const DEV_V = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ii', 'उ': 'u', 'ऊ': 'uu', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o' };
const DEV_M = { 'ा': 'aa', 'ि': 'i', 'ी': 'ii', 'ु': 'u', 'ू': 'uu', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e' };
const DEV_C = { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h' };
const DEV_KEYWORDS = new Set('कमाल कल आज परसों परसो लंच डिनर रात शाम सुबह दोपहर खाना टिफिन डब्बा डिब्बा का की के को ने से मत नहीं नही बंद रहने कैंसल कैंसिल कर करो करना दो देना दे दीजिए भेजना भेजो भेज रोटी एक्स्ट्रा double और भी है हैं हूं हूँ हुँ मैं आंटी आंटीजी नमस्ते बोल रहा रही रहे जी चाहिए दाल चावल सब्ज़ी सब्जी मेरा मेरी मेरे लिए में मे वाला वाली बस सिर्फ ज्यादा कम थोड़ा प्लीज़ प्लीज'.split(' '));
const skeleton = (s) => s.toLowerCase().replace(/[^a-zA]/g, '').replace(/([bcdgjklmnprstvzA])h/g, '$1').replace(/w/g, 'v').replace(/f/g, 'p').replace(/z/g, 'j').replace(/q/g, 'k')
  .replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/([a-z])\1+/g, '$1');
// Devanagari word → Latin letters, an unwritten vowel as "A" ("अमित" → "amitA"); null if not a plain Devanagari word
function devLatin(word) {
  const ch = [...word]; let out = '';
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (DEV_V[c]) out += DEV_V[c];
    else if (DEV_C[c]) { out += DEV_C[c]; const n = ch[i + 1]; if (DEV_M[n]) { out += DEV_M[n]; i++; } else if (n === '्') i++; else out += 'A'; }
    else if (c === 'ं' || c === 'ँ') out += 'n';
    else if (c === 'ः') continue;
    else return null;   // not a plain Devanagari word
  }
  return out;
}
function devPattern(word) {
  const out = devLatin(word);
  if (out === null) return null;
  const sk = skeleton(out.replace(/A$/, ''));
  return sk.replace(/A/g, '') .length >= 3 ? new RegExp(`^${sk.replace(/A/g, 'a?')}$`) : null;
}
function romanizeNames(t, customers) {
  if (!/[\u0900-\u097f]/u.test(t)) return t;
  const words = [];   // [skeleton, latin word]; two customers spelt alike (Pooja / Puja) both stay, so the word then matches neither
  for (const c of customers) for (const n of [c.name, ...(c.aliases ?? [])]) for (const w of normalizeName(n).split(' ')) if (w && !/[\u0900-\u097f]/u.test(w) && !TITLES.has(w)) words.push([skeleton(w), w]);
  const toks = t.split(' ');
  const latin = toks.map((w) => {
    if (!/^[\u0900-\u097f]+$/u.test(w) || DEV_KEYWORDS.has(w) || NUM[w] !== undefined) return null;
    const re = devPattern(w); if (!re) return null;
    const hits = [...new Set(words.filter(([sk]) => re.test(sk)).map(([, l]) => l))];
    return hits.length === 1 ? hits[0] : null;
  });
  // only in a name's position: before का/की/के/को/ने/जी/बोल/और (or a following name word), or after मैं — so "कमाल है", "आशा है", "राम राम" stay words
  const NEXT = new Set(['का', 'की', 'के', 'को', 'ने', 'जी', 'बोल', 'और', 'दोनों', 'dono', 'ka', 'ki', 'ke', 'ko', 'ne', 'ji', 'bol', 'aur', 'here', ',']);
  const ok = new Array(toks.length).fill(false);
  for (let i = toks.length - 1; i >= 0; i--) if (latin[i] && (NEXT.has(toks[i + 1]) || ok[i + 1] || ['मैं', 'मै', 'main'].includes(toks[i - 1]))) ok[i] = true;
  return toks.map((w, i) => (ok[i] ? latin[i] : w)).join(' ');
}

// Words that make a "<day> … hai" fragment an instruction, not a reason ("monday ko stop hai", "monday ko ek hi hai")
const REASON_BUSY = new RegExp(`(?:^|\\s)(?:bhi|भी|also|too|lunch|dinner|khana|khaana|tiffin|dabba|dabbe|roti|rotis|cancel|band|bandh|nahi|nahin|mat|na|double|extra|bhej\\S*|chahiye|skip|off|chalu|normal|wapas|stop|rok\\S*|ruk\\S*|hold|hata\\S*|zero|kam|zyada|jyada|aadha|aadhi|half|without|bina|required|need|both_meals|range_\\S+|dowlist_\\S+|\\d+|${NUM_WORD}|लंच|डिनर|खाना|टिफिन|रोटी|नहीं|मत|बंद|कैंसल|चाहिए|रोक\\S*|कम|ज्यादा|ज़्यादा|आधा|स्टॉप|होल्ड|ऑफ|डबल|एक्स्ट्रा|जीरो|ज़ीरो|हटा\\S*|बिना|भी|भेज\\S*|डब्बा|दब्बा|स्किप)(?=\\s|$)`, 'u');

function expandInitials(t, customers) {
  for (const c of customers) {
    const w = normalizeName(c.name).split(' ');
    if (w.length < 2) continue;
    const fits = (a, b) => customers.filter(o => { const v = normalizeName(o.name).split(' '); return v.length >= 2 && a(v) && b(v); }).length === 1;
    if (fits(v => v[0] === w[0], v => v[1][0] === w[1][0])) t = t.replace(new RegExp(`(?<=^|\\s)${escape(w[0])}\\s+${escape(w[1][0])}\\.?(?=\\s|$|,)`, 'gu'), `${w[0]} ${w[1]}`);
    if (fits(v => v[0][0] === w[0][0], v => v[1] === w[1])) t = t.replace(new RegExp(`(?<=^|\\s)${escape(w[0][0])}\\.?\\s+${escape(w[1])}(?=\\s|$|,)`, 'gu'), `${w[0]} ${w[1]}`);
  }
  return t;
}
export function parseRules(text, customers, { today, contextDate = null, contextMeal = null } = {}) {
  // "…khana mat bhejiyega. ठीक?": a lone "ok?/theek?" sentence after a full stop is a polite tag, not a question
  text = String(text ?? '').replace(/([.!।])\s*(?:ठीक|ठीक\s+है|theek|thik|theek\s+hai|thik\s+hai|ok|okay|ओके)\s*\?\s*$/iu, '$1');
  let t = romanizeNames(expandInitials(normalizeText(text), customers), customers);   // let: only the new-customer branch (which always returns) rewrites it
  // "Neha: kal Aman ka lunch cancel mera nahi": a "name:" prefix with someone else named — who is the change for? → ask
  if (/^\s*(?:[\p{L}\p{M}]+\s+){0,2}[\p{L}\p{M}]+\s*(?::|\s[-–]\s)/u.test(String(text ?? '')) && / here , /u.test(t) && findAllWho(t, buildNameIndex(customers)).length >= 2) return { intent: 'unclear', changes: [], question: 'who' };
  // "नेहा और आमन दोनों", "Neha aur Amann ka": a word in a list next to a customer that matches no one → ask (never drop that person)
  { const idx = buildNameIndex(customers);
    for (const m of t.matchAll(/(?:^|\s)(?:aur|and|&|और)\s+([\p{L}\p{M}]{3,})\s+(?:dono|donon|both|दोनों|ka|ki|ke|ko|का|की|के|को)(?=\s|$)/gu))
      if (!idx.some(e => e.form.split(' ').includes(m[1])) && !NOT_A_NAME.has(m[1]) && !COMMAND_WORDS.has(m[1]) && !TITLES.has(m[1]) && !DEV_KEYWORDS.has(m[1]) && !/^(?:mera|meri|mere|uska|uski|unka|unki|hum|main|mai|sab|sabka|baaki|baki|lunch|dinner|kal|aaj|parson|parso|dinner|raat|subah|मेरा|मेरी|उसका|उसकी|सब|हम)$/u.test(m[1])
        && !DOW.some(([alts]) => new RegExp(`^(?:${alts})$`, 'u').test(m[1])) && findAllWho(t, idx).length >= 1) return { intent: 'unclear', changes: [], question: 'who' };
  }
  // "Rohit S aur V": a lone initial in a list can't be matched → ask (never drop that person)
  if (/(?:^|\s)(?:aur|and|&|और|,)\s+[b-ce-hj-km-z](?=\s|$)/u.test(t) || /(?:^|\s)[b-ce-hj-km-z]\s+(?:aur|and|&|और|,)(?=\s)/u.test(t)) return { intent: 'unclear', changes: [], question: 'who' };
  if (!t) return { intent: 'unclear', changes: [], question: 'empty' };
  if (NEW_CUSTOMER.test(t)) {
    t = t.replace(/[\u0900-\u097f]+/gu, (w) => NC_DEV[w] ?? w);
    // only a clean "naya customer <name>, <meals>, <roti>, <price>": anything else in the same breath (another customer's change,
    // a dabba count, two names, a note like "jain") isn't read safely → ask
    const idxN = buildNameIndex(customers);
    if (/(?:^|\s)(?:cancel|band|bandh|mat|nahi|nahin|hata\S*|rate|price|dabba|dabbe|tiffin|jain|जैन|note\S*|नोट\S*|double|kal|aaj|parson)(?=\s|$)/u.test(t)
      || /(?:^|\s)(?:customer|ग्राहक|कस्टमर)\s+\S+\s+(?:aur|and|और|,)\s+(?!(?:lunch|dinner|ek|do|teen|roti|sirf|only|dono|both|लंच|डिनर|\d)\S*(?:\s|$))\S+(?=\s*(?:,|$|\s(?:lunch|dinner|लंच|डिनर)))/u.test(t)
      || idxN.some(e => e.kind !== 'part' && new RegExp(`(?:^|\\s)${escape(e.form)}(?=\\s|$)`, 'u').test(t))) return { intent: 'unclear', changes: [], question: 'not_understood' };
    const nc = parseNewCustomer(t);
    const nm = normalizeName(nc?.new_customer?.name ?? '');
    if (nc?.intent === 'add_customer' && (!nm || nm.split(' ').some(w => COMMAND_WORDS.has(w) || /^(?:ko|ka|ki|ke|hai|aur)$/u.test(w)))) return { intent: 'unclear', changes: [], question: 'not_understood' };
    return nc;
  }
  // an action we can't do by voice yet ("Amit ko hata do", "rate 90 kar do"): never drop it silently → ask
  if (/(?:^|\s)(?<!(?:note|नोट)\s)(?:hata\s+do|hatao|hata\s+dena|hata\s+dijiye|remove|delete|rate|price|daam|keemat|fees)(?=\s|$)/u.test(t)) return { intent: 'unclear', changes: [], question: 'not_understood' };
  const saidNoChange = NO_CHANGE.test(t);   // "dinner same as usual" next to a real request must not wipe it
  if (CORRECTION.test(t) || DONT.test(t) || SORRY_FIX.test(t)) return { intent: 'unclear', changes: [], question: 'correction' };
  { const at = t.search(/(?:^|\s)(?:sorry|matlab)(?=\s|$)/u); if (at >= 0 && findAllWho(t.slice(at), buildNameIndex(customers)).length) return { intent: 'unclear', changes: [], question: 'correction' }; }
  if (HEDGE.test(t) || TIMING.test(t)) return { intent: 'unclear', changes: [], question: 'unsure' };
  if (PLAN.test(t)) return { intent: 'unclear', changes: [], question: 'plan' };
  // "monday ke alawa", "chhod ke", "except", "ke beech", "mein se ek": the meaning is the opposite or a subset → ask
  if (EXCEPT.test(t)) return { intent: 'unclear', changes: [], question: 'unsure' };
  // "Neha ko 2 aur Priya ko 1 dabba": a bare count before "aur" belongs to someone — we'd drop it → ask
  if (new RegExp(`(?:^|\\s)(?:ko|ka|ki|को|का|की)\\s+(?:(?:kal|aaj|parson|lunch|dinner|mein)\\s+){0,3}(?:\\d+|${NUM_WORD.split('|').filter(w => !/^(?:double|single)$/u.test(w)).join('|')})\\s+(?:aur|और|and|,)(?=\\s|$)`, 'u').test(t)) return { intent: 'unclear', changes: [], question: 'quantity' };
  {
    // "lauki mat dena", "भिंडी मत देना": an item we don't list, said without a meal → leave out what? ask (never a whole-day cancel)
    const OKW = /^(?:lunch|dinner|launch|khana|khaana|tiffin|dabba|dabbe|kal|aaj|parson|parso|tomorrow|today|bilkul|abhi|please|bhi|ko|ka|ki|ke|ye|yeh|woh|wo|mera|meri|uska|uski|unka|lunch,|dinner,|लंच|डिनर|खाना|टिफिन|डब्बा|कल|आज|परसों|भी|को|का|की|के|बिल्कुल)$/u;
    const idx = buildNameIndex(customers);
    for (const m of t.matchAll(/(?:^|\s)(\S+)\s+(?:mat|na|nahi|मत|ना|नहीं)\s+(?:dena|dijiye|dalna|daalna|डालना|देना|दीजिए)(?=\s|$)/gu))
      if (!OKW.test(m[1]) && !new RegExp(`(?:lunch|dinner|khane|khana|sabzi|लंच|डिनर|खाने)\\s+(?:mein|me|में)\\s+(?:\\S+\\s+)?${escape(m[1])}\\s`, 'u').test(t) && !DOW.some(([alts]) => new RegExp(`^(?:${alts})$`, 'u').test(m[1])) && !idx.some(e => e.form.split(' ').includes(m[1])) && !new RegExp(`^(?:${ITEM_ALT}|roti|rotis|रोटी)$`, 'u').test(m[1]))
        return { intent: 'unclear', changes: [], question: 'item' };
  }
  // "dinner chahiye tha, ab nahi chahiye": changed their mind about something — which meal now? → ask
  if (/(?:^|\s)(?:chahiye|chaiye|lena|bhejna)\s+(?:tha|thi|the)(?=\s|$)[\s\S]*(?:^|\s)ab(?=\s|$)/u.test(t)) return { intent: 'unclear', changes: [], question: 'correction' };
  // a lone "l" / "d" left after reading shorthand ("Neha D ke liye", "l nahi d chahiye"): an initial or a meal? → ask
  if (/(?:^|\s)[ld](?=\s|$)/u.test(t)) return { intent: 'unclear', changes: [], question: 'not_understood' };
  {
    // "kal/parson ke bina", "dinner ke bina", "Aman ke bina sabka", "baaki ke din dinner", "sabka", "X ka … X ka"
    if (/(?:^|\s)(?:kal|aaj|parson|parso|lunch|dinner|लंच|डिनर)\s+(?:(?:ke|ko)\s+(?:bina|chhod\S*|chod\S*|hata\S*|nikal\S*)|(?:chhod\S*|chod\S*|hata\S*|nikal\S*)\s+(?:ke|kar|kr))(?=\s|$)/u.test(t)
      || /(?:^|[,.]\s*|\s(?:aur|and|bhi)\s+)(?:didi|bhabhi|दीदी|भाभी)\s+(?:ka|ki|ke|ko|का|की|के|को)(?=\s|$)/u.test(t.replace(/\s,\s/g, ', '))
      || /(?:^|\s)dono\s+(?:ka|ki|ke)\s+bhi(?=\s|$)/u.test(t)
      || /(?:^|\s)(?:sabka|sabki|sab\s+ka|sab\s+ki|sabhi\s+ka|sabhi|everyone|everybody|sab\s+logon|सबका|सबकी)(?=\s|$)/u.test(t)
      || /(?:^|\s)(?:baaki|baki|बाकी)\s+(?:ke\s+)?(?:din|dino|दिन)\s+(?:\S+\s+)?(?:lunch|dinner|लंच|डिनर)(?=\s|$)/u.test(t)) return { intent: 'unclear', changes: [], question: 'unsure' };
  }
  // "lunch cancel monday nahi": not Monday? or Monday, no? → ask
  if (new RegExp(`(?:cancel|band|bandh|skip|double|extra|mat|nahi)\\s+(?:\\S+\\s+){0,3}(?:${DOW_ALL}|kal|aaj|parson|parso)\\s+(?:ko\\s+|wala\\s+|wale\\s+)?(?:nahi|nahin|na|not)(?:\\s+(?:please|pls|plz|na|bhai|ji|aunty|aunti|didi|haan|ok|okay|thanks))*\\s*[.]?\\s*$`, 'u').test(t)) return { intent: 'unclear', changes: [], question: 'correction' };
  // "lunch cancel ya dinner", "lunch or dinner": either one → ask
  if (/(?:lunch|dinner|लंच|डिनर)\s+(?:\S+\s+){0,4}(?:ya|or|या|athva|athwa|athawa|varna|warna|nahi\s+to|nahi\s+toh|वरना|अथवा)\s+(?:\S+\s+){0,2}(?:lunch|dinner|लंच|डिनर)(?=\s|$)/u.test(t)) return { intent: 'unclear', changes: [], question: 'unsure' };
  if (/(?:^|\s)(?:ki|ya)\s+(?:nahi|nahin|na)\s*\.?\s*$/u.test(t)) return { intent: 'unclear', changes: [], question: 'question' };   // "cancel hua ki nahi"
  if (/\?/.test(String(text)) && !(/(?:^|\s)(can you|could you|please|pls|plz)(?=\s)/u.test(t) && !PAST.test(t))) return { intent: 'unclear', changes: [], question: 'question' };

  // A reason with its own day ("monday ko exam hai", "parson birthday hai", "aaj bahut thak gayi") is set aside, but only when
  // the rest still names a day of its own — voice notes have no commas, so otherwise "two days in one breath" would ask.
  // It contains no meal, count, send or cancel word; the final check still sees every day the person said.
  const tReason = (() => {
    const DAYW = `(?:${DOW_ALL}|kal|aaj|parson|parso|कल|आज|परसों|\\d{1,2}\\s*(?:tareekh|tarikh|${Object.keys(MONTHS).join('|')}))`;
    // not a range's end ("Monday se Friday tak … hai"), and never followed by "toh/isliye/so": "kal Sunday hai toh lunch mein…"
    // gives the next instruction its day
    const re = new RegExp(`(?:^|\\s)(?<!(?:se|to|from|aur|and)\\s)${DAYW}\\s+(?:(?:ko|tak|ka|ki|ke|wala|wale|se|को|का|की|तक)\\s+)?(?:\\S+\\s+){0,3}?(?:hai|hain|tha|thi|the|hoon|hu|hun|gayi|gaya|gaye|hogi|hoga|है|हैं|था|थी)(?:\\s+na)?(?!(?:\\s+na)?\\s+(?:toh|to|isliye|is\\s+liye|so|इसलिए|तो))(?=\\s|$)`, 'gu');
    const BUSY = REASON_BUSY;
    const twoDays = (m) => (m.match(new RegExp(`(?:^|\\s)${DAYW}(?=\\s|$)`, 'gu')) || []).length > 1;   // "kal Monday hai": which is it? keep it
    const pay = new RegExp(`(?:^|\\s)${DAYW}\\s+(?:(?:ko|tak|ka|ki|को|तक)\\s+)?(?:\\S+\\s+){0,3}?(?:payment|salary|paise|paisa|bill|fees|पेमेंट|पैसे|सैलरी|बिल)(?:\\s+\\S+){0,3}?\\s+(?:kar\\s+dungi|kar\\s+dunga|kar\\s+denge|dungi|dunga|denge|karungi|karunga|karenge|aayegi|aayega|milegi|milega|bhejungi|bhejunga|दूंगी|दूंगा|करूंगी|करूंगा|आएगी|मिलेगी|कर\\s+दूंगी|कर\\s+दूंगा)(?=\\s|$)`, 'gu');
    // "payment 1 tareekh ko kar dungi", "पेमेंट एक तारीख को कर दूंगा": the payment word first
    const pay2 = new RegExp(`(?:^|\\s)(?:payment|salary|paise|bill|fees|पेमेंट|पैसे|सैलरी|बिल)\\s+(?:\\S+\\s+){0,2}?${DAYW}\\s+(?:(?:ko|tak|को|तक)\\s+)?(?:\\S+\\s+){0,2}?(?:kar\\s+dungi|kar\\s+dunga|dungi|dunga|denge|karungi|karunga|dena|दूंगी|दूंगा|करूंगी|करूंगा|कर\\s+दूंगी|कर\\s+दूंगा|दे\\s+दूंगा|दे\\s+दूंगी)(?=\\s|$)`, 'gu');
    const t2 = t.replace(pay2, (m) => (/(?:^|\s)(?:lunch|dinner|cancel|band|nahi|mat|roti|dabba|लंच|डिनर|कैंसल|नहीं|मत)(?=\s|$)/u.test(m) || twoDays(m) ? m : ' '));
    const out = t2.replace(re, (m) => (BUSY.test(m) || twoDays(m) ? m : ' ')).replace(pay, (m) => (/(?:^|\s)(?:lunch|dinner|cancel|band|nahi|mat|roti|dabba|लंच|डिनर|कैंसल|नहीं|मत)(?=\s|$)/u.test(m) || twoDays(m) ? m : ' '));
    return new RegExp(`(?:^|\\s)${DAYW}(?=\\s|$)`, 'u').test(out) && out !== t ? out : t;
  })();
  let protectedTextSigned = null;
  const protectedText = tReason
    .replace(/(?:lunch|लंच|dinner|डिनर)\s*(?:or|ya)\s*(?:dinner|डिनर|lunch|लंच)/gu, ' dowpair_unread ')   // "lunch ya dinner": either → ask
    .replace(/(?:lunch|लंच)\s*(aur|and|और|\+|&|,)\s*(?:dinner|डिनर)/gu, ' both_meals ')
    .replace(/(?:dinner|डिनर)\s*(aur|and|और|\+|&|,)\s*(?:lunch|लंच)/gu, ' both_meals ')
    .replace(/(tomorrow|kal|कल)\s*(and|aur|और)\s*(the\s*)?(day after( tomorrow)?|parson|parso|परसों|परसो)/gu, ' range_kal_parson ')
    .replace(/(today|aaj)\s*(and|aur)\s*(tomorrow|kal)/g, ' range_aaj_kal ')
    // two weekdays together ("monday aur tuesday", "monday tuesday dono din"): next to each other → a range; any other pair → ask
    // ("monday tuesday wednesday teeno din" → one 3-day range; "monday ya tuesday" = either → ask)
    .replace(DOW_RUN, (m) => {
      const ds = [...m.matchAll(DOW_ONE)].map(x => dowOf(x[1]));
      if (/(?:^|\s)(?:ya|or)(?=\s)/u.test(m) || new Set(ds).size !== ds.length) return ' dowpair_unread ';
      if (!ds.every((d, i) => i === 0 || (d - ds[i - 1] + 7) % 7 === 1)) return ` dowlist_${ds.map(d => 'abcdefg'[d]).join('')} `;   // letters: digits here would read as counts   // "monday aur thursday": two separate days
      return ` range_dow_${'abcdefg'[ds[0]]}${'abcdefgh'[ds.length]} `;
    })
    // "3 aur 4 december", "5 ya 6 tareekh": next to each other → "3 se 4 december"; "ya" (either) or a gap → ask
    .replace(new RegExp(`(?:^|\\s)(\\d{1,2})\\s*(aur|and|और|&|,|ya|or)\\s*(\\d{1,2})\\s*(?=(?:${Object.keys(MONTHS).join('|')}|tareekh|tarikh|tarik|date)(?:\\s|$))`, 'gu'),
      (m, a, j, b) => (/ya|or/.test(j) || Number(b) !== Number(a) + 1 ? ' dowpair_unread ' : ` ${a} se ${b} `))
    .replace(new RegExp(`(?:^|\\s)\\d{1,2}\\s+\\d{1,2}\\s*(?=(?:${Object.keys(MONTHS).join('|')}|tareekh|tarikh|tarik|date)(?:\\s|$))`, 'gu'), ' dowpair_unread ')
    // a speaker phrase ends a clause: "main Aman bol raha hoon mera aur Neha ka …"
    .replace(/((?:bol|bolra|bolri)\s+(?:raha|rahi|rahe)\s+(?:hoon|hu|hun|hain|hai)|(?:\s|^)(?:here|speaking|this side))(?=\s)/gu, '$1 ,');
  // commas split too ("Rohit ka kal lunch cancel, Neha ko do roti extra"); shared who/date/meal carry over between clauses
  // sentences first; a new person in a NEW sentence doesn't inherit the last person's meals ("Kal Neha ka lunch nahi. Aman ko chawal nahi")
  // "Tomorrow lunch cancel please, Neha" / "kal ka khana band, Neha": a name alone at the end is the sender
  {
    const parts = protectedText.split(/\s,\s/u);
    const last = parts[parts.length - 1]?.trim() ?? '';
    const idx = buildNameIndex(customers);
    const restNamesSomeone = parts.slice(0, -1).some(p => idx.some(e => e.kind !== 'part' && new RegExp(`(?:^|\\s)${escape(e.form)}(?=\\s|$)`, 'u').test(p)));
    if (parts.length > 1 && last && !restNamesSomeone && findAllWho(last, idx).length === 1
      && last.split(/\s+/u).every(w => (TITLES.has(w) && !/^(?:aunty|auntie|aunti|uncle)$/u.test(w)) || /^(?:thanks|thank|you|ji|jee|regards|from|here|-)$/u.test(w) || idx.some(e => e.form.split(' ').includes(w))))
      protectedTextSigned = `${last} here , ${parts.slice(0, -1).join(' , ')}`;
  }
  // "Hi Neha, Aman ka kal lunch band": a greeting to a name (or "Neha, …" with someone else named) — who is it for? → ask
  {
    const parts = protectedText.split(/\s,\s/u);
    const idx = buildNameIndex(customers);
    if (parts.length > 1) {
      const first = parts[0].trim();
      const named = (p) => idx.some(e => e.kind !== 'part' && new RegExp(`(?:^|\\s)${escape(e.form)}(?=\\s|$)`, 'u').test(p));
      const onlyGreetingAndName = first.split(/\s+/u).every(w => /^(?:hi|hello|hey|namaste|namaskar|good|morning|evening|afternoon|नमस्ते|aunty|aunti|ji|didi)$/u.test(w) || idx.some(e => e.form.split(' ').includes(w)));
      const greeted = /^(?:hi|hello|hey|namaste|namaskar|good\s+(?:morning|evening|afternoon)|नमस्ते)\s/u.test(first);
      const nextIsOther = parts.slice(1).some(p => idx.some(e => e.kind !== 'part' && new RegExp(`(?:^|\\s)${escape(e.form)}\\s+(?:ka|ki|ke|ko|का|की|के|को)(?=\\s|$)`, 'u').test(p)));
      if (named(first) && onlyGreetingAndName && (greeted || nextIsOther)) return { intent: 'unclear', changes: [], question: 'who' };
    }
  }
  // no day split when the message corrects itself or names several people: one breath, read (and asked) as before
  const noSplit = /(?:^|\s)(?:sorry|matlab|jagah|bajaye|bajay|instead|wrong|galat|galti|minute|actually|no|nahi\s+nahi|ruko|wait|mean|पहले|जगह|बजाय|गलत|गलती)(?=\s|$)/u.test(t) || findAllWho(t, buildNameIndex(customers)).length >= 2;
  const splitMade = new Set();   // clauses the day split created
  const clauses = (noSplit ? (protectedTextSigned ?? protectedText) : splitAtNewDay(protectedTextSigned ?? protectedText, splitMade, new Set(customers.flatMap(cu => [cu.name, ...(cu.aliases ?? [])].flatMap(n => normalizeName(n).split(' ')))))).split(/[;.\n]+/u).flatMap(sentence => sentence.split(/\s,\s|\s(?:aur|and|also|plus|or phir|फिर|और|lekin|but|magar|just|anyway|toh)\s/u)
    .map((text, i) => ({ text: text.trim(), sentenceStart: i === 0 }))).filter(c => c.text);

  if (clauses.length > 30) return { intent: 'unclear', changes: [], question: 'not_understood' };
  {
    // Qualifiers said after the instruction. What counts depends on what the instruction itself said:
    //  R1 a range ("monday se friday", "kal aur parson", "3 din", a weekday list): any later day mention asks
    //     ("…, wednesday ko lunch rakhna");
    //  R2 no day of its own ("dinner band, monday wala dinner normal"): a later day + keep/negation/exclusion asks;
    //  R3 its own single day: only exclusions, or nahi/mat without their own meal, ask ("kal lunch band, monday se normal" saves).
    const pt = protectedText;
    const opAt = pt.search(/(?:^|\s)(?:cancel|band|bandh|skip|mat|nahi|nahin|double|extra|कैंसल|बंद|मत|नहीं)(?=\s|$)/u);
    if (opAt >= 0) {
      const sep = pt.slice(opAt + 1).search(/\s(?:,|aur|and|lekin|but|magar)\s/u);
      const headEnd = sep < 0 ? pt.length : opAt + 1 + sep;
      const head = pt.slice(0, headEnd), tail = pt.slice(opAt + 1);
      const MON = Object.keys(MONTHS).join('|');
      const WD = `(?:${DOW_LONG}|mon|tue|wed|thu|fri|\\d{1,2}(?:st|nd|rd|th)?\\s*(?:tareekh|tarikh|date|${MON})|the\\s+\\d{1,2}(?:st|nd|rd|th)|${Object.keys(ORD).join('|')})`;
      const WDX = `(?:${WD}|kal|aaj|parson|parso|tomorrow|today|कल|आज|परसों|range_\\S+|dowlist_\\S+)`;
      const isRange = new RegExp(`(?:^|\\s)(?:${DOW_ALL}|kal|aaj|parson|कल|आज|परसों)\\s+(?:se|from|to)\\s+(?:${DOW_ALL})(?=\\s|$)`, 'u').test(head) || /(?:^|\s)\d{1,2}(?:st|nd|rd|th)?\s+(?:\S+\s+)?(?:se|to|-)\s+\d{1,2}(?:st|nd|rd|th)?(?=\s|$)|(?:^|\s)(?:range_\S+|dowlist_\S+)(?=\s|$)|(?:^|\s)(?:se|from)\s+(?:\S+\s+){0,3}(?:tak|till|to|until)(?=\s|$)|(?:\d+|ek|do|teen|char|chaar|paanch|panch)\s*(?:din|dino|days?|दिन)(?=\s|$)|(?:^|\s)(?:hafte|hafta|week)(?=\s|$)/u.test(head)
        || /(?:^|\s)(?:range_\S+|dowlist_\S+)(?=\s|$)/u.test(pt.slice(0, opAt + 40));
      const headDay = new RegExp(`(?:^|\\s)${WDX}(?=\\s|$)`, 'u').test(head);
      const KEEP = '(?:nahi|nahin|na|mat|rakh\\S*|rahega|rahegi|rehne|rahne|normal|chalega|chalu|wapas|bina|chhod\\S*|chod\\S*|छोड\\S*|hata\\S*|nikal\\S*|नहीं|मत)';
      const EXCL = '(?:bina|chhod\\S*|chod\\S*|छोड\\S*|hata\\S*|nikal\\S*)';
      const ownMeal = (frag) => /(?:^|\s)(?:lunch|dinner|both_meals|लंच|डिनर)(?=\s|$)/u.test(frag);
      const fragAt = (m) => { const before = tail.slice(0, m.index); const from = Math.max(before.lastIndexOf(' aur '), before.lastIndexOf(' and '), before.lastIndexOf(' , ')); return tail.slice(from < 0 ? 0 : from, m.index + m[0].length) + ' ' + tail.slice(m.index + m[0].length).split(/\s(?:aur|and|,)\s/u)[0]; };
      const ALSO_OK = (frag) => /(?:^|\s)(?:bhi|भी)(?=\s|$)/u.test(frag) && !/(?:^|\s)(?:normal|rakh\S*|rahega|rahegi|chalega|chalu|wapas|rehne|rahne|bina|chhod\S*|chod\S*|hata\S*|nikal\S*|sirf|bas|ya|or)(?=\s|$)/u.test(frag);
      const inHead = (m) => m.index < headEnd - opAt - 1;   // still inside the instruction's own clause
      let unsafe = false;
      // a day inside the instruction's own clause, after the instruction, with keep/negation ("dinner band, sab theek, monday ka dinner normal" said as one breath) → ask
      if ([...tail.matchAll(new RegExp(`(?:^|\\s)${WD}\\s+(?:\\S+\\s+){0,2}${KEEP}(?=\\s|$)`, 'gu'))].some(m => inHead(m) && !/^\s*\S+\s+(?:se|from)\s+(?:phir\s+|fir\s+)?(?:normal|chalu|chaalu|wapas|shuru|start)(?=\s|$)/u.test(m[0]))) unsafe = true;   // "monday se phir chalu" is a resume
      // R1 ("teen din ke liye band, kal se": the range's own start said after it is fine)
      if (isRange && [...tail.matchAll(new RegExp(`(?:^|\\s)${WDX}(?=\\s|$)`, 'gu'))].some(m => (headDay || !/^\s+(?:se|from)(?=\s|$)/u.test(tail.slice(m.index + m[0].length))) && !ALSO_OK(fragAt(m)) && m.index + 1 > headEnd - opAt - 1)) unsafe = true;
      else if (!headDay && new RegExp(`(?:^|\\s)${WD}\\s+(?:\\S+\\s+){0,2}${KEEP}(?=\\s|$)`, 'u').test(tail)) unsafe = true;  // R2
      else {                                                                                                                     // R3
        if (new RegExp(`(?:^|\\s)${WD}\\s+(?:\\S+\\s+){0,2}${EXCL}(?=\\s|$)`, 'u').test(tail)) unsafe = true;
        if ([...tail.matchAll(new RegExp(`(?:^|\\s)${WD}\\s+(?:\\S+\\s+){0,2}(?:nahi|nahin|na|mat|नहीं|मत)(?=\\s|$)`, 'gu'))].some(m => !ownMeal(fragAt(m)) && !(ALSO_OK(fragAt(m)) && !inHead(m)))) unsafe = true;
      }
      if (new RegExp(`(?:^|\\s)(?:sirf|bas|only|just)\\s+(?:\\S+\\s+)?${WD}(?=\\s|$)|(?:^|\\s)(?:ya|or)\\s+(?:phir|fir|else)(?=\\s|$)|(?:^|\\s)(?:ya|or|या)\\s+(?:phir\\s+|fir\\s+)?${WDX}(?=\\s|$)`, 'u').test(tail)) unsafe = true;
      if (unsafe) return { intent: 'unclear', changes: [], question: 'correction' };
    }
    // "kal ya monday", "monday ya friday": either day → ask
    { const D = `(?:${DOW_LONG}|kal|aaj|parson|parso|tomorrow|today|कल|आज|परसों|\\d{1,2}(?:st|nd|rd|th)?)`;
      if (new RegExp(`(?:^|\\s)${D}\\s+(?:ko\\s+)?(?:ya|or|या)\\s+${D}(?=\\s|$)`, 'u').test(protectedText)) return { intent: 'unclear', changes: [], question: 'date' }; }
  }
  // "monday friday lunch cancel aur aage bhi": the days plus "onwards" said in another clause → ask
  if (/(?:dowlist_|range_dow_)/.test(protectedText) && /(?:^|\s)(?:aage|aagey|onwards|hamesha|uske baad)(?=\s|$)/u.test(protectedText)) return { intent: 'unclear', changes: [], question: 'date' };   // a message, not an essay
  const names = buildNameIndex(customers);
  const changes = [];
  let carry = { who: null, start: null, end: null, meals: null };
  let pending = [];   // names said before the instruction: "Rahul aur Neha dono ka kal lunch cancel", each with its own date/meal
  let stmtWho = null, lastWasList = false, unclearItem = false, dangling = false, opDateSeen = null, reasonDate = false, speakerWho = null, oplessSet = false, oplessFrag = null;
  const keptDays = new Map();   // day → meals said only in a "send as usual" statement ("aaj lunch cancel, kal lunch dena"): nothing to change there
  const keepDay = (d, ms) => { if (d?.start) for (let x = d.start; x <= (d.end ?? d.start); x = addDays(x, 1)) {
    const had = keptDays.get(x); keptDays.set(x, had === null || !ms ? null : [...new Set([...(had ?? []), ...ms])]); } };   // meals add up ("lunch de dena, dinner de dena")
  let lastKeep = false;
  const ask = (question) => ({ intent: 'unclear', changes: [], question });
  for (const { text: clause, sentenceStart } of clauses) {
    const whoList = findAllWho(clause, names).filter(w => ![normalizeName(w).split(' ')[0], ...names.filter(e => e.who === w).map(e => e.form)].some(f => new RegExp(`(?:^|\\s)${escape(f)}\\s+(?:\\S+\\s+)?(?:ke|ki|ka)?\\s*(?:saath|sath|ghar|shaadi|shadi|birthday|party|yahan|paas)(?=\\s|$)|(?:^|\\s)with\\s+${escape(f)}(?=\\s|$)`, 'u').test(clause)));
    // "main Aman bol raha hoon, mera aur Neha ka …": "mera" = the speaker
    if (!whoList.length && carry.who && /^(?:mera|meri|mere|my|apna|apni|mine)$/u.test(clause.trim())) { pending.push({ who: carry.who, meals: null, start: null, end: null }); continue; }
    // two people in one clause with no "aur"/comma ("Isha Sana kal lunch cancel", "Kunal ne bola Neha ka…") → ask
    const speaker = SPEAKER.test(clause);
    // "Neha aur Priya dono ka … Aman bol raha hu": the name right before "bol raha" is the speaker, not one more person
    if (speaker && whoList.length > 1) {
      const sp = whoList.find(w => new RegExp(`(?:^|\\s)${escape(normalizeName(w))}\\s+(?:\\S+\\s+)?(?:bol raha|bol rahi|bol rahe|here|speaking|this side)(?=\\s|$)`, 'u').test(clause));
      if (sp) {
        // "main aur Meera … Priya bol rahi hu": "main" is Priya, said before we knew it → ask rather than drop her
        if (/(?:^|\s)(?:main|mai|hum|mera|meri|mere|i|we|my)(?=\s|$)/u.test(t)) return ask('who');
        whoList.splice(whoList.indexOf(sp), 1); speakerWho = speakerWho ?? sp;
      }
    }
    // several people and both meal words in one breath ("Neha ka lunch cancel Priya ka dinner cancel Aman ka dono"): who gets which? → ask
    if (whoList.length > 1 && LUNCH.test(clause) && DINNER.test(clause)) return ask('two_names');
    if (whoList.length > 1 && /(?:^|\s)(dono|both|दोनों|teeno|sab)(?=\s|$)/u.test(clause)) { for (const w of whoList.slice(0, -1)) pending.push({ who: w, meals: null, start: null, end: null }); whoList.splice(0, whoList.length - 1); }
    if (whoList.length > 1) return ask('two_names');
    if (RELATION.test(clause) && !speaker && !(whoList.length && new RegExp(`(?:${REL})\\s+${escape(normalizeName(whoList[0]).split(' ')[0])}`, 'u').test(clause))) return ask('who');   // "meri beti Priya ka" is Priya      // "Kunal bhaiya ki wife ka" (but "Priya ki mummy bol rahi hoon" is fine)
    if (/(?:^|\s)(?:ke|ki|ka|uske|uski|unke|unki|के|की|का|उसके|उसकी)\s+(?:bhai|bhaiya|bhabhi|chacha|chachi|mama|mami|nana|nani|dada|dadi|jiju|didi|behen|bahen|behan|bahan|bhen|sister|brother|के भाई|की बहन|की दीदी)(?:\s+ji)?(?!\s+(?:ke|ki|ka|के|की|का)?\s*(?:ghar|saath|sath|yahan|paas|shaadi|shadi|birthday|party|hospital|tabiyat)(?!\s+(?:ka|ki|ke|wala|wale|wali|walo|का|की|के)(?!\s+(?:function|shaadi|shadi|party|puja|pooja|program|log|aa|aaye|aayenge|function|फंक्शन|शादी))(?=\s|$)))(?=\s|$)/u.test(clause) && !speaker
      && !(whoList.length && new RegExp(`(?:ke|ki|uske|uski|unke|unki)\\s+(?:bhai|bhaiya|bhabhi|chacha|chachi|mama|mami|nana|nani|dada|dadi|jiju|didi|behen|bahen|behan|bahan|bhen|sister|brother)\\s+${escape(normalizeName(whoList[0]).split(' ')[0])}`, 'u').test(clause))) return ask('who');   // "uske bhai Kunal ka" names him
    const who = whoList[0] ?? null;
    // the same person named twice in one breath ("Isha ka kal dinner cancel Isha ka lunch"): which part goes with what? → ask
    if (who && LUNCH.test(clause) && DINNER.test(clause) && (clause.match(new RegExp(`(?:^|\\s)${escape(normalizeName(who).split(' ')[0])}(?=\\s|$)`, 'gu')) || []).length > 1) return ask('not_understood');
    const dates = findDates(clause, today);
    if (dates === 'unread') return ask('date');
    // "kal dinner cancel kar do lunch theek hai": the meal that's fine is not part of the change
    const okMeal = CANCEL.test(clause) && clause.match(/(?:^|\s)(?:(?:(?:raat|rat|subah|shaam|sham|dopahar|रात|सुबह|शाम|दोपहर)\s+(?:ka|ki|ke|का|की|के|wala|wali|वाला)\s+)?(lunch|dinner|लंच|डिनर)|(?:raat|rat|subah|shaam|sham|dopahar|रात|सुबह|शाम|दोपहर)\s+(?:ka|ki|का|की)\s+(?:khana|khaana|खाना))\s+(?:ठीक\s+है|theek\s+है|theek hai|thik hai|normal|same as usual|as usual|chalega|ok hai|zaroor bhejna|rakhna|rakhiye|rakho|chalu rakhna|bhejte rehna|aayega|aayegi|aana|chahiye|bhejna|bhej\s+dena|dena)(?!\s+(?:mat|nahi|nahin|na|मत|नहीं))(?=\s|$)/u);   // ("rehne do" = skip it, not keep)
    const meals = findMeals(okMeal ? clause.replace(okMeal[0], ' ') : clause);
    let ops = findOps(clause);
    // a reason in the past ("tabiyat theek nahi thi") is not an instruction; but a past/question clause with a date or meal is → ask
    // "dost aaya hai", "mummy aayi hain", "भाई आया है": has come (a reason now), not a past event
    // (only a person arriving: never "dabba nahi aaya hai", "lunch aaya hai thanda", "aaya hai ya nahi")
    const clauseNoPerfect = clause.replace(/(?:^|\s)(?<!(?:^|\s)(?:nahi|na|nahin|नहीं|dabba|dabbe|tiffin|lunch|dinner|khana|khaana|roti|डब्बा|टिफिन|लंच|डिनर|खाना|रोटी)\s(?:\S+\s)?)(?:aaya|aayi|aaye|aa\s+gaya|aa\s+gayi|aa\s+gaye|आया|आई|आए|आयी|आ\s+गया|आ\s+गई|आ\s+गए)\s+(?:hai|hain|है|हैं)(?!\s+(?:ya|kya|या|क्या|kharab|thanda|ठंडा|खराब))(?=\s|$)/gu, ' ');
    if (PAST.test(clauseNoPerfect.replace(REPORTED, ' ')) || QUESTION_WORD.test(clause)) {
      if (ops && (dates || meals || who)) return ask('question');   // a past/question clause that carries an instruction
      ops = null; if (who) carry = { ...carry, who }; if (dates) reasonDate = true; continue;   // a reason: skip it (it may name the person)
    }
    if (ops === 'conflict') return ask('quantity');
    // "1 roti extra nahi chahiye", "+1 roti mat bhejna", "roti extra … kam": a roti change next to a negation (or both more and less) → ask
    if (ops?.extra && !ops.note && (/(?:^|\s)(?:nahi|nahin|nai|na|naa|mat|mt|matt|hata\S*|ruk\S*|rok\S*|band|bandh|tak|नहीं|नही|मत|ना|बंद)(?=\s|$)/u.test(clause)
      || (/(?:^|\s)(?:extra|zyada|jyada|more|एक्स्ट्रा|ज्यादा)(?=\s|$)/u.test(clause) && /(?:^|\s)(?:kam|less|कम)(?=\s|$)/u.test(clause)))) return ask('quantity');
    // "Neha parson L 2 D nahi", "lunch kam dinner band": a count and a cancel for two meals in one breath → which goes where? ask
    if (LUNCH.test(clause) && DINNER.test(clause) && CANCEL.test(clause) && new RegExp(`(?:lunch|dinner|लंच|डिनर)\\s+(?:(?:mein|me|में)\\s+)?(?:\\d+|${NUM_WORD}|kam|extra|zyada|double)(?=\\s|$)|(?:^|\\s)(?:\\d+|${NUM_WORD})\\s+(?:dabba|dabbe|roti|rotis|tiffin|डब्बा|डब्बे|रोटी)(?=\\s|$)`, 'u').test(clause)) return ask('quantity');
    // "kal 3 dabba lunch 2 dabba dinner": two counts for two meals in one breath → ask (we'd apply one to both)
    if ((ops?.dabbas || ops?.extra) && LUNCH.test(clause) && DINNER.test(clause) && (clause.match(new RegExp(`(?:^|\\s)${NUM_RE}(?=\\s|$)`, 'gu')) || []).length >= 2) return ask('quantity');
    // "1 extra tiffin": which meal? ("tiffin"/"khana" alone isn't a meal for an add)
    if (ops?.dabbas?.op === 'add' && !carry.meals && !(LUNCH.test(clause) || DINNER.test(clause) || /(?:^|\s)(?:both_meals|dono|both|दोनों)(?=\s|$)/u.test(clause))) return ask('meal');
    { const cl = okMeal ? clause.replace(okMeal[0], ' ') : clause;
      if (ops?.dabbas?.value === 0 && LUNCH.test(cl) && DINNER.test(cl) && /(?:^|\s)(?<!(?:mat|na|nahi|nahin|मत|नहीं)\s)(?:bhejna|bhejo|bhej|bhejiye|chahiye|dena|dijiye|rakhna|chalu|chaalu|haan|chalega|भेजना|भेजो|भेज|भेजिए|दीजिए|देना|चाहिए)(?=\s|$)/u.test(cl)) return ask('not_understood'); }   // "lunch nahi dinner bhejna"
    // "dinner cancel kar do lunch rehne do": "rehne do" can mean "skip it" or "leave it as is" → with both meals named, ask
    if (/(?:^|\s)(?:rehne|rahne)\s+do(?=\s|$)/u.test(clause) && LUNCH.test(clause) && DINNER.test(clause)) return ask('not_understood');
    // a day/meal said in a fragment with no instruction ("… aur kal lunch aur parson dinner bhi cancel") and then a
    // different day/meal with the instruction: the first would be silently dropped → ask
    if (oplessFrag && ((dates && oplessFrag.start && dates.start !== oplessFrag.start) || (meals && oplessFrag.meals && meals.join() !== oplessFrag.meals.join()))) return ask('not_understood');
    // the only day was said in a past-tense reason ("aaj lunch pack ho gaya, dinner cancel"): kal/aaj there may not mean the same → ask
    if (ops && !dates && reasonDate && !carry.start) return ask('date');
    // "sabzi mat bhejna, sirf dal chawal": "only X" may mean no roti / no sabzi — ask
    if (new RegExp(`(?:^|\\s)(?:sirf|only|bas)\\s+(?:${ITEM_ALT})(?=\\s|$)`, 'u').test(clause)) return ask('item');
    if (!ops && new RegExp(`(?:^|\\s)(?:${ITEM_ALT})(?=\\s|$)`, 'u').test(clause)) unclearItem = true;   // an item with no clear instruction
    if (!ops && !who && !dates && !meals) continue;           // filler clause ("haan toh sunno")
    if (!ops && dates?.list) return ask('date');
    if (ops && lastWasList && !dates && ops !== 'conflict' && ops !== 'vague') return ask('date');   // "monday aur thursday dinner cancel, lunch double": both days or one?   // "monday aur thursday" in one clause, the instruction in another: ask rather than carry two days
    if (!ops) {
      const also = /(?:^|\s)(?:bhi|too|also|भी)(?=\s|$)/u.test(clause);
      // "… aur Aman ka bhi" / "… kal lunch bhi": the same change again, for another person or day/meal
      if (also && changes.length) {
        // "… aur monday ko bhi dinner chahiye / bhej dena": wanting it is not "the same change again" → ask
        if (/(?:^|\s)(?<!(?:mat|na|nahi|nahin|मत|नहीं)\s)(?:chahiye|chaiye|bhej\S*|dena|dijiye|chalu|chaalu|भेज\S*|चाहिए|देना|दीजिए)(?=\s|$)/u.test(clause)) return ask('not_understood');
        // only a clean "X bhi" is "the same change again": "kal bhi batati hu / bola tha / kya / bahar hai" → ask; and "bhi" right
        // after a send-as-usual statement ("kal lunch dena parson bhi") means send that too, not the change → ask
        { const nm = new Set(whoList.flatMap(w => normalizeName(w).split(' ')));
          if (lastKeep || !cleanClause(clause.split(/\s+/u).filter(w => w && !nm.has(w)), { allowHai: false })) return ask('not_understood'); }
        if (lastWasList) return ask('date');   // "monday aur thursday … aur Aman ka bhi": copy both days or one? ask
        const prev = changes[changes.length - 1];
        if (dates && prev.start && prev.start <= dates.start && dates.start <= (prev.end ?? prev.start) && !meals) return ask('date');   // "monday se friday cancel, wednesday ko bhi": already in it — what's meant?
        changes.push({ ...prev, ...(who ? { who } : {}), ...(dates ? { start: dates.start, end: dates.end ?? dates.start } : {}), ...(meals ? { meals } : {}) });
        continue;
      }
      if (who && speaker) { carry = { ...carry, who }; speakerWho = who; continue; }
      if (OK_WORDS.test(clause)) { carry = { ...carry, who: who ?? carry.who, start: dates?.start ?? carry.start, end: dates?.end ?? carry.end }; continue; }   // "lunch theek hai": nothing to change (its day still counts)
      // "Neha ka lunch rakhna, Aman ka dinner cancel": a keep statement is not "Neha too"
      // (also with no name: "aaj lunch cancel, kal lunch dena" — kal is a send-as-usual day, said for the same person)
      if (who || ((dates || (meals && carry.start)) && !pending.length)) {
        // what's left once the name, particles, day and meal words are taken out
        const names = new Set(normalizeName(who ?? '').split(' '));
        const rest = clause.split(/\s+/u).filter(w => w && !names.has(w) && !/^(?:ka|ki|ke|ko|ne|se|bhi|aur|and|liye|tarah|dono|both|both_meals|range_\S+|dowlist_\S+|lunch|dinner|launch|khana|khaana|tiffin|dabba|dabbe|kal|aaj|parson|parso|tomorrow|today|subah|raat|shaam|dopahar|ka|का|की|के|को|ने|भी|और|लंच|डिनर|खाना|टिफिन|कल|आज|परसों|रात|सुबह|,)$/u.test(w) && !DOW.some(([alts]) => new RegExp(`^(?:${alts})$`, 'u').test(w)));
        if (rest.length) {
          // a statement about that person ("Neha ka lunch usual hi / rakhna / theek hai / lenge"): context only, never "Neha too";
          // it also ends any names queued just before it ("Neha aur Aman ka kal lunch rakhna, Priya ka cancel")
          const KEEP_WORDS = /^(?:de|rakhna|rakho|rakhiye|chahiye|chaiye|aayega|aayegi|aaega|aana|bhejna|bhejo|bhej|dena|bhejte|rehna|theek|thik|hai|hain|normal|chalega|chalta|rahega|rahegi|rahe|same|usual|wahi|vahi|waisa|vaisa|waise|vaise|hi|jaisa|chal|raha|as|it|is|yahi|ok|okay|fine|lagega|lena|leni|lungi|lunga|legi|lega|lenge|chalu|please|pls|ji|रखना|रखो|चाहिए|आएगा|आएगी|भेजना|ठीक|है|नॉर्मल|चलेगा|चलता|रहेगा|सेम|वैसा|वैसे|ही|वही|जैसा|लेगी|लेंगे|लूंगी|ओके)$/u;
          if (!CANCEL.test(clause) && rest.every(w => KEEP_WORDS.test(w))) {
            if (!who) {
              // only a plain "kal lunch dena / chahiye" for a known customer who takes that meal; "hi", "same", "dono", a time … → not a keep
              const person = customers.find(cu => normalizeName(cu.name) === normalizeName(carry.who ?? speakerWho ?? ''));
              const plain = clause.split(/\s+/u).every(w => !w || /^(?:ka|ki|ke|ko|lunch|dinner|launch|kal|aaj|parson|parso|का|की|के|को|लंच|डिनर|कल|आज|परसों|de|dena|dijiye|bhejna|bhejo|bhej|bhejiye|chahiye|chaiye|rakhna|please|pls|ji|aunty|देना|भेजना|भेज|चाहिए|रखना)$/u.test(w) || DOW.some(([alts]) => new RegExp(`^(?:${alts})$`, 'u').test(w)));
              if (person && plain) {
                if ((meals ?? []).some(m => !(Number(person[m]) > 0))) return ask('not_understood');   // "kal dinner dena" from someone with no dinner: a request, not a keep
                const kd = dates ?? { start: carry.start, end: carry.end ?? carry.start };   // "…, dinner de dena": the day said before
                keepDay(kd, meals); lastKeep = true; carry = { ...carry, start: kd.start, end: kd.end ?? kd.start, meals: meals ?? carry.meals }; continue;
              }
              // anything else falls through to the older handling below
            } else {
              pending = []; carry = { who, start: dates?.start ?? carry.start, end: dates?.end ?? carry.end, meals: meals ?? carry.meals }; stmtWho = who; keepDay(dates, meals); continue;
            }
          }
        }
      }
      if (who && who !== carry.who) { pending.push({ who, meals: meals ?? null, start: dates?.start ?? null, end: dates?.end ?? null }); if (sentenceStart) carry = { ...carry, meals: null }; }
      else if (dates && opDateSeen && dates.start !== opDateSeen) dangling = true;   // a second date with no instruction
      // "kal lunch aur parson dinner bhi cancel": two op-less fragments, one would silently overwrite the other → ask
      if (!who && oplessSet && ((dates && carry.start && dates.start !== carry.start) || (meals && carry.meals && meals.join() !== carry.meals.join()))) return ask('not_understood');
      if (dates || meals) { oplessSet = true; if (!who) oplessFrag = { start: dates?.start ?? null, meals: meals ?? null }; }
      carry = { who: who ?? carry.who, start: dates?.start ?? carry.start, end: dates?.end ?? carry.end, meals: meals ?? carry.meals };
      dangling = dangling || Boolean(changes.length);   // said after the last instruction: nothing applies it → ask
      continue;
    }
    dangling = false; oplessSet = false; oplessFrag = null; lastKeep = false;
    // "kal dinner cancel parson 1 roti kam": a clause the day split made, with no meal of its own → which meal? ask
    if (splitMade.has(clause) && !meals) return ask('meal');
    // "kal lunch mein bina pyaaz aur parson cancel": a cancel with no meal of its own must not borrow the meal of a note or roti change → ask
    { const prevCh = changes[changes.length - 1];
      if (ops.dabbas?.value === 0 && !ops.extra && !meals && prevCh && prevCh.dabbas?.value !== 0 && carry.meals?.length === 1 && dates && dates.start !== prevCh.start
        && customers.some(cu => normalizeName(cu.name) === normalizeName(prevCh.who ?? '') && Number(cu.lunch) > 0 && Number(cu.dinner) > 0)) return ask('meal'); }   // "kal lunch cancel parson cancel": lunch again, or the whole day?
    if (ops === 'vague') return { intent: 'unclear', changes: [], question: 'quantity' };
    if (ops === 'unclear_item') { unclearItem = true; continue; }
    if (sentenceStart && who && who !== carry.who && !meals) carry = { ...carry, meals: null };
    // a meal said in a keep statement about someone else doesn't carry to this person ("Neha ka lunch chahiye, Aman ka cancel")
    if (stmtWho && who && who !== stmtWho && !meals) return ask('meal');
    // "Neha ka kal lunch, Aman ka parson lunch, dono cancel": "dono" = both people, not both meals
    const donoPeople = pending.length && !who && /(?:^|\s)(dono|both|दोनों)(?=\s|$)/u.test(clause) && !LUNCH.test(clause) && !DINNER.test(clause);
    const people = [...pending.map(x => x.who), ...(who ? [who] : [])].filter((x, k, arr) => arr.indexOf(x) === k);
    // "Dev aur main … dono ka dinner cancel", "Isha ka bhi … hum dono kal lunch nahi lenge": the speaker is one of them
    if (speakerWho && people.length && !people.includes(speakerWho) && /(?:^|\s)(main|mai|hum|hum dono|we|we both|mera|meri)(?=\s|$)/u.test(clause)) people.unshift(speakerWho);
    const own = new Map(pending.map(x => [x.who, x]));
    pending = [];
    if (!people.length) people.push(carry.who);
    for (const person of people.slice(0, -1)) changes.push({ who: person, _shared: true, _own: own.get(person) });   // filled in below
    const buildChangeWho = people[people.length - 1];
    const change = {
      who: buildChangeWho,
      start: dates?.start ?? carry.start ?? contextDate,
      end: dates?.end ?? (dates ? dates.start : null) ?? carry.end ?? carry.start ?? contextDate,
      // a full-day cancel or a note with no meal named covers both meals (prepare skips meals she doesn't get)
      meals: (donoPeople ? null : meals) ?? carry.meals ?? ((ops.dabbas?.value === 0 && !ops.extra) || (ops.note && !ops.dabbas && !ops.extra) ? ['lunch', 'dinner'] : contextMeal ? [contextMeal] : []),
      dabbas: ops.dabbas ?? null,
      extra: ops.extra ?? null,
      note: ops.note ?? null,
    };
    {
      // the instruction's own meal/date win; if the person was mentioned earlier with a DIFFERENT meal/date
      // ("Priya ka kal lunch aur parso dinner cancel") we can't tell which → ask
      const o = own.get(change.who);
      const opMeals = donoPeople ? null : meals;
      if (o && !who && ((o.meals && opMeals && o.meals.join() !== opMeals.join()) || (o.start && dates && o.start !== dates.start))) return ask('not_understood');
      if (o?.meals && !opMeals) change.meals = o.meals;
      if (o?.start && !dates) { change.start = o.start; change.end = o.end ?? o.start; }
    }
    if (change.end && change.start && change.end < change.start) change.end = change.start;
    for (const c of changes) if (c._shared) {
      const o = c._own;
      Object.assign(c, { ...change, who: c.who, ...(o?.meals ? { meals: o.meals } : {}), ...(o?.start ? { start: o.start, end: o.end ?? o.start } : {}) });
      delete c._shared; delete c._own;
    }
    opDateSeen = change.start;
    lastWasList = Boolean(dates?.list);
    changes.push(change);
    // "monday aur thursday lunch cancel": the same change on each day (one person only; otherwise ask)
    if (dates?.list) {
      if (people.length > 1) return ask('date');
      for (const d of dates.list.slice(1)) changes.push({ ...change, start: d, end: d });
    }
    carry = { who: change.who, start: change.start, end: change.end, meals: change.meals };
  }
  // an item was mentioned but we couldn't tell what to do with it: ask rather than save half of it
  if (unclearItem) return { intent: 'unclear', changes: [], question: 'item' };
  // a person or day said after the last instruction, with nothing applying to it → ask
  if (pending.length || dangling) return { intent: 'unclear', changes: [], question: 'not_understood' };
  if (!changes.length) return saidNoChange ? { intent: 'no_change', changes: [] } : { intent: 'unclear', changes: [], question: 'not_understood' };
  // no customer heard but a name-like word was said ("Pooja ka kal lunch cancel"): pass it on, so the card says
  // "Pooja" isn't on the list (and offers close spellings) instead of a bare "whose message?"
  if (changes.some(c => !c.who)) {
    const said = [...t.matchAll(/(?:^|\s)([\p{L}\p{M}]{3,})\s+(?:ka|ki|ke|ko|ne|का|की|के|को|ने)(?=\s|$)/gu)].map(m => m[1])
      .filter(w => !NAME_STOP.has(w) && !COMMAND_WORDS.has(w) && !NOT_A_NAME.has(w) && !TITLES.has(w) && NUM[w] === undefined && !DEV_KEYWORDS.has(w) && !MONTHS[w]
        && !DOW.some(([alts]) => new RegExp(`^(?:${alts})$`, 'u').test(w)) && !wb(CANCEL_ALTS).test(w) && !/^range_|^both_|^dow/.test(w));
    // a word that IS a customer's name was left out on purpose ("Sana ke saath movie", "Isha ke ghar") → never pass it on
    const rawKnown = new Set(customers.flatMap(c => [c.name, ...(c.aliases ?? [])].flatMap(n => normalizeName(n).split(' '))));
    const known = new Set([...rawKnown].map(w => skeleton(w)).filter(Boolean));
    const uniq = [...new Set(said)].filter(w => !rawKnown.has(w) && !(skeleton(w) && known.has(skeleton(w))) && !(devPattern(w) && [...known].some(k => devPattern(w).test(k))));
    if (uniq.length === 1) for (const c of changes) if (!c.who) c.who = uniq[0].replace(/^\p{Ll}/u, (x) => x.toUpperCase());
  }
  // Final check, whatever path produced the changes: nothing the person said is silently dropped or contradicted.
  //  1) every day mentioned (kal/aaj/parson, a weekday, a date) is covered by some change — except a resume
  //     ("monday se normal", "friday ko normal aa jaungi") and days inside a past/question reason;
  //  2) no two changes give the same person, meal and day different values.
  {
    // every customer named must reach the card ("रोहित शर्मा और वर्मा का …" must not drop Verma)
    {
      const said = ` ${t} `;
      for (const cu of customers) {
        // only words that belong to this customer alone ("verma", not the shared "rohit")
        const allWords = (x) => [x.name, ...(x.aliases ?? [])].flatMap(n => normalizeName(n).split(' '));
        const others = new Set(customers.filter(x => x !== cu).flatMap(allWords));
        const words = allWords(cu).filter(w => w.length >= 3 && !TITLES.has(w) && !others.has(w));
        // only a name in a list position ("… aur Verma ka", "Neha, Aman ka"); friends in reasons and the speaker don't count
        if (!words.some(w => !COMMAND_WORDS.has(w) && new RegExp(`(?:^|\\s)(?:aur|और|and|,|&)\\s+${escape(w)}(?=\\s|$)|(?:^|\\s)${escape(w)}\\s+(?:aur|और|and|,|&)(?=\\s|$)`, 'u').test(said))) continue;
        const hit = changes.some(c => c.who && (normalizeName(c.who) === normalizeName(cu.name) || words.some(w => normalizeName(c.who).split(' ').includes(w))));
        if (!hit && !(stmtWho && words.some(w => normalizeName(stmtWho).split(' ').includes(w)))) return { intent: 'unclear', changes: [], question: 'who' };
      }
    }
    // a statement about one person and a change for someone else in the same message: who is what? → ask
    if (stmtWho && changes.some(c => c.who && c.who !== stmtWho)) return { intent: 'unclear', changes: [], question: 'who' };
    // a meal she said is fine ("lunch theek hai / ok / same / rakhna") must not be cancelled by the same message;
    // and a keep phrase with two or more people named → ask
    {
      const KEEPMEAL = /(?:^|\s)(lunch|dinner|लंच|डिनर)\s+(?:theek\s+hai|thik\s+hai|ठीक\s+है|ok|okay|same|rakhna|rakho|chalega|normal|chahiye|चाहिए|चलेगा)(?!\s+(?:nahi|nahin|na|mat|नहीं|मत))(?=\s|$)/gu;
      const kept = [...t.matchAll(KEEPMEAL)].map(m => (/^(?:lunch|लंच)$/u.test(m[1]) ? 'lunch' : 'dinner'));
      if (kept.length && changes.some(c => c.dabbas?.value === 0 && (c.meals ?? []).some(x => kept.includes(x)))) return { intent: 'unclear', changes: [], question: 'not_understood' };
      const keepAny = kept.length || /(?:^|\s)(?:same|usual|ki\s+tarah|jaisa|waisa|vaisa|wahi|theek\s+hai|thik\s+hai|ठीक\s+है|rakhna|chalega|सेम|वैसा|वही|जैसा)(?=\s|$)/u.test(t);
      if (keepAny && findAllWho(t, buildNameIndex(customers)).length >= 2) return { intent: 'unclear', changes: [], question: 'who' };
    }
    const covered = (d) => changes.some(c => c.start && c.start <= d && d <= (c.end ?? c.start));
    // a roti or dabba count that was said must reach a change ("2 roti aur zyada daal dena" must not become only a dal note)
    if (new RegExp(`(?:^|\\s)${NUM_RE}\\s*(?:roti|rotis|rotiyan|chapati|phulka|रोटी|रोटियां)(?=\\s|$)|(?:^|\\s)(?:roti|rotis|chapati|रोटी)\\s+${NUM_RE}(?=\\s|$)`, 'u').test(t) && !changes.some(c => c.extra)) return { intent: 'unclear', changes: [], question: 'quantity' };
    if (new RegExp(`(?:^|\\s)${NUM_RE}\\s*(?:dabba|dabbe|dabbas|tiffin|डब्बा|डब्बे|दब्बा|टिफिन)(?=\\s|$)|(?:^|\\s)(?:dabba|dabbe|tiffin|डब्बा|डब्बे)\\s+${NUM_RE}(?=\\s|$)`, 'u').test(t) && !changes.some(c => c.dabbas && c.dabbas.value !== 0)) return { intent: 'unclear', changes: [], question: 'quantity' };
    // a day said to be sent as usual that a change also covers ("monday se friday cancel, wednesday ko dena", "kal lunch dena kal cancel") → ask
    for (const [d, ms] of keptDays) if (changes.some(c => c.dabbas && c.start && c.start <= d && d <= (c.end ?? c.start) && (!ms || !c.meals?.length || c.meals.some(x => ms.includes(x))))) return { intent: 'unclear', changes: [], question: 'not_understood' };
    for (const m of dayMentions(t, today)) if (!covered(m) && !keptDays.has(m)) return { intent: 'unclear', changes: [], question: 'date' };
    // a cancel was said but nothing on the card cancels or notes anything ("dinner cancel … 2 roti kam") → ask
    if (/(?:^|\s)(?:cancel|cancelled|band|bandh|skip|कैंसल|कैंसिल|बंद)(?=\s|$)/u.test(t) && !changes.some(c => c.dabbas?.value === 0 || (c.note && c.note.op !== 'clear'))) return { intent: 'unclear', changes: [], question: 'not_understood' };
    if (/(?:^|\s)(?:jain|जैन|satvik|sattvik)(?!\s+(?:ka|ki|ke|ko|ne|ji|का|की|के|को))(?=\s|$)/u.test(t) && !customers.some(cu => /(?:^|\s)jain(?=\s|$)/iu.test(cu.name)) && !changes.some(c => c.note)) return { intent: 'unclear', changes: [], question: 'item' };
    // "…, note: guests": a note was said but none reached the card → ask
    if (/(?:^|\s)(?:note|नोट)\s*:?(?=\s|$)/u.test(t) && !changes.some(c => c.note)) return { intent: 'unclear', changes: [], question: 'item' };
    // "aaj band, kal chalu, bina pyaaz": a note said around a return — for which day? → ask
    if (changes.some(c => c.note) && changes.some(c => c.dabbas?.value === 0) && /(?:^|\s)(?:kal|parson|parso|aaj|monday|tuesday|wednesday|thursday|friday|saturday|sunday|कल|परसों)\s+(?:se\s+)?(?:phir\s+)?(?:wapas|vapas|chalu|chaalu|normal|shuru)(?=\s|$)/u.test(t)) return { intent: 'unclear', changes: [], question: 'not_understood' };
    // a roti change on a meal that is being cancelled ("dinner cancel … 2 roti kam"): which meal? → ask
    if (changes.some(c => c.dabbas?.value === 0 && c.extra)) return { intent: 'unclear', changes: [], question: 'quantity' };
    // a resume that leaves a gap ("aaj cancel, tuesday se phir se chalu": and Sunday, Monday?) → ask
    for (const c of changes) if (c.dabbas?.op === 'default' && c.start) {
      const lastOff = changes.filter(x => x.dabbas?.value === 0 && x.who === c.who && x.start).map(x => x.end ?? x.start).sort().pop();
      if (lastOff && lastOff < c.start && addDays(lastOff, 1) < c.start) return { intent: 'unclear', changes: [], question: 'date' };
    }
    for (const rd of resumeDays(t, today)) {
      // "lunch off kal, kal wapas aayegi": back on the very day it's cancelled → ask
      if (changes.some(x => x.dabbas?.value === 0 && x.start && x.start <= rd && rd <= (x.end ?? x.start))) return { intent: 'unclear', changes: [], question: 'date' };
      const lastOff = changes.filter(x => x.dabbas?.value === 0 && x.start).map(x => x.end ?? x.start).sort().pop();
      if (lastOff && lastOff < rd && addDays(lastOff, 1) < rd) return { intent: 'unclear', changes: [], question: 'date' };
    }
    for (let i = 0; i < changes.length; i++) for (let j = i + 1; j < changes.length; j++) {
      const a = changes[i], b = changes[j];
      if (!a.who || a.who !== b.who || !a.start || !b.start) continue;
      if (a.start > (b.end ?? b.start) || b.start > (a.end ?? a.start)) continue;
      if (!(a.meals ?? []).some(x => (b.meals ?? []).includes(x))) continue;
      // the same count set two different ways ("cancel … aur double"); different fields (dabba + roti, two notes) just add up
      if (['dabbas', 'extra'].some(f => a[f] && b[f] && JSON.stringify(a[f]) !== JSON.stringify(b[f]))) return { intent: 'unclear', changes: [], question: 'not_understood' };
    }
  }
  return { intent: 'changes', changes };
}

// Voice notes have no commas: "kal dinner cancel kar do parson lunch bhi" is two instructions. A day word that comes after a
// stretch already holding its own day AND an instruction starts a new clause — but only when that new clause is CLEAN:
// every word in it is a day, meal, count, particle or plain instruction. Anything else ("parson mat karna", "kal bhi bola
// tha", "kal double kitne ka", "parson mera lunch", "kal same", an item, a time) keeps the whole breath as one clause, and
// it asks as before. Not before a range end or start, a resume, or after a reason word ("kyunki"). Runs after the
// qualifier checks, so those still see the whole breath. (The caller skips it for corrections and several people.)
const NEWDAY_DAY = `(?:${DOW.map(([a]) => a).join('|')}|kal|aaj|parson|parso|कल|आज|परसों|range_\\S+|dowlist_\\S+|\\d{1,2}(?=\\s+(?:tareekh|tarikh|december|dec|january|jan|दिसंबर)(?:\\s|$)))`;
const NEWDAY_OP = /(?:^|\s)(?:cancel|cancelled|skip|band|bandh|mat|matt|double|extra|zyada|jyada|kam|roti|rotis|dabba|dabbe|bhej\S*|dena|dijiye|chahiye|chaiye|कैंसल|कैंसिल|बंद|मत|भेज\S*|देना|दीजिए|चाहिए|रोटी|डब्बा|डबल)(?=\s|$)/u;
// words a split-off clause (or an "also" clause) may contain
const CLEAN_WORD = new RegExp(`^(?:${NEWDAY_DAY}|tareekh|tarikh|december|dec|january|jan|दिसंबर|ko|ka|ki|ke|bhi|lunch|dinner|launch|both_meals|\\d+|${NUM_WORD}|roti|rotis|dabba|dabbe|extra|double|zyada|jyada|kam|cancel|band|bandh|skip|kar|karna|karo|kardo|krdo|dena|dijiye|bhejna|bhejo|bhej|bhejiye|chahiye|chaiye|nahi|nahin|mat|please|pls|plz|aunty|aunti|ji|haan|han|haanji|accha|acha|achha|ok|okay|hai|को|का|की|के|भी|लंच|डिनर|रोटी|डब्बा|कैंसल|कैंसिल|बंद|कर|करना|करो|दो|देना|दीजिए|भेजना|भेज|भेजो|चाहिए|नहीं|मत|है|प्लीज)$`, 'u');
const SEND_AFTER_NEG = /^(?:bhejna|bhejo|bhej|bhejiye|dena|dijiye|chahiye|chaiye|भेजना|भेजो|भेज|देना|दीजिए|चाहिए)$/u;
function cleanClause(words, { allowHai = true } = {}) {
  if (!words.length || !words.every(w => CLEAN_WORD.test(w))) return false;
  // a negation must be "nahi chahiye / mat bhejna / mat dena": "mat karna", a bare "nahi" may flip what came before
  for (let k = 0; k < words.length; k++) if (/^(?:nahi|nahin|mat|नहीं|मत)$/u.test(words[k]) && !SEND_AFTER_NEG.test(words[k + 1] ?? '')) return false;
  // "hai" only as "cancel hai"; otherwise it's a statement ("parson bhi bahar hai")
  if (words.some(w => /^(?:hai|है)$/u.test(w)) && !(allowHai && words.some(w => /^(?:cancel|band|bandh|कैंसल|कैंसिल|बंद)$/u.test(w)))) return false;
  return true;
}
const SPLIT_SEP = /^(?:,|aur|and|lekin|but|magar|toh|और)$/u;
function splitAtNewDay(s, made = new Set(), nameWords = new Set()) {
  const toks = s.split(/\s+/u).filter(Boolean);
  const dayRe = new RegExp(`^${NEWDAY_DAY}$`, 'u');
  const out = [];
  let seg = [], reasonOn = false;
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i];
    if (SPLIT_SEP.test(w)) { out.push(w); seg = []; continue; }
    if (/^(?:kyunki|kyonki|kyuki|kyoki|kyuke|because|coz|cause|since|क्योंकि|क्यूंकि)$/u.test(w)) reasonOn = true;   // what follows "kyunki" is the reason
    if (!reasonOn && dayRe.test(w) && seg.some(x => dayRe.test(x)) && NEWDAY_OP.test(` ${seg.join(' ')} `)
      && !/^(?:se|tak|till|until|to|from|-)$/u.test(toks[i + 1] ?? '')
      && !/^(?:se|from|to|tak|ke|ka|ki)$/u.test(toks[i - 1] ?? '')) {
      let j = i + 1; while (j < toks.length && !SPLIT_SEP.test(toks[j])) j++;
      // the stretch before must be clean too (names and a greeting aside), and after its last instruction word only
      // "kar do / please" may come before the new day: "… cancel har / pichle / mera / do / raat ko / 2 parson …" stays one clause
      const segWords = seg.filter(x => !nameWords.has(x) && !/^(?:main|mai|hello|hi|namaste|aunty|aunti|ji)$/u.test(x));
      const lastOp = Math.max(...seg.map((x, k) => (NEWDAY_OP.test(` ${x} `) ? k : -1)));
      const afterOp = seg.slice(lastOp + 1);
      // "cancel do monday": "do" right before a weekday or date may be "two Mondays"
      const twoOf = toks[i - 1] === 'do' && !/^(?:kal|aaj|parson|parso|कल|आज|परसों)$/u.test(w);
      const segOk = !twoOf && cleanClause(segWords) && afterOp.every(x => /^(?:kar|karo|karna|kardo|krdo|do|dena|dijiye|dijie|please|pls|plz|ji|aunty|aunti|hai|कर|करो|दो|देना|दीजिए|प्लीज)$/u.test(x));
      if (segOk && cleanClause(toks.slice(i, j))) { out.push(','); seg = []; made.add(toks.slice(i, j).join(' ')); }
    }
    out.push(w); seg.push(w);
  }
  return out.join(' ');
}

// Days named as a restart point ("monday se normal", "tuesday se phir se chalu")
function resumeDays(t, today) {
  const out = [];
  for (const [alts, dow] of DOW) for (const m of t.matchAll(new RegExp(`(?:^|\\s)(?:${alts})\\s+(?:ko\\s+)?(?:se\\s+)?(?:phir\\s+|fir\\s+)?(?:se\\s+)?(?:normal|chalu|chaalu|wapas|shuru|start)(?=\\s|$)`, 'gu'))) out.push(nextWeekday(today, dow));
  for (const m of t.matchAll(/(?:^|\s)(kal|parson|parso)\s+(?:se\s+)?(?:phir\s+|fir\s+)?(?:normal|chalu|chaalu|wapas|vapas|shuru|start)(?=\s|$)/gu)) out.push(addDays(today, m[1] === 'kal' ? 1 : 2));
  return out;
}

// Every day the message names, as a date (for the final "nothing dropped" check).
function dayMentions(t, today) {
  const out = [];
  const mon = Object.keys(MONTHS).join('|');
  const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const [ty, tm, td] = today.split('-').map(Number);
  const resolve = (d, m) => {
    if (!(d >= 1 && d <= 31)) return null;
    if (m) { let y = ty; if (ymd(y, m, d) < today) y += 1; return ymd(y, m, d); }
    return d >= td ? ymd(ty, tm, d) : (tm === 12 ? ymd(ty + 1, 1, d) : ymd(ty, tm + 1, d));
  };
  // clauses that are a past event or a question are reasons, not instructions
  const parts = t.split(/\s*[,.;]\s*|\s(?:aur|and|lekin|but|magar|toh)\s/u);
  // "1, 2, 3 dec", "5 aur 7 december": every number in a list before a month
  for (const m of t.matchAll(new RegExp(`((?:\\d{1,2}\\s*(?:,|aur|and|और|&)\\s*)+\\d{1,2})\\s*(${mon})(?=\\s|$)`, 'gu')))
    for (const n of m[1].match(/\d{1,2}/g)) { const d = resolve(Number(n), MONTHS[m[2]]); if (d) out.push(d); }
  let at = 0;
  for (const part of parts) {
    const reason = PAST.test(part.replace(REPORTED, ' ')) || QUESTION_WORD.test(part);
    at += part.length;
    if (reason) continue;
    const resumeAfter = (i, len) => {
      const m = part.slice(i + len).match(/^\s+((?:\S+\s+){0,3}?)(normal|chalu|chaalu|wapas|vapas|shuru|start|resume|payment|pay|paise|bill|hisaab|salary|fees|aa\s+jaungi|aa\s+jaunga|aaungi|aaunga|aa\s+jaayegi|hai\s+na|hai|hain|है|हैं|आऊंगी|आऊंगा|पेमेंट)(?=\s|$)/u);
      if (!m) return false;
      if (/^\s*(?:\S+\s+){0,2}?(?:nahi|nahin|na|mat|not|नहीं|मत)(?=\s|$)/u.test(part.slice(i + len + m[0].length))) return false;   // "kal wapas nahi aaungi"
      return !/^(?:hai|है)/u.test(m[2]) || !REASON_BUSY.test(` ${m[1]} `);   // "monday ko stop hai" is not a reason
    };
    const payBefore = (i) => /(?:^|\s)(?:payment|salary|paise|bill|fees|पेमेंट|पैसे|सैलरी|बिल)\s+(?:\S+\s+){0,2}$/u.test(part.slice(0, i + 1));
    const push = (d, i, len) => { if (d && !resumeAfter(i, len) && !payBefore(i)) out.push(d); };
    for (const m of part.matchAll(/(?:^|\s)(kal|kl|tomorrow|tmrw|कल|parson|parso|parsoon|परसों|परसो|aaj|today|tonight|आज)(?=\s|$)/gu)) {
      const w = m[1]; push(/^(?:parson|parso|parsoon|परसों|परसो)$/u.test(w) ? addDays(today, 2) : /^(?:aaj|today|tonight|आज)$/u.test(w) ? today : addDays(today, 1), m.index, m[0].length);
    }
    for (const [alts, dow] of DOW) for (const m of part.matchAll(new RegExp(`(?:^|\\s)(?:${alts})(?=\\s|$)`, 'gu'))) push(nextWeekday(today, dow), m.index, m[0].length);
    for (const m of part.matchAll(new RegExp(`(?:^|\\s)(\\d{1,2})(?:st|nd|rd|th)?\\s*(${mon})(?=\\s|$)`, 'gu'))) push(resolve(Number(m[1]), MONTHS[m[2]]), m.index, m[0].length);
    for (const m of part.matchAll(/(?:^|\s)(\d{1,2})(?:st|nd|rd|th)?\s*(?:tareekh|tarikh|date|ko|ka|ki|bhi|tak|wale|wala|को|का|की|भी|तक|वाले)(?=\s|$)/gu)) push(resolve(Number(m[1]), null), m.index, m[0].length);
    for (const m of part.matchAll(new RegExp(`(?:^|\\s)(${NUM_WORD})\\s+(${mon})(?=\\s|$)`, 'gu'))) push(resolve(num(m[1]), MONTHS[m[2]]), m.index, m[0].length);
  }
  return [...new Set(out)];
}
const NOT_A_NAME = new Set(['sab', 'sabhi', 'sabka', 'kisi', 'kis', 'iska', 'uska', 'iski', 'uski', 'inka', 'unka', 'mera', 'meri', 'mere', 'tera', 'aapka', 'apna', 'apni', 'hum', 'humara', 'hamara', 'din', 'dino', 'hafte', 'mahine',
  'month', 'week', 'tareekh', 'tarikh', 'date', 'ghar', 'office', 'college', 'kaam', 'roz', 'har', 'subah', 'shaam', 'raat', 'dopahar', 'sabzi', 'dal', 'chawal', 'khane', 'aunty', 'aunti', 'didi', 'bhaiya', 'uncle', 'aap', 'yeh', 'woh', 'wo', 'ye', 'is', 'us',
  'सब', 'मेरा', 'मेरी', 'उसका', 'उसकी', 'किसी', 'दिन', 'घर']);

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
    for (const a of c.aliases ?? []) { const f = normalizeName(a).split(' ')[0]; if (f && f !== normalizeName(a)) entries.push({ form: f, who: f, kind: 'first' }); }
    // later words of the name ("Bhattacharya"): tried only when no full or first name is heard; the matcher then asks to confirm
    for (const w of full.split(' ').slice(1)) if (w.length >= 4 && !/^\d+$/.test(w) && !COMMAND_WORDS.has(w)) entries.push({ form: w, who: w, kind: 'part' });
  }
  const rank = (e) => (e.kind === 'part' ? 1 : 0);
  return entries.filter(e => e.form.length >= 2 && !(e.kind !== 'full' && COMMAND_WORDS.has(e.form)))
    .sort((a, b) => rank(a) - rank(b) || b.form.length - a.form.length);
}

const SPEAKER = /(?:^|\s)(ne bola|ne kaha|ne bataya|ki taraf se|ke taraf se|bol raha|bol rahi|bol rahe|here|speaking|this side|ka message|ki message|ka msg)(?=\s|$)|(?:^|\s)(?:ki|ka|ke)\s+(?:mummy|mammi|papa|mother|father|mom|dad|bhai|didi|roommate)\s+(?:hoon|hu|hun|hai)(?=\s|$)/u;
// a relative as the TARGET ("Kunal ki wife ka lunch", "uski roommate ka") → ask; "dost aa raha hai" (a reason) is fine
const REL = 'wife|husband|pati|patni|beta|beti|bete|mummy|mammi|papa|bhai sahab|behen|bahen|behan|bahan|bhen|roommate|room mate|dost|friend|saas|sasur|devar|nanad|bachche|bacche';
const RELATION = new RegExp(`(?:^|\\s)(?:ki|ka|ke|uski|uska|unki|unka|uske|unke|meri|mera)\\s+(?:${REL})(?!\\s+(?:ke|ki|ka)?\\s*(?:ghar|saath|sath|yahan|paas|shaadi|birthday|party))(?=\\s|$)|(?:^|\\s)(?:${REL})\\s+(?:ka|ki|ke|ko)(?!\\s+(?:ghar|saath|sath|yahan|paas|shaadi|birthday|party))(?=\\s|$)`, 'u');
// all different customers named in a clause; a first name followed by an unknown word ("Isha Gupta") is passed whole,
// so the matcher offers instead of assuming
const NAME_STOP = new Set(['speaking', 'sorry', 'tabiyat', 'tabiyet', 'hu', 'i', 'im', 'its', 'just', 'this', 'side', 'my', 'so', 'from', 'by', 'hoon', 'hu', 'hun', 'said', 'says', 'told', 'asked', 'wrote', 'messaged', 'called', 'bola', 'boli', 'boli', 'da', 'di', 'de', 'nu', 'needs', 'need', 'will', 'wants', 'want', 'has', 'have', 'isnt', 'doesnt', 'would', 'should', 'can', 'cant', 'wont', 'won', 'did', 'does', 'was', 'and', 'ka', 'ki', 'ke', 'ko', 'ne', 'se', 'ji', 'here', 'bol', 'boli', 'bola', 'ki', 'mummy', 'papa', 'ka', 'ko', 'the', 'is', 'for', 'tomorrow', 'today', 'na', 'nai', 'nahin', 'ko', 'kal', 'ka', 'jee', 'didi', 'bhaiya', 'bhai', 'aunty', 'auntie', 'madam', 'mam', 'sir', 'uncle', 'bhi',
  'aur', 'and', 'dono', 'both', 'please', 'pls', 'bol', 'here', 'ka', 'kal', 'aaj', 'parson', 'lunch', 'dinner', 'khana', 'tiffin', 'dabba', 'ko', 'ne', 'parso', 'parsoo', 'parsu', 'parsoon', 'kl', 'tmrw', 'tomorow', 'aj', 'roz', 'lunch,', 'dinner,',
  'mein', 'me', 'ke', 'liye', 'wala', 'wali', 'hai', 'hain', 'ho', 'toh', 'to', 'is', 'ka', ',', 'roti', 'extra', 'double', 'cancel', 'band', 'mat', 'nahi', 'skip',
  'की', 'का', 'के', 'को', 'ने', 'जी', 'भी', 'और']);
function findAllWho(clause, names) {
  let rest = ` ${clause} `;
  const found = [];
  for (const e of names) {
    const re = new RegExp(`(?:^|\\s)${escape(e.form)}(?=\\s|$|,)`, 'u');
    const m = rest.match(re);
    if (!m) continue;
    let who = e.who;
    const after = rest.slice(m.index + m[0].length).trim().split(/\s+/)[0] ?? '';
    if (e.kind !== 'full' || !e.form.includes(' ')) {
      if (after && /^\p{L}+$/u.test(after) && NUM[after] === undefined && !NAME_STOP.has(after) && !COMMAND_WORDS.has(after) && !DOW.some(([alts]) => new RegExp(`^(?:${alts})$`).test(after)) && !wb(CANCEL_ALTS).test(after)) who = `${e.form} ${after}`;
    }
    found.push(who);
    rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);   // a longer name hides its own first name
  }
  return [...new Set(found)];
}

function findWho(clause, names) {
  for (const e of names) if (new RegExp(`(?:^|\\s)${escape(e.form)}(?=\\s|$|,)`, 'u').test(clause)) return e.who;
  return null;
}

// explicit dates: "3 december", "chauthi december", "5 tareekh" (this month if still ahead, else next), "2 tareekh se 4 tak"
const MONTHS = { jan: 1, january: 1, janvari: 1, feb: 2, february: 2, farvari: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12, disambar: 12, 'दिसंबर': 12, 'नवंबर': 11, 'जनवरी': 1 };
const ORD = { pehli: 1, pehla: 1, first: 1, doosri: 2, dusri: 2, second: 2, teesri: 3, tisri: 3, third: 3, chauthi: 4, fourth: 4, paanchvi: 5, panchvi: 5, fifth: 5,
  chhathi: 6, sixth: 6, saatvi: 7, aathvi: 8, nauvi: 9, dasvi: 10 };
function explicitDate(c, today) {
  const dayRe = '(\\d{1,2}|' + Object.keys(ORD).join('|') + ')(?:st|nd|rd|th)?';
  const dayOf = (x) => (/^\d+$/.test(x) ? Number(x) : ORD[x]);
  const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const valid = (y, m, d) => d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
  const [ty, tm] = today.split('-').map(Number);
  const one = (d, mon) => {
    if (mon) { let y = ty; if (!valid(y, mon, d)) return null; if (ymd(y, mon, d) < today) y += 1; return valid(y, mon, d) ? ymd(y, mon, d) : null; }
    let y = ty, m = tm; if (!valid(y, m, d)) return null;   // "31 tareekh" in November → ask, not 31 December
    if (ymd(y, m, d) >= today) return ymd(y, m, d);
    if (Number(today.slice(8)) - d <= 7) return null;          // "27 tareekh" on the 28th: just gone, or next month? → ask
    m += 1; if (m > 12) { m = 1; y += 1; } return valid(y, m, d) ? ymd(y, m, d) : null;
  };
  const monAlt = Object.keys(MONTHS).join('|');
  // "parson se 2 december tak", "kal se 5 tareekh tak": a relative start, an explicit end
  {
    const rm = c.match(new RegExp(`(?:^|\\s)(kal|parson|parso|aaj|कल|परसों|आज)\\s+(?:se|from)\\s+${dayRe}\\s*(${monAlt}|tareekh|tarikh|tarik|date)?\\s*(?:tak|till|until)(?=\\s|$)`, 'u'));
    if (rm) {
      const start = /^(?:parson|parso|परसों)$/u.test(rm[1]) ? addDays(today, 2) : /^(?:aaj|आज)$/u.test(rm[1]) ? today : addDays(today, 1);
      const end = one(dayOf(rm[2]), MONTHS[rm[3]] ?? null);
      return end && end >= start ? { start, end, rel: true } : 'unread';
    }
  }
  c = c.replace(/(\d{1,2})(st|nd|rd|th)\s+of\s+/u, '$1$2 ')   // "the 6th of december"
    .replace(new RegExp(`(?:^|\\s)the\\s+(\\d{1,2})(?:st|nd|rd|th)(?!\\s*(?:${monAlt}|dabba|dabbe|roti|rotis|tiffin|floor|time|baar|wala|wali)(?=\\s|$))`, 'gu'), ' $1 tareekh');   // "the 6th to the 8th" → "6 tareekh to 8 tareekh"
  let m = c.match(new RegExp(`(?:^|\\s)${dayRe}\\s*(?:${monAlt}|tareekh|tarikh|tarik|date)?\\s*(?:se|-|to|from)\\s*${dayRe}\\s*(?:${monAlt}|tareekh|tarikh|tarik|date)?\\s*(?:tak|till)?(?=\\s|$)`, 'u'));
  if (m && new RegExp(`(tareekh|tarikh|tarik|date|tak|${monAlt})`, 'u').test(m[0])) {
    const mons = [...m[0].matchAll(new RegExp(`(?<=\\s|\\d|^)(${monAlt})(?=\\s|$)`, 'gu'))].map(x => MONTHS[x[1]]);
    let a, b;
    if (mons.length === 1 && new RegExp(`^\\s*${dayRe}\\s*(?:${monAlt})\\s*(?:se|-|to|from)\\s*${dayRe}\\s*(?:tareekh|tarikh|tarik|date)?\\s*(?:tak|till)?\\s*$`, 'u').test(m[0])) return 'unread';   // "29 december se 1 tak": 1 what?
    if (mons.length > 1) { a = one(dayOf(m[1]), mons[0]); b = one(dayOf(m[2]), mons[1]); }   // "29 december se 1 january tak": each day its own month
    else {
      const mon = mons[0];
      // "29 se 1 december tak": the first day is in the month before
      a = one(dayOf(m[1]), mon && dayOf(m[1]) > dayOf(m[2]) ? (mon === 1 ? 12 : mon - 1) : mon); b = one(dayOf(m[2]), mon);
    }
    return a && b && b >= a ? { start: a, end: b } : 'unread';
  }
  // a single date with "tak / till" ("2 december tak") is open-ended: from when? → ask
  if (new RegExp(`(?:^|\\s)(?:${dayRe}\\s*(?:${monAlt}|tareekh|tarikh|tarik|date)|(?:${monAlt})\\s*${dayRe})\\s*(?:ko\\s+)?(?:tak|till|until)(?=\\s|$)`, 'u').test(c) || /(?:^|\s)(?:till|until|upto)\s+\S+/u.test(c)) return 'unread';
  m = c.match(new RegExp(`(?:^|\\s)${dayRe}\\s*(${monAlt})(?=\\s|$)`, 'u')) || c.match(new RegExp(`(?:^|\\s)(${monAlt.replace(/\|may(?=\||$)/, '')})\\s*${dayRe}(?=\\s|$)`, 'u'));
  if (m) { const d = dayOf(MONTHS[m[1]] ? m[2] : m[1]), mon = MONTHS[MONTHS[m[1]] ? m[1] : m[2]]; const x = one(d, mon); return x ? { start: x, end: x } : 'unread'; }
  m = c.match(new RegExp(`(?:^|\\s)${dayRe}\\s*(?:tareekh|tarikh|tarik|date)(?=\\s|$)`, 'u')) || c.match(/(?:^|\s)the\s+(\d{1,2})(?:st|nd|rd|th)(?!\s+(?:dabba|dabbe|roti|rotis|tiffin|floor|time|baar|wala|wali)(?=\s|$))(?=\s|$)/u);
  if (m) { const x = one(dayOf(m[1]), null); return x ? { start: x, end: x } : 'unread'; }
  return null;
}

const DOW_ALL = DOW.map(([alts]) => alts).join('|');
const DOW_LONG = DOW.flatMap(([alts]) => alts.split('|').filter(a => a.length > 3)).join('|');   // pairs use full names only ("mon", "fri" alone are too easy to mishear)
const DOW_RUN = new RegExp(`(?<=^|\\s)(?<!(?:se|from|to|tak|till)\\s)(?:${DOW_LONG})(?:\\s*(?:aur|and|और|&|ya|or|या)?\\s*(?:${DOW_LONG}))+(?=\\s|$)`, 'gu');
const DOW_ONE = new RegExp(`(?<=^|\\s)(${DOW_LONG})(?=\\s|$)`, 'gu');
// a weekday pair or list next to "se/tak/baad/week/har": not just those days → ask
const DOW_QUAL = /(?:^|\s)(?:har|every|each|agle hafte|agla hafta|next week|is hafte|this week|weekly|roz|hafte|hafta|week|weeks)(?=\s|$)|(?:dowlist_[a-g]+|range_dow_[a-h]+)\s+(?:\S+\s+){0,3}(?:se|from|tak|till|until|baad|bad|after|onwards)(?=\s|$)|(?:^|\s)(?:aage|aagey|onwards)(?=\s|$)/u;
const dowOf = (w) => DOW.find(([alts]) => new RegExp(`^(?:${alts})$`, 'u').test(w))[1];
function findDates(c, today) {
  // "monday se monday" (one day, or a week?) → ask
  if (new RegExp(`(?:^|\\s)(${DOW_ALL})\\s+(?:se|to|from)\\s+\\1(?=\\s|$)`, 'u').test(c)) return 'unread';
  // a date that belongs to a payment ("1 tareekh ko payment kar dungi") is not the day of the change → ask
  if (new RegExp(`(?:^|\\s)\\d{1,2}\\s*(?:tareekh|tarikh|date|${Object.keys(MONTHS).join('|')})?\\s*(?:ko\\s+|को\\s+)?(?:\\S+\\s+)?(?:payment|salary|paise|bill|fees|पेमेंट|पैसे|सैलरी|बिल)(?=\\s|$)|(?:^|\\s)(?:payment|salary|paise|bill|fees|पेमेंट|पैसे|सैलरी|बिल)\\s+(?:\\S+\\s+)?\\d{1,2}(?=\\s|$)`, 'u').test(c)) return 'unread';
  if (/dowpair_unread/.test(c)) return 'unread';
  const todayDow = new Date(`${today}T00:00:00Z`).getUTCDay();
  // "agle monday" (this coming one, or the week after?) and a weekday that is today ("saturday" said on a Saturday) → ask
  if (new RegExp(`(?:^|\\s)(?:agle|agla|next|aane wale|aane wala)\\s+(?:${DOW_ALL})(?=\\s|$)`, 'u').test(c)) return 'unread';
  {
    const m = c.match(/dowlist_([a-g]+)/);
    if (m) {
      const ds = [...m[1]].map(x => 'abcdefg'.indexOf(x));
      if (ds.includes(todayDow) || DOW_QUAL.test(c) || new RegExp(`${NUM_RE}\\s*(?:din|dino|days?|दिन)(?=\\s|$)`, 'u').test(c)) return 'unread';
      const list = ds.map(d => nextWeekday(today, d));
      return { start: list[0], end: list[0], list };
    }
  }
  { const m0 = c.match(/range_dow_([a-g])([a-h])/); const m = m0 && [m0[0], 'abcdefg'.indexOf(m0[1]), 'abcdefgh'.indexOf(m0[2])]; if (m && (DOW_QUAL.test(c) || new RegExp(`${NUM_RE}\\s*(?:din|dino|days?|दिन)(?=\\s|$)`, 'u').test(c))) return 'unread'; if (m) { if (Number(m[1]) === todayDow) return 'unread'; const start = nextWeekday(today, Number(m[1])); return { start, end: addDays(start, Number(m[2]) - 1) }; } }
  // "do din baad", "parso ke baad", "after 3 days": counted from when? → ask
  if (new RegExp(`(?:^|\\s)(?:(?:${NUM_RE}|kuch|few|couple of)\\s+(?:din|dino|days?|दिन)\\s+(?:baad|bad|after|later)|(?:kal|parso|parson|parsoon|aaj|tomorrow|today|${DOW_ALL}|tareekh|tarikh|${Object.keys(MONTHS).join('|')})\\s+(?:ke|के)\\s+(?:baad|bad)|after\\s+(?:${NUM_RE}|a few|few)\\s+days?)(?=\\s|$)`, 'u').test(c)) return 'unread';
  if (/range_kal_parson/.test(c)) return { start: addDays(today, 1), end: addDays(today, 2) };
  {
    const m = c.match(new RegExp(`(?:^|\\s)(kal|parson|parso|aaj|कल|परसों|आज)\\s+(?:se|from)\\s+(${DOW_ALL})\\s+(?:tak|till|until)(?=\\s|$)`, 'u'));
    if (m) {
      const start = /^(?:parson|parso|परसों)$/u.test(m[1]) ? addDays(today, 2) : /^(?:aaj|आज)$/u.test(m[1]) ? today : addDays(today, 1);
      let end = nextWeekday(today, dowOf(m[2])); if (end < start) end = addDays(end, 7);
      if (new RegExp(`${NUM_RE}\\s*(?:din|dino|days?|दिन)(?=\\s|$)`, 'u').test(c)) return 'unread';   // "aaj se monday tak … 2 din": which?
      return end >= start && end <= addDays(start, 6) ? { start, end } : 'unread';
    }
  }
  {
    const ex = explicitDate(c, today);
    if (ex === 'unread') return ex;
    if (ex?.rel) return { start: ex.start, end: ex.end };
    if (ex) {
      // with a date: "se" with no end, "5 din", "pehle/baad", a week, "har/every/month", or kal/aaj in the same breath → ask
      if (new RegExp(`(?:^|\\s)(?:pehle|before|baad|bad|after|week|weeks|hafte|hafta|har|every|mahine|month|monthly|roz|daily|kal|aaj|parson|parso|tomorrow|today|कल|आज|परसों|परसो)(?=\\s|$)|${NUM_RE}\\s*(?:din|dino|days?|दिन)(?=\\s|$)`, 'u').test(c)) return 'unread';
      if (ex.start === ex.end && /(?:^|\s)(?:se|from|onwards)(?=\s|$)/u.test(c)) return 'unread';
      if (/(?:^|\s)(?:ya|or|या)(?=\s|$)/u.test(c)) return 'unread';                                   // "6th ya 7th december"
      if (ex.start === ex.end && (c.match(/(?:^|\s)\d{1,2}(?:st|nd|rd|th)?\s*(?:tareekh|tarikh|date)(?=\s|$)|(?:^|\s)\d{1,2}(?:st|nd|rd|th)(?=\s|$)/gu) || []).length > 1) return 'unread';
      for (const [alts, dow] of DOW) if (wb(alts).test(c) && new Date(`${ex.start}T00:00:00Z`).getUTCDay() !== dow) return 'unread';   // "monday the 6th" (a Sunday)
      return ex;
    }
  }
  if (/range_aaj_kal/.test(c)) return { start: today, end: addDays(today, 1) };
  // two different day words in one breath ("aaj dinner nahi kal bhi nahi"), we don't merge or pick → ask
  // "aaj se kal tak", "kal se parson tak": a range of relative days
  { const m = c.match(/(?:^|\s)(aaj|kal|आज|कल)\s+(?:se|from)\s+(kal|parson|parso|कल|परसों)\s+(?:tak|till)(?=\s|$)/u);
    if (m) { const off = (w) => (/^(?:aaj|आज)$/u.test(w) ? 0 : /^(?:kal|कल)$/u.test(w) ? 1 : 2); if (off(m[2]) > off(m[1])) return { start: addDays(today, off(m[1])), end: addDays(today, off(m[2])) }; return 'unread'; } }
  // a relative day said as a return ("aaj band, kal wapas aa jaungi") is not a second day for this change
  const dayWordsRaw = ['parson|parso|parsoon|परसों|परसो', 'kal|kl|tomorrow|tmrw|कल', 'aaj|aj|today|tonight|आज'].filter(a => wb(a).test(c)).length;
  const cNoReturn = dayWordsRaw < 2 ? c : c.replace(/(?:^|\s)(?:kal|kl|tomorrow|parson|parso|कल|परसों)\s+(?:se\s+)?(?:phir\s+)?(?:wapas|vapas|normal|chalu|chaalu)(?:\s+(?:aa\s+jaungi|aa\s+jaunga|aaungi|aaunga|aayegi|aayega|ho\s+jayega|kar\s+dena))?(?!\s+(?:\S+\s+){0,2}?(?:nahi|nahin|na|mat|not|नहीं|मत)(?=\s|$))(?=\s|$)/gu, ' ');
  const dayWords = ['parson|parso|parsoon|परसों|परसो', 'kal|kl|tomorrow|tmrw|कल', 'aaj|aj|today|tonight|आज'].filter(a => wb(a).test(cNoReturn)).length;
  if (dayWords > 1) return 'unread';
  // "kal lunch nahi lengi monday dinner nahi": a relative day and a weekday in one breath → ask
  if (dayWords === 1) {
    const rel = wb('parson|parso|parsoon|परसों|परसो').test(c) ? addDays(today, 2) : wb('kal|kl|tomorrow|tmrw|कल').test(c) ? addDays(today, 1) : today;
    const relDow = new Date(`${rel}T00:00:00Z`).getUTCDay();
    // "kal Sunday hai" (kal is Sunday) and a resume "monday se phir chalu" are fine
    if (DOW.some(([alts, dow]) => dow !== relDow && new RegExp(`(?:^|\\s)(?:${alts})(?!\\s+(?:se|from)\\s+(?:phir\\s+|fir\\s+)?(?:se\\s+)?(?:normal|chalu|chaalu|wapas|shuru|start)(?=\\s|$))(?=\\s|$)`, 'u').test(c))) return 'unread';
  }
  // "sat ko", "sun bhi": short day names we don't read on their own ("sun" alone is "listen") → ask
  if (/(?:^|\s)(?:sat|sun)\s+(?:ko|ka|ki|ke|bhi|wala|wale|wali|tak|se)(?=\s|$)/u.test(c)) return 'unread';
  // open-ended "kal se" / "from Monday" (no "tak", no duration) is a plan change, not a day → ask (resuming is fine)
  if (/(?:^|\s)(?:se|from)(?=\s|$)/u.test(c) && !new RegExp(`(?:^|\\s)(?:${DOW_ALL})\\s+se\\s+(?:${DOW_ALL})(?=\\s|$)`, 'u').test(c) && !/(?:^|\s)(?:normal|wapas|vapas|chalu|as usual)(?=\s|$)/u.test(c) && !/(?:^|\s)(?:tak|till|until|to)(?=\s|$)/u.test(c) && !new RegExp(`${NUM_RE}\\s*(din|dino|days?|दिन)`, 'u').test(c) && !/(hafte|hafta|week)/u.test(c) && !RESUME.test(c)) {
    if (/(?:^|\s)(?:kal|aaj|parson|कल|आज|परसों|परसो|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|somvar|mangalvar)\s+se(?=\s|$)|(?:^|\s)from\s+(?:tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)/u.test(c)) return 'unread';
  }
  if (DATE_UNREAD.test(c) || /(?:^|\s)\d{1,2}\s*(?:se|to|-)\s*\d{1,2}(?=\s|$)/u.test(c)) return 'unread';
  // two weekdays: "Monday se Friday tak" is a range; any other pair we can't read safely
  const days = DOW.map(([alts, dow]) => { const m = c.match(wb(alts)); return m ? { dow, at: m.index } : null; }).filter(Boolean).sort((a, b) => a.at - b.at);
  if (days.length > 1) {
    if (days.length === 2 && ((/(?:^|\s)(se|from)(?=\s)/u.test(c) && /(?:^|\s)(tak|to)(?=\s|$)/u.test(c)) || /^\s+(?:ko\s+)?(?:to|till|se|-)\s*$/u.test(c.slice(days[0].at + c.slice(days[0].at).match(/^\s*\S+/u)[0].length, days[1].at)))) {
      const start = nextWeekday(today, days[0].dow); let end = nextWeekday(today, days[1].dow); if (end < start) end = addDays(end, 7);
      return { start, end };
    }
    return 'unread';
  }
  if (DOW.some(([alts]) => wb(alts).test(c)) && /(?:^|\s)(?:tak|till|until)(?=\s|$)/u.test(c)) return 'unread';   // "kal se monday tak": a range we don't build → ask
  const iso = c.match(/\d{4}-\d{2}-\d{2}/);
  let start = null;
  if (iso && isDate(iso[0])) start = iso[0];
  else if (wb('parson|parso|parsoon|परसों|परसो').test(cNoReturn) || /day after( tomorrow)?/.test(c)) start = addDays(today, 2);
  else if (wb('kal|kl|tomorrow|tmrw|कल').test(cNoReturn)) start = addDays(today, 1);
  else if (wb('aaj|aj|today|tonight|आज').test(cNoReturn)) start = today;
  else for (const [alts, dow] of DOW) if (wb(alts).test(c)) { if (dow === todayDow || /(?:^|\s)(?:tak|till|until)(?=\s|$)/u.test(c)) return 'unread'; start = nextWeekday(today, dow); break; }
  // "2 din ke liye band", "ek hafte" with no start day: from when? → ask (never shrink it to one day)
  if (!start && (new RegExp(`${NUM_RE}\\s*(din|dino|days?|दिन)(?=\\s|$)`, 'u').test(c) || /(hafte|hafta|week|हफ्ते|हफ़्ते)/u.test(c))) return 'unread';
  if (!start) return null;
  // durations: "teen din", "3 days", "ek hafte", "one week"
  const dur = c.match(new RegExp(`${NUM_RE}\\s*(din|dino|days?|दिन)(?=\\s|$)`, 'u'));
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
  take(/(?:^|\s)tnote_([a-jx]+|none)_(tak|baad|pehle|at)_(jaldi|late|no)(?=\s|$)/gu, (m) => {
    const hour = m[1] === 'none' ? '' : m[1].replace(/[a-j]/g, c => 'abcdefghij'.indexOf(c)).replace('x', ':');
    return [m[3] !== 'no' ? m[3] : '', hour ? `${hour} baje${m[2] === 'at' ? '' : ` ${m[2] === 'tak' ? 'tak' : m[2] === 'baad' ? 'ke baad' : 'se pehle'}`}` : ''].filter(Boolean).join(' · ');
  });
  const putVerb = /^\s*(dena|de|do|dijiye|dalna|daalna|dal|daal)\b/u;   // "roti extra daal dena": daal = put, not lentils
  // "do roti extra daal dena": daal = put (only when roti were just mentioned); "extra dal dena" = give extra dal
  const extraItem = (m) => (/^(daal|dal)$/u.test(m[1]) && /(?:daal|dal)\s*$/u.test(m[0]) && putVerb.test(m.at(-1).slice(m.at(-2) + m[0].length)) && new RegExp(`(?:roti|rotiyan|chapati|phulka|रोटी|${ITEM_ALT})\\s+(?:extra|zyada)\\s*$`, 'u').test(m.at(-1).slice(0, m.at(-2) + m[0].length).replace(/(?:daal|dal)\s*$/u, '').trim() + ' ') ? null : `extra ${ITEM_NAME(m[1])}`);
  take(new RegExp(`(?:^|\\s)(?:${NEG})\\s+(${ITEM_ALT})(?=\\s|$)`, 'gu'), m => `${ITEM_NAME(m[1])} nahi`);
  // one or more items then the negation: "chawal mat bhejna", "pyaaz lahsun nahi", "dal aur chawal nahi"
  take(new RegExp(`(?:^|\\s)((?:${ITEM_ALT})(?:\\s+(?:aur|,|and)?\\s*(?:${ITEM_ALT}))*)\\s+(?:(?:ko|ka|ki|bhi|wala|wali|bilkul|ekdum|toh|to|bhi|mein|me|ke|saath|बिल्कुल|तो)\\s+)*(?:${NEG})(?:\\s+(?:dena|daalna|dalna|bhejna|bhejo|chahiye|karna|rakhna))?(?=\\s|$)`, 'gu'),
    m => m[1].split(/\s+/).filter(w => new RegExp(`^(?:${ITEM_ALT})$`, 'u').test(w)).map(w => `${ITEM_NAME(w)} nahi`).join(' · '));
  take(new RegExp(`(?:^|\\s)(?:extra|zyada|jyada|double|एक्स्ट्रा|ज्यादा)\\s+(${ITEM_ALT})(?=\\s|$)`, 'gu'), extraItem);
  take(new RegExp(`(?:^|\\s)(${ITEM_ALT})\\s+(?:extra|zyada|jyada|double|एक्स्ट्रा|ज्यादा)(?=\\s|$)`, 'gu'), extraItem);
  take(new RegExp(`(?:^|\\s)(${ITEM_ALT})\\s+(?:kam|thoda kam)(?=\\s|$)`, 'gu'), m => `kam ${ITEM_NAME(m[1])}`);
  take(/(?:^|\s)(?:kam|less|कम)\s+(tel|oil|namak|salt|cheeni|sugar|ghee|masala|तेल|नमक|चीनी|घी)(?=\s|$)/gu, (m) => `kam ${({ oil: 'tel', salt: 'namak', sugar: 'cheeni', 'तेल': 'tel', 'नमक': 'namak', 'चीनी': 'cheeni', 'घी': 'ghee' })[m[1]] ?? m[1]}`);
  take(/(?:^|\s)(?:kam|less|halka|halki|कम|हल्का)\s+(?:teekha|tikha|teekhi|spicy|mirchi|masala|तीखा|मिर्च)(?=\s|$)/gu, () => 'kam teekha');
  take(/(?:^|\s)(?:teekha|tikha|teekhi|spicy|mirchi|masala|तीखा|मिर्च)\s+(?:kam|less|halka|mat|nahi|कम)(?=\s|$)/gu, () => 'kam teekha');
  take(/(?:^|\s)jain\s+(?:khana|khaana|food|wala|wali|style)(?=\s|$)/gu, () => 'Jain');   // bare "Jain" is a surname
  // an item we don't list ("lunch mein bhindi mat bhejna", "karela nahi dalna"): still a note, never a cancel
  take(/(?:^|\s)(?:lunch|dinner|khane|khana|sabzi)\s+(?:mein|me|main)\s+(\p{L}{3,})\s+(?:mat|na|nahi|nahin)\s+(?:bhejna|bhejo|bhejiye|dalna|daalna|dena|dijiye|chahiye)(?=\s|$)/gu,
    m => (/^(roti|rotiyan|dabba|dabbe|tiffin|khana|kuch|bhi|kal|aaj|parson|lunch|dinner|koi|ek|do)$/u.test(m[1]) ? null : `${m[1]} nahi`));
  return { notes: [...new Set(notes)], rest };
}

const CLEAR_NOTE = /(?:^|\s)(?:note|notes|नोट)\s+(?:hata|hatao|hata do|clear|remove|mita|mitao|hatana|हटा|हटाओ)(?=\s|$)/u;

function findOps(c) {
  if (CLEAR_NOTE.test(c)) return { note: { op: 'clear' } };
  // "dal zyada chawal kam", "chawal kam dal extra": an amount word between two items could belong to either → ask
  // "dal chawal extra daal dena": an amount after two items — both, or only the last? → ask
  if (new RegExp(`(?:^|\\s)(?:${ITEM_ALT})\\s+(?:(?:aur|and|,|और)\\s+)?(?:${ITEM_ALT})\\s+(?:(?:thoda|thodi)\\s+)?(?:zyada|jyada|extra|kam|less|more|double|एक्स्ट्रा|ज्यादा|कम)(?=\\s|$)`, 'u').test(c)) return 'unclear_item';
  if (new RegExp(`(?:^|\\s)(?:${ITEM_ALT})\\s+(?:(?:thoda|thodi)\\s+)?(?:zyada|jyada|extra|kam|less|more|double|एक्स्ट्रा|ज्यादा|कम)\\s+(?:(?:aur|and|,|और)\\s+)?(?:${ITEM_ALT})(?!\\s+(?:dena|de|do|dijiye|dalna|daalna|देना|दो))(?=\\s|$)`, 'u').test(c)) return 'unclear_item';
  const { notes, rest } = findNotes(c);
  const ops = findCountOps(rest);
  // "chawal ... nahi" phrased in a way we didn't catch: an item word next to a cancel is never a whole-dabba cancel
  if (ops && ops !== 'vague' && ops !== 'conflict' && ops.dabbas?.value === 0 && new RegExp(`(?:^|\\s)(?:${ITEM_ALT}|roti|rotis|rotiyan|chapati|phulka|रोटी)(?=\\s|$)`, 'u').test(rest)) return 'unclear_item';
  if (new RegExp(`(?:^|\\s)(?:roti|rotis|rotiyan|chapati|phulka|रोटी)\\s+(?:zyada|jyada|extra|kam|less|more|कम|एक्स्ट्रा)(?=\\s|$)|(?:^|\\s)(?:zyada|jyada|extra|kam|कम|एक्स्ट्रा)\\s+(?:roti|rotis|रोटी)(?=\\s|$)`, 'u').test(rest) && !(ops && ops !== 'vague' && ops.extra)) return 'vague';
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
  else if ((m = c.match(new RegExp(`(total|kul|sirf|only|bas|कुल|सिर्फ)\\s*${NUM_RE}\\s*${roti}(?!\\s*(?:extra|zyada|jyada|more|एक्स्ट्रा))`, 'u'))))
    ops.extra = { op: 'total', value: num(m[2]) };
  else if ((m = c.match(new RegExp(`${roti}\\s*${NUM_RE}\\s*(kam|less|minus|कम)`, 'u')))) ops.extra = { op: 'add', value: -num(m[2]) };
  else if ((m = c.match(new RegExp(`${roti}\\s*${NUM_RE}\\s*(extra|zyada|jyada|more|एक्स्ट्रा|ज्यादा)`, 'u')))) ops.extra = { op: 'add', value: num(m[2]) };
  else if ((m = c.match(new RegExp(`${NUM_RE}\\s*${roti}\\s*(kam|less|minus|कम)`, 'u'))) || (m = c.match(new RegExp(`${NUM_RE}\\s*(less|fewer)\\s*${roti}`, 'u'))))
    ops.extra = { op: 'add', value: -num(m[1]) };
  else if ((m = c.match(new RegExp(`${NUM_RE}\\s*(extra|zyada|aur|more|एक्स्ट्रा|ज्यादा)\\s*${roti}`, 'u'))) || (m = c.match(new RegExp(`${NUM_RE}\\s*${roti}\\s*(extra|zyada|more|एक्स्ट्रा|ज्यादा)`, 'u'))) || (m = c.match(new RegExp(`(extra|एक्स्ट्रा)\\s*${NUM_RE}\\s*${roti}`, 'u'))))
    ops.extra = { op: 'add', value: num(m[1].match(/^(extra|एक्स्ट्रा)$/) ? m[2] : m[1]) };

  const dabba = '(dabba|dabbe|dabbas|dabbon|tiffin|tiffins|box|boxes|meal|meals|plate|plates|डब्बा|डब्बे|टिफिन)';
  // "ek aur dabba" / "1 extra dabba" (one more than usual) and "cancel … double" in one clause: we don't guess → ask
  // "ek extra dabba", "1 dabba extra", "ek aur dabba", "एक एक्स्ट्रा डब्बा": one MORE than usual (add); without a number → ask
  {
    const addM = c.match(new RegExp(`(?:^|\\s)${NUM_RE}\\s+(?:extra|aur|more|zyada|jyada|एक्स्ट्रा|और|ज़्यादा)\\s+${dabba}(?=\\s|$)|(?:^|\\s)${NUM_RE}\\s*${dabba}\\s+(?:extra|zyada|jyada|aur|more|एक्स्ट्रा|ज़्यादा|और)(?=\\s|$)`, 'u'));
    if (addM) {
      const n = num(addM[1] ?? addM[3]);
      // a cancel, or both meals named in one breath ("lunch ek dabba extra dinner ki chhutti"), or zero → ask
      if (CANCEL.test(c) || !(n >= 1) || (LUNCH.test(c) && DINNER.test(c) && !/both_meals/.test(c))) return 'conflict';
      ops.dabbas = { op: 'add', value: n };
    }
    // "ek dabba kam", "1 tiffin less": one fewer than usual — not something we change by count → ask
    else if (new RegExp(`(?:^|\\s)${NUM_RE}\\s*${dabba}\\s+(?:kam|less|कम)(?=\\s|$)|(?:^|\\s)${NUM_RE}\\s+(?:kam|less|कम)\\s+${dabba}(?=\\s|$)`, 'u').test(c)) return 'vague';
    else if (new RegExp(`(extra|aur|zyada|more|एक्स्ट्रा)\\s*${dabba}|${dabba}\\s*(extra|zyada)`, 'u').test(c)) return 'conflict';
  }
  if (/(?:^|\s)double(?=\s|$)/u.test(c) && (CANCEL.test(c.replace(/(?:^|\s)double(?=\s|$)/gu, ' ')))) return 'conflict';
  if (ops.dabbas) { /* an add, above */ }
  else if (/(?:^|\s)double(?=\s|$)/u.test(c)) ops.dabbas = { op: 'set', value: 2 };
  // "cancel kar do lunch": "do" here is the verb, not 2
  else if ((m = c.match(new RegExp(`(?<!(?:kar|kr|de|bhej|rakh|kardo)\\s)${NUM_RE}\\s*${dabba}`, 'u')))) {
    if (CANCEL.test(c)) return 'conflict';
    ops.dabbas = { op: 'set', value: num(m[1]) };
  }
  else if ((m = c.match(new RegExp(`(?<!(?:kar|kr|de|bhej|rakh|kardo)\\s)${NUM_RE}\\s*(lunches|dinners|lunch|dinner)(?=\\s|$)`, 'u'))) && num(m[1]) >= 2 && num(m[1]) <= 10 && !CANCEL.test(c)) ops.dabbas = { op: 'set', value: num(m[1]) };
  else if (RESUME.test(c) && !CANCEL.test(c.replace(/phir se/g, ''))) ops.dabbas = { op: 'default' };
  // bare "na" is filler ("dena na"); only "na bhejna / na dena" cancels
  else if ((CANCEL.test(c) || /(?:^|\s)na\s+(?:bhej|bhejna|bhejo|dena|chahiye|aaye|aayega|आए|भेजना)/u.test(c)) && !ops.extra) {
    // "main ghar pe nahi hoon" (a reason) vs "lunch nahi chahiye": a plain "nahi/not" with no food or send words is chit-chat
    const strong = /(?:^|\s)(cancel\w*|band|bandh|skip\w*|mat|matt|rehne|rahne|don'?t|dont|won'?t|wont|मत|बंद|रहने|कैंसल|bhej\w*|chahiye|chaiye|bhejiye)(?=\s|$)/u.test(c);
    const food = /(?:^|\s)(both_meals|lunch|launch|dinner|khana|khaana|tiffin|dabba|dabbe|meal|food|subah|dopahar|raat|shaam|sham|लंच|डिनर|खाना|टिफिन)(?=\s|$)/u.test(c);
    if (!strong && !food) return null;
    // a positive "bhej dena / chahiye" next to a cancel word ("kal lunch bhej dena main ghar pe nahi hoon") → ask
    if (/(?<!(?:mat|na|nahi|nahin|मत)\s)(?:^|\s)(bhej dena|bhej do|bhejna hai|bhej dijiye|zaroor bhejna|bhejte rehna|chahiye hai)(?=\s|$)/u.test(c) && !/(?:^|\s)(mat|na|nahi|nahin|मत)\s+(bhej|chahiye)/u.test(c)) return 'conflict';
    ops.dabbas = { op: 'set', value: 0 };
  }

  if (!ops.dabbas && !ops.extra) {
    if (VAGUE.test(c) && /(kam|less|zyada|more|कम|ज्यादा)/u.test(c)) return 'vague';
    return null;
  }
  return ops;
}

// a new customer's name said in Hindi script, written in Latin like the rest of the list ("अमित" → "Amit"); the card shows it to check
export function latinName(name) {
  return name.split(/\s+/).map(w => /[\u0900-\u097f]/u.test(w)
    ? (devLatin(w) ?? w).replace(/A$/, '').replace(/A/g, 'a').replace(/ii/g, 'i').replace(/uu/g, 'u').replace(/aa/g, 'a').replace(/^\w/, ch => ch.toUpperCase())
    : w).join(' ');
}

function parseNewCustomer(t) {
  const m = t.match(/(?:customer|कस्टमर|ग्राहक)\s*(?:add karo|add kar do|jodo)?[\s,:-]*(?:hai|naam|name|is)?[\s,:-]*([\p{L}\p{M}]+(?:\s[\p{L}\p{M}]+)?)/u);
  let name = m ? m[1] : null;
  if (name) name = name.split(/\s(lunch|dinner|aur|and|dono|ek|do|teen)\b/)[0].trim();
  if (name) name = latinName(name).replace(/\b\w/g, ch => ch.toUpperCase());
  const meals = findMeals(t) ?? ['lunch', 'dinner'];
  const roti = t.match(new RegExp(`${NUM_RE}\\s*(?:extra\\s+|एक्स्ट्रा\\s+)?(roti|rotis|रोटी)`, 'u'));   // "1 roti extra" and "1 extra roti"
  const price = t.match(new RegExp(`${NUM_RE}(?:\\s*${NUM_RE})?\\s*(rupaye|rupay|rupees|rs|रुपये|रुपए)`, 'u'));
  let priceValue = null;
  if (price) priceValue = price[2] ? num(price[1]) * (num(price[2]) === 100 ? 100 : 1) + (num(price[2]) === 100 ? 0 : num(price[2])) : num(price[1]);
  // "naya customer Ravi lunch aur dinner 100": a plain figure (20–2000, not a roti/dabba count) is the price; the card shows it to check
  if (priceValue === null) {
    const bare = [...t.matchAll(/(?:^|\s)(\d{2,4})(?!\s*(?:roti|rotis|रोटी|dabba|dabbe|tiffin|baje|tareekh|tarikh))(?=\s|$)/gu)].map(x => Number(x[1])).filter(n => n >= 20 && n <= 2000);
    if (bare.length === 1) priceValue = bare[0];
  }
  return {
    intent: 'add_customer',
    new_customer: { name, lunch: meals.includes('lunch') ? 1 : 0, dinner: meals.includes('dinner') ? 1 : 0, extra: roti ? num(roti[1]) : 0, price: priceValue },
  };
}
