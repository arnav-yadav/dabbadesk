# Adversarial test sets

Written by separate testers to try to break the keyless rule parser. Each round's first run found changes saved wrong; every one was fixed, and the next round used new, unseen messages.

| Command | Messages | Result now |
|---|---|---|
| `node eval/adversarial/round1.mjs` | 252 owner + customer messages | 213 right, 35 asked, 0 flipped or wrong person (4 borderline readings listed) |
| `node eval/adversarial/round2.mjs all` | 200 new messages (100 everyday, 100 tricky) | everyday 99/100; tricky 0 saved wrong |
| `node eval/adversarial/round3.mjs` | 171 long customer WhatsApp voice-note transcripts | 118 right, 43 asked, 0 saved wrong (1 "launch" read as lunch, which is right) |
| `node eval/adversarial/round4.mjs` | 120 new voice-note transcripts | 78 right, 21 asked, 20 over-asked, 0 saved wrong |
| `node eval/adversarial/round5.mjs` | 120 new: Hindi script as Chrome writes it, calendar dates, weekday combos, messy voice notes | first run 8 saved wrong (all fixed); now 53 right, 48 asked, 15 over-asked, 0 saved wrong (4 flagged are readings shown on the card: a cancel with no meal covers both meals, no day said = the day open on screen, "tiffin" = both meals, "Neha aur Priya … Aman bol raha hu" = Neha and Priya) |

"Asked" means the app showed a question and saved nothing. That's the intended behaviour whenever a message is unclear.
