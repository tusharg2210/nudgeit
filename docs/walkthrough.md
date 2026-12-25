# Walkthrough notes

## 1. Demo path (5 minutes)
1. **Home → "Try it as a customer".** Pick *Address issue*, *Hinglish*. A real NDR is created in the sandbox TMS and the agent opens with a message specific to that reason.
2. Reply with a wrong pincode (5 digits). The agent asks again. Then send a full address with a pincode the TMS doesn't serve; it says so and does not write. Then send a good one, say "haan", and see "Ho gaya ✅".
3. **Ops console** (ops@dellivery.demo / nudgeit-demo): the conversation is at the top. Open it and show:
   - the timeline (NDR received → understood → pincode checked → TMS updated), and
   - the TMS update card with its idempotency key.
4. **Take over**, then type "we'll give you 10% off". It is blocked. Type a normal message, then hand back.
5. **Metrics**: rescued %, time to rescue, ₹ per rescue, TMS errors auto-retried.
6. **Telegram**: open @nudgeitnowbot, `/start`, reply in Tamil. Same agent, same guard.

## 2. Role-play: "the agent booked the wrong day" (to Ritu)
> **Ritu:** A customer says she asked for Saturday and the courier came Friday. Your bot did this.

**1. Acknowledge, and look at the facts before defending.** "I'm sorry. Let me pull it up now." Open the conversation and read out the timeline. Every message is there, plus what the agent understood, the exact read-back the customer saw, and the TMS write with its time.

**2. Two ways it can have happened, and the record shows which:**
- **The agent misread her and she said yes to the wrong read-back** (e.g. "Saturday" read as "kal" late at night). Then it's our bug. Say so plainly: the read-back said Friday and she agreed without noticing, so the confirm step didn't catch it.
- **The read-back said Saturday, but the TMS shows Friday.** Then it's downstream (the courier app or a TMS replay). Our write log has the payload and idempotency key, which gives Karan's team something concrete to trace.

**3. Fix this customer now.** Ops takes over and books the correct day from the console (same idempotent path), and apologises in her language. No compensation is promised; that's the brand's call.

**4. Stop it recurring.** Add the failing phrase as a test and to the eval set. If it's a date-reading bug, make the read-back say the date in words *and* weekday (it already does), and for low-confidence reads, ask instead of guessing.

**5. Report the size.** "It affected 1 of N bookings this week; here's the query." Don't say "it won't happen again"; say what changed and how we'd see it.

## 3. Scoping trade-offs made
| Chose | Over | Why |
|---|---|---|
| Rules first, Gemini only as a fallback, templated replies | LLM writes every reply | Brand-safety (no promises) and Legal (no PII to AI) are hard constraints. Templates are reviewable in 4 languages. Near-zero cost and latency. |
| Confirm before every write | Act on first understanding | A wrong write costs a courier penalty; one extra "yes" costs 10 seconds |
| One re-attempt per NDR, changes go to ops | Let the agent re-book freely | Protects couriers; the case is rare |
| Polling as truth (5 min) | Webhook only | Karan: "it drops events" |
| One Next.js app + Postgres | Microservices + queue | 5-day build, one person; the outbox and worker give the same guarantees |
| Web chat + Telegram | WhatsApp API | Meta template approval takes days; the channel is one adapter |
| Opt-out per shipment | Per phone | Matches the TMS model and the STOP reply text; phone-level needs a Legal decision |

## 4. Week-1 metrics to watch
- **Coverage:** % of NDRs contacted within 30 min of the failed attempt (target ~100%).
- **Reply rate**, and **rescue rate by reason**. Expect the "not reachable" and "COD" reasons to differ a lot; tune their openings first.
- **Integrity:** duplicate re-attempts (must be 0), write-backs still retrying after 1 h, TMS-rejected writes.
- **Human load:** "Needs human" per day and why (no reply / unclear / abuse / TMS rejection) → tells the desk how many people the pilot frees up.
- **Opt-out rate** by brand and language. A spike means the opening reads as spam.
- **₹ per rescue** and Gemini calls per conversation (rising = customers phrase things the rules miss; add rules).
- **Outcome quality:** re-attempts that then delivered, and addresses that then delivered. Needs the TMS closed-NDR feed; that's the first thing to add in week 1.
