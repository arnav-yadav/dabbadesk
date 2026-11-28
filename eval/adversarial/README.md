# Adversarial test sets

Written by separate testers to try to break the keyless rule parser. Each round's first run found changes saved wrong; every one was fixed, and the next round used new, unseen messages.

| Command | Messages | Result now |
|---|---|---|
| `node eval/adversarial/round1.mjs` | 252 owner + customer messages | 212 right, 36 asked, 0 flipped or wrong person (4 borderline readings listed) |
| `node eval/adversarial/round2.mjs all` | 200 new messages (100 everyday, 100 tricky) | everyday 99/100; tricky 0 saved wrong |
| `node eval/adversarial/round3.mjs` | 171 long customer WhatsApp voice-note transcripts | 118 right, 43 asked, 9 over-asked. Prints `SILENT_WRONG: 1`: "kal launch cancel" read as lunch, which we think is right |
| `node eval/adversarial/round4.mjs` | 120 new voice-note transcripts | 78 right, 21 asked, 20 over-asked. Prints `WRONG: 1`: +1 roti and "raita nahi", exactly what the note asked (its label also allowed asking) |
| `node eval/adversarial/round5.mjs` | 120 new: Hindi script as Chrome writes it, calendar dates, weekday combos, messy voice notes | first run 8 saved wrong (all fixed); now 65 right, 48 asked, 3 over-asked. Prints `WRONG: 4`: the label said "ask" and the app chose a reading shown on the card ( a cancel with no meal covers both meals, no day said = the day open on screen, "tiffin" = both meals, "Neha aur Priya … Aman bol raha hu" = Neha and Priya) |
| `node eval/adversarial/round6.mjs` | 150 new everyday messages (30 in Hindi script, no punctuation) | first run 98 right, 27 over-asked, 0 saved wrong; now 113 right, 23 asked, 12 over-asked. Prints `WRONG: 2`: "kal cancel" with no meal, read as both meals (shown on the card) |
| `node eval/adversarial/round7.mjs` | 120 new everyday messages (28 in Hindi script) | first run 63 right, 29 over-asked, 2 saved wrong (fixed); now 71 right, 24 asked, 23 over-asked. Prints `WRONG: 2`: no day said, read as the day open on screen |
| `node eval/adversarial/round8.mjs` | 120 new everyday messages (30 in Hindi script, 25 owner commands) | first run 77 right, 19 over-asked, 5 saved wrong (fixed); now 81 right, 20 asked, 19 over-asked, 0 saved wrong |
| `node eval/adversarial/round9.mjs` | 120 new everyday messages, not tuned against | first run 78 right, 23 asked, 18 over-asked, 0 saved wrong (one tester label for "sunday" corrected to 29 Nov) |
| `node eval/adversarial/round10.mjs` | 120 new everyday messages after all fixes | first run 81 right, 23 asked, 14 over-asked, 2 saved wrong (fixed); now 82 right, 0 saved wrong |
| `node eval/adversarial/round11.mjs` | 150 new everyday messages, sealed before any change and scored once | first run 60 right, 41 asked, 47 over-asked, 2 saved wrong ("wed-fri" fixed; the other is a new-customer message labelled "ask", shown as the new-customer card); after fixes chosen from its question list, 79 right (no longer unseen) |
| `node eval/adversarial/round12.mjs` | 150 new everyday messages, sealed and scored once | first run 69 right, 32 asked, 48 over-asked, 1 saved wrong (fixed; it was also in the morning's code, which scored 58 right on this set) |
| `node eval/adversarial/round13.mjs` | 150 new everyday messages, sealed and scored once | first run 71 right, 31 asked, 44 over-asked, 4 saved wrong (morning code: 60 right, same 4 wrong); 3 real ones fixed (resume added a meal outside the plan; a Hindi name before दोनों dropped), the 4th is a new-customer label |

"Asked" means the app showed a question and saved nothing. That's the intended behaviour whenever a message is unclear.

**How to read "WRONG" in the script output.** The scripts compare against the tester's label. Where the app picks a reasonable reading that the label didn't expect, the script still prints WRONG, and we list each case above instead of relabelling it, so you can judge it yourself. Everything else the first runs flagged was a real wrong save and was fixed with a test (`test/rules.test.js`).
