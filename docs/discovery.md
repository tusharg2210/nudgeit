# Discovery: Dellivery NDR rescue pilot

**Client:** Ritu Malhotra (Head of Last-Mile Ops), Karan (TMS), Fatima (NDR desk lead) · **Pilot:** 4 weeks · **Built:** nudgeit

## 1. The problem in one line
18% of COD shipments fail first time. A 40-person desk calls from a spreadsheet, reaches ~35%, usually after the courier has already marked RTO. Each RTO costs the brand ₹150–200, and brands are leaving over it.

## 2. What the data says (2,000 NDRs, 300 sample chats)
| Finding | Number | What it changed in the build |
|---|---|---|
| Reason mix | Not reachable 38% · Address 23% · Future 14% · Refused 13% · COD 12% | One opening per reason (and per courier remark), not one generic "your delivery failed" |
| Language | hi 34% · en 23% · ta 13% · **unknown 31%** | Unknown starts in English, then the agent **switches to whatever the customer writes** (Hinglish, Devanagari, Tamil script) |
| Typical chat | issue → read-back → "yes" → write | Nothing is written to the TMS before the customer confirms a read-back |
| Sample outcomes | reattempt 32% · address 18% · prepaid 10% · RTO 9% · no reply 7% · rest: STOP, abuse, off-topic, discount bait | Each one is an explicit, tested path |

## 3. Constraints, and how each is met
| Constraint (who said it) | Decision |
|---|---|
| "Never double-book a re-attempt" (Karan; couriers get penalised) | Every write carries a deterministic **Idempotency-Key** (hash of AWB + NDR + action + payload). Stored in an outbox **before** the call. If the TMS drops the response we retry with the same key, then **re-read the shipment** to confirm. One re-attempt per NDR; later changes go to ops. |
| TMS is slow, 500s, 30 req/min, webhook drops events | Client-side limiter at 28/min (writes before reads before polling), backoff + jitter, honours Retry-After. **Poll every 5 min** as the source of truth. |
| Re-attempt today to +3 days, no Sundays, 3 slots | Validated before proposing. Sunday → offer the next allowed day. A slot that has already ended today is not offered. |
| Address needs house no + landmark + pincode; pincode often wrong | Ask for the missing part only. Check format, then **TMS pincode endpoint** before confirming. Unserviceable → ask again, never write. |
| No discounts, refunds or free delivery (Ritu, "the brand billed us") | Agent replies come from reviewed templates, never free LLM text. A guard blocks promise phrases in all 4 languages, **for ops messages too**. |
| No phone numbers/addresses to third-party AI (Legal) | Rules handle ~all messages; Gemini is a fallback that sees **masked text only** (`<PHONE_1>`, `<NAME_1>`, digits masked) and returns JSON, never customer-facing text. Logs mask PII. |
| STOP → opt-out endpoint, never message again | STOP beats every other state. TMS opt-out + local block checked in the **single send() path** that every message (agent, reminder, ops, Telegram) goes through. |
| Abuse → end politely; "I never ordered this" → RTO if they insist | Close politely; confirm once, then RTO. No arguing. |
| No reply → one reminder, then the desk | One reminder, then "Needs human" in the console. If the customer comes back, the agent resumes. |

## 4. Scope: what we built and what we didn't
**In (pilot):** auto-contact of new NDRs; reschedule, address fix (pincode-checked), COD→prepaid with payment link, RTO, STOP; 4 languages incl. native scripts; ops console (live list, filters, takeover, manual TMS actions, timeline, metrics, per-brand tone/actions/languages); Telegram as a real second channel; browser voice mode.

**Out, on purpose:**
- **WhatsApp Business API.** Needs Meta template approval (days). The chat is WhatsApp-style and Telegram is live, so swapping the channel is one adapter (`deliverToChannel`).
- **Real phone calls.** The voice mode uses the browser's speech recognition and text-to-speech. An IVR provider is week-3 work.
- **LLM-written replies.** The brand-safety and legal risk outweighs the fluency gain. Templates were reviewed in all 4 languages.

## 5. Assumptions to confirm with the client
1. Opt-out is **per shipment**, matching the TMS's `opted_out` flag. Is a phone-level block across brands wanted? (Legal call.)
2. Unknown-language customers get English first. (Alternative: pick by pincode state.)
3. A second slot change after booking goes to the desk, not the agent (protects couriers).
4. Messaging cost is assumed at ₹0.12/conversation (WhatsApp utility rate).

## 6. How we'll know it works
| Pilot goal | Measured in the console as |
|---|---|
| RTO 31% → <24% | Rescued % by reason; RTO count |
| Re-attempt success >70% | Re-attempts booked today; delivered-after-rescue needs the TMS closed-NDR feed (week-1 addition) |
| Median resolve <2 h | "Time to rescue": chat start → TMS updated |
| Under ₹10 per rescue | ₹ per rescued shipment (LLM + messaging), ~₹0.3 today |
| Never double-book | Duplicate re-attempts = 0, idempotent replays counted |

**Biggest risks:** customers not replying at all (35% reach today); the TMS rejecting writes for reasons we can't see. Mitigations: one reminder + desk handoff; every rejected write lands in "Needs human" with the TMS error.
