# DabbaDesk — *bas boliye, hisaab ho gaya*

**A voice-first app for home tiffin kitchens in India.** The aunty who runs the kitchen speaks a meal change in Hindi, Hinglish, English or her own language, or forwards a customer's WhatsApp voice note. DabbaDesk turns it into a reviewed change. That change updates:
- tomorrow's **cooking count** (dabbas and roti),
- the **packer's list**,
- the **monthly skipped-meals ledger in ₹**.

Built for the Scaler × Wispr Flow *Build for Bharat* hackathon, Round 2. Theme: **Livelihoods and small business**.

| Tomorrow's count | Speak → confirm | "Which Rohit?" | Packer | Month ledger |
|---|---|---|---|---|
| <img src="docs/screens/light-02-home.png" width="170"> | <img src="docs/screens/light-04-change-card.png" width="170"> | <img src="docs/screens/light-05-which-rohit.png" width="170"> | <img src="docs/screens/light-06-packing.png" width="170"> | <img src="docs/screens/light-07-ledger.png" width="170"> |

Light by default for bright kitchens and older eyes; dark mode follows the phone setting (<a href="docs/screens/dark-02-home.png">dark home</a>).

## Run it: one command, no keys needed

```bash
docker compose up --build
```

1. Open **http://localhost:3000** (port taken? `HOST_PORT=3001 docker compose up --build`, then open :3001).
2. Pick a language.
3. Tap **"Demo rasoi dekhiye"** (*"Try demo kitchen"* in English mode). You get your own kitchen with 11 sample customers (Meera only takes dinner, so the lunch list shows 10), and no sign-up.

**Words you'll see:**
- **dabba**: one tiffin box (one meal for one person)
- **kal / aaj / parson**: tomorrow / today / day after
- **roti**: flatbread, counted per dabba
- **aunty**: the kitchen owner
- **Hinglish**: Hindi written in English letters

Pick **English** on the first screen if you don't read Hindi. The words "aunty" and "dabba" stay on purpose.

Without any keys the full app works:
- typing, plus the browser's own mic where the browser supports it;
- a built-in Hinglish/Hindi/English rule parser;
- the phone's own voice for read-aloud.

Features that need a key say "key not set".

### Try it in 60 seconds

In the demo kitchen, tap the flame mic in the middle of the bottom bar, then say or type these and watch the card:

1. First tap **Kal** (tomorrow) and **Lunch** on the List screen: 10 dabbas. Then, on the speak screen, type *"Rohit Sharma ka kal lunch cancel, Neha ko do roti extra"* in the box under the mic: two changes, the date in words, before → after. Tap **Haan, pakka** (*Yes, confirm*) and tomorrow's count drops from 10 to 9.
2. *"Rohit ka kal dinner cancel"*: there are two Rohits, so it asks **"Kaun sa?"** and confirm stays off until you pick one.
3. *"Neha ko kal chawal mat bhejna"*: a **note** ("chawal nahi") on her dabba, not a cancel.
4. Tap a **"Namoona voice note"**: a forwarded customer note. One has no name, and the app asks **"Kiska message hai?"**.
5. Open **Packing**, tick a dabba, then cancel it by voice: the packer's screen shows **"Neha ka dabba nikaalo"**.

### When something goes wrong

| Situation | What DabbaDesk does |
|---|---|
| Two customers share the name said ("Rohit") | Asks which one; nothing is saved until she taps a name |
| Voice note doesn't say who sent it | Asks "Kiska message hai?" with a customer picker |
| Vague amount ("thoda kam bhejna") | Says it didn't understand; nothing is saved |
| An item phrase it can't pin down ("dal chawal lunch mein extra") | Asks again rather than saving half of it |
| A dabba already packed is changed | Packer sees "Check karo" until someone re-checks it |
| AI parser key missing, out of credit or down | Falls back to the built-in rule parser (same card, same checks) |
| Speech key missing | Phone's own mic recognition, sample notes, or typing |
| Phone offline | Shows the last list read-only with an offline banner |
| Double tap on confirm | Applied once (each card has an id) |

### Optional keys (better voice)

```bash
cp .env.example .env   # fill in what you have, then
npm run check-keys     # 1 minute: real Sarvam voice → Sarvam speech-to-text → AI parser round trip
docker compose up --build
```

| Key | Turns on |
|---|---|
| `SARVAM_API_KEY` | Sarvam **saaras:v4** speech-to-text, in code-mix mode with customer names as hint words. Also WhatsApp voice notes and natural **Bulbul** Hindi read-aloud. |
| `GEMINI_API_KEY` / `OPENAI_API_KEY` | An AI model to understand messy messages. Sarvam's own model (`PARSER=sarvam`) can do this too. |

**The AI only proposes.** Every change is checked by server code, shown on a card with before → after, and saved only when the aunty taps **Haan, pakka** (*Yes, confirm*). Unclear names, dates or quantities are asked about, never guessed. Two defaults are always shown on the card before saving: if no day is said, it uses the day open on screen (tap **Kal** first); if no meal is said, a cancel or a note covers both meals.

### Without Docker

You need Node 22.13+. There are no npm dependencies.

```bash
npm start          # http://localhost:3000
npm test           # 120 logic, AI-mock, regression and fuzz tests
node test/browser.mjs                 # 24 end-to-end browser checks (needs a running server + Chrome)
node eval/run.js --text               # score the 24 eval scenarios (written scripts)
node test/demo-script.mjs             # rehearse the demo video's lines against a fresh demo kitchen
node test/two-phones.mjs              # owner + packer on two separate phones: change shows on the packer's screen in ~2.5 s
node eval/check-audio.js --fix        # check recordings in eval/audio: names, missing IDs, length ≤ 30 s
node eval/run.js                      # score the recorded voice notes in eval/audio (needs SARVAM_API_KEY)
```

## What it does

- **Speak a change.** Example: *"Rohit Sharma ka kal lunch cancel, Neha ko do roti extra"*. A card shows each change with the date in words ("Kal · Ravivaar 29 Nov") and the effect.
- **Forward a WhatsApp voice note.** Long-press the note → Share → DabbaDesk (installed app on Android), or upload it. If the note doesn't say who sent it, the app asks *"Kiska message hai?"*.
- **Ask instead of guess.** With two Rohits it asks "which one?". A vague "thoda kam bhejna" is never saved.
- **What to cook.** Dabbas and total roti for any day and meal. Roti per dabba can differ for lunch and dinner, and "2 roti kam" or "sirf 2 roti" lowers a customer's count.
- **Notes for everything else.** "Neha ko kal chawal mat bhejna" saves a note ("chawal nahi") on Neha's dabbas (both meals, since no meal was said) instead of cancelling them. Extra items, taste ("kam teekha") and standing notes ("Jain", set on the customer) appear on the list and the packer's screen, and "Sunao" reads them aloud. A note changed after packing shows "Check karo".
- **Packer screen.** The aunty creates a one-time invite code and sends it on WhatsApp. The packer sees only the packing list: big rows, *Pack kiya*, and **Sunao** (read the list aloud in Hindi). A change after a dabba was packed shows **"Check karo"** until it is checked.
- **Month ledger.** Skipped and extra meals per customer, plus roti above the customer's usual count at the kitchen's price per extra roti (fewer roti aren't refunded), with the ₹ adjustment and bill. The roti price in force when a change was made is kept, so later price changes don't rewrite past months. It's a record only; no payments.
- **Add customers** by voice ("Naya customer Amit, lunch aur dinner, assi rupaye"), by form, or from phone contacts (Android Chrome).
- **Display language** हिंदी / Hinglish / English. You can always speak in any language.
- **Accounts:**
  - The owner logs in with phone + 6-digit PIN (scrypt-hashed) and gets a one-time recovery code.
  - Packers join with a single-use code that expires in 15 minutes, and the owner can remove them.
  - 5 wrong tries lock for 15 minutes.
  - Demo kitchens are deleted after 24 hours.
- **Privacy:** audio is transcribed and discarded, never stored.

## How it's built

```
Phone (installable PWA: mic, WhatsApp share target, offline last list)
   │  audio / text
   ▼
Node server (standard library only, built-in SQLite)
   ├─ /api/stt    → Sarvam saaras:v4 (codemix, roster key-terms)       [fallback: browser mic / typing]
   ├─ /api/parse  → Gemini | OpenAI | Sarvam-105b → JSON proposal      [fallback: rule parser]
   ├─ prepare     → deterministic validation: customer match, dates, quantities, packed-state preview
   ├─ /api/apply  → transactional write, history, version bump → other phones refresh within ~3 s
   └─ /api/tts    → Sarvam Bulbul Hindi voice                          [fallback: browser speechSynthesis]
```

- `server/domain.js`: customers, dated orders, proposal checks, packing, month ledger.
- `server/parser-rules.js`: keyless Hinglish/Hindi/English parser.
- `server/ai.js`: Sarvam speech-to-text and text-to-speech, plus the AI parser with prompt and fallbacks.
- `server/auth.js`: PIN, recovery code, invites, sessions, rate limits.
- `public/`: the phone-first app, three display languages, service worker and manifest.
- `eval/`: 24 recorded-note scenarios with expected results, and a scorer.

## Deploy (live link)

Any host that runs a Dockerfile works. Ready-made configs are included:

| Host | Steps |
|---|---|
| **Fly.io** (`fly.toml`, Mumbai region) | `fly launch --copy-config --no-deploy` → `fly volumes create dabbadesk_data --size 1 --region bom` → `fly secrets set SARVAM_API_KEY=… GEMINI_API_KEY=…` → `fly deploy` |
| **Render** (`render.yaml`) | New → Blueprint → this repo; enter keys when asked. The disk needs a paid instance; on the free plan delete the `disk:` block (data resets on restart). |
| **Railway** (`railway.json`) | New project → this repo; add a volume at `/data`; variables: keys + `CLIENT_IP_HEADER=x-real-ip`. |

Notes:
- Data lives in `/data/dabbadesk.db`, so mount a persistent volume at `/data`. The container fixes the volume's ownership at start, then runs as the unprivileged `node` user. It honours the host's `PORT` and stops cleanly on SIGTERM.
- **Real client IP for rate limits:** set `CLIENT_IP_HEADER` to a header your host always overwrites (`fly-client-ip`, `x-real-ip`), or `TRUST_PROXY=1` for proxies that append to `X-Forwarded-For`. To check, deploy once with `SHOW_CLIENT_IP=1`: `/api/health` then shows the IP the app sees. It should be your phone's IP, not the host's proxy. Then remove the setting.
- HTTPS is required for the microphone, for installing the app, and for "Share → DabbaDesk" from WhatsApp. All these hosts provide it. Login cookies become `Secure` automatically behind an HTTPS proxy.

Public-link safety:
- **Demo kitchens:** rate-limited per IP, capped at 80 customers (400 for a real kitchen), and deleted after 24 h.
- **Paid calls:** speech, AI and read-aloud are rate-limited per kitchen and per IP, and the AI prompt carries at most 120 customers, so a public link can't drain API credits.
- **Request checks:** API writes must be JSON from the same site. Pages send a strict Content-Security-Policy, and can't be framed.
- **Owner lockout:** wrong PINs lock guessing, but never lock the real owner out.
- **Audit:** an independent security review checked access between kitchens, packer permissions, sessions, XSS on every screen and SQL. Its findings are fixed with tests. Locally, `HOST_PORT=3010 docker compose up` changes the host port.

## Evaluation

`eval/expected.csv` lists 24 scenarios:
- 12 spoken by the kitchen owner and 12 customer voice notes;
- Hinglish, Hindi, English and one regional language;
- 4 with real kitchen or street noise;
- at least 4 speakers.

They include traps: two customers named Rohit, a note with no name, a vague quantity, and a change after packing.

The scorer reports two numbers:
- **correct before any edit:** the share of notes the app got fully right before the aunty changed anything;
- **ready-but-wrong:** cases where the app would have let a wrong change be confirmed without a warning. The target is zero.

| Run | Result |
|---|---|
| Written scripts, keyless rule parser | 24/24, 0 unsafe |
| Parse + re-check time over HTTP, rule parser (local, 40 runs, re-measured 28 Nov after the parser grew) | median 0.8 ms; p95 1.2 ms once warm (about 8 ms on a freshly started server) |
| Owner's change reaching the packer's open screen (`node test/two-phones.mjs`) | 2.5 s |
| Adversarial test 1: 252 realistic owner and customer messages, keyless rule parser (`node eval/adversarial/round1.mjs`) | 212 right, 35 asked, 0 instructions flipped or wrong person (5 borderline readings; the newest: "Rohit V" is read as Rohit Verma, the only Rohit whose surname starts with V, and the card shows the full name) |
| Adversarial test 2: 200 new messages, a generalisation check (`node eval/adversarial/round2.mjs all`) | everyday: 99/100 right, 1 asked; tricky: 40 right, 57 asked, 2 asked where the meaning was clear. The script prints `WRONG: 1`: "Aman ka kal lunch thoda late bhejna" now saves a "late" note on the dabba (no count changes), where the label expected a question |
| Adversarial test 3: 171 long customer voice-note transcripts (`node eval/adversarial/round3.mjs`) | 119 right, 42 asked, 9 over-asked. The script prints `SILENT_WRONG: 1`: "kal launch cancel" read as lunch, which we think is right |
| Adversarial test 4: 120 new voice-note transcripts, a generalisation check (`node eval/adversarial/round4.mjs`) | 82 right, 21 asked, 16 over-asked. The script prints `WRONG: 1`: it saves +1 roti and "raita nahi", which is what the note asked (its label also allowed asking) |
| Adversarial test 5: 120 new messages in Hindi script, calendar dates and weekday combos (`node eval/adversarial/round5.mjs`) | First run: 8 saved wrong, all fixed. Now 65 right, 48 asked, 3 over-asked. The script prints `WRONG: 4` where its label said "ask" and the app chose a reading shown on the card (no meal → both meals; no day → the day open on screen; "tiffin" = both meals; "Neha aur Priya … Aman bol raha hu" → Neha and Priya). Listed in `eval/adversarial/README.md`; judge them yourself |
| Adversarial test 6: 150 new *everyday* messages (100 Hinglish voice notes, 30 in Hindi script with no punctuation, 20 genuinely unclear), written without seeing the code (`node eval/adversarial/round6.mjs`) | First run: 98 right, 27 over-asked, 0 saved wrong. Now 114 right, 23 asked, 11 over-asked. The script prints `WRONG: 2`: both are "kal cancel" with no meal said, which the app reads as both meals and shows on the card |
| Adversarial test 7: 120 more unseen everyday messages (52 Hinglish voice notes, 28 in Hindi script, 20 owner commands, 20 unclear) (`node eval/adversarial/round7.mjs`) | First run: 63 right, 29 over-asked, 2 real wrong saves ("एक डब्बा ज्यादा" saved as 1 dabba; "2 roti aur zyada daal" dropped the roti), both fixed. Now 75 right, 24 asked, 19 over-asked. The script prints `WRONG: 2`: no day said, read as the day open on screen (shown on the card) |
| Adversarial test 8: 120 more unseen everyday messages (45 customer voice notes, 30 in Hindi script, 25 owner commands, 20 unclear) (`node eval/adversarial/round8.mjs`) | First run: 77 right, 19 over-asked, **5 saved wrong** (e.g. "tabiyat theek nahi", a reason, cancelled dinner; "lunch nahi … dinner aayega" cancelled both). All fixed. Now 88 right, 20 asked, 12 over-asked, 0 saved wrong |
| Adversarial test 9: 120 more unseen everyday messages, run once with no changes afterwards (`node eval/adversarial/round9.mjs`) | **First run: 78 right, 23 asked, 18 over-asked, 0 saved wrong.** (One tester label said 6 Dec for "sunday"; today being Saturday, Sunday is 29 Nov, which the app saved. Label corrected.) Now 88 right, 23 asked, 9 over-asked, 0 saved wrong |
| Adversarial test 10: 120 more unseen everyday messages, after all the changes above (`node eval/adversarial/round10.mjs`) | **First run: 81 right, 23 asked, 14 over-asked, 2 saved wrong** ("kal lunch cancel, kal raat ka dinner chalega" cancelled dinner too; "kuch din nahi chahiye" (some days) saved one day). Both fixed: now 83 right, 24 asked, 13 over-asked, 0 saved wrong |
| Adversarial test 11: 150 more unseen everyday messages (45 in Hindi script, 25 owner shorthand), sealed before any change and scored once (`node eval/adversarial/round11.mjs`) | **First run: 60 right, 41 asked, 47 over-asked, 2 saved wrong**: "Kunal wed-fri lunch off" saved tomorrow (fixed: a dash between two weekdays is a range; a slash asks), and a new-customer message the tester labelled "ask" (the app shows the new-customer card, which we think is right). After fixing what its question list showed (owner shorthand like "Aman L 2 dabba kal", "aman: …", "kal off", initials), now 79 right, 41 asked, 29 over-asked (no longer unseen) |
| Adversarial test 12: 150 more unseen everyday messages, sealed and scored once at the end of that work (`node eval/adversarial/round12.mjs`) | **First run: 69 right, 32 asked, 48 over-asked, 1 saved wrong.** The same set on the morning's code: 58 right, 58 over-asked, the same 1 wrong. That wrong save ("kal lunch mein bina pyaaz aur parson cancel" cancelled only parson's lunch) is fixed: it now asks which meal. After fixes chosen from its question list (Hindi number-word dates, डिब्बे, "+1 roti", "LD", a name signed after a full stop, plain delivery times): 84 right, 32 asked, 34 over-asked (no longer unseen) |
| Adversarial test 13: 150 more unseen everyday messages, sealed and scored once at the end of the day's work (`node eval/adversarial/round13.mjs`) | **First run: 71 right, 31 asked, 44 over-asked, 4 saved wrong.** The morning's code on the same set: 60 right, 55 over-asked, the same 4 wrong. Three were real and are fixed: "Rohit Verma … tiffin phir shuru" added a dinner he doesn't take (resume now returns to the plan), and "नेहा और आमन दोनों" dropped Aman (a Hindi name before दोनों is now a name; an unknown name in a list asks). The fourth is a Hindi new-customer message labelled "ask" that opens the new-customer card |
| Recorded voice notes, Sarvam + AI parser | Not measured yet: recordings are in progress (`eval/check-audio.js` checks them, `node eval/run.js` scores them) |

The written-script result checks the parser logic only. The regional-language rows there are English placeholders. Real speech results come from the recordings.

## Cost

Based on Sarvam's published prices: speech-to-text is about ₹29/hour, so a 10-second note costs about ₹0.08. Parsing is a fraction of a paisa. A 40-customer kitchen with about 10 changes a day costs a few rupees a day. Every paid service has a free fallback, so the app keeps working if a key runs out.
