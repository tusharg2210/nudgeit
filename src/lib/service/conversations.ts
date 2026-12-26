import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { handleMessage, newState, openingMessages, reminderMessage } from "../agent/engine";
import { findPromise } from "../agent/guard";
import { createGeminiExtractor } from "../agent/llm";
import { onNoReply } from "../agent/noreply";
import { ACTIVE_STAGES, type ConvState, type Lang, type NdrContext, type Outcome, type Ports, type ReasonCode, type Stage, type TimelineNote } from "../agent/types";
import { db, schema } from "../db";
import type { Ndr } from "../tms/client";
import { performWrite, keyFor, toWriteRequest, type WriteOutcome, type WriteRequest } from "../tms/writeback";
import { brandSettings } from "./brands";
import { hashPhone, randomToken } from "./crypto";
import { withLock } from "./lock";
import { clientFor, ensureOpsTenant, getTenant, type Tenant } from "./tenants";
import { deliverToChannel, telegramBotUsername } from "./channels";

type Conversation = typeof schema.conversations.$inferSelect;
type NdrRow = typeof schema.ndrs.$inferSelect;

const REMINDER_AFTER = () => Number(process.env.REMINDER_AFTER_SECONDS ?? 1800) * 1000;
const HANDOFF_AFTER = () => Number(process.env.HANDOFF_AFTER_SECONDS ?? 3600) * 1000;
const isActive = (stage: string) => (ACTIVE_STAGES as readonly string[]).includes(stage);

// ------------------------------------------------------------------ timeline
export async function addTimeline(
  t: { tenantId: string; awb: string; conversationId?: string | null },
  type: string,
  actor: "customer" | "agent" | "ops" | "system" | "tms",
  detail?: Record<string, unknown>,
) {
  await db().insert(schema.timelineEvents).values({ tenantId: t.tenantId, awb: t.awb, conversationId: t.conversationId ?? null, type, actor, detail: detail ?? null });
}

// ------------------------------------------------------------------ NDR ingestion
function ndrToContext(n: NdrRow): NdrContext {
  return {
    awb: n.awb,
    ndrId: n.ndrId,
    brand: n.brand,
    reasonCode: n.reasonCode as ReasonCode,
    courierRemark: n.courierRemark,
    codAmount: n.codAmount,
    customerName: n.customerName,
    preferredLanguage: n.preferredLanguage,
    address: n.address,
    itemName: n.itemName,
  };
}

/** Store an NDR from the TMS. Returns the row and whether it is new (dedupe by ndr_id). */
export async function ingestNdr(tenant: Tenant, n: Ndr, source: "poll" | "webhook" | "eval" | "demo"): Promise<{ row: NdrRow; isNew: boolean }> {
  const [row] = await db()
    .insert(schema.ndrs)
    .values({
      ndrId: n.ndr_id,
      tenantId: tenant.id,
      awb: n.awb,
      brand: n.brand,
      reasonCode: n.reason_code,
      courierRemark: n.courier_remark ?? "",
      attemptNo: n.attempt_no ?? 1,
      attemptedAt: new Date(n.attempted_at),
      codAmount: Math.round(n.cod_amount ?? 0),
      customerName: n.customer.name,
      phone: n.customer.phone,
      preferredLanguage: n.customer.preferred_language ?? null,
      address: { line1: n.address.line1, city: n.address.city, pincode: n.address.pincode },
      itemName: n.items?.[0]?.name ?? "your order",
      source,
    })
    .onConflictDoNothing()
    .returning();
  if (row) {
    await addTimeline({ tenantId: tenant.id, awb: n.awb }, "NDR_RECEIVED", "tms", { ndrId: n.ndr_id, reason: n.reason_code, remark: n.courier_remark, attempt: n.attempt_no, source });
    return { row, isNew: true };
  }
  const existing = (await db().select().from(schema.ndrs).where(eq(schema.ndrs.ndrId, n.ndr_id)).limit(1))[0];
  return { row: existing, isNew: false };
}

// ------------------------------------------------------------------ sending (the single chokepoint)
async function isOptedOut(tenantId: string, awb: string) {
  const r = await db()
    .select()
    .from(schema.optOuts)
    .where(and(eq(schema.optOuts.tenantId, tenantId), eq(schema.optOuts.awb, awb)))
    .limit(1);
  return r.length > 0;
}

/**
 * Every outgoing message goes through here: agent replies, reminders, ops messages, Telegram, voice.
 * Opted-out customers are never messaged (except the single opt-out confirmation), and promises are blocked.
 */
async function send(
  conv: Conversation,
  ndr: NdrRow,
  text: string,
  sender: "agent" | "ops" | "system",
  opts: { optOutConfirmation?: boolean } = {},
): Promise<boolean> {
  if (!opts.optOutConfirmation && (await isOptedOut(conv.tenantId, ndr.awb))) {
    await addTimeline(conv, "SEND_BLOCKED_OPTED_OUT", "system", { sender });
    return false;
  }
  const promise = findPromise(text);
  if (promise) {
    await addTimeline(conv, "SEND_BLOCKED_PROMISE", "system", { sender, phrase: promise });
    return false;
  }
  await db().insert(schema.messages).values({ conversationId: conv.id, direction: "out", sender, body: text, lang: conv.lang });
  await db().update(schema.conversations).set({ lastMessageAt: new Date() }).where(eq(schema.conversations.id, conv.id));
  await deliverToChannel(conv, text).catch((e) => addTimeline(conv, "CHANNEL_DELIVERY_FAILED", "system", { error: String(e).slice(0, 200) }));
  return true;
}

// ------------------------------------------------------------------ TMS write-back through the outbox
export async function executeWrite(
  tenant: Tenant,
  conv: { id: string | null; awb: string; tenantId: string },
  w: WriteRequest,
  budgetMs = 20_000,
  actor: "agent" | "ops" | "system" = "agent",
): Promise<WriteOutcome> {
  const key = keyFor(w);
  const existing = (await db().select().from(schema.writebacks).where(eq(schema.writebacks.idempotencyKey, key)).limit(1))[0];
  if (existing?.status === "succeeded") {
    const resp = (existing.response ?? {}) as { paymentLink?: string | null };
    return { ok: true, replay: true, paymentLink: resp.paymentLink ?? null, key };
  }
  // Never auto-book a second, different re-attempt for the same NDR.
  if (w.action === "reattempt") {
    const other = await db()
      .select()
      .from(schema.writebacks)
      .where(
        and(
          eq(schema.writebacks.ndrId, w.ndrId),
          eq(schema.writebacks.action, "reattempt"),
          ne(schema.writebacks.idempotencyKey, key),
          inArray(schema.writebacks.status, ["succeeded", "retrying", "pending"]),
        ),
      )
      .limit(1);
    if (other.length && actor !== "ops") {
      await addTimeline(conv, "DOUBLE_BOOKING_PREVENTED", "system", { existingKey: other[0].idempotencyKey, requested: w.payload });
      return { ok: false, code: "ALREADY_SCHEDULED", message: "A re-attempt is already booked for this NDR", retryable: false, key };
    }
  }
  await db()
    .insert(schema.writebacks)
    .values({ tenantId: tenant.id, conversationId: conv.id, awb: w.awb, ndrId: w.ndrId, action: w.action, payload: w.payload, idempotencyKey: key, status: "pending" })
    .onConflictDoNothing();
  await addTimeline(conv, "TMS_WRITE_STARTED", actor, { action: w.action, payload: w.payload, idempotencyKey: key });

  const res = await performWrite(clientFor(tenant), w, budgetMs);
  const attemptsRow = (await db().select({ a: schema.writebacks.attempts }).from(schema.writebacks).where(eq(schema.writebacks.idempotencyKey, key)).limit(1))[0];
  const attempts = (attemptsRow?.a ?? 0) + 1;
  if (res.ok) {
    await db()
      .update(schema.writebacks)
      .set({ status: "succeeded", attempts, response: { paymentLink: res.paymentLink ?? null, replay: res.replay ?? false, reconciled: res.reconciled ?? false }, lastError: null, nextRetryAt: null, updatedAt: new Date() })
      .where(eq(schema.writebacks.idempotencyKey, key));
    await addTimeline(conv, "TMS_WRITE_OK", "tms", { action: w.action, idempotencyKey: key, replay: res.replay ?? false, reconciled: res.reconciled ?? false });
  } else if (res.retryable) {
    const delay = Math.min(15 * 60_000, 30_000 * 2 ** Math.min(attempts, 5));
    await db()
      .update(schema.writebacks)
      .set({ status: "retrying", attempts, lastError: res.message ?? res.code ?? "unavailable", nextRetryAt: new Date(Date.now() + delay), updatedAt: new Date() })
      .where(eq(schema.writebacks.idempotencyKey, key));
    await addTimeline(conv, "TMS_WRITE_RETRY_SCHEDULED", "system", { action: w.action, idempotencyKey: key, error: res.message, retryInSec: Math.round(delay / 1000) });
  } else {
    await db()
      .update(schema.writebacks)
      .set({ status: "failed", attempts, lastError: `${res.code}: ${res.message ?? ""}`, nextRetryAt: null, updatedAt: new Date() })
      .where(eq(schema.writebacks.idempotencyKey, key));
    await addTimeline(conv, "TMS_WRITE_REJECTED", "tms", { action: w.action, code: res.code, message: res.message });
  }
  return res;
}

// ------------------------------------------------------------------ ports used by the engine
function portsFor(tenant: Tenant, conv: Conversation, ndr: NdrRow, budgetMs: number): Ports {
  const client = clientFor(tenant);
  // Gemini usage is recorded per conversation for the ₹/rescue metric.
  const extractor = createGeminiExtractor({
    onUsage: (u) => {
      db().insert(schema.llmCalls).values({ conversationId: conv.id, ...u }).catch(() => {});
    },
  });
  return {
    now: () => new Date(),
    checkPincode: async (pin) => {
      try {
        return await client.checkPincode(pin);
      } catch {
        // TMS down: accept a well-formed pincode; the address write itself will still be validated by the TMS.
        await addTimeline(conv, "PINCODE_CHECK_UNAVAILABLE", "system", { pincode: pin });
        return { valid: /^[1-9]\d{5}$/.test(pin), serviceable: true };
      }
    },
    execute: (o: Outcome) => executeWrite(tenant, conv, toWriteRequest(ndr.awb, ndr.ndrId, o), budgetMs),
    optOut: async () => {
      await db().insert(schema.optOuts).values({ tenantId: tenant.id, phoneHash: hashPhone(ndr.phone), awb: ndr.awb }).onConflictDoNothing();
      return executeWrite(tenant, conv, toWriteRequest(ndr.awb, ndr.ndrId, { action: "opt_out" }), budgetMs);
    },
    llmExtract: extractor,
  };
}

async function recordNotes(conv: Conversation, notes: TimelineNote[]) {
  for (const n of notes) {
    if (n.type === "INTENT") continue; // intents are folded into the message timeline below
    await addTimeline(conv, n.type, "agent", n.detail);
  }
}

// ------------------------------------------------------------------ conversation lifecycle
export async function loadConversation(id: string) {
  const conv = (await db().select().from(schema.conversations).where(eq(schema.conversations.id, id)).limit(1))[0];
  if (!conv) return null;
  const ndr = (await db().select().from(schema.ndrs).where(eq(schema.ndrs.ndrId, conv.ndrId)).limit(1))[0];
  return { conv, ndr };
}

export async function conversationByToken(token: string) {
  return (await db().select().from(schema.conversations).where(eq(schema.conversations.chatToken, token)).limit(1))[0];
}

/** What the customer chat page shows. The token in the link is the only credential; no customer PII is returned. */
export async function chatView(token: string) {
  const conv = await conversationByToken(token);
  if (!conv) return null;
  const messages = await db()
    .select({ id: schema.messages.id, direction: schema.messages.direction, body: schema.messages.body, createdAt: schema.messages.createdAt })
    .from(schema.messages)
    .where(eq(schema.messages.conversationId, conv.id))
    .orderBy(asc(schema.messages.id));
  const bot = await telegramBotUsername();
  return {
    brand: conv.brand,
    awb: conv.awb,
    stage: conv.stage as Stage,
    lang: conv.lang as Lang,
    takeover: conv.takeover,
    telegram: bot ? `https://t.me/${bot}?start=${token}` : null,
    messages,
  };
}

/** Create a fresh failed delivery in the sandbox TMS and start its chat (the "Try it" page and the Telegram bot). */
export async function startDemoChat(demo: { reason: ReasonCode; language: Lang; name: string }, channel: "web" | "telegram") {
  const tenant = await ensureOpsTenant();
  if (!tenant) throw new Error("TMS is not connected");
  const { data: ndr } = await clientFor(tenant).createSandboxNdr({ reason_code: demo.reason, language: demo.language, customer_name: demo.name });
  const { row } = await ingestNdr(tenant, ndr, "demo");
  return { ...(await startConversation(tenant, row, channel)), ndr: row };
}

/** Start (or return the existing) conversation for an NDR and send the opening message. */
export async function startConversation(
  tenant: Tenant,
  ndr: NdrRow,
  channel: "web" | "telegram" | "eval",
): Promise<{ conv: Conversation; messages: string[]; created: boolean }> {
  return withLock(`ndr:${ndr.ndrId}`, async () => {
    const existing = (await db().select().from(schema.conversations).where(eq(schema.conversations.ndrId, ndr.ndrId)).limit(1))[0];
    if (existing) {
      const msgs = await db().select().from(schema.messages).where(eq(schema.messages.conversationId, existing.id)).orderBy(schema.messages.id);
      return { conv: existing, messages: msgs.filter((m) => m.direction === "out").map((m) => m.body), created: false };
    }
    const ctx = ndrToContext(ndr);
    const brand = await brandSettings(ndr.brand);
    let state: ConvState = newState(ctx);
    const optedOut = await isOptedOut(tenant.id, ndr.awb);
    if (optedOut) state = { ...state, stage: "opted_out" };
    const [conv] = await db()
      .insert(schema.conversations)
      .values({
        tenantId: tenant.id,
        ndrId: ndr.ndrId,
        awb: ndr.awb,
        brand: ndr.brand,
        reasonCode: ndr.reasonCode,
        channel,
        chatToken: randomToken(),
        state,
        stage: state.stage,
        lang: state.lang,
        nextNudgeAt: optedOut ? null : new Date(Date.now() + REMINDER_AFTER()),
      })
      .returning();
    await addTimeline(conv, "CONVERSATION_STARTED", "agent", { channel, language: state.lang, optedOut });
    if (optedOut) return { conv, messages: [], created: true };
    const opening = openingMessages(ctx, state, brand, new Date());
    const sent: string[] = [];
    for (const m of opening) if (await send(conv, ndr, m, "agent")) sent.push(m);
    await addTimeline(conv, "OPENING_SENT", "agent", { language: state.lang });
    return { conv, messages: sent, created: true };
  });
}

/** Handle one inbound customer message. Returns the agent's replies (after any TMS write has finished). */
export async function handleCustomerMessage(conversationId: string, text: string, opts: { budgetMs?: number } = {}): Promise<{ replies: string[]; conv: Conversation } | null> {
  return withLock(`conv:${conversationId}`, async () => {
    const loaded = await loadConversation(conversationId);
    if (!loaded?.ndr) return null;
    const { conv, ndr } = loaded;
    const tenant = await getTenant(conv.tenantId);
    if (!tenant) return null;

    await db().insert(schema.messages).values({ conversationId: conv.id, direction: "in", sender: "customer", body: text });
    const now = new Date();
    await db()
      .update(schema.conversations)
      .set({ lastMessageAt: now, firstReplyAt: conv.firstReplyAt ?? now })
      .where(eq(schema.conversations.id, conv.id));
    await addTimeline(conv, "CUSTOMER_MESSAGE", "customer", { length: text.length });

    if (conv.takeover) {
      await addTimeline(conv, "WAITING_FOR_OPS", "system");
      return { replies: [], conv };
    }

    // Customer came back after a no-reply handoff (and ops hasn't picked it up): the agent resumes.
    let prevState = conv.state;
    if (conv.stage === "needs_human" && conv.handoffReason === "no_reply") {
      prevState = { ...conv.state, stage: conv.state.pending ? "awaiting_confirmation" : "awaiting_details", unclearTurns: 0 };
      await db().update(schema.conversations).set({ handoffReason: null }).where(eq(schema.conversations.id, conv.id));
      conv.handoffReason = null;
      await addTimeline(conv, "AGENT_RESUMED", "system", { reason: "customer replied after handoff" });
    }
    const brand = await brandSettings(ndr.brand);
    const result = await handleMessage(prevState, text, ndrToContext(ndr), brand, portsFor(tenant, conv, ndr, opts.budgetMs ?? 20_000));
    const s = result.state;
    const terminal = !isActive(s.stage);
    const intent = result.notes.find((n) => n.type === "INTENT")?.detail?.intent;
    const nextNudgeAt = terminal ? null : new Date(Date.now() + (s.reminderSent ? HANDOFF_AFTER() : REMINDER_AFTER()));
    const [updated] = await db()
      .update(schema.conversations)
      .set({
        state: s,
        stage: s.stage,
        lang: s.lang,
        outcomeAction: s.outcome?.action ?? (s.stage === "opted_out" ? "opt_out" : s.stage === "closed" ? "closed" : conv.outcomeAction),
        resolvedAt: terminal && !conv.resolvedAt ? new Date() : conv.resolvedAt,
        handoffReason: s.stage === "needs_human" ? (conv.handoffReason ?? String(intent ?? "agent")) : conv.handoffReason,
        nextNudgeAt,
        updatedAt: new Date(),
      })
      .where(eq(schema.conversations.id, conv.id))
      .returning();
    await addTimeline(updated, "AGENT_UNDERSTOOD", "agent", { intent, stage: s.stage, language: s.lang });
    await recordNotes(updated, result.notes);

    const replies: string[] = [];
    for (const r of result.replies) {
      if (await send(updated, ndr, r, "agent", { optOutConfirmation: s.stage === "opted_out" })) replies.push(r);
    }
    return { replies, conv: updated };
  });
}

/** Worker: no reply in time → one reminder, then hand over to ops. */
export async function nudge(conversationId: string) {
  return withLock(`conv:${conversationId}`, async () => {
    const loaded = await loadConversation(conversationId);
    if (!loaded?.ndr) return;
    const { conv, ndr } = loaded;
    if (conv.takeover || !isActive(conv.stage) || !conv.nextNudgeAt || conv.nextNudgeAt > new Date()) return;
    const { state, action } = onNoReply(conv.state);
    if (action === "remind") {
      const brand = await brandSettings(ndr.brand);
      await db().update(schema.conversations).set({ state, nextNudgeAt: new Date(Date.now() + HANDOFF_AFTER()), updatedAt: new Date() }).where(eq(schema.conversations.id, conv.id));
      const sent = await send(conv, ndr, reminderMessage(ndrToContext(ndr), state, brand), "agent");
      await addTimeline(conv, sent ? "REMINDER_SENT" : "REMINDER_BLOCKED", "agent");
    } else if (action === "handoff") {
      await db()
        .update(schema.conversations)
        .set({ state, stage: state.stage, handoffReason: "no_reply", nextNudgeAt: null, updatedAt: new Date() })
        .where(eq(schema.conversations.id, conv.id));
      await addTimeline(conv, "HANDED_TO_OPS", "system", { reason: "no reply after one reminder" });
    }
  });
}

// ------------------------------------------------------------------ ops actions
export async function setTakeover(conversationId: string, on: boolean, who: string) {
  return withLock(`conv:${conversationId}`, async () => {
    const loaded = await loadConversation(conversationId);
    if (!loaded) return null;
    const { conv } = loaded;
    let state = conv.state;
    let stage = conv.stage;
    if (!on && stage === "needs_human") {
      // Handing back to the agent: resume collecting details.
      state = { ...state, stage: "awaiting_details", unclearTurns: 0 };
      stage = "awaiting_details";
    }
    const [u] = await db().update(schema.conversations).set({ takeover: on, state, stage, updatedAt: new Date() }).where(eq(schema.conversations.id, conv.id)).returning();
    await addTimeline(conv, on ? "TAKEOVER_STARTED" : "TAKEOVER_ENDED", "ops", { by: who });
    return u;
  });
}

export async function opsSendMessage(conversationId: string, text: string, who: string): Promise<{ ok: boolean; error?: string }> {
  const promise = findPromise(text);
  if (promise) return { ok: false, error: `Brands don't allow promises like "${promise}". Please rephrase.` };
  const loaded = await loadConversation(conversationId);
  if (!loaded?.ndr) return { ok: false, error: "Conversation not found" };
  if (!loaded.conv.takeover) return { ok: false, error: "Take over the conversation first." };
  const ok = await send(loaded.conv, loaded.ndr, text, "ops");
  await addTimeline(loaded.conv, "OPS_MESSAGE", "ops", { by: who });
  return ok ? { ok } : { ok, error: "Customer has opted out; message not sent." };
}

/** Ops can apply an outcome manually (same idempotent outbox as the agent). */
export async function opsApplyOutcome(conversationId: string, outcome: Outcome, who: string) {
  return withLock(`conv:${conversationId}`, async () => {
    const loaded = await loadConversation(conversationId);
    if (!loaded?.ndr) return { ok: false, error: "Conversation not found" } as const;
    const { conv, ndr } = loaded;
    const tenant = await getTenant(conv.tenantId);
    if (!tenant) return { ok: false, error: "Tenant not found" } as const;
    const res = await executeWrite(tenant, conv, toWriteRequest(ndr.awb, ndr.ndrId, outcome, `nudgeit ops: ${who}`), 20_000, "ops");
    if (res.ok) {
      const state: ConvState = { ...conv.state, stage: "resolved", outcome, pending: undefined };
      await db()
        .update(schema.conversations)
        .set({ state, stage: "resolved", outcomeAction: outcome.action, resolvedAt: conv.resolvedAt ?? new Date(), nextNudgeAt: null, updatedAt: new Date() })
        .where(eq(schema.conversations.id, conv.id));
      await addTimeline(conv, "OPS_OUTCOME_APPLIED", "ops", { by: who, outcome });
      return { ok: true } as const;
    }
    return { ok: false, error: `${res.code}: ${res.message ?? ""}` } as const;
  });
}
