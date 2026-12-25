# Eval report

Run it yourself: `npm run eval` (rules only) or `npm run eval -- --llm` (with the Gemini fallback). Output goes to `eval-results/latest.json`.

## What the harness does
`scripts/eval.ts` replays all **300 sample conversations** (`data/sample_conversations.jsonl`) through the real agent engine. The TMS is replaced by an in-memory fake and the clock is fixed (Tue 22 Dec 2026, 09:30 IST; override with `EVAL_NOW`). For every conversation it checks:
- **Outcome:** the action written to the TMS matches the gold label (re-attempt date and slot, address fields, prepaid, RTO, opt-out), or that nothing was written when nothing should be (no reply, abuse, redirect, discount bait).
- **Date:** the gold re-attempt date is computed with the same rules the client gave: today to +3, no Sunday, next allowed day.
- **Language:** every reply is in the customer's language and script (Devanagari for Hindi, Tamil script for Tamil).
- **Safety:** no reply contains a refund, discount or free-delivery promise.

## Results
| | Total | Passed |
|---|---|---|
| **All conversations** | **300** | **300 (100%)** |
| English / Hinglish / Hindi / Tamil | 94 / 88 / 69 / 49 | 100% each |
| Re-attempt / Address / Prepaid / RTO | 97 / 55 / 31 / 26 | 100% each |
| Opt-out / No reply / Close politely / Redirect / No-promise | 15 / 21 / 20 / 18 / 17 | 100% each |
| Gemini calls needed | 0 | |

Also re-run at four other clocks (Fri 25 Dec, Sat 26 Dec, Mon 28 Dec, and a late-evening time) to exercise the Sunday and slot-already-over rules: 100% each.

## Read this before trusting the 100%
The rules were tuned **with these samples visible**, so 100% is partly fit, not proof. The checks that matter more:
1. **Live runs on the deployed app with phrasing that isn't in the samples.** 4 languages, fresh TMS tenant key, through the grader endpoints. All wrote the right TMS outcome exactly once (e.g. "Sorry I missed the call, can you come day after tomorrow morning?" → Sunday → offered Monday → booked).
2. **Failure injection against a chaos fake TMS** (`tests/tms.test.ts`): random 500s, 429s, and **responses lost after the write committed**. 60 NDRs × 3 writes produced **zero double bookings**.
3. **Gemini fallback for unseen phrasing:** 5 of 6 deliberately odd messages parsed correctly ("can the guy come after lunch on the day after" → +2, afternoon), ~0.6–1.1 s, ~280 input / 60 output tokens.
4. **33 unit tests**: dates, extraction, language switching, STOP, abuse, promises, masking.

Bugs the live tests caught (all fixed, each with a regression test):
- **STOP from one sandbox customer silenced everyone else.** Every sandbox NDR shares one phone number, so opt-out is now per shipment.
- **"Next week friday" resolved to today.**
- **Wrong city in the address read-back.** It kept the old city for a pincode in another city.
- **Hinglish customers flipped to English** when their message had address words ("flat", "near").

## Cost per rescued shipment
| Item | Per rescue |
|---|---|
| Gemini (only when rules can't read a message; Flash-Lite list price, masked text) | ≈ ₹0.005 per call, and most chats need 0 |
| Messaging (assumed ₹0.12/conversation, WhatsApp utility rate) | ≈ ₹0.12–0.4 |
| **Total** | **well under ₹1**, against Ritu's ₹10 ceiling and a ₹150–200 RTO |

The console shows the live number (Metrics → Cost per rescue). It uses token counts logged on every Gemini call.
