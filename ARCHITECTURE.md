# nudgeit architecture

One Next.js 16 app (TypeScript) on Render (Frankfurt) with Supabase Postgres (London). The web pages, the API, the grader hooks, the Telegram webhook and the background worker all run in the same process. All state lives in Postgres, so a restart or a sleeping free-tier instance loses nothing.

## 1. System diagram

```mermaid
flowchart LR
  subgraph TMS["Dellivery TMS sandbox"]
    NDR[/"GET /v1/ndr (paginated)"/]
    WR[/"POST reattempt · address · payment-mode · rto · opt-out"/]
    PIN[/"GET /v1/pincodes/:pin"/]
    SHIP[/"GET /v1/shipments/:awb"/]
  end

  subgraph App["nudgeit (one Next.js process)"]
    W["Worker loop, every 15 s:<br/>poll NDRs · retry writes · reminders"]
    E["Conversation engine<br/>rules → Gemini fallback (masked)"]
    T["Reply templates<br/>+ no-promise guard"]
    S["send(): the single exit<br/>opt-out check · promise check"]
    C["TMS client<br/>28/min limiter · backoff · Idempotency-Key"]
    OB[("writebacks outbox")]
  end

  subgraph Channels
    WEB["Web chat (WhatsApp-style)"]
    TG["Telegram bot"]
    EV["Grader hooks /api/eval/*"]
  end

  OPS["Ops console<br/>list · takeover · timeline · metrics · settings"]
  DB[("Postgres (Supabase)")]
  LLM["Gemini Flash-Lite<br/>(masked text → JSON only)"]

  NDR --> C --> W --> E
  WEB & TG & EV --> E
  E -. "only if rules can't read it" .-> LLM
  E --> T --> S --> WEB & TG
  E -- "confirmed outcome" --> OB --> C --> WR
  C --> PIN & SHIP
  App <--> DB
  OPS <--> DB
```

## 2. Life of a message (the grader path)

```mermaid
sequenceDiagram
  participant G as Grader / customer
  participant API as /api/eval/.../messages
  participant L as Per-conversation lock
  participant E as Engine
  participant O as Outbox (writebacks)
  participant T as TMS

  G->>API: {"text": "haan"}
  API->>L: acquire (double-tap "yes" waits here)
  L->>E: state + message
  E->>E: STOP? abuse? promise bait? → intent, slots
  E->>O: insert row, key = sha256(awb|ndr|action|payload) (unique)
  O->>T: POST with Idempotency-Key (retry 5xx/timeouts, same key)
  alt response lost after commit
    T--xO: 500 / timeout
    O->>T: GET /v1/shipments/:awb (reconcile)
  end
  O-->>E: ok (or retryable → worker retries later)
  E-->>API: replies (templated, guarded, in the customer's language)
  API-->>G: {"messages": [{"text": "Ho gaya ✅ ..."}]}
```

The hook returns only **after** the TMS write has finished, as the brief requires.

## 3. Data model

```mermaid
erDiagram
  tenants ||--o{ ndrs : "synced from"
  ndrs ||--o| conversations : "one chat per NDR"
  conversations ||--o{ messages : has
  conversations ||--o{ writebacks : "TMS writes"
  conversations ||--o{ timeline_events : "per-shipment timeline"
  conversations ||--o{ llm_calls : "cost tracking"
  tenants ||--o{ opt_outs : ""
  tenants ||--o{ tms_calls : "integration health"

  tenants {
    text id PK "sha256(api key)"
    text api_key_enc "AES-256-GCM"
    bool poll_enabled
    bool auto_contact
    timestamptz last_polled_at
  }
  ndrs {
    text ndr_id PK
    text awb
    text brand
    text reason_code
    text courier_remark
    int cod_amount
    text phone
    jsonb address
    text preferred_language
  }
  conversations {
    uuid id PK
    text ndr_id UK
    text channel "web|telegram|eval"
    jsonb state "engine state"
    text stage
    text lang
    bool takeover
    text outcome_action
    timestamptz next_nudge_at
    timestamptz resolved_at
  }
  messages {
    bigint id PK
    uuid conversation_id
    text direction "in|out"
    text sender "customer|agent|ops"
    text body
  }
  writebacks {
    bigint id PK
    text idempotency_key UK
    text action
    jsonb payload
    text status "pending|retrying|succeeded|failed"
    int attempts
    timestamptz next_retry_at
  }
  timeline_events {
    bigint id PK
    text awb
    text type
    text actor
    jsonb detail
  }
  opt_outs {
    text tenant_id PK
    text awb PK
    text phone_hash
  }
  brand_settings {
    text brand PK
    text tone
    text_arr allowed_actions
    text_arr languages
    text ops_contact
  }
  llm_calls {
    bigint id PK
    uuid conversation_id
    int input_tokens
    int output_tokens
    int latency_ms
  }
  tms_calls {
    bigint id PK
    text method
    text path
    int status
    int attempt
    bool replay
  }
```

**Conversation state** (`conversations.state`, JSON) holds:
- the stage: `awaiting_details` → `awaiting_confirmation` → `resolved`, or `closed` / `opted_out` / `needs_human`
- the customer's current language
- the pending proposal and the confirmed outcome
- a draft of the date, slot and address collected so far
- counters for unclear turns and address asks, and whether the reminder was sent

**Guarantees enforced by the database:**
- `writebacks.idempotency_key` is unique: one intent, one write.
- `conversations.ndr_id` is unique: one chat per NDR.
- `ndrs.ndr_id` is the primary key, so polling can't create duplicate NDRs.

## 4. Key mechanisms

| Concern | Mechanism | Where |
|---|---|---|
| Rate limit (30/min) | Sliding window at 28/min per key; priority order: writes, then reads, then polling; pauses on 429 `Retry-After` | `src/lib/tms/limiter.ts` |
| Flaky TMS | 5 attempts, exponential backoff + jitter, 8 s per-attempt timeout, 25 s budget; a POST without a key is never retried | `src/lib/tms/client.ts` |
| Pagination | `iterateNdrs()` follows `next_page` until `null` | `src/lib/tms/client.ts` |
| Idempotent writes | Deterministic key (the note is excluded from it); outbox row written before the call; lost response → re-read the shipment; worker retries `retrying` rows with the same key | `src/lib/tms/writeback.ts`, `src/lib/service/conversations.ts` |
| No double booking | Per-conversation lock, plus the unique key, plus one re-attempt per NDR (a different second slot goes to ops) | `src/lib/service/lock.ts`, `executeWrite()` |
| Language | Script detection (Devanagari / Tamil), plus Hinglish vs English word lists with loanwords ignored; switches on every message | `src/lib/agent/lang.ts` |
| Dates | IST; today to +3 days; Sunday → next allowed day; a slot that has ended today is not offered | `src/lib/agent/dates.ts` |
| PII | Gemini sees masked text (`<PHONE_1>`, `<NAME_1>`, digits masked) and returns JSON only; logs are masked; the UI shows the last 4 phone digits; TMS keys are encrypted at rest | `src/lib/agent/mask.ts`, `llm.ts` |
| Promises | Templates are reviewed; `findPromise()` (4 languages) runs on every agent and ops message | `src/lib/agent/guard.ts` |
| Opt-out | STOP beats every state; TMS opt-out + local `opt_outs` row; `send()` refuses to message opted-out shipments | `engine.ts`, `send()` |
| No reply | One reminder, then `needs_human`; a late reply resumes the agent; grader conversations get no timers | `src/lib/service/worker.ts` |

## 5. Trade-offs

| Chose | Over | Why |
|---|---|---|
| Rules first, LLM fallback, templated replies | LLM writes the replies | Promises and PII are hard constraints. Templates can be reviewed in 4 languages. ~0 cost and fast replies. Cost: rigid phrasing, and new phrasings need rules or the fallback. |
| Confirm before every write | Act on the first parse | A wrong write means a courier penalty. One extra "yes" costs ~10 seconds. |
| Outbox + in-process worker | A queue (Redis, pg-boss) | Same guarantees for a single instance with less to run. Scaling to several instances would need `SELECT … FOR UPDATE SKIP LOCKED` on the outbox (the schema already allows it). |
| In-memory per-conversation lock | Database advisory locks | Fine for one Render instance. The unique idempotency key is the cross-instance backstop. |
| Polling as the source of truth | Webhooks | The client said the webhook drops events. Polling every 5 min fits the 30-minute contact target. |
| Opt-out per shipment | Per phone number | Matches the TMS `opted_out` flag and our STOP wording. All sandbox NDRs share one phone number, so per-phone blocking would silence every customer. |
| Web chat + Telegram | WhatsApp Business API | Meta template approval takes days. The channel is one adapter (`deliverToChannel`). |
| One Next.js app | Separate frontend, API and worker | One deploy, one set of environment variables, one place to debug, within the 5-day budget. |
