import { and, asc, desc, eq, gte, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { maskPhone } from "../agent/mask";
import { db, schema } from "../db";

const { conversations: C, ndrs: N, messages: M, timelineEvents: T, writebacks: W, llmCalls: L, tmsCalls: TC } = schema;

export type ListFilter = { view?: "conversations" | "backlog"; stage?: string; reason?: string; lang?: string; q?: string; page?: number };

const PAGE = 50;
const STAGE_GROUPS: Record<string, string[]> = {
  active: ["awaiting_details", "awaiting_confirmation"],
  needs_human: ["needs_human"],
  resolved: ["resolved"],
  closed: ["closed", "opted_out"],
};

/** Conversations (or the not-yet-contacted NDR backlog) for the ops list. Customer phone is never sent to the browser. */
export async function listForOps(f: ListFilter) {
  const page = Math.max(1, f.page ?? 1);
  if (f.view === "backlog") {
    const where: SQL[] = [isNull(C.id)];
    if (f.reason) where.push(eq(N.reasonCode, f.reason));
    if (f.lang) where.push(eq(N.preferredLanguage, f.lang));
    if (f.q) where.push(or(ilike(N.awb, `%${f.q}%`), ilike(N.customerName, `%${f.q}%`))!);
    const rows = await db()
      .select({ ndrId: N.ndrId, awb: N.awb, brand: N.brand, reason: N.reasonCode, remark: N.courierRemark, name: N.customerName, lang: N.preferredLanguage, cod: N.codAmount, attemptedAt: N.attemptedAt })
      .from(N)
      .leftJoin(C, eq(C.ndrId, N.ndrId))
      .where(and(...where))
      .orderBy(desc(N.attemptedAt))
      .limit(PAGE + 1)
      .offset((page - 1) * PAGE);
    return { view: "backlog" as const, rows: rows.slice(0, PAGE), hasMore: rows.length > PAGE, page };
  }
  const where: SQL[] = [];
  if (f.stage === "takeover") where.push(eq(C.takeover, true));
  else if (f.stage && STAGE_GROUPS[f.stage]) where.push(sql`${C.stage} in ${STAGE_GROUPS[f.stage]}`);
  if (f.reason) where.push(eq(C.reasonCode, f.reason));
  if (f.lang) where.push(eq(C.lang, f.lang));
  if (f.q) where.push(or(ilike(C.awb, `%${f.q}%`), ilike(N.customerName, `%${f.q}%`))!);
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
      startedAt: C.startedAt,
      lastBody: lastMsg.body,
      lastSender: lastMsg.sender,
    })
    .from(C)
    .innerJoin(N, eq(N.ndrId, C.ndrId))
    .leftJoin(lastMsg, and(eq(lastMsg.conversationId, C.id), eq(lastMsg.rn, 1)))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(C.lastMessageAt))
    .limit(PAGE + 1)
    .offset((page - 1) * PAGE);
  return { view: "conversations" as const, rows: rows.slice(0, PAGE), hasMore: rows.length > PAGE, page };
}

export async function counts() {
  const r = await db()
    .select({
      active: sql<number>`count(*) filter (where ${C.stage} in ('awaiting_details','awaiting_confirmation'))`.mapWith(Number),
      needsHuman: sql<number>`count(*) filter (where ${C.stage} = 'needs_human')`.mapWith(Number),
      takeover: sql<number>`count(*) filter (where ${C.takeover})`.mapWith(Number),
      resolved: sql<number>`count(*) filter (where ${C.stage} = 'resolved')`.mapWith(Number),
      total: sql<number>`count(*)`.mapWith(Number),
    })
    .from(C);
  const backlog = await db().select({ n: sql<number>`count(*)`.mapWith(Number) }).from(N).leftJoin(C, eq(C.ndrId, N.ndrId)).where(isNull(C.id));
  return { ...r[0], backlog: backlog[0].n };
}

export async function conversationDetail(id: string) {
  const conv = (await db().select().from(C).where(eq(C.id, id)).limit(1))[0];
  if (!conv) return null;
  const ndr = (await db().select().from(N).where(eq(N.ndrId, conv.ndrId)).limit(1))[0];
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
      attemptedAt: ndr.attemptedAt,
      cod: ndr.codAmount,
      item: ndr.itemName,
      name: ndr.customerName,
      phone: maskPhone(ndr.phone),
      lang: ndr.preferredLanguage,
      address: ndr.address,
    },
    messages,
    timeline,
    writes: writes.map((w) => ({ id: w.id, action: w.action, payload: w.payload, status: w.status, attempts: w.attempts, lastError: w.lastError, key: w.idempotencyKey, createdAt: w.createdAt, updatedAt: w.updatedAt })),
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

/** One bucket per conversation, so the status split always adds up to "contacted". */
const STATUS_BUCKET = sql<string>`case
  when ${C.outcomeAction} in ('reattempt','address_update','prepaid') then 'rescued'
  when ${C.outcomeAction} = 'rto' then 'returned'
  when ${C.stage} = 'opted_out' then 'opted_out'
  when ${C.stage} = 'needs_human' then 'needs_human'
  when ${C.stage} in ('awaiting_details','awaiting_confirmation') then 'active'
  else 'closed' end`;

/** `days` = 0 means all time. */
export async function metrics(days = 7) {
  const since = days > 0 ? new Date(Date.now() - days * 86_400_000) : new Date(0);
  const base = await db()
    .select({
      contacted: sql<number>`count(*)`.mapWith(Number),
      replied: sql<number>`count(*) filter (where ${C.firstReplyAt} is not null)`.mapWith(Number),
      rescued: sql<number>`count(*) filter (where ${C.outcomeAction} in ('reattempt','address_update','prepaid'))`.mapWith(Number),
      rto: sql<number>`count(*) filter (where ${C.outcomeAction} = 'rto')`.mapWith(Number),
      optedOut: sql<number>`count(*) filter (where ${C.stage} = 'opted_out')`.mapWith(Number),
      needsHuman: sql<number>`count(*) filter (where ${C.stage} = 'needs_human')`.mapWith(Number),
      active: sql<number>`count(*) filter (where ${C.stage} in ('awaiting_details','awaiting_confirmation'))`.mapWith(Number),
      resolved: sql<number>`count(*) filter (where ${C.stage} in ('resolved','closed','opted_out'))`.mapWith(Number),
      // Time to resolve: chat start → outcome written to the TMS (or chat closed), over every resolved conversation.
      medianResolveMs: sql<number | null>`percentile_cont(0.5) within group (order by extract(epoch from (${C.resolvedAt} - ${C.startedAt})) * 1000) filter (where ${C.resolvedAt} is not null and ${C.stage} in ('resolved','closed','opted_out'))`.mapWith((v) => (v == null ? null : Number(v))),
      medianFirstReplyMs: sql<number | null>`percentile_cont(0.5) within group (order by extract(epoch from (${C.firstReplyAt} - ${C.startedAt})) * 1000) filter (where ${C.firstReplyAt} is not null)`.mapWith((v) => (v == null ? null : Number(v))),
      firstAt: sql<string | null>`min(${C.startedAt})`.mapWith((v) => (v == null ? null : new Date(v).toISOString())),
      lastAt: sql<string | null>`max(${C.startedAt})`.mapWith((v) => (v == null ? null : new Date(v).toISOString())),
    })
    .from(C)
    .where(gte(C.startedAt, since));
  const m = base[0];

  const byReason = await db()
    .select({
      reason: C.reasonCode,
      contacted: sql<number>`count(*)`.mapWith(Number),
      rescued: sql<number>`count(*) filter (where ${C.outcomeAction} in ('reattempt','address_update','prepaid'))`.mapWith(Number),
      rto: sql<number>`count(*) filter (where ${C.outcomeAction} = 'rto')`.mapWith(Number),
      human: sql<number>`count(*) filter (where ${C.stage} = 'needs_human')`.mapWith(Number),
    })
    .from(C)
    .where(gte(C.startedAt, since))
    .groupBy(C.reasonCode)
    .orderBy(desc(sql`count(*)`));

  const statusRows = await db()
    .select({ reason: C.reasonCode, bucket: STATUS_BUCKET, n: sql<number>`count(*)`.mapWith(Number) })
    .from(C)
    .where(gte(C.startedAt, since))
    .groupBy(C.reasonCode, STATUS_BUCKET);
  const byStatus: Record<string, number> = {};
  const byReasonStatus: Record<string, Record<string, number>> = {};
  for (const r of statusRows) {
    byStatus[r.bucket] = (byStatus[r.bucket] ?? 0) + r.n;
    (byReasonStatus[r.reason] ??= {})[r.bucket] = r.n;
  }

  const byOutcome = await db()
    .select({ outcome: C.outcomeAction, n: sql<number>`count(*)`.mapWith(Number) })
    .from(C)
    .where(and(gte(C.startedAt, since), sql`${C.outcomeAction} is not null`))
    .groupBy(C.outcomeAction);

  const byLang = await db()
    .select({ lang: C.lang, contacted: sql<number>`count(*)`.mapWith(Number), rescued: sql<number>`count(*) filter (where ${C.outcomeAction} in ('reattempt','address_update','prepaid'))`.mapWith(Number) })
    .from(C)
    .where(gte(C.startedAt, since))
    .groupBy(C.lang);

  const llm = (
    await db()
      .select({ calls: sql<number>`count(*)`.mapWith(Number), tin: sql<number>`coalesce(sum(${L.inputTokens}),0)`.mapWith(Number), tout: sql<number>`coalesce(sum(${L.outputTokens}),0)`.mapWith(Number) })
      .from(L)
      .where(gte(L.createdAt, since))
  )[0];
  const llmInr = ((llm.tin * PRICE_IN + llm.tout * PRICE_OUT) / 1e6) * USD_INR;
  const msgInr = m.contacted * MSG_COST_INR;
  const totalInr = llmInr + msgInr;

  const writes = await db()
    .select({ status: W.status, n: sql<number>`count(*)`.mapWith(Number) })
    .from(W)
    .where(gte(W.createdAt, since))
    .groupBy(W.status);

  const hour = new Date(Date.now() - 3_600_000);
  const tms = (
    await db()
      .select({
        calls: sql<number>`count(*)`.mapWith(Number),
        errors: sql<number>`count(*) filter (where ${TC.status} is null or ${TC.status} >= 500)`.mapWith(Number),
        rateLimited: sql<number>`count(*) filter (where ${TC.status} = 429)`.mapWith(Number),
        retries: sql<number>`count(*) filter (where ${TC.attempt} > 1)`.mapWith(Number),
        replays: sql<number>`count(*) filter (where ${TC.replay})`.mapWith(Number),
        p50: sql<number | null>`percentile_cont(0.5) within group (order by ${TC.ms})`.mapWith((v) => (v == null ? null : Number(v))),
      })
      .from(TC)
      .where(gte(TC.createdAt, hour))
  )[0];

  return {
    days,
    ...m,
    rescueRate: m.contacted ? m.rescued / m.contacted : 0,
    replyRate: m.contacted ? m.replied / m.contacted : 0,
    byReason,
    byStatus,
    byReasonStatus,
    byOutcome,
    byLang,
    cost: {
      llmCalls: llm.calls,
      inputTokens: llm.tin,
      outputTokens: llm.tout,
      llmInr,
      messagingInr: msgInr,
      totalInr,
      perRescueInr: m.rescued ? totalInr / m.rescued : null,
      assumptions: { usdInr: USD_INR, llmPriceInPerM: PRICE_IN, llmPriceOutPerM: PRICE_OUT, messageCostInr: MSG_COST_INR },
    },
    savings: {
      rtoCostInr: RTO_COST_INR,
      avoidedInr: m.rescued * RTO_COST_INR,
      netInr: m.rescued * RTO_COST_INR - totalInr,
      roi: totalInr > 0 ? (m.rescued * RTO_COST_INR) / totalInr : null,
      budgetPerRescueInr: BUDGET_PER_RESCUE_INR,
    },
    writes,
    tms,
  };
}
