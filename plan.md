# Dellivery NDR Rescue: Plan

> India AI Open, Round 2, FDE Build. **Deadline: Sun 27 Dec 2026, 11:59 PM IST.** We aim to submit by **8 PM Sunday**.
> Principle: **build what the client asked for, the way a real ops team would use it. Nothing extra.**

---

## 1. The problem in one paragraph

About 18% of COD orders fail on the first delivery attempt (an NDR). Today a 40-person desk calls customers from a spreadsheet, reaches only ~35%, and every failure that turns into a return (RTO) costs the brand ₹150–200. We build an agent that messages each customer on a WhatsApp-style chat **within minutes**, in **their language** (English, Hinglish, Hindi, Tamil), fixes the problem (new slot, corrected address, pay online, or confirm a return), **writes it back to the TMS exactly once**, and lets the ops desk watch and take over any chat.

**Submission blurb (draft, 3 lines):**
1. A multilingual WhatsApp-style agent (EN / Hinglish / हिन्दी / தமிழ்) that contacts every failed-COD customer and captures a new slot, a pincode-checked address, a prepaid switch or a return.
2. A reliable TMS integration: rate-limited, retried, paginated, with idempotent write-backs, so there are no double reschedules even when the TMS fails. Every action is on a shipment timeline.
3. A simple ops console with filters, conversation view, human takeover and metrics (rescued %, time to resolve, ₹/rescue), plus PII masking, a no-promises guard, STOP opt-out and an eval on 300 sample chats.

---

## 2. What the client told us (brief + kick-off call)

| Need | Source | How we meet it |
|---|---|---|
| Contact within 30 min, in their language | Ritu | Poll the TMS every minute; message immediately; replies in the customer's language and script |
| Poll, because the webhook drops events; 30 req/min; random 500s | Karan | TMS client with a rate limiter, retries and pagination |
| **Idempotency-Key or the courier gets double-booked** | Karan | Same key on every retry + our own "only one reschedule" check |
| Address needs house no + landmark + pincode; check the pincode first | Fatima / Karan | Ask for all three, verify via `/v1/pincodes` before writing |
| Abusive customers → end politely | Fatima | Polite close, no write-back, ops contact shared |
| "Never ordered" → if they insist, mark RTO, don't fight | Ritu | Confirm once → RTO |
| COD not ready → switch to prepaid; **never offer discounts** | Ritu | Prepaid switch, TMS payment link shared; no-promise guard |
| No reply → **one** reminder → hand to ops | Ritu | One reminder, then "Needs human" in the console |
| STOP → opt-out endpoint, never message again | Karan / Legal | Opt-out call + block all further messages |
| No phone numbers or addresses sent to the AI | Legal | Mask PII before any LLM call and in logs |
| Desk sees every chat, can jump in; I see rescued count and **₹/rescue (≤ ₹10)** | Ritu | Ops console: queue, chat view, takeover, metrics |
| Re-attempt: today to +3 days, no Sunday, morning/afternoon/evening | Brief | Date rules in IST; Sunday → offer Monday |

**Success in 4 weeks (client's numbers):** RTO 31% → below 24%, re-attempt success above 70%, median time to resolve under 2 hours.

---

## 3. What the data and the sandbox showed

**2,000 NDRs (all COD):** not reachable 757, address issue 462, future delivery 270, refused 266, COD not ready 245. Preferred language: hi 675, *none* 613, en 452, ta 260.

**300 sample chats (gold outcomes):** reattempt 97, address_update 55, prepaid 31, rto 26, no_reply 21, close_politely 20, redirect 18, no_promise 17, opt_out 15. Languages: en 94, hinglish 88, hi 69, ta 49.

Typical flow: **customer states the issue → agent confirms back → customer says "yes" → write to TMS.**
Examples: *"Main ghar pe nahi tha, parso subah theek hai"* → reattempt +2 days, morning. *"Address galat hai… pincode 41102"* → reject (5 digits) → *"Sorry, 411021 hai"* → address update.

**Things the sandbox does (tested live):**
- Pagination: 50 per page, `next_page: null` at the end.
- Bad requests return clear errors: `SUNDAY`, `BAD_DATE` (outside today…+3), `NOT_SERVICEABLE`.
- `/v1/pincodes/{pin}` returns `{valid, serviceable}`; `999999` is valid but not serviceable.
- Same `Idempotency-Key` sent twice → `idempotent-replay: true`, no duplicate.
- ⚠️ **Without a key (or with a new key), a second reschedule is accepted and shows up twice in the timeline.** The TMS will not protect us, so we must.
- `POST /v1/sandbox/ndr` creates a fresh NDR, which is handy for demos.

**Traps to handle:** "stop wasting my time" is abuse, not opt-out. Today+2 can be a Sunday. Invalid pincodes must be rejected before writing.

---

## 4. Scope

**In:** M1–M6 from the brief, G1 (eval + ₹/rescue), G2 (brand config), bonuses: Hindi/Tamil script replies, pincode check, voice call for non-repliers, Telegram bot.

**Out (written in discovery.md):** real WhatsApp Business API (needs Meta approval; a web chat + Telegram show the same flow), collecting payments ourselves, courier routing, refunds/cancellations, languages beyond the four.

---

## 5. Tech stack (kept small on purpose)

| Part | Choice | Why |
|---|---|---|
| App | **One Next.js app (TypeScript)**: pages + API routes + a background worker | One codebase, one deploy, easy to explain |
| Database | **Supabase (Postgres)** via **Drizzle ORM** | Free, hosted, has a table viewer for debugging |
| LLM | **Gemini (free tier)**, used only when rules can't understand a message | Cheap; works even if Gemini is slow or rate-limited |
| UI | **Tailwind + shadcn/ui** | Clean, classic components |
| Dates | `date-fns` + `@date-fns/tz` (Asia/Kolkata) | Correct "today…+3, no Sunday" in IST |
| Validation | **Zod** | Check TMS responses, API inputs, LLM output |
| Telegram (bonus) | **grammY** | Simple bot library |
| Voice (bonus) | Browser speech (speak + listen) in `hi-IN`, `ta-IN`, `en-IN` | Free; works live in Chrome |
| Tests | **Vitest** + a small fake TMS that throws errors | Proves no double writes |
| Hosting | **Render** (free web service) + **Supabase** + free uptime pinger | Pinger keeps Render awake and Supabase active |

**Background worker:** a simple loop inside the app (every 30 s) that polls new NDRs, sends due reminders, and retries pending TMS writes. All state lives in the database, so a restart loses nothing.

**Hosting notes:** Render's free plan sleeps after ~15 min idle and Supabase's free plan pauses after a week without activity. A free pinger (UptimeRobot / cron-job.org) calls `/api/health` (which also queries the DB) every 5 minutes, keeping both alive until 31 Jan. Connect with Supabase's **session pooler** URL (works over IPv4 from Render).

---

## 6. How it works

### 6.1 Architecture

```mermaid
flowchart LR
  TMS["Dellivery TMS"] -- "poll every 60s / webhook" --> APP
  subgraph APP["Next.js app on Render"]
    ING["Ingest NDRs"] --> AGENT["Agent<br/>(rules → Gemini fallback)"]
    AGENT --> TC["TMS client<br/>(limit · retry · idempotent)"]
    WORKER["Worker loop<br/>reminders · retries · polling"]
    OPS["Ops console"]
    CHAT["Customer chat"]
  end
  CHAT <--> AGENT
  TG["Telegram"] <--> AGENT
  TC --> TMS
  APP <--> DB[("Supabase Postgres")]
  AGENT -. "masked text only" .-> LLM["Gemini"]
```

### 6.2 Conversation flow (one chat)

```mermaid
stateDiagram-v2
  [*] --> Waiting: first message sent (based on failure reason)
  Waiting --> Waiting: off-topic / discount ask / missing details / bad pincode
  Waiting --> Confirming: details captured & valid
  Confirming --> Waiting: customer says no / corrects
  Confirming --> Resolved: customer says yes → TMS updated
  Waiting --> Reminded: no reply
  Reminded --> NeedsHuman: still no reply (voice call first, bonus)
  Waiting --> Closed: abuse → polite close
  Waiting --> OptedOut: STOP (from any state)
  Confirming --> OptedOut: STOP
```
Ops can **take over** any open chat (the agent goes quiet) and **hand it back**.

### 6.3 What the agent does per failure reason

| Reason | First message asks | Outcome → TMS write |
|---|---|---|
| Not reachable | "We missed you. When should we come? (today to +3 days, morning/afternoon/evening)" | reattempt → `POST /reattempt` |
| Future delivery | "Which day and time suits you?" | reattempt |
| Address issue | Based on the courier remark: house no / landmark / pincode | address → pincode check → `POST /address` |
| COD not ready | "Pay online instead? Or pick a new time when cash is ready" | prepaid → `POST /payment-mode`, share payment link |
| Refused / not ordered | "Can you tell us why? If you didn't order it, we can return it" | rto → `POST /rto` |

Any time: **STOP** → `POST /opt-out` + one confirmation, then silence. **Abuse** → polite close, ops contact, no write. **Discount/refund ask** → "we can't offer that", re-offer slot or return. **Off-topic** → steer back.

### 6.4 Understanding messages (rules first, Gemini second)
1. **Detect language:** Tamil script → Tamil; Devanagari → Hindi; Roman script with Hindi words (haan, nahi, kal, parso, subah…) → Hinglish; else English. Reply in the same language and script.
2. **Rules per language** catch: STOP, abuse words, discount/refund words, yes/no, dates (aaj/kal/parso, आज/कल/परसों, இன்று/நாளை, weekdays), slots (subah/सुबह/காலை…), 6-digit pincode, landmark ("near X", "X ke paas", "X के पास", "X அருகில்"), prepaid words (online/UPI/link), refusal words.
3. **Only if the rules aren't sure** → Gemini extracts JSON from **masked** text (no name, phone, address or pincode). If Gemini fails → ask the customer to clarify; after 2 failed tries → "Needs human".
4. **Validate:** date within today…+3 in IST, not Sunday (offer Monday instead), pincode valid + serviceable.
5. **Reply from written templates** in four languages. Gemini never writes customer messages, so no false promises and no wrong script.

### 6.5 TMS client (M2)
- **Rate limit:** max ~28 requests per minute per API key (a small token bucket), so we never hit 30.
- **Retries:** retry on 500s, timeouts and 429 (wait for `Retry-After`), up to 5 times with growing delays. Never retry other 4xx; turn `SUNDAY` / `BAD_DATE` / `NOT_SERVICEABLE` into a question for the customer.
- **Pagination:** follow `next_page` until null; skip NDRs we already have (`ndr_id` is unique).
- **Idempotent writes:**
  - Key = hash of (AWB + NDR id + action + details). It is saved in a `writebacks` table **before** calling the TMS and reused on every retry.
  - If the TMS loses the response, our retry with the same key gets a replay and no duplicate is created. If retries run out, we check `GET /shipments/{awb}` to confirm, and the worker keeps retrying later with the same key.
  - We allow **one** reschedule per NDR. If the customer changes their mind later, it goes to ops instead of a second automatic booking.

### 6.6 Timeline (M4)
Every event per shipment, in order: NDR received → messages in/out → outcome captured → customer confirmed → TMS write attempts (result, idempotency key) → TMS updated / reminder sent / handed to ops / opted out / takeover. The console also shows the TMS's own timeline next to ours.

### 6.7 Safety (M6)
- **PII masking:** names, phone numbers, addresses and pincodes are replaced with placeholders before any Gemini call and in all logs. Address parsing is rule-based, so addresses normally never leave our server.
- **No promises:** fixed templates plus a final check that blocks words like refund, discount, free or cashback (in all four languages).
- **STOP:** every outgoing message (agent, reminder, ops, Telegram, voice) passes through one `send()` function that refuses to message opted-out customers.

### 6.8 Data (Supabase tables)
| Table | Holds |
|---|---|
| `ndrs` | NDR events from the TMS (unique `ndr_id`) |
| `conversations` | one per NDR: state, language, channel, outcome, takeover flag, reminder time, timestamps |
| `messages` | every message in/out (customer / agent / ops) |
| `writebacks` | each TMS write: action, details, idempotency key (unique), status, attempts |
| `timeline_events` | per-AWB event log |
| `opt_outs` | opted-out customers |
| `brand_settings` | tone, allowed actions, languages per brand (G2) |
| `llm_calls` | tokens and cost per Gemini call (for ₹/rescue) |

---

## 7. Screens (classic, simple, clean)

**Style:** white background, one accent colour, plain readable tables, clear coloured status badges (Waiting, Confirming, Resolved, Needs human, Opted out, Closed), a simple top navigation bar. No clutter, no dark mode, no fancy animations. Fonts support Hindi and Tamil script.

| # | Screen | What's on it |
|---|---|---|
| 1 | **Login** | Simple ops login (demo credentials shown for judges) |
| 2 | **Conversations** (home) | Search by AWB; filters: status, reason, brand, language; table: AWB, customer (first name), brand, reason, language, status, last message, time since failure. Auto-refreshes every few seconds. |
| 3 | **Conversation detail** | Left: the chat, with a **Take over / Hand back** button and a message box. Right: shipment details, captured outcome, timeline. |
| 4 | **Metrics** | Number tiles: contacted, resolved, rescued %, median time to resolve, ₹ per rescue. One simple chart: outcomes by reason. |
| 5 | **Settings** | Brand settings (tone, allowed actions, languages) and a "Connect TMS key" field |
| 6 | **Customer chat** | WhatsApp-style phone chat: bubbles, quick-reply buttons (Morning / Afternoon / Evening, Yes / No), payment link card |
| 7 | **Demo page** | List of sample customers to "play as" + a "Create new test NDR" button + link to the voice call |

The eval results live in `docs/eval-report.md` (and as one small table on the Metrics page).

---

## 8. Test hooks (exact, from the brief)
Enabled when `ENABLE_EVAL_HOOKS=true`:
- `POST /api/eval/conversations` `{awb, tms_api_key}` → reads the NDR from the TMS with that key, starts the chat → `{conversation_id, messages:[{text}]}`
- `POST /api/eval/conversations/{id}/messages` `{text}` → processes the message, **finishes any TMS write first** → `{messages:[{text}]}`

---

## 9. Eval and cost (G1)
- A script replays all 300 sample chats through the real agent (against the fake TMS) and scores outcome + fields (date, slot, address, landmark, pincode, rejected pincode) per language. Target **≥ 95%**.
- We add ~40 extra tricky cases: Sunday dates, "no, make it evening", wrong pincode twice, lowercase "stop" vs "stop wasting my time", "👍" as yes, messages after the chat is closed.
- **₹ per rescued shipment** = (Gemini tokens × price + messages × channel price) ÷ rescued. Gemini free = ₹0 today; we also show the paid-price estimate. Most turns use rules, so the cost stays far below ₹10.

---

## 10. Bonuses
- **Hindi/Tamil script replies:** templates written in Devanagari and Tamil script.
- **Pincode check:** `/v1/pincodes` before every address write.
- **Voice call:** if there's no reply after the reminder, the demo page shows an "incoming call". The agent speaks in the customer's language and the customer answers by voice. It's the same agent and the same TMS write.
- **Telegram bot:** the same conversation on a real phone via a link (`t.me/<bot>?start=<code>`), with yes/no and slot buttons.

---

## 11. Docs we ship
- `docs/discovery.md` (M1, max 2 pages): users, today's process, metrics, scope / non-scope, risks.
- `README.md`: what it is, live links, demo login, how to run locally, env variables.
- `docs/eval-report.md`: accuracy and cost.
- `docs/walkthrough.md`: notes for the three walkthrough questions (below).

**Walkthrough prep:**
1. *Wrong reschedule role-play with Ritu:* apologise, show the timeline (what the customer said, what we confirmed, the one TMS write), fix it in the console, add the case to the tests, always show the full date in confirmations.
2. *Scoping trade-offs:* rules first vs LLM first, web chat + Telegram instead of the real WhatsApp API, one simple app.
3. *Week 1 of a real rollout:* start with 1–2 brands, measure contact time, reply rate by language, rescued %, zero double-bookings, opt-out compliance, ₹/rescue, and compare RTO against brands not on the pilot.

---

## 12. Schedule

| When | Build | Done when |
|---|---|---|
| **Fri 25 Dec evening** | Repo, Next.js app, Supabase tables, deploy to Render, pinger, discovery.md | Live URL works |
| **Fri night / Sat morning** | TMS client (limit, retry, pagination, idempotency) + fake TMS tests + NDR polling | Tests show no double writes |
| **Sat 26 Dec** | Agent: language detection, rules, templates (4 languages), Gemini fallback, test hooks, eval script | Eval ≥ 95% |
| **Sat evening** | Ops console (list, detail, takeover, metrics) + customer chat + timeline | Full demo works online |
| **Sun 27 Dec morning** | Reminder + voice call, Telegram, brand settings | Bonuses work live |
| **Sun afternoon** | Test the live URL in all 4 languages with a fresh TMS key, README, docs | Everything passes |
| **Sun by 8 PM** | **Submit** | ✅ |

If we fall behind, drop in this order: Telegram → voice call → brand settings screen (keep defaults in code).

---

## 13. What I need from you
1. **Gemini API key** (Google AI Studio, free). Put it in `.env` / Render, not in chat.
2. **Supabase** project (free). Share the connection string through `.env`, or create it and I'll guide you.
3. **GitHub** username (new public repo), a **Render** account, and an **UptimeRobot** or cron-job.org account.
4. **Telegram bot token** from @BotFather.
5. A Hindi/Tamil speaker to check the reply templates for 10 minutes, if you know one.

## 14. Small decisions (my default in brackets)
1. Reminder delay on the live demo? **[2 minutes, so testers can see it; 30 min in real use, configurable]**
2. After switching to prepaid, also book a re-attempt? **[No, one write only, plus share the payment link]**
3. Customer changes the slot after it's booked? **[Send to ops, no second automatic booking]**
4. First message when language is unknown? **[English]**
5. Auto-message all 2,000 sandbox NDRs? **[No, only new ones + a "Contact" button in the console]**
