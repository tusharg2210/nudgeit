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
| **Docs** | [Architecture](ARCHITECTURE.md) · [Discovery](docs/discovery.md) · [Eval report](docs/eval-report.md) · [Walkthrough notes](docs/walkthrough.md) |

### Test logins
| Where | Login |
|---|---|
| Ops console `/ops` | `ops@dellivery.demo` / `nudgeit-demo` |
| Customer chat | none: open `/try`, pick a failure reason and a language, and chat |
| Telegram | none: send `/start` to [@nudgeitnowbot](https://t.me/nudgeitnowbot) |
| Grader hooks | any TMS sandbox key (`POST https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants`) |

## Feature status
| Brief item | Status | Where to see it |
|---|---|---|
| **M1** Discovery note | ✅ Done | [docs/discovery.md](docs/discovery.md) |
| **M2** TMS client: retries/backoff, rate limit, pagination, idempotent writes | ✅ Done, tested against a chaos fake (lost responses, 429s, 500s): zero double bookings | `src/lib/tms/*`, `tests/tms.test.ts`, Metrics → TMS integration |
| **M3** Agent: opening per reason, customer's language, structured outcome, confirm back, one reminder, polite close | ✅ Done, in 4 languages incl. Devanagari and Tamil script | `/try`, `src/lib/agent/*` |
| **M4** Write-back + per-shipment timeline | ✅ Done (re-attempt, address, prepaid, RTO, opt-out) | Conversation page → TMS updates + Timeline |
| **M5** Ops console: live list + filters, conversation view, takeover, metrics (contacted, resolved, rescued %, time to resolve) | ✅ Done | `/ops`, `/ops/metrics` |
| **M6** Safety: PII masked for LLM and logs, no refund/discount promises, STOP | ✅ Done; the promise guard also covers ops messages | `src/lib/agent/mask.ts`, `guard.ts` |
| **G1** Eval on 300 samples + ₹ per rescued shipment | ✅ 300/300; ≈ ₹0.3 per rescue | `npm run eval`, [eval report](docs/eval-report.md), Metrics → Cost |
| **G2** Per-brand tone, allowed actions, languages | ✅ Done | `/ops/settings` |
| Bonus: pincode serviceability | ✅ Done: checked with the TMS before any address write | Address flow |
| Bonus: Hindi / Tamil script replies | ✅ Done | Any Hindi/Tamil chat |
| Bonus: outbound voice call for non-replies | 🟡 Partial: browser voice mode (speak to the agent and hear replies in hi-IN / ta-IN / en-IN). No telephony provider, so no real phone call yet | Chat → "Voice" |
| Extra: Telegram channel | ✅ Live, same agent and guards | [@nudgeitnowbot](https://t.me/nudgeitnowbot) |
| Not built | WhatsApp Business API (needs Meta template approval); tracking whether rescued shipments actually delivered (needs the TMS closed-NDR feed) | see [discovery](docs/discovery.md) §4 |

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
Full diagrams, data model and trade-offs: **[ARCHITECTURE.md](ARCHITECTURE.md)**.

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

## AI usage log
**AI inside the product (runtime)**
| What | Model | Guardrails |
|---|---|---|
| Understanding a customer message the rules can't parse (intent, day, slot, address parts) | Gemini `gemini-3.5-flash-lite` (free tier), 6 s timeout | Gets **masked** text only (phone, names, digits replaced with tokens). Returns JSON against a schema; never writes customer-facing text. Every call is logged (tokens, latency) in `llm_calls` and costed on the Metrics page. If it fails or times out, the agent asks the customer to clarify. |
| Everything else (replies, dates, validation, TMS writes) | none: deterministic code and reviewed templates | |

In the 300-sample eval, the rules handled every message (0 Gemini calls). Live, Gemini handles unusual phrasing ("can the guy come after lunch on the day after").

**AI used to build it (development)**
| Date | Tool | Used for | How it was checked |
|---|---|---|---|
| 25 Dec | Claude Code (Claude Opus 5.5) | Reading the brief and pack; drafting the plan, architecture and data model | Product decisions taken by me: Gemini, TypeScript/Next.js, Supabase, Render, all bonuses, a simple classic UI, the name "nudgeit" |
| 25 Dec | Claude Code | Writing the agent engine, multilingual templates, TMS client, outbox, worker, ops console, chat, Telegram bot, eval harness and tests | 33 unit tests, the 300-sample eval, a chaos fake TMS, end-to-end runs against the real sandbox in 4 languages, browser checks of every page |
| 25 Dec | Claude Code | Debugging from live tests: shared sandbox phone breaking opt-out, "next friday" date bug, wrong city on a pincode change, Hinglish→English flip, a Chrome-only crash, a broken lockfile on Render | Each fix has a regression test and a live re-run |
| 25 Dec | Claude Code | Deployment (Render via API, Supabase pooler, Telegram webhook, keep-alive), docs, logo and link-preview card | Live smoke tests on the deployed URL with a fresh TMS key |

Secrets (API keys, database URL, tokens) were never shown in the AI conversation or committed. Scripts read them from gitignored local files without printing them, and in production they live in Render environment variables. The full git history was scanned for keys before submission.

## Bonuses
- Hindi (Devanagari) and Tamil script replies
- Pincode serviceability check before every address write
- Voice: talk to the agent and hear replies in the customer's language (browser speech; "Voice" button in the chat)
- A real Telegram bot on the same agent and guard
