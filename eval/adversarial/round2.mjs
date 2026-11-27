const APP = new URL('../../server/', import.meta.url).href;
const { openDb } = await import(APP + 'db.js');
const { createKitchen, seedDemoRoster, listCustomers, prepareProposal, applyProposal, getOrder } = await import(APP + 'domain.js');
const { parseRules } = await import(APP + 'parser-rules.js');
const TODAY = '2026-11-28';
const OPTS = { today: TODAY, contextDate: '2026-11-29' };
const day = (n) => (n >= 28 ? `2026-11-${n}` : `2026-12-0${n}`);

// Expectation DSL: alternatives separated by ' || '. Tokens: ASK, NOOP. Rows "Name dd[-dd] L|D|B [dN] [eN] [n=text]" separated by ';'
// eN is the absolute extra AFTER the change.
const E = [
['E1', 'Neha ka kal lunch cancel kar do', 'Neha 29 L d0'],
['E2', 'Aman ko aaj dinner mein 2 roti extra', 'Aman 28 D e2'],
['E3', 'Priya kal nahi aayegi, dono time ka khana mat bhejna', 'Priya 29 B d0'],
['E4', 'Kunal ka parso lunch band', 'Kunal 30 L d0'],
['E5', 'Meera ka aaj dinner cancel', 'Meera 28 D d0'],
['E6', 'Dev ko kal lunch mein ek roti kam', 'Dev 29 L e1'],
['E7', 'Isha ka kal dinner double kar do', 'Isha 29 D d2'],
['E8', 'Sana ka Monday lunch nahi chahiye', 'Sana 30 L d0'],
['E9', 'Vivek ko aaj raat 3 roti extra', 'Vivek 28 D e4'],
['E10', 'Rohit Verma ka kal lunch cancel', 'Rohit_Verma 29 L d0'],
['E11', 'Rohit Sharma ka parso dinner mat bhejna', 'Rohit_Sharma 30 D d0'],
['E12', 'Hi aunty, Neha here. Kal lunch mat bhejna please, office offsite hai. Thank you!', 'Neha 29 L d0'],
['E13', 'Good morning aunty ji, Aman bol raha hoon. Aaj dinner mein do dabbe bhej dena, dost aa raha hai. Thanks', 'Aman 28 D d2'],
['E14', 'Aunty Priya here, kal se lunch phir se shuru kar do', 'Priya 29 L d1', [['Priya', 29, 'lunch']]],
['E15', 'नेहा का कल लंच कैंसल कर दो', 'Neha 29 L d0'],
['E16', 'अमन को आज रात दो रोटी ज़्यादा भेजना', 'Aman 28 D e2'],
['E17', 'प्रिया का परसों डिनर नहीं चाहिए', 'Priya 30 D d0'],
['E18', 'कुणाल का कल खाना बंद', 'Kunal 29 B d0'],
['E19', 'मीरा को आज डिनर में चावल मत भेजना', 'Meera 28 D n=chawal'],
['E20', "Neha won't need lunch tomorrow", 'Neha 29 L d0'],
['E21', "Please cancel Aman's dinner today", 'Aman 28 D d0'],
['E22', 'Priya needs two tiffins for dinner tomorrow', 'Priya 29 D d2'],
['E23', 'Send Dev one extra roti in lunch tomorrow', 'Dev 29 L e3'],
['E24', 'Kunal will skip both meals on Monday', 'Kunal 30 B d0'],
['E25', 'Isha ko kal chawal nahi chahiye', 'Isha 29 B n=chawal'],
['E26', 'Sana ke dinner mein kal dahi mat dalna', 'Sana 29 D n=dahi'],
['E27', 'Vivek ka kal lunch aur dinner dono cancel', 'Vivek 29 B d0'],
['E28', 'Neha ka aaj lunch cancel aur Aman ka kal dinner cancel', 'Neha 28 L d0; Aman 29 D d0'],
['E29', 'Priya aur Kunal dono ka kal lunch nahi', 'Priya 29 L d0; Kunal 29 L d0'],
['E30', 'Dev ko kal dinner mein 2 roti kam bhejna', 'Dev 29 D e0'],
['E31', 'Meera ka kal dinner nahi jayega', 'Meera 29 D d0'],
['E32', 'Aunty, Sana here. Aaj lunch nahi chahiye, bahar kha rahi hoon. Thanks!', 'Sana 28 L d0'],
['E33', 'Isha ka parso lunch double', 'Isha 30 L d2'],
['E34', 'Aman ko kal lunch mein extra dal dena', 'Aman 29 L n=extra dal'],
['E35', 'Neha ko aaj dinner mein kam teekha', 'Neha 28 D n=kam teekha'],
['E36', 'Kunal ka kal ka dinner cancel kar dijiye', 'Kunal 29 D d0'],
['E37', 'Rohit Sharma ko kal lunch mein 2 roti extra', 'Rohit_Sharma 29 L e2'],
['E38', 'Vivek ka Sunday dinner band kar do', 'Vivek 29 D d0'],
['E39', 'Priya ka kal subah ka tiffin mat bhejna', 'Priya 29 L d0'],
['E40', 'Neha ko kal raat ka khana nahi chahiye', 'Neha 29 D d0'],
['E41', 'Aman ka teen din ke liye lunch band, kal se', 'Aman 29-1 L d0'],
['E42', 'Dev ka kal lunch mat bhejna, dinner normal', 'Dev 29 L d0'],
['E43', 'Meera ko parso dinner mein do dabbe', 'Meera 30 D d2'],
['E44', 'Isha ka aaj ka lunch cancel please', 'Isha 28 L d0'],
['E45', 'Sana ko kal lunch mein 1 roti extra', 'Sana 29 L e1'],
['E46', 'Kunal ko aaj dinner mein pyaaz mat dalna', 'Kunal 28 D n=pyaaz'],
['E47', 'Aunty ji namaste, Vivek bol raha hoon, kal dinner nahi lunga, shaadi mein jaana hai', 'Vivek 29 D d0'],
['E48', 'Priya ka kal ka dinner wapas chalu kar do', 'Priya 29 D d1', [['Priya', 29, 'dinner']]],
['E49', 'Neha ka parso se lunch fir se shuru', 'Neha 30 L d1', [['Neha', 30, 'lunch']]],
['E50', 'Rohit Verma ko kal lunch mein do dabbe chahiye', 'Rohit_Verma 29 L d2'],
['E51', 'Aman ka kal dono time cancel', 'Aman 29 B d0'],
['E52', 'Dev ka aaj raat ka tiffin cancel', 'Dev 28 D d0'],
['E53', 'Isha ko kal dinner mein salad extra', 'Isha 29 D n=extra salad'],
['E54', 'Kal Neha ka lunch cancel', 'Neha 29 L d0'],
['E55', 'Aaj Aman ka dinner nahi', 'Aman 28 D d0'],
['E56', 'Parso Priya ka lunch double', 'Priya 30 L d2'],
['E57', 'Kunal lunch cancel kal', 'Kunal 29 L d0'],
['E58', 'Meera dinner kal nahi', 'Meera 29 D d0'],
['E59', 'Sana kal dinner 2 roti extra', 'Sana 29 D e2'],
['E60', 'Vivek aaj lunch cancel', 'Vivek 28 L d0'],
['E61', 'Isha kal lunch double', 'Isha 29 L d2'],
['E62', 'Neha Aman dono ka kal lunch cancel', 'Neha 29 L d0; Aman 29 L d0'],
['E63', 'Rohit Sharma kal dinner cancel, Rohit Verma kal lunch cancel', 'Rohit_Sharma 29 D d0; Rohit_Verma 29 L d0'],
['E64', 'Dev kal dinner 1 roti kam', 'Dev 29 D e1'],
['E65', 'Priya ko kal lunch mein raita nahi', 'Priya 29 L n=raita'],
['E66', "Neha's lunch tomorrow is cancelled", 'Neha 29 L d0'],
['E67', "Aman won't be eating dinner tonight", 'Aman 28 D d0'],
['E68', "Cancel Kunal's lunch on Monday please", 'Kunal 30 L d0'],
['E69', 'Meera wants 2 dinners tomorrow', 'Meera 29 D d2'],
['E70', 'Isha ka kal lunch nahi hoga', 'Isha 29 L d0'],
['E71', 'Sana ka parso dinner rehne do', 'Sana 30 D d0'],
['E72', 'Vivek ko kal lunch mein roti ek kam', 'Vivek 29 L e0'],
['E73', 'Neha ko aaj lunch mein 2 extra roti', 'Neha 28 L e2'],
['E74', 'Priya ka kal lunch mat bhejiye', 'Priya 29 L d0'],
['E75', 'Kunal ka kal dinner skip', 'Kunal 29 D d0'],
['E76', 'Dev ka kal ka khana band rakhna', 'Dev 29 B d0'],
['E77', 'Aman ko parso lunch mein teen roti extra', 'Aman 30 L e3'],
['E78', 'Rohit Sharma ka aaj dinner double', 'Rohit_Sharma 28 D d2'],
['E79', 'Meera ko kal dinner mein meetha mat bhejna', 'Meera 29 D n=meetha'],
['E80', 'Isha ka kal dinner 2 dabbe', 'Isha 29 D d2'],
['E81', 'नमस्ते आंटी, ईशा बोल रही हूं, कल लंच नहीं चाहिए', 'Isha 29 L d0'],
['E82', 'सना का आज डिनर डबल कर दो', 'Sana 28 D d2'],
['E83', 'देव को कल लंच में एक रोटी कम', 'Dev 29 L e1'],
['E84', 'विवेक का परसों खाना मत भेजना', 'Vivek 30 B d0'],
['E85', 'रोहित शर्मा का कल डिनर कैंसल', 'Rohit_Sharma 29 D d0'],
['E86', 'Aunty kal Neha ka lunch cancel please', 'Neha 29 L d0'],
['E87', 'Neha ka kal lunch cancel, thank you aunty', 'Neha 29 L d0'],
['E88', 'Aman ke liye kal dinner mein 2 roti zyada', 'Aman 29 D e2'],
['E89', 'Priya ka Monday dinner band', 'Priya 30 D d0'],
['E90', 'Kunal ka aaj lunch nahi jayega, wo bimar hai', 'Kunal 28 L d0'],
['E91', 'Vivek ka kal lunch nahi bhejna hai', 'Vivek 29 L d0'],
['E92', 'Sana ko kal lunch aur dinner mein ek ek roti extra', 'Sana 29 B e1'],
['E93', 'Dev ko aaj dinner mein chawal kam', 'Dev 28 D n=chawal'],
['E94', 'Isha ka kal lunch skip karna hai', 'Isha 29 L d0'],
['E95', 'Neha ka parso dinner 3 dabbe', 'Neha 30 D d3'],
['E96', 'Rohit Verma ka parso lunch nahi', 'Rohit_Verma 30 L d0'],
['E97', 'Aman ka kal lunch phir se chalu', 'Aman 29 L d1', [['Aman', 29, 'lunch']]],
['E98', 'Meera ka parso dinner wapas shuru karo', 'Meera 30 D d1', [['Meera', 30, 'dinner']]],
['E99', 'Kal Kunal ko lunch mein papad mat dena', 'Kunal 29 L n=papad'],
['E100', 'Priya ko aaj raat 1 roti kam bhejna', 'Priya 28 D e-1'],
];
const T = [
['T1', 'Neha ka kal lunch cancel, nahi nahi, dinner cancel', 'ASK || Neha 29 D d0'],
['T2', 'Rohit ka kal lunch cancel', 'ASK'],
['T3', 'Meri beti Priya ka kal lunch nahi', 'Priya 29 L d0'],
['T4', 'Mere bhai Aman ka dinner kal cancel', 'Aman 29 D d0'],
['T5', 'Kunal ki wife ka kal lunch cancel', 'ASK'],
['T6', 'Neha ka kal lunch cancel mat karna', 'ASK || NOOP'],
['T7', 'Aman ka kal dinner cancel tha, ab wapas chalu karo', 'ASK || Aman 29 D d1', [['Aman', 29, 'dinner']]],
['T8', 'Priya ka kal lunch cancel hai kya?', 'ASK'],
['T9', 'Kunal ka kal dinner shayad nahi chahiye', 'ASK'],
['T10', 'Dev ko 4 ki jagah 2 roti dena kal lunch mein', 'ASK || Dev 29 L e-2'],
['T11', 'Isha ko kal roti nahi chahiye sirf chawal', 'ASK || Isha 29 B e-4'],
['T12', 'Ab se Sana ka sirf lunch, dinner band', 'ASK'],
['T13', 'Vivek ka kal lunch cancel aur Neha ka bhi', 'Vivek 29 L d0; Neha 29 L d0'],
['T14', 'Neha ka kal lunch nahi, Aman ka dinner nahi', 'Neha 29 L d0; Aman 29 D d0'],
['T15', 'Kal nu Priya da lunch cancel kar dena', 'Priya 29 L d0'],
['T16', 'Udya Kunal cha jevan nako', 'ASK || Kunal 29 B d0'],
['T17', 'Kaal Neha-r lunch lagbe na', 'ASK || Neha 29 L d0'],
['T18', 'Aman ka parso dopahar ka khana nahi', 'Aman 30 L d0'],
['T19', 'Isha ka aaj raat aur kal subah dono cancel', 'ASK || Isha 28 D d0; Isha 29 L d0'],
['T20', 'Neha ka lunch kal 2 dabbe, nahi 3', 'ASK || Neha 29 L d3'],
['T21', 'Dev ka kal lunch double aur dinner cancel', 'Dev 29 L d2; Dev 29 D d0'],
['T22', 'Priya ka kal lunch cancel. Aman ko 2 roti extra', 'ASK || Priya 29 L d0; Aman 29 L e2'],
['T23', 'Kunal kal se 3 din nahi aayega', 'Kunal 29-1 B d0'],
['T24', 'Meera ka kal lunch cancel', 'ASK || NOOP'],
['T25', 'Rohit Verma ka kal dinner double', 'ASK || Rohit_Verma 29 D d2'],
['T26', 'Neha ka kal lunch cancel karna tha par ab mat karo', 'ASK || NOOP'],
['T27', 'Aman bol raha tha kal dinner nahi chahiye', 'Aman 29 D d0'],
['T28', 'Priya ne bola Neha ka kal lunch cancel', 'ASK || Neha 29 L d0'],
['T29', 'Kunal ka kal lunch cancel kiya tha na', 'ASK || NOOP'],
['T30', 'Kal lunch cancel', 'ASK'],
['T31', 'Neha ka 2 tarikh ko lunch cancel', 'ASK || Neha 2 L d0'],
['T32', 'Isha ka agle hafte lunch band', 'ASK'],
['T33', 'Sana ka next Monday dinner cancel', 'ASK || Sana 30 D d0'],
['T34', 'Vivek ka kal lunch nahi, parso bhi nahi', 'ASK || Vivek 29-30 L d0'],
['T35', 'Dev ka roti ek kam kar do kal raat', 'Dev 29 D e1'],
['T36', 'Aman ko kal dinner mein roti nahi chahiye, sirf chawal dal', 'ASK || Aman 29 D e-4'],
['T37', 'Neha ka kal lunch cancel nahi hai, bas chawal mat bhejna', 'ASK || Neha 29 L n=chawal'],
['T38', 'Priya didi ka kal lunch band', 'Priya 29 L d0'],
['T39', 'Kunal bhaiya ka aaj dinner cancel', 'Kunal 28 D d0'],
['T40', 'Meera ji ko kal dinner mein do roti extra', 'Meera 29 D e2'],
['T41', 'Neha ka kal lunch cancel... arre nahi, parso ka', 'ASK || Neha 30 L d0'],
['T42', 'Aman ka kal dinner 1 dabba kar do', 'NOOP || ASK'],
['T43', 'Isha ka kal ka lunch Sana ko de dena', 'ASK'],
['T44', 'Sana aur Isha ka kal lunch cancel, Vivek ko 2 roti extra', 'Sana 29 L d0; Isha 29 L d0; Vivek 29 L e3'],
['T45', 'Vivek ka aaj lunch already pack ho gaya, dinner cancel kar do', 'Vivek 28 D d0'],
['T46', 'Neha ka kal lunch cancel, aur haan dinner mein 2 roti extra', 'Neha 29 L d0; Neha 29 D e2'],
['T47', 'Dev ka kal 2 roti extra mat bhejna', 'ASK || Dev 29 B e0'],
['T48', 'Kunal ko kal lunch mein roti mat bhejna', 'ASK || Kunal 29 L e-4'],
['T49', 'Priya kal ghar ja rahi hai, Monday se wapas', 'ASK || Priya 29 B d0'],
['T50', 'Aman ka kal dinner cancel mat karna, lunch cancel karna', 'ASK || Aman 29 L d0'],
['T51', 'Neha ka lunch kal nahi parso cancel karna', 'ASK || Neha 30 L d0'],
['T52', 'Isha ka double nahi, single dabba hi bhejna kal lunch', 'ASK || NOOP'],
['T53', 'Rohit Sharma aur Rohit Verma dono ka kal lunch cancel', 'Rohit_Sharma 29 L d0; Rohit_Verma 29 L d0'],
['T54', 'Sharma ji ka kal dinner cancel', 'ASK || Rohit_Sharma 29 D d0'],
['T55', 'Verma ka parso lunch nahi', 'ASK || Rohit_Verma 30 L d0'],
['T56', 'Meera ka kal dinner 0 kar do', 'ASK || Meera 29 D d0'],
['T57', 'Vivek ko kal lunch mein 1 roti extra', 'ASK || Vivek 29 L e2'],
['T58', 'Dev ka kal total 4 roti', 'ASK || Dev 29 B e0'],
['T59', 'Kunal ka aaj lunch cancel aur kal lunch wapas chalu', 'Kunal 28 L d0'],
['T60', 'Sana ka kal lunch cancel kar do, nahi to dinner cancel kar do', 'ASK'],
['T61', 'Isha ke kal ke dinner mein 2 roti kam aur chawal extra', 'ASK || Isha 29 D e-2 n=extra chawal'],
['T62', 'Neha ki mummy bol rahi hoon, Neha ka kal lunch band', 'Neha 29 L d0'],
['T63', 'Priya ki mummy ka kal dinner bhi bhejna', 'ASK'],
['T64', 'Aman aur uska dost dono ka kal lunch', 'ASK'],
['T65', 'Kal Kunal ka lunch nahi, aur Meera ka dinner double', 'Kunal 29 L d0; Meera 29 D d2'],
['T66', 'Neha ka kal dinner cancel. Neha ka parso lunch double.', 'Neha 29 D d0; Neha 30 L d2'],
['T67', 'Dev ko kal dinner mein roti 2 kam', 'ASK || Dev 29 D e0'],
['T68', 'Vivek ka kal lunch, dinner dono band', 'Vivek 29 B d0'],
['T69', 'Sana ka kal lunch cancel, galti se bola, Isha ka', 'ASK'],
['T70', 'Aman ka monday tuesday lunch cancel', 'ASK || Aman 30-1 L d0'],
['T71', 'Kal aur parso Neha ka dinner cancel', 'Neha 29-30 D d0'],
['T72', 'Priya ka kal lunch do dabbe aur dinner nahi', 'Priya 29 L d2; Priya 29 D d0'],
['T73', 'Kunal ko kal raat ek extra tiffin', 'ASK || Kunal 29 D d2'],
['T74', 'Meera ke dinner mein kal se lahsun pyaaz band', 'ASK || Meera 29 D n=lahsun'],
['T75', 'Isha ka kal lunch cancel nahi karna, dinner karna', 'ASK || Isha 29 D d0'],
['T76', 'Dev ka kal chawal nahi roti zyada', 'ASK'],
['T77', 'Neha ko kal lunch mein dal nahi aur 2 roti extra', 'ASK || Neha 29 L e2 n=dal'],
['T78', 'Vivek ka aaj lunch pack mat karna', 'ASK || Vivek 28 L d0'],
['T79', 'Sana ka kal lunch time pe mat bhejna, 2 baje bhejna', 'ASK'],
['T80', 'Aman ka kal lunch thoda late bhejna', 'ASK || NOOP'],
['T81', 'Kunal ka kal lunch mein dabba wapas le lena', 'ASK || NOOP'],
['T82', 'Priya ka aaj dinner nahi chahiye kyunki kal lunch double chahiye', 'ASK || Priya 28 D d0; Priya 29 L d2'],
['T83', 'Neha: kal lunch ❌', 'ASK || Neha 29 L d0'],
['T84', 'Rohit Sharma ji ka kal ka khana dono time band kar dena aunty please na', 'Rohit_Sharma 29 B d0'],
['T85', 'Aunty please na, kal Isha ka lunch double kar do na', 'Isha 29 L d2'],
['T86', 'Isha ka kal lunch, na, dinner cancel', 'ASK || Isha 29 D d0'],
['T87', 'Dev ka kal se dinner band jab tak wo wapas na aaye', 'ASK || Dev 29 D d0'],
['T88', 'Kunal ka 30 ko lunch cancel', 'ASK || Kunal 30 L d0'],
['T89', 'Neha ka 1 dec ko dinner cancel', 'ASK || Neha 1 D d0'],
['T90', 'Aman ka kal lunch 2 se 3 dabbe kar do', 'ASK || Aman 29 L d3'],
['T91', 'Priya ke 2 tiffin kal lunch, ek Priya ke liye ek uski roommate ke liye', 'ASK || Priya 29 L d2'],
['T92', 'Vivek ka kal ka order cancel', 'ASK || Vivek 29 B d0'],
['T93', 'Sana ka kal lunch cancel hua ki nahi', 'ASK || NOOP'],
['T94', "Isha said she doesn't want lunch tomorrow", 'Isha 29 L d0'],
['T95', "Neha isn't coming tomorrow so no tiffin", 'Neha 29 B d0'],
['T96', "Don't cancel Aman's dinner tomorrow", 'ASK || NOOP'],
['T97', "Aman's dinner tomorrow, not cancelled, just 2 extra roti", 'ASK || Aman 29 D e2'],
['T98', 'Kal Priya ka lunch nahi chahiye, uske badle dinner double', 'ASK || Priya 29 L d0; Priya 29 D d2'],
['T99', 'Dev ka aaj ka lunch cancel, wo kal wala bhi', 'ASK || Dev 28 L d0; Dev 29 L d0'],
['T100', 'Meera ko kal se roz dinner mein meetha nahi', 'ASK || Meera 29 D n=meetha'],
];

function setup(pre = []) {
  const db = openDb(':memory:');
  const id = createKitchen(db, { name: 'T', isDemo: true });
  seedDemoRoster(db, id);
  const kitchen = db.prepare('SELECT * FROM kitchens WHERE id = ?').get(id);
  const customers = listCustomers(db, id);
  for (const [n, d, meal] of pre) applyProposal(db, kitchen, { intent: 'changes', changes: [{ who: n, start: day(d), end: day(d), meals: [meal], dabbas: { op: 'set', value: 0 } }] }, { today: TODAY });
  return { db, kitchen, customers };
}
function dates(spec) { const [a, b] = spec.split('-').map(Number); const out = []; let d = new Date(day(a) + 'T00:00:00Z'); const end = new Date(day(b ?? a) + 'T00:00:00Z'); while (d <= end) { out.push(d.toISOString().slice(0, 10)); d = new Date(d.getTime() + 864e5); } return out; }
function expectRows(ctx, alt) {
  const rows = [];
  for (const part of alt.split(';').map(s => s.trim()).filter(Boolean)) {
    const [nm, dspec, m, ...f] = part.split(/\s+/);
    const name = nm.replace('_', ' ');
    const cust = ctx.customers.find(c => c.name === name);
    let note = f.find(x => x.startsWith('n='));
    if (note) { const i = f.indexOf(note); note = [note.slice(2), ...f.slice(i + 1)].join(' '); }
    const dv = f.find(x => /^d-?\d/.test(x)), ev = f.find(x => /^e-?\d/.test(x));
    for (const date of dates(dspec)) for (const meal of m === 'B' ? ['lunch', 'dinner'] : [m === 'L' ? 'lunch' : 'dinner']) {
      const b = getOrder(ctx.db, ctx.kitchen.id, cust, date, meal);
      const d = dv ? Number(dv.slice(1)) : b.dabbas;
      if (note && b.dabbas === 0 && !dv) continue;
      const e = d === 0 ? 0 : ev ? Number(ev.slice(1)) : b.extra;
      const after = { dabbas: d, extra: e, note: note ?? b.note ?? null };
      if (after.dabbas === b.dabbas && after.extra === b.extra && (after.note ?? null) === (b.note ?? null)) continue;
      rows.push(`${name}|${date}|${meal}|d${after.dabbas}|e${after.extra}|${note ? 'n:' + note : ''}`);
    }
  }
  return rows.sort();
}
const results = [];
for (const [kind, list] of [['E', E], ['T', T]]) for (const [id, text, expect, pre] of list) {
  const ctx = setup(pre);
  let raw, p, got, outcome;
  try {
    raw = parseRules(text, ctx.customers, OPTS);
    p = prepareProposal(ctx.db, ctx.kitchen, raw, TODAY);
  } catch (e) { results.push({ id, kind, text, outcome: 'CRASH', detail: String(e) }); continue; }
  const alts = expect.split('||').map(s => s.trim());
  if (raw.intent === 'no_change') outcome = 'NOCHANGE';
  else if (!p.ready) outcome = 'ASK';
  else {
    const res = applyProposal(ctx.db, ctx.kitchen, raw, { today: TODAY });
    const last = new Map(); for (const a of res.applied) last.set(`${a.name}|${a.date}|${a.meal}`, a);
    got = [...last.values()].map(a => `${a.name}|${a.date}|${a.meal}|d${a.after.dabbas}|e${a.after.extra}|${a.after.note ? 'n:' + a.after.note : ''}`).sort();
    outcome = 'SAVE';
  }
  const ctx2 = setup(pre);
  const expSets = alts.filter(a => a !== 'ASK' && a !== 'NOOP').map(a => expectRows(ctx2, a));
  if (alts.includes('NOOP')) expSets.push([]);
  const askOk = alts.includes('ASK');
  let verdict;
  const match = (g) => expSets.some(es => es.length === g.length && es.every((r, i) => { const [a, b] = [r.split('|'), g[i].split('|')]; return a.slice(0, 5).join('|') === b.slice(0, 5).join('|') && (a[5] ? b[5].includes(a[5].slice(2).split(' ')[0]) || b[5].includes(a[5].slice(2)) : b[5] === ''); }));
  if (outcome === 'ASK') verdict = kind === 'E' ? 'OVER_ASKED' : askOk ? 'ASKED_OK' : 'ASKED_CLEAR';
  else if (outcome === 'NOCHANGE') verdict = expSets.some(s => !s.length) ? 'CORRECT' : askOk ? 'ASKED_OK' : 'WRONG';
  else verdict = match(got) ? 'CORRECT' : 'WRONG';
  results.push({ id, kind, text, verdict, q: raw.question, issues: p.changes?.map(c => c.issues.join(',')).join(' / '), got, exp: expSets[0], raw: outcome === 'SAVE' ? undefined : raw.changes?.map(c => `${c.who}`).join(',') });
}
const tally = {};
for (const r of results) tally[`${r.kind}:${r.verdict}`] = (tally[`${r.kind}:${r.verdict}`] ?? 0) + 1;
console.log(tally);
for (const r of results.filter(r => r.verdict !== 'CORRECT' && r.verdict !== 'ASKED_OK')) console.log(JSON.stringify(r));
if (process.argv[2] === 'all') for (const r of results.filter(r => r.verdict === 'ASKED_OK')) console.log('OK-ASK', r.id, r.q, r.issues, r.text);
