import { GoogleGenAI, ThinkingLevel, type Content, type FunctionCall } from "@google/genai";
import { desc, eq, ne } from "drizzle-orm";
import { istDate } from "../agent/dates";
import { findPromise } from "../agent/guard";
import { maskForLog } from "../agent/mask";
import { db, schema } from "../db";
import { conversationDetail, counts, listForOps, metrics } from "./ops";

/**
 * Ops copilot: answers questions from the ops desk using live data.
 * Read-only tools, so it can look things up but never change anything.
 * Customer names, phone numbers and addresses are masked before any data reaches Gemini.
 */

type CopilotTurn = { role: "user" | "assistant"; text: string };
export type CopilotAnswer = {
  text: string;
  /** A reply the ops person can put in the reply box (already checked for promises). */
  draft?: string;
  /** AWB → conversation id, so the answer can link to conversations it mentions. */
  links: Record<string, string>;
  /** What it looked at, shown under the answer. */
  steps: string[];
  ai: boolean;
};

// ------------------------------------------------------------------ masking
const ADDRESS_NUMBER = /(?<![\p{L}\d])[A-Za-z]?-?\d{3,}[A-Za-z]?(?![\p{L}\d])/gu; // 302, B-104, 560038

/** Replace every known personal value (name, address parts), then phones, emails and pincodes. */
export function masker(known: { names: string[]; address: string[] }) {
  const values = known.address.filter((v) => v && v.trim().length >= 3).sort((a, b) => b.length - a.length);
  return (text: string, fromCustomer = false) => {
    let out = text;
    for (const v of values) out = out.split(v).join("[address]");
    out = maskForLog(out, known.names);
    // A customer typing an address can include house numbers we don't know yet.
    return fromCustomer ? out.replace(ADDRESS_NUMBER, "[num]") : out;
  };
}

// ------------------------------------------------------------------ tools (read-only)
type Ctx = { links: Record<string, string>; steps: string[]; firstName?: string };

const QUEUES = ["needs_human", "active", "resolved", "closed", "not_contacted", "all"] as const;

const TOOLS = [
  {
    name: "get_overview",
    description: "Live snapshot: queue sizes, last 7 days results (contacted, rescued, rescue rate, cost, money saved), TMS health and stuck TMS writes. Use first for general questions.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_metrics",
    description: "Results for a period: contacted, rescued, resolution time, cost, money saved, and breakdowns by failure reason and language.",
    parametersJsonSchema: { type: "object", properties: { days: { type: "integer", description: "1, 7, 30, or 0 for all time" } }, required: ["days"] },
  },
  {
    name: "find_conversations",
    description: "List conversations in a queue, optionally filtered. Returns AWB, brand, failure reason, status and the last message.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        queue: { type: "string", enum: [...QUEUES] },
        reason: { type: "string", enum: ["CUSTOMER_NOT_REACHABLE", "ADDRESS_ISSUE", "FUTURE_DELIVERY_REQUESTED", "CUSTOMER_REFUSED", "COD_NOT_READY"] },
        language: { type: "string", enum: ["en", "hinglish", "hi", "ta"] },
        awb: { type: "string", description: "Search by AWB (or part of it)" },
        limit: { type: "integer", description: "Max rows, default 10, at most 25" },
      },
      required: ["queue"],
    },
  },
  {
    name: "get_conversation",
    description: "Full detail of one conversation: shipment, every message, the timeline and the TMS writes.",
    parametersJsonSchema: { type: "object", properties: { awb: { type: "string" } }, required: ["awb"] },
  },
  {
    name: "get_stuck_writes",
    description: "TMS updates that have not gone through yet (retrying or failed), with the last error.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
];

const pct = (n: number) => `${Math.round(n * 100)}%`;
const inr = (n: number | null | undefined) => (n == null ? null : `₹${n.toFixed(2)}`);

async function metricsSummary(days: number) {
  const m = await metrics(days);
  return {
    period: days ? `last ${days} day(s)` : "all time",
    contacted: m.contacted,
    replied: m.replied,
    rescued: m.rescued,
    rescueRate: pct(m.rescueRate),
    returned: m.rto,
    needsHuman: m.needsHuman,
    medianTimeToResolveSeconds: m.medianResolveMs == null ? null : Math.round(m.medianResolveMs / 1000),
    byStatus: m.byStatus,
    byReason: m.byReason.map((r) => ({ reason: r.reason, contacted: r.contacted, rescued: r.rescued, status: r.status })),
    byLanguage: m.byLang,
    cost: { total: inr(m.cost.totalInr), perRescue: inr(m.cost.perRescueInr), aiCalls: m.cost.llmCalls },
    savings: { returnCostsAvoided: inr(m.savings.avoidedInr), net: inr(m.savings.netInr), returnOnSpend: m.savings.roi ? `${Math.round(m.savings.roi)}x` : null },
    tmsLastHour: m.tms,
    writes: m.writes,
  };
}

async function stuckWrites() {
  const W = schema.writebacks;
  return db()
    .select({ awb: W.awb, action: W.action, status: W.status, attempts: W.attempts, lastError: W.lastError, updatedAt: W.updatedAt })
    .from(W)
    .where(ne(W.status, "succeeded"))
    .orderBy(desc(W.updatedAt))
    .limit(15);
}

async function findConversationId(awb: string) {
  const C = schema.conversations;
  const [row] = await db().select({ id: C.id }).from(C).where(eq(C.awb, awb.trim().toUpperCase())).orderBy(desc(C.startedAt)).limit(1);
  return row?.id;
}

/** One conversation, with personal data masked. */
async function conversationForAi(id: string, ctx: Ctx) {
  const d = await conversationDetail(id);
  if (!d || !d.ndr) return { error: "conversation not found" };
  const { conv, ndr } = d;
  const first = ndr.name.split(" ")[0];
  ctx.firstName = first;
  ctx.links[ndr.awb] = conv.id;
  const addressWrites = d.writes.filter((w) => w.action === "address_update").map((w) => w.payload as Record<string, unknown>);
  const mask = masker({
    names: [ndr.name, first],
    address: [ndr.address.line1, ndr.address.city, ndr.address.pincode, ...addressWrites.flatMap((p) => [p.line1, p.landmark, p.pincode].map((v) => String(v ?? "")))],
  });
  return {
    awb: ndr.awb,
    brand: ndr.brand,
    item: ndr.item,
    cod: ndr.cod,
    reason: ndr.reason,
    attempt: ndr.attemptNo,
    courierRemark: ndr.remark,
    language: conv.lang,
    stage: conv.stage,
    outcome: conv.outcomeAction,
    opsHasTakenOver: conv.takeover,
    handoffReason: conv.handoffReason,
    messages: d.messages.map((m) => ({ from: m.direction === "in" ? "customer" : m.sender, at: m.createdAt, text: mask(m.body, m.direction === "in") })),
    timeline: d.timeline.filter((e) => e.type !== "CUSTOMER_MESSAGE").map((e) => ({ event: e.type, at: e.createdAt, detail: e.detail ? mask(JSON.stringify(e.detail)) : null })),
    tmsWrites: d.writes.map((w) => ({ action: w.action, status: w.status, attempts: w.attempts, lastError: w.lastError, payload: w.action === "address_update" ? "[address]" : w.payload })),
  };
}

async function runTool(call: FunctionCall, ctx: Ctx): Promise<unknown> {
  const args = (call.args ?? {}) as Record<string, unknown>;
  switch (call.name) {
    case "get_overview": {
      ctx.steps.push("Live overview");
      const [c, m, stuck] = await Promise.all([counts(), metricsSummary(7), stuckWrites()]);
      return { queues: { needsHuman: c.needsHuman, inProgress: c.active, resolved: c.resolved, totalContacted: c.total, notContactedYet: c.backlog }, last7Days: m, stuckWrites: stuck.length };
    }
    case "get_metrics": {
      const days = Math.max(0, Math.min(90, Number(args.days) || 0));
      ctx.steps.push(`Metrics, ${days ? `last ${days} days` : "all time"}`);
      return metricsSummary(days);
    }
    case "find_conversations": {
      const queue = String(args.queue ?? "all");
      const limit = Math.max(1, Math.min(25, Number(args.limit) || 10));
      const filter = { reason: args.reason as string | undefined, lang: args.language as string | undefined, q: args.awb as string | undefined };
      if (queue === "not_contacted") {
        const r = await listForOps({ view: "backlog", ...filter });
        if (r.view !== "backlog") return [];
        ctx.steps.push(`${Math.min(limit, r.rows.length)} not-contacted NDRs`);
        return r.rows.slice(0, limit).map((n) => ({ awb: n.awb, brand: n.brand, reason: n.reason, courierRemark: n.remark, cod: n.cod, attemptedAt: n.attemptedAt }));
      }
      const r = await listForOps({ view: "conversations", stage: queue === "all" ? undefined : queue, ...filter });
      if (r.view !== "conversations") return [];
      const rows = r.rows.slice(0, limit);
      rows.forEach((x) => (ctx.links[x.awb] = x.id));
      ctx.steps.push(`${rows.length} conversation${rows.length === 1 ? "" : "s"}${queue === "all" ? "" : ` (${queue.replace("_", " ")})`}`);
      return rows.map((x) => ({
        awb: x.awb,
        brand: x.brand,
        reason: x.reason,
        stage: x.stage,
        language: x.lang,
        outcome: x.outcome,
        opsHasTakenOver: x.takeover,
        lastMessageAt: x.lastMessageAt,
        lastMessageFrom: x.lastSender,
        lastMessage: x.lastBody ? maskForLog(x.lastBody, [x.name, x.name.split(" ")[0]]).replace(ADDRESS_NUMBER, "[num]").slice(0, 160) : null,
      }));
    }
    case "get_conversation": {
      const id = await findConversationId(String(args.awb ?? ""));
      ctx.steps.push(`Conversation ${String(args.awb ?? "")}`);
      return id ? conversationForAi(id, ctx) : { error: "no conversation for that AWB" };
    }
    case "get_stuck_writes": {
      const rows = await stuckWrites();
      ctx.steps.push(`${rows.length} pending TMS write${rows.length === 1 ? "" : "s"}`);
      for (const r of rows) {
        const id = await findConversationId(r.awb);
        if (id) ctx.links[r.awb] = id;
      }
      return rows;
    }
    default:
      return { error: `unknown tool ${call.name}` };
  }
}

// ------------------------------------------------------------------ the loop
const SYSTEM = `You are the nudgeit ops copilot, inside the ops console of Dellivery, an Indian courier.
nudgeit is an agent that chats with customers whose cash-on-delivery delivery failed (an NDR), fixes it
(re-attempt slot, address update, switch to prepaid, or return to seller) and writes the outcome to the TMS.
The people asking you are the ops team.

Rules:
- Get facts only from the tools. Never invent numbers, AWBs or events. If the data doesn't answer it, say so.
- Be short and practical: a one-line answer first, then up to 5 bullets. Plain language, no jargon.
- Always write AWBs exactly as given (e.g. DLV30A8100302) so the console can link them.
- Customer personal data is masked as [name], [phone], [address], [pincode], [num]. Never try to guess it.
- When asked what to do, name the console action: "Take over", "Book re-attempt", "Switch to prepaid", "Return to seller", or "Hand back to agent".
- If asked to draft a message to the customer: write it in the conversation's language (en = English,
  hinglish = Hindi in Roman script, hi = Hindi in Devanagari, ta = Tamil), 1-3 short polite sentences, address the
  customer as [name], and put it between <draft> and </draft>. Never promise refunds, discounts, cashback,
  free delivery or anything the brand has not allowed.
- Answer in English unless the ops person writes in another language.`;

const MAX_STEPS = 5;
const BUDGET_MS = 25_000;

function client() {
  const apiKey = process.env.GEMINI_API_KEY;
  return apiKey ? { ai: new GoogleGenAI({ apiKey, apiVersion: "v1beta" }), model: process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite" } : null;
}

function logUsage(model: string, conversationId: string | undefined, inputTokens: number, outputTokens: number, latencyMs: number, ok: boolean) {
  db().insert(schema.llmCalls).values({ conversationId, purpose: "copilot", model, inputTokens, outputTokens, latencyMs, ok }).catch(() => {});
}

/** Pull a <draft> out of the answer, fill in the first name, and drop it if it promises anything. */
export function splitDraft(text: string, firstName?: string): { text: string; draft?: string } {
  const m = text.match(/<draft>([\s\S]*?)<\/draft>/i);
  if (!m) return { text: text.trim() };
  const rest = text.replace(m[0], "").trim();
  const draft = m[1].trim().replaceAll("[name]", firstName ?? "").replace(/\s+([,.!?])/g, "$1").trim();
  if (findPromise(draft)) return { text: `${rest}\n\nI wrote a draft but it made a promise the brand doesn't allow, so I left it out. Ask again for a reply without offers.`.trim() };
  return { text: rest || "Here's a draft reply:", draft };
}

/** Fallback when Gemini is not configured or fails: the live numbers, so the panel is never empty. */
async function offlineAnswer(ctx: Ctx, reason: string): Promise<CopilotAnswer> {
  const [c, m] = await Promise.all([counts(), metrics(7)]);
  ctx.steps.push("Live overview");
  return {
    text: `${reason} Here are the live numbers instead:\n\n- **${c.needsHuman}** conversations need a human\n- **${c.active}** in progress, **${c.resolved}** resolved, **${c.backlog}** not contacted yet\n- Last 7 days: **${m.rescued}** of **${m.contacted}** rescued (${pct(m.rescueRate)}), net saved **₹${Math.round(m.savings.netInr)}**`,
    links: ctx.links,
    steps: ctx.steps,
    ai: false,
  };
}

export async function askCopilot(history: CopilotTurn[], conversationId?: string): Promise<CopilotAnswer> {
  const ctx: Ctx = { links: {}, steps: [] };
  const g = client();
  if (!g) return offlineAnswer(ctx, "The AI isn't configured on this server.");

  const C = schema.conversations;
  const [viewing] = conversationId ? await db().select({ awb: C.awb }).from(C).where(eq(C.id, conversationId)).limit(1) : [];
  if (viewing) ctx.links[viewing.awb] = conversationId!;
  const today = istDate(new Date());
  const contents: Content[] = history.slice(-12).map((t) => ({ role: t.role === "user" ? "user" : "model", parts: [{ text: t.text }] }));
  const last = contents.at(-1);
  if (last?.parts?.[0]) last.parts[0].text = `[Today is ${today} (IST).${viewing ? ` I'm looking at the conversation for AWB ${viewing.awb}.` : ""}]\n${last.parts[0].text}`;

  const started = Date.now();
  let inputTokens = 0;
  let outputTokens = 0;
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await g.ai.models.generateContent({
        model: g.model,
        contents,
        config: {
          systemInstruction: SYSTEM,
          tools: [{ functionDeclarations: TOOLS }],
          temperature: 0.2,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          abortSignal: AbortSignal.timeout(Math.max(3000, BUDGET_MS - (Date.now() - started))),
        },
      });
      inputTokens += res.usageMetadata?.promptTokenCount ?? 0;
      outputTokens += (res.usageMetadata?.candidatesTokenCount ?? 0) + (res.usageMetadata?.thoughtsTokenCount ?? 0);
      const calls = res.functionCalls ?? [];
      const answer = res.candidates?.[0]?.content;
      if (!calls.length || !answer) {
        logUsage(g.model, conversationId, inputTokens, outputTokens, Date.now() - started, true);
        const { text, draft } = splitDraft(res.text ?? "", ctx.firstName);
        return { text: text || "I couldn't find an answer to that in the live data.", draft, links: ctx.links, steps: ctx.steps, ai: true };
      }
      // Send the model's turn back unchanged (it carries Gemini's thought signatures), then the tool results.
      contents.push(answer);
      const results = await Promise.all(calls.map(async (call) => ({ functionResponse: { id: call.id, name: call.name, response: { result: await runTool(call, ctx) } } })));
      contents.push({ role: "user", parts: results });
    }
    throw new Error("too many steps");
  } catch (e) {
    logUsage(g.model, conversationId, inputTokens, outputTokens, Date.now() - started, false);
    console.error("[copilot] failed:", e instanceof Error ? e.message : e);
    return offlineAnswer(ctx, "The AI didn't answer in time.");
  }
}
