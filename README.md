<p align="center"><img src="public/brand/banner.png" alt="nudgeit" width="720"></p>

# nudgeit

When a cash-on-delivery order fails, nudgeit chats with the customer in their language (English, Hinglish, हिन्दी, தமிழ்), fixes the problem, and writes the result back to the courier's system.

**Live:** https://nudgeit.onrender.com

## Try it

| What | Where | Login |
|---|---|---|
| Be the customer | [/try](https://nudgeit.onrender.com/try) | none |
| Ops console | [/ops](https://nudgeit.onrender.com/ops) | `ops@dellivery.demo` / `nudgeit-demo` |
| Telegram | [@nudgeitnowbot](https://t.me/nudgeitnowbot) | send `/start` |

The free server sleeps when idle, so the first load can take about 30 seconds.

## How it works

1. A new failed delivery (NDR) arrives from the TMS.
2. The agent messages the customer about the actual reason the delivery failed.
3. The customer picks a fix: a new slot, a corrected address, pay online instead of cash, or return the order.
4. The agent reads the change back and waits for a "yes".
5. The agent writes the fix to the TMS **exactly once**, even if the TMS is slow, errors, or loses the response.
6. If the customer doesn't reply, they get one reminder, then a human takes over. If they reply **STOP**, nudgeit never messages them again.

The ops team sees every conversation live. They can filter it, take over and update the TMS by hand, and track metrics.

**Ops copilot (⌘K):** ops staff ask in plain words ("what needs my attention?", "summarise this chat", "draft a reply") and get answers from live data. It can only read, never change anything. Customer names, phones and addresses are masked before anything reaches the AI, and every draft is checked for refund or discount promises before it's shown.

**Light and dark mode** everywhere, following the device by default.

## Feature status

| Requirement | Status |
|---|---|
| M1 Discovery note | ✅ [docs/discovery.md](docs/discovery.md) |
| M2 TMS client (retries, rate limit, pagination, idempotent writes) | ✅ |
| M3 Agent (opening per reason, customer's language, confirm back, one reminder, polite close) | ✅ |
| M4 Write-back + per-shipment timeline | ✅ |
| M5 Ops console (live list, filters, takeover, metrics) | ✅ |
| M6 Safety (PII masked for AI and logs, no refund/discount promises, STOP) | ✅ |
| G1 Eval on 300 samples + ₹ per rescue | ✅ 300/300, well under ₹1 per rescue ([report](docs/eval-report.md)) |
| G2 Per-brand tone, actions, languages | ✅ Ops → Brand settings |
| Bonus: pincode check before address change | ✅ |
| Bonus: Hindi and Tamil script replies | ✅ |
| Bonus: voice for customers who don't reply | 🟡 Voice mode in the chat (speak and listen in the browser); no real phone calls |
| Extra: Telegram bot | ✅ |
| Extra: Ops copilot (read-only AI over live data, masked, drafts checked for promises) | ✅ ⌘K in the ops console |
| Extra: Light / dark / system theme | ✅ |

## Grader endpoints

```
POST /api/eval/conversations                 {"awb": "...", "tms_api_key": "..."}
  → {"conversation_id": "...", "messages": [{"text": "..."}]}

POST /api/eval/conversations/{id}/messages   {"text": "..."}
  → {"messages": [{"text": "..."}]}          (returns after the TMS write-back is done)
```

## Run locally

```bash
npm ci
cp .env.example .env.local   # add DATABASE_URL, GEMINI_API_KEY, APP_SECRET
npm run dev                  # http://localhost:3000
npm test                     # unit tests
npm run eval                 # replays the 300 sample chats
```

A Postgres database is needed. Supabase works, or run one locally:
`docker run -d -p 54329:5432 -e POSTGRES_PASSWORD=localdev -e POSTGRES_DB=nudgeit postgres:16-alpine`

All settings are listed in [.env.example](.env.example).

## Stack

Next.js 16 (TypeScript) on Render · Supabase Postgres · Gemini Flash-Lite (only as a fallback) · Telegram Bot API.
Diagrams, data model and trade-offs: **[ARCHITECTURE.md](ARCHITECTURE.md)**.

## AI usage log

**Inside the product:** most messages are understood by plain rules. Gemini is called only when the rules can't read a message. It gets masked text (no phone numbers, names or addresses), returns JSON only, and never writes what the customer sees. Customer replies come from reviewed templates. In the 300-sample eval, Gemini was called 0 times.

The ops copilot also uses Gemini, with read-only tools (overview, metrics, find conversations, one conversation, stuck TMS writes). It sees masked data only, and its usage is logged separately so it never counts toward cost per rescue. Its drafts are only suggestions: a person reads and sends them.

**Building it:** written with Claude Code (Claude Opus 5.5).

| Date | Used for | Checked by |
|---|---|---|
| 25 Dec | Plan, architecture, data model | My decisions: stack, scope, simple UI, the name |
| 25 Dec | Agent, TMS client, ops console, chat, Telegram, eval, tests | Unit tests, the 300-sample eval, a fake TMS that fails on purpose, live runs in 4 languages |
| 25 Dec | Bugs found in live testing (opt-out, dates, city, language switching) | A test and a live re-run for each fix |
| 25–26 Dec | Deployment, docs, logo, sidebar UI | Live checks in an incognito browser |
| 26 Dec | Refactor (shared constants, dead code removed) | Golden replies for all 300 samples identical before and after, eval, tests |
| 26 Dec | Dark mode, ops copilot, UI polish | Unit tests for masking and the promise check, screenshots of every page in both themes |

No secrets were shared with the AI or committed to the repo.

## More docs

[How it works (code walkthrough)](docs/how-it-works.md) · [Architecture](ARCHITECTURE.md) · [Discovery](docs/discovery.md) · [Eval report](docs/eval-report.md) · [Walkthrough notes](docs/walkthrough.md)
