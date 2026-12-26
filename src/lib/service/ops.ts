import { and, asc, desc, eq, gte, ilike, inArray, isNull, or, sql, type Column, type SQL } from "drizzle-orm";
import { maskPhone } from "../agent/mask";
import { ACTIVE_STAGES, DONE_STAGES, RESCUE_ACTIONS } from "../agent/types";
import { db, schema } from "../db";
import { evalHooksEnabled } from "../http";
import { brandSettings } from "./brands";
import { loadConversation } from "./conversations";
import { opsTenant } from "./tenants";

const { conversations: C, ndrs: N, messages: M, timelineEvents: T, writebacks: W, llmCalls: L, tmsCalls: TC } = schema;

// ------------------------------------------------------------------ SQL helpers
const toNumber = (v: unknown) => (v == null ? null : Number(v));
const toIso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());
/** count(*), optionally only the rows matching `where`. */
const count = (where?: SQL) => (where ? sql<number>`count(*) filter (where ${where})` : sql<number>`count(*)`).mapWith(Number);
const isActive = inArray(C.stage, [...ACTIVE_STAGES]);
const isDone = inArray(C.stage, [...DONE_STAGES]);
const isRescued = inArray(C.outcomeAction, [...RESCUE_ACTIONS]);
const notContacted = isNull(C.id);

// ------------------------------------------------------------------ conversation list
type ListFilter = { view?: "conversations" | "backlog"; stage?: string; reason?: string; lang?: string; q?: string; page?: number };

const PAGE = 50;
const STAGE_GROUPS: Record<string, readonly string[]> = {
  active: ACTIVE_STAGES,
  needs_human: ["needs_human"],
  resolved: ["resolved"],
  closed: ["closed", "opted_out"],
};

const search = (q: string, ...cols: Column[]) => or(...cols.map((c) => ilike(c, `%${q}%`)))!;

/** One page of rows (we fetch PAGE + 1 to know whether there is a next page). */
const paged = <R,>(rows: R[], page: number) => ({ rows: rows.slice(0, PAGE), hasMore: rows.length > PAGE, page });

/** Conversations (or the not-yet-contacted NDR backlog) for the ops list. Customer phone is never sent to the browser. */
export async function listForOps(f: ListFilter) {
  const page = Math.max(1, f.page ?? 1);
  const offset = (page - 1) * PAGE;
  if (f.view === "backlog") {
    const where: SQL[] = [notContacted];
    if (f.reason) where.push(eq(N.reasonCode, f.reason));
    if (f.lang) where.push(eq(N.preferredLanguage, f.lang));
    if (f.q) where.push(search(f.q, N.awb, N.customerName));
    const rows = await db()
      .select({ ndrId: N.ndrId, awb: N.awb, brand: N.brand, reason: N.reasonCode, remark: N.courierRemark, name: N.customerName, lang: N.preferredLanguage, cod: N.codAmount, attemptedAt: N.attemptedAt })
      .from(N)
      .leftJoin(C, eq(C.ndrId, N.ndrId))
      .where(and(...where))
      .orderBy(desc(N.attemptedAt))
      .limit(PAGE + 1)
      .offset(offset);
    return { view: "backlog" as const, ...paged(rows, page) };
  }
  const where: SQL[] = [];
  if (f.stage && STAGE_GROUPS[f.stage]) where.push(inArray(C.stage, [...STAGE_GROUPS[f.stage]]));
  if (f.reason) where.push(eq(C.reasonCode, f.reason));
  if (f.lang) where.push(eq(C.lang, f.lang));
  if (f.q) where.push(search(f.q, C.awb, N.customerName));
  const lastMsg = db()
    .select({ conversationId: M.conversationId, body: M.body, sender: M.sender, rn: sql<number>`row_number() over (partition by ${M.conversationId} order by ${M.id} desc)`.as("rn") })
    .from(M)
    .as("lm");
  const rows = await db()
    .select({
      id: C.id,
      awb: C.awb,
      brand: C.brand,
      reason: C.reasonCode,
      stage: C.stage,
      lang: C.lang,
      takeover: C.takeover,
      outcome: C.outcomeAction,
      channel: C.channel,
      name: N.customerName,
      lastMessageAt: C.lastMessageAt,
      lastBody: lastMsg.body,
      lastSender: lastMsg.sender,
    })
    .from(C)
    .innerJoin(N, eq(N.ndrId, C.ndrId))
    .leftJoin(lastMsg, and(eq(lastMsg.conversationId, C.id), eq(lastMsg.rn, 1)))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(C.lastMessageAt))
    .limit(PAGE + 1)
    .offset(offset);
  return { view: "conversations" as const, ...paged(rows, page) };
}

/** Sidebar queue counts. */
export async function counts() {
  const [r] = await db()
    .select({ active: count(isActive), needsHuman: count(eq(C.stage, "needs_human")), resolved: count(eq(C.stage, "resolved")), total: count() })
    .from(C);
  const [backlog] = await db().select({ n: count() }).from(N).leftJoin(C, eq(C.ndrId, N.ndrId)).where(notContacted);
  return { ...r, backlog: backlog.n };
}

export async function conversationDetail(id: string) {
  const loaded = await loadConversation(id);
  if (!loaded) return null;
  const { conv, ndr } = loaded;
  const [messages, timeline, writes] = await Promise.all([
    db().select().from(M).where(eq(M.conversationId, id)).orderBy(asc(M.id)),
    db().select().from(T).where(and(eq(T.tenantId, conv.tenantId), eq(T.awb, conv.awb))).orderBy(asc(T.id)),
    db().select().from(W).where(eq(W.ndrId, conv.ndrId)).orderBy(asc(W.id)),
  ]);
  return {
    conv: { ...conv, chatToken: conv.channel === "web" ? conv.chatToken : null },
    ndr: ndr && {
      awb: ndr.awb,
      brand: ndr.brand,
      reason: ndr.reasonCode,
      remark: ndr.courierRemark,
      attemptNo: ndr.attemptNo,
      cod: ndr.codAmount,
      item: ndr.itemName,
      name: ndr.customerName,
      phone: maskPhone(ndr.phone),
      address: ndr.address,
    },
    messages,
    timeline,
    writes: writes.map((w) => ({ id: w.id, action: w.action, payload: w.payload, status: w.status, attempts: w.attempts, lastError: w.lastError, key: w.idempotencyKey })),
  };
}

/** Settings page: TMS connection and per-brand rules. */
export async function settingsOverview() {
  const [brands, tenant, [synced]] = await Promise.all([
    db().selectDistinct({ brand: N.brand }).from(N).orderBy(asc(N.brand)),
    opsTenant(),
    db().select({ n: count() }).from(N),
  ]);
  return {
    brands: await Promise.all(brands.map(async ({ brand }) => ({ brand, ...(await brandSettings(brand)) }))),
    tms: tenant ? { name: tenant.name, polling: tenant.pollEnabled, autoContact: tenant.autoContact, lastPolledAt: tenant.lastPolledAt, ndrs: synced.n } : null,
    evalHooks: evalHooksEnabled(),
  };
}

// ------------------------------------------------------------------ metrics
const USD_INR = Number(process.env.USD_INR ?? 85);
// Gemini Flash-Lite list price (USD per 1M tokens). On the free tier the real bill is ₹0; we report the paid-rate cost.
const PRICE_IN = Number(process.env.LLM_PRICE_IN_PER_M ?? 0.1);
const PRICE_OUT = Number(process.env.LLM_PRICE_OUT_PER_M ?? 0.4);
// Per-conversation messaging cost (WhatsApp utility conversation, India). Configurable.
const MSG_COST_INR = Number(process.env.MESSAGE_COST_INR ?? 0.12);
/** What one return-to-origin costs the brand (discovery: ₹150–200), and the brief's cost ceiling per rescue. */
const RTO_COST_INR = Number(process.env.RTO_COST_INR ?? 175);
const BUDGET_PER_RESCUE_INR = 10;

/** Where a conversation ended up: one bucket each, so the split always adds up to "contacted". */
const STATUS_BUCKET = sql<string>`case
  when ${isRescued} then 'rescued'
  when ${C.outcomeAction} = 'rto' then 'returned'
  when ${C.stage} = 'needs_human' then 'needs_human'
  when ${isActive} then 'active'
  else 'closed' end`;

/** `days` = 0 means all time. */
export async function metrics(days = 7) {
  const since = days > 0 ? new Date(Date.now() - days * 86_400_000) : new Date(0);
  const inPeriod = gte(C.startedAt, since);

  const [m] = await db()
    .select({
      contacted: count(),
      replied: count(sql`${C.firstReplyAt} is not null`),
      resolved: count(isDone),
      needsHuman: count(eq(C.stage, "needs_human")),
      // Time to resolve: chat start → outcome written to the TMS (or chat closed).
      medianResolveMs: sql<number | null>`percentile_cont(0.5) within group (order by extract(epoch from (${C.resolvedAt} - ${C.startedAt})) * 1000) filter (where ${C.resolvedAt} is not null and ${isDone})`.mapWith(toNumber),
      firstAt: sql<string | null>`min(${C.startedAt})`.mapWith(toIso),
      lastAt: sql<string | null>`max(${C.startedAt})`.mapWith(toIso),
    })
    .from(C)
    .where(inPeriod);

  // One query gives both the overall split and the per-reason bars.
  const statusRows = await db()
    .select({ reason: C.reasonCode, bucket: STATUS_BUCKET, n: count() })
    .from(C)
    .where(inPeriod)
    .groupBy(sql`1, 2`); // by position: the bucket's IN lists are bound parameters, so the expression can't be repeated
  const byStatus: Record<string, number> = {};
  const reasons = new Map<string, { reason: string; contacted: number; rescued: number; status: Record<string, number> }>();
  for (const r of statusRows) {
    byStatus[r.bucket] = (byStatus[r.bucket] ?? 0) + r.n;
    const row = reasons.get(r.reason) ?? { reason: r.reason, contacted: 0, rescued: 0, status: {} };
    row.contacted += r.n;
    if (r.bucket === "rescued") row.rescued += r.n;
    row.status[r.bucket] = r.n;
    reasons.set(r.reason, row);
  }
  const rescued = byStatus.rescued ?? 0;

  const byLang = await db()
    .select({ lang: C.lang, contacted: count(), rescued: count(isRescued) })
    .from(C)
    .where(inPeriod)
    .groupBy(C.lang);

  // AI usage by purpose: the agent's calls count toward cost per rescue; the ops copilot is reported on its own.
  const llmRows = await db()
    .select({ purpose: L.purpose, calls: count(), tin: sql<number>`coalesce(sum(${L.inputTokens}),0)`.mapWith(Number), tout: sql<number>`coalesce(sum(${L.outputTokens}),0)`.mapWith(Number) })
    .from(L)
    .where(gte(L.createdAt, since))
    .groupBy(L.purpose);
  const usage = (purpose: string) => llmRows.find((r) => r.purpose === purpose) ?? { calls: 0, tin: 0, tout: 0 };
  const priceInr = (u: { tin: number; tout: number }) => ((u.tin * PRICE_IN + u.tout * PRICE_OUT) / 1e6) * USD_INR;
  const llm = usage("agent");
  const copilot = usage("copilot");
  const llmInr = priceInr(llm);
  const messagingInr = m.contacted * MSG_COST_INR;
  const totalInr = llmInr + messagingInr;

  const writes = await db()
    .select({ status: W.status, n: count() })
    .from(W)
    .where(gte(W.createdAt, since))
    .groupBy(W.status);

  const [tms] = await db()
    .select({
      calls: count(),
      errors: count(sql`${TC.status} is null or ${TC.status} >= 500`),
      rateLimited: count(eq(TC.status, 429)),
      replays: count(eq(TC.replay, true)),
      p50: sql<number | null>`percentile_cont(0.5) within group (order by ${TC.ms})`.mapWith(toNumber),
    })
    .from(TC)
    .where(gte(TC.createdAt, new Date(Date.now() - 3_600_000)));

  return {
    days,
    ...m,
    rescued,
    rto: byStatus.returned ?? 0,
    rescueRate: m.contacted ? rescued / m.contacted : 0,
    replyRate: m.contacted ? m.replied / m.contacted : 0,
    byStatus,
    byReason: [...reasons.values()].sort((a, b) => b.contacted - a.contacted),
    byLang,
    cost: {
      llmCalls: llm.calls,
      inputTokens: llm.tin,
      outputTokens: llm.tout,
      llmInr,
      messagingInr,
      totalInr,
      perRescueInr: rescued ? totalInr / rescued : null,
      messageCostInr: MSG_COST_INR,
      copilotCalls: copilot.calls,
      copilotInr: priceInr(copilot),
    },
    savings: {
      rtoCostInr: RTO_COST_INR,
      avoidedInr: rescued * RTO_COST_INR,
      netInr: rescued * RTO_COST_INR - totalInr,
      roi: totalInr > 0 ? (rescued * RTO_COST_INR) / totalInr : null,
      budgetPerRescueInr: BUDGET_PER_RESCUE_INR,
    },
    writes,
    tms,
  };
}
