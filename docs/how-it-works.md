# How nudgeit works: a walkthrough of the code

A plain-language tour of the key parts, with where each one lives in the code.
Read it top to bottom once. After that, each section stands on its own.

---

## 1. The one-minute version

A courier fails to deliver a cash-on-delivery order. That failure is called an **NDR** (non-delivery report). nudgeit:

1. picks up the NDR from the courier's system (the **TMS**),
2. messages the customer in their language and asks what to do,
3. reads the fix back and waits for a "yes",
4. writes the fix to the TMS **exactly once**,
5. hands the chat to a human if needed.

All of this runs in **one Next.js app**: pages, API routes and a background worker. The data lives in **Postgres** (Supabase).

```mermaid
flowchart LR
    TMS[("Courier TMS")]
    subgraph App["nudgeit (one Next.js app on Render)"]
        W["Worker<br/>every 15 s"]
        E["Agent engine<br/>(rules first)"]
        S["send()<br/>safety checks"]
        O["Write-back<br/>(exactly once)"]
        UI["Ops console"]
    end
    DB[("Postgres")]
    C(("Customer<br/>web chat / Telegram"))
    G["Gemini<br/>(masked text only)"]

    TMS -- new NDRs --> W
    W --> E
    C -- message --> E
    E -. only if rules can't read it .-> G
    E --> S --> C
    E -- confirmed fix --> O --> TMS
    App <--> DB
    UI <--> DB
```

---

## 2. Map of the code

| Folder / file | What's inside |
|---|---|
| `src/instrumentation.ts` → `src/lib/boot.ts` | Runs once when the server starts: database migrations, TMS setup, Telegram webhook, starts the worker |
| `src/lib/agent/` | **The brain.** Pure logic, no database calls: `engine.ts` (decides what to do), `extract.ts` (reads dates, addresses, yes/no), `lang.ts` (detects language), `templates.ts` (every reply, in 4 languages), `guard.ts` (blocks promises), `mask.ts` (hides personal data), `llm.ts` (Gemini fallback) |
| `src/lib/tms/` | **Talking to the courier system:** `client.ts` (retries, pagination), `limiter.ts` (max 28 calls/min), `writeback.ts` (exactly-once writes) |
| `src/lib/service/` | **Glue between the brain, the database and the outside world:** `conversations.ts` (start a chat, handle a message, send, write), `worker.ts` (background jobs), `lock.ts`, `channels.ts` (Telegram), `ops.ts` (console queries and metrics) |
| `src/lib/db/schema.ts` | The 10 database tables |
| `src/lib/agent/types.ts` | Shared lists (languages, slots, reasons, actions, stages). Types, zod checks and UI labels are all built from these, so a new language or action is added in one place |
| `src/app/api/` | HTTP endpoints: grader hooks, customer chat, Telegram webhook, ops console. Each one is thin: parse with zod (`src/lib/http.ts` helpers), call one service function, return JSON |
| `src/app/` (pages) | `/` home, `/try` demo, `/chat/[token]` customer chat, `/ops/*` ops console |
| `src/components/ui.tsx`, `src/lib/api-types.ts` | Shared UI pieces (cards, page header, inputs, status pills, labels, date formats). Page data types come straight from the server functions, so a page can't drift from its API |
| `tests/`, `scripts/eval.ts` | Unit tests (including a fake TMS that fails on purpose) and the 300-conversation eval |

**The key design idea:** the agent engine is a pure function. It gets the conversation so far plus the new message, and returns the new state and the replies. Whenever it needs the outside world (TMS, Gemini, pincode check), it calls a function it was handed, called a **port**. That's why the engine can be tested and evaluated on 300 chats without a database or network.

---

## 3. How the app starts

```mermaid
flowchart TD
    A["Server starts"] --> B["instrumentation.ts → boot()"]
    B --> C["Apply database migrations"]
    C --> D["Make sure an ops TMS account exists<br/>(creates a sandbox one if no key is set)"]
    D --> E["Register Telegram webhook<br/>(if a bot token is set)"]
    E --> F["startWorker(): run tick() every 15 s"]
```

File: `src/lib/boot.ts`. Each step is wrapped in try/catch, so one failure (e.g. Telegram down) doesn't stop the app from starting.

---

## 4. The journey of one failed delivery

```mermaid
flowchart TD
    A["Courier fails delivery<br/>→ NDR in the TMS"] --> B["Worker polls TMS<br/>(every 5 min, all pages)"]
    B --> C["ingestNdr(): save in ndrs table<br/>(skip if ndr_id already saved)"]
    C --> D["startConversation()<br/>opening message for that reason,<br/>in the customer's language"]
    D --> E{"Customer replies?"}
    E -- "no, 30 min" --> F["One reminder"]
    F --> G{"Replies now?"}
    G -- "no, 60 min" --> H["Hand to ops desk<br/>(Needs human)"]
    G -- yes --> I
    E -- yes --> I["Agent understands the reply<br/>(new slot / address / prepaid / return)"]
    I --> J["Reads it back:<br/>'Re-delivery on Monday morning, correct?'"]
    J --> K{"Customer says yes?"}
    K -- "no / correction" --> I
    K -- yes --> L["Write to TMS exactly once"]
    L --> M["Confirm to customer + timeline entry<br/>→ Resolved"]
    E -- "STOP (any time)" --> N["Opt out in TMS,<br/>never message again"]
```

- The **opening is reason-specific.** "Not reachable" asks for a day and time. "Address issue" asks for the house number or landmark. "COD not ready" offers prepaid. See `openingMessages()` in `engine.ts`.
- **Every step is a timeline event** in the `timeline_events` table. The ops conversation page shows it as the shipment's history.

---

## 5. What happens with one customer message

This is the most important path. It's the same for web chat, Telegram and the grader.

```mermaid
flowchart TD
    A["Message arrives<br/>(chat API / Telegram / grader)"] --> B["handleCustomerMessage()<br/>takes the lock for this conversation"]
    B --> C["Save message, mark first reply time"]
    C --> D{"Ops has taken over?"}
    D -- yes --> D1["Agent stays quiet.<br/>Ops will answer."]
    D -- no --> E["engine.handleMessage()"]
    E --> F["Save new state + stage"]
    F --> G["For each reply: send()"]
    G --> H["Return replies<br/>(after any TMS write is done)"]
```

### Inside `engine.handleMessage()`: the order of checks matters

```mermaid
flowchart TD
    A["Message text"] --> B["Detect language<br/>(follow the customer's switch)"]
    B --> C["Rules read the message:<br/>STOP? abuse? human? discount bait?<br/>yes/no? date? slot? address? prepaid? return?"]
    C --> D{"STOP?"}
    D -- yes --> D1["Opt out in TMS → confirm once → done"]
    D -- no --> E{"Rules found nothing?"}
    E -- yes --> E1["Ask Gemini with MASKED text<br/>→ JSON intent only"]
    E -- no --> F
    E1 --> F{"Abuse?"}
    F -- yes --> F1["Close politely"]
    F -- no --> G{"Wants a human?"}
    G -- yes --> G1["Needs human"]
    G -- no --> H{"Asks for refund / discount?"}
    H -- yes --> H1["Politely say no, no promises"]
    H -- no --> I{"Waiting for a yes?"}
    I -- "yes" --> I1["Execute → TMS write"]
    I -- "no" --> I2["Ask again for details"]
    I -- "new details" --> J["Treat as a correction"]
    I -- "not waiting" --> J
    J --> K["Collect details:<br/>date + slot / address / prepaid / return"]
    K --> L{"Complete and valid?"}
    L -- yes --> L1["Read it back, wait for yes"]
    L -- no --> L2["Ask for what's missing"]
    K -- "3 unclear messages" --> M["Needs human"]
```

Points worth knowing:

- **STOP is checked first,** before anything else and in every state, even after a chat is resolved.
- **Rules first, Gemini last.** Gemini is only called when the rules found nothing at all. In the 300-chat eval that happened 0 times.
- **Nothing is written until the customer says yes.** The fix sits in `state.pending` while the agent waits for the yes.
- **Date rules:** only today to 3 days ahead, never Sunday, and a slot that has already passed today can't be booked (`dates.ts`).
- **Address rules:** house/street, landmark and a 6-digit pincode are all needed. The pincode is checked with the TMS for serviceability *before* the read-back.
- **Brand rules (G2):** each brand has a tone, allowed actions and languages (`/ops/settings`). If a brand doesn't allow, say, returns, `propose()` refuses it.

### The conversation stages

```mermaid
stateDiagram-v2
    [*] --> awaiting_details: opening sent
    awaiting_details --> awaiting_confirmation: fix captured, read back
    awaiting_confirmation --> resolved: customer says yes and TMS write OK
    awaiting_confirmation --> awaiting_details: no / correction
    awaiting_details --> needs_human: asked for human, 3 unclear, or no reply
    awaiting_details --> closed: abuse
    needs_human --> awaiting_details: ops hands back, or customer replies after no-reply handoff
    awaiting_details --> opted_out: STOP
    awaiting_confirmation --> opted_out: STOP
    resolved --> opted_out: STOP
```

---

## 6. Writing to the TMS exactly once (no double booking)

The TMS is unreliable on purpose: it times out, rate-limits, returns 500s, and sometimes **does the write but loses the response**. A naive retry would book the re-delivery twice. nudgeit uses **four layers of protection**:

| # | Protection | Where | What it stops |
|---|---|---|---|
| 1 | **Lock per conversation:** messages for one chat are handled one at a time | `lock.ts` → `withLock()` | Customer taps "yes" 3 times quickly → still 1 write |
| 2 | **Same request = same key:** the `Idempotency-Key` is a hash of AWB + NDR + action + details, so a retry sends the same key and the TMS ignores the duplicate | `client.ts` → `idempotencyKey()` | Retries after a timeout creating a second booking |
| 3 | **Outbox row saved before calling the TMS,** with a unique key in the database | `conversations.ts` → `executeWrite()`, table `writebacks` | Losing track of a write if the server restarts mid-call |
| 4 | **If the TMS keeps failing, re-read the shipment** to see if the write actually happened | `writeback.ts` → `performWrite()` + `alreadyApplied()` | "Succeeded but the response was lost" |

Plus one business rule: **only one re-attempt per NDR.** If a *different* re-attempt is already booked, the agent refuses and logs `DOUBLE_BOOKING_PREVENTED` (only ops can override).

```mermaid
sequenceDiagram
    participant A as Agent
    participant DB as Postgres (writebacks)
    participant T as TMS

    A->>DB: Already succeeded with this key?
    DB-->>A: No
    A->>DB: Insert row (status = pending, unique key)
    A->>T: POST reattempt + Idempotency-Key
    T--xA: Timeout (write happened, response lost)
    A->>T: Retry, same key (backoff + jitter)
    T--xA: 500
    A->>T: GET shipment: is the new date already there?
    T-->>A: Yes
    A->>DB: status = succeeded (reconciled)
    A-->>A: Tell customer "Done ✅"
    Note over A,T: If the TMS is fully down: status = retrying,<br/>the worker tries again later with the SAME key
```

---

## 7. The TMS client: rate limit, retries, pages

File: `src/lib/tms/client.ts` and `limiter.ts`.

```mermaid
flowchart LR
    R["Any TMS call"] --> L["Rate limiter<br/>max 28/min per API key<br/>writes go first"]
    L --> H["HTTP call<br/>8 s timeout"]
    H --> Q{"Result"}
    Q -- "2xx" --> OK["Return data"]
    Q -- "4xx (bad date, not serviceable…)" --> DE["Domain error:<br/>don't retry, tell customer"]
    Q -- "429" --> W["Wait Retry-After"] --> H
    Q -- "5xx / timeout" --> B["Wait: exponential backoff<br/>+ random jitter"] --> H
```

- **Rate limit:** the TMS allows 30 calls a minute, and we use 28 to leave room. Calls queue by priority: writes first, then reads for a live chat, then background polling.
- **Retries:** only for errors that might go away (5xx, timeouts, 429). There's a time budget, so a customer is never left waiting forever.
- **Pagination:** `iterateNdrs()` follows `next_page` until it's empty, so all 2,000 NDRs are read.

---

## 8. The background worker

File: `src/lib/service/worker.ts`. It runs every 15 seconds inside the same server. All its state is in Postgres, so a restart loses nothing.

```mermaid
flowchart TD
    T["tick() every 15 s<br/>(skips if the last tick is still running)"] --> A["1. Retry TMS writes that are due<br/>(same idempotency key)"]
    A --> B["2. No-reply nudges<br/>30 min → one reminder<br/>60 min more → hand to ops"]
    B --> C["3. Poll the TMS for new NDRs<br/>(every 5 min)"]
    C --> D{"First poll ever?"}
    D -- yes --> D1["Backfill: save the backlog,<br/>message nobody"]
    D -- no --> D2["New NDR from the last hour<br/>→ start a conversation"]
```

- The times are settings (`REMINDER_AFTER_SECONDS`, `HANDOFF_AFTER_SECONDS`). The live demo uses shorter ones so you can see it happen.
- Grader conversations are **never** nudged, so a slow test script can't get a surprise reminder.
- This is why the app runs on an always-on server (Render) and not serverless.

---

## 9. Safety: STOP, no promises, no personal data to AI

### STOP
- Saved in the `opt_outs` table **and** written to the TMS.
- Every outgoing message goes through one function, **`send()`**. It checks opt-out first. Agent replies, reminders, ops messages and Telegram all use it, so there's no way around it.

### No refund / discount / free-delivery promises
- Replies come from fixed, reviewed templates (`templates.ts`), so the AI never writes customer text.
- As a last line of defence, `guard.ts` → `findPromise()` scans **every** outgoing message, including ops messages, in English, Hinglish, Hindi and Tamil. A promise is blocked and logged.

### No personal data to Gemini or in logs

```mermaid
flowchart LR
    A["'Flat 302, near Shiv Mandir,<br/>560038, call 9876543210'"] --> B["maskForLlm()"]
    B --> C["'Flat &lt;NUM_1&gt;, near Shiv Mandir,<br/>&lt;NUM_2&gt;, call &lt;PHONE_3&gt;'"]
    C --> D["Gemini<br/>returns JSON only"]
    D --> E["unmask() puts the real<br/>values back locally"]
```

- Names, phone numbers, emails, pincodes and house numbers become placeholders before anything leaves the server (`mask.ts`).
- Logs use `maskForLog()`, and the ops console shows only the last 4 phone digits.

---

## 10. The ops console

| Page | What it does | Code |
|---|---|---|
| `/ops` | Live list (refreshes every 5 s). Sidebar queues: all, needs human, in progress, resolved, closed, not contacted. Filters by reason, language, search | `ops/page.tsx`, `service/ops.ts` → `listForOps()` |
| `/ops/c/[id]` | Chat, shipment details, TMS writes, timeline. **Take over** (agent goes quiet), send messages (promise guard applies), apply a TMS outcome by hand (same exactly-once path) | `setTakeover()`, `opsSendMessage()`, `opsApplyOutcome()` |
| `/ops/metrics` | Money saved, contacted / resolved / rescued %, time to resolve, ₹ per rescue, charts | `service/ops.ts` → `metrics()` |
| `/ops/settings` | Per-brand tone, allowed actions, languages | `service/brands.ts` |

Across the console: light / dark / system theme (sidebar), toasts for every action, `/` jumps to search, and **⌘K** opens the copilot.

### The ops copilot

A chat panel for the ops team. It answers from live data through five **read-only** tools, so it can look things up but never change anything.

```mermaid
flowchart LR
    Q["Ops question<br/>(+ the conversation on screen)"] --> G["Gemini with 5 read-only tools"]
    G -->|"get_overview · get_metrics<br/>find_conversations · get_conversation<br/>get_stuck_writes"| T["Tool runs on our server"]
    T --> M["Mask names, phones,<br/>addresses, pincodes"]
    M --> G
    G --> A["Answer"]
    A --> D{"Has a draft reply?"}
    D -->|yes| P["Promise guard<br/>(refund / discount / free delivery)"]
    P -->|clean| U["Shown with 'Use this reply'"]
    P -->|promise found| X["Draft dropped, ops told why"]
    D -->|no| S["Shown, with AWBs linked<br/>and what it looked at"]
```

- **Privacy:** the tool results are masked before they go to Gemini: known names and address parts, then phones, emails and pincodes, and house numbers inside customer messages. Dates and slots stay, so summaries still make sense.
- **Drafts:** written in the conversation's language. The customer's first name is filled in on our server, after the AI. "Use this reply" puts the draft in the reply box; a person still reads and sends it, through the same promise guard.
- **Cost:** copilot calls are logged with `purpose = 'copilot'`, so they never inflate cost per rescue. Metrics shows them on their own line.
- **No AI?** If Gemini isn't configured or doesn't answer, the panel shows the live queue numbers instead.
- Code: `service/copilot.ts` (tools, masking, loop), `app/ops/copilot.tsx` (panel), `api/ops/copilot/route.ts`.

---

## 11. The grader endpoints

```mermaid
sequenceDiagram
    participant G as Grader
    participant API as /api/eval/...
    participant TMS

    G->>API: POST /conversations {awb, tms_api_key}
    API->>TMS: find the NDR for this AWB (with that key)
    API-->>G: {conversation_id, messages:[opening]}
    G->>API: POST /conversations/{id}/messages {text}
    API->>API: handleCustomerMessage() (same path as real chats)
    API->>TMS: write-back, if the customer confirmed
    API-->>G: {messages:[replies]} (only after the write is done)
```

They live in `src/app/api/eval/`. They use exactly the same code as real customers. The only difference is the channel, `eval`, which also turns off the reminder timers.

---

## 12. Questions you'll probably be asked

| Question | Short answer | Where |
|---|---|---|
| How do you prevent double booking? | Lock per chat, the same idempotency key on retries, an outbox row saved before the call, re-reading the shipment when the response is lost, and one re-attempt per NDR | Section 6, `executeWrite()` |
| What if the TMS is down? | Retry with backoff. If it's still down, tell the customer it's being processed and the worker retries with the same key | `performWrite()`, `retryWrites()` |
| Why rules first, not just an LLM? | Faster, free, predictable, testable. Gemini only for odd phrasing, and it never writes replies | `engine.ts` → `llmSignals()` |
| How is personal data protected? | Masked before Gemini and in logs; the console shows the last 4 digits | `mask.ts` |
| How do you stop promises? | Templates only, plus a 4-language guard on every outgoing message | `guard.ts`, `send()` |
| How does STOP work everywhere? | Checked first in the engine, plus `send()` refuses opted-out customers | `engine.ts`, `send()` |
| What can the ops copilot do? Could it break something? | Answer questions from live data and draft replies. Its tools are read-only, it sees masked data, and drafts pass the promise guard and still need a person to send them | Section 10, `copilot.ts` |
| How does dark mode work without `dark:` everywhere? | The neutral colour scale is mirrored under a `.dark` class, so cards, text and borders flip together. A script in `<head>` applies the theme before first paint, so there's no flash | `globals.css`, `lib/theme.ts` |
| How do you know it works? | 39 unit tests, a chaos fake TMS, the 300-chat eval (300/300), live runs in 4 languages | `tests/`, `scripts/eval.ts` |
| How is cost per rescue calculated? | (Gemini tokens × price + ₹0.12 per conversation) ÷ rescued shipments. Savings = rescued × ₹175 return cost − spend | `metrics()` |
| Why Render and not Vercel? | The worker needs an always-on process. The lock and rate limiter assume one server | Section 8 |
| What would break at scale? | The in-memory lock and limiter assume one server. With several, move them to Postgres advisory locks or Redis. Polling would move to TMS webhooks | `lock.ts`, `limiter.ts` |
| What next? | WhatsApp Business API, outbound voice calls for non-replies, tracking whether rescued orders actually get delivered | README |
