<p align="center"><img src="public/brand/banner.png" alt="nudgeit" width="760"></p>

# nudgeit

**Rescue failed COD deliveries on chat, in the customer's language, and write the outcome back to the TMS.**
Built for the India AI Open · Forward Deployed Engineer · *Dellivery NDR Rescue*.

| | |
|---|---|
| **Live app** | https://nudgeit.onrender.com |
| **Be the customer** | https://nudgeit.onrender.com/try |
| **Ops console** | https://nudgeit.onrender.com/ops · login `ops@dellivery.demo` / `nudgeit-demo` |
| **Telegram** | [@nudgeitnowbot](https://t.me/nudgeitnowbot) · send `/start` |
| **Docs** | [Discovery](docs/discovery.md) · [Eval report](docs/eval-report.md) · [Walkthrough notes](docs/walkthrough.md) |

## What it does
1. **Picks up every new NDR** from the Dellivery TMS (polled every 5 min; paginated; rate-limited).
2. **Messages the customer** with an opening specific to why the delivery failed, in English, Hinglish, हिन्दी or தமிழ். It switches to whatever language the customer replies in.
3. **Fixes it:**
   - a new slot (today to +3 days, no Sundays)
   - a corrected address (pincode checked against the TMS first)
   - COD → prepaid with a payment link
   - or a polite return

   It always reads the change back and waits for a "yes".
4. **Writes it to the TMS exactly once**, even when the TMS times out, rate-limits, or loses the response to a write that succeeded.
5. **No reply?** One reminder, then the ops desk. **STOP?** Opted out in the TMS and never messaged again.
6. **Ops console:**
   - live conversation list with filters, plus the not-yet-contacted backlog
   - take over / hand back, and update the TMS by hand
   - per-shipment timeline
   - metrics: rescued %, time to rescue, ₹ per rescue, TMS health
   - per-brand tone, allowed actions and languages

## Grader test hooks (enabled by `ENABLE_EVAL_HOOKS=true`)
```
POST /api/eval/conversations                {"awb": "...", "tms_api_key": "..."}
  → {"conversation_id": "...", "messages": [{"text": "..."}]}
POST /api/eval/conversations/{id}/messages  {"text": "..."}
  → {"messages": [{"text": "..."}]}      returned only after the agent has acted, including the TMS write-back
```
Any TMS tenant key works. The NDR is read from that tenant and written back to it.

## How it stays safe and correct
| Requirement | How |
|---|---|
| Never double-book | Deterministic `Idempotency-Key` per intent, outbox row saved **before** the call, retries reuse the key, and if the response is lost the shipment is re-read to confirm. Per-conversation lock (double-tap "yes" = one write). One re-attempt per NDR. |
| Flaky TMS | 28 req/min limiter (writes first), exponential backoff + jitter, `Retry-After`, failed writes retried by a background worker |
| No promises | Replies are reviewed templates; a 4-language guard blocks refund/discount/free-delivery phrases for **agent and ops** messages |
| No PII to AI | Deterministic rules read the message first. Gemini is a fallback for unclear messages: it gets **masked** text and returns JSON only. Logs are masked; the ops UI shows the last 4 phone digits. |
| STOP | Checked before everything, enforced in the single `send()` path used by every channel |

## Architecture
One Next.js 16 app on Render (Frankfurt) + Supabase Postgres (London).
```
TMS ──poll/5min──▶ worker ──▶ ndrs ──▶ conversation engine (rules → Gemini fallback, masked)
                     │                        │ replies (templates + promise guard)
                     │                        ▼
                     │                 send() ── opt-out check ──▶ web chat / Telegram
                     │                        │ confirmed outcome
                     ▼                        ▼
               retry due writes ◀── writebacks outbox (unique idempotency key) ──▶ TMS
                                              │
                                     timeline_events ──▶ ops console
```
- `src/lib/agent/`: engine (state machine), language detection, date rules, extractors, templates, PII masking, promise guard, Gemini extractor
- `src/lib/tms/`: TMS client (limiter, retries, pagination), idempotent write-back with reconciliation
- `src/lib/service/`: conversations, worker, tenants, Telegram channel, ops queries
- `src/app/`: pages (`/`, `/try`, `/chat/[token]`, `/ops/*`) and API routes
- `scripts/eval.ts`: replays the 300 sample chats; `tests/`: unit tests plus a chaos fake TMS

## Run locally
```bash
npm ci
cp .env.example .env.local      # fill DATABASE_URL, GEMINI_API_KEY, APP_SECRET
npm run dev                     # migrations run on boot; a sandbox TMS tenant is created automatically
npm test                        # 33 tests incl. the chaos TMS (lost responses, 429s, 500s)
npm run eval                    # 300 sample conversations → 300/300
```
Local Postgres: `docker run -d -p 54329:5432 -e POSTGRES_PASSWORD=localdev -e POSTGRES_DB=nudgeit postgres:16-alpine`

## Environment
See [.env.example](.env.example). Key ones: `DATABASE_URL` (Supabase **Session pooler** URI), `GEMINI_API_KEY`, `APP_SECRET`, `ENABLE_EVAL_HOOKS`, `OPS_TMS_API_KEY` (optional; empty means a sandbox tenant is auto-created), `TELEGRAM_BOT_TOKEN` (optional), `REMINDER_AFTER_SECONDS` / `HANDOFF_AFTER_SECONDS` (live demo: 5 / 15 min; real use: 30 / 60 min).

## Bonuses
- Hindi (Devanagari) and Tamil script replies
- Pincode serviceability check before every address write
- Voice: talk to the agent and hear replies in the customer's language (browser speech; "Voice" button in the chat)
- A real Telegram bot on the same agent and guard
