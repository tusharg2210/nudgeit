import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { ConvState } from "../agent/types";

const ts = (name: string) => timestamp(name, { withTimezone: true });

/** A connected TMS account (one per API key). The key is stored encrypted. */
export const tenants = pgTable("tenants", {
  id: text("id").primaryKey(), // sha256(api key) prefix
  name: text("name").notNull(),
  apiKeyEnc: text("api_key_enc").notNull(),
  source: text("source").notNull().default("ops"), // ops | eval
  pollEnabled: boolean("poll_enabled").notNull().default(false),
  autoContact: boolean("auto_contact").notNull().default(false),
  lastPolledAt: ts("last_polled_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const ndrs = pgTable(
  "ndrs",
  {
    ndrId: text("ndr_id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    awb: text("awb").notNull(),
    brand: text("brand").notNull(),
    reasonCode: text("reason_code").notNull(),
    courierRemark: text("courier_remark").notNull().default(""),
    attemptNo: integer("attempt_no").notNull().default(1),
    attemptedAt: ts("attempted_at").notNull(),
    codAmount: integer("cod_amount").notNull().default(0),
    customerName: text("customer_name").notNull(),
    phone: text("phone").notNull(),
    preferredLanguage: text("preferred_language"),
    address: jsonb("address").$type<{ line1: string; city: string; pincode: string }>().notNull(),
    itemName: text("item_name").notNull().default("your order"),
    source: text("source").notNull().default("poll"), // poll | webhook | eval | demo
    ingestedAt: ts("ingested_at").notNull().defaultNow(),
  },
  (t) => [index("ndrs_tenant_idx").on(t.tenantId, t.attemptedAt), index("ndrs_awb_idx").on(t.awb)],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: text("tenant_id").notNull(),
    ndrId: text("ndr_id").notNull(),
    awb: text("awb").notNull(),
    brand: text("brand").notNull(),
    reasonCode: text("reason_code").notNull(),
    channel: text("channel").notNull().default("web"), // web | telegram | eval
    chatToken: text("chat_token").notNull(),
    telegramChatId: text("telegram_chat_id"),
    state: jsonb("state").$type<ConvState>().notNull(),
    stage: text("stage").notNull(),
    lang: text("lang").notNull(),
    takeover: boolean("takeover").notNull().default(false),
    outcomeAction: text("outcome_action"),
    handoffReason: text("handoff_reason"),
    startedAt: ts("started_at").notNull().defaultNow(),
    firstReplyAt: ts("first_reply_at"),
    lastMessageAt: ts("last_message_at").notNull().defaultNow(),
    resolvedAt: ts("resolved_at"),
    nextNudgeAt: ts("next_nudge_at"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("conv_ndr_uq").on(t.ndrId),
    uniqueIndex("conv_token_uq").on(t.chatToken),
    index("conv_stage_idx").on(t.stage, t.lastMessageAt),
    index("conv_nudge_idx").on(t.nextNudgeAt),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    conversationId: uuid("conversation_id").notNull(),
    direction: text("direction").notNull(), // in | out
    sender: text("sender").notNull(), // customer | agent | ops | system
    body: text("body").notNull(),
    lang: text("lang"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("msg_conv_idx").on(t.conversationId, t.id)],
);

/** Outbox of TMS writes. The idempotency key is unique: the same intent is never written twice. */
export const writebacks = pgTable(
  "writebacks",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    tenantId: text("tenant_id").notNull(),
    conversationId: uuid("conversation_id"),
    awb: text("awb").notNull(),
    ndrId: text("ndr_id").notNull(),
    action: text("action").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    status: text("status").notNull().default("pending"), // pending | succeeded | failed | retrying
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    response: jsonb("response"),
    nextRetryAt: ts("next_retry_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("wb_key_uq").on(t.idempotencyKey),
    index("wb_ndr_idx").on(t.ndrId, t.action),
    index("wb_retry_idx").on(t.status, t.nextRetryAt),
  ],
);

export const timelineEvents = pgTable(
  "timeline_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    tenantId: text("tenant_id").notNull(),
    awb: text("awb").notNull(),
    conversationId: uuid("conversation_id"),
    type: text("type").notNull(),
    actor: text("actor").notNull(), // customer | agent | ops | system | tms
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("tl_awb_idx").on(t.tenantId, t.awb, t.id)],
);

export const optOuts = pgTable(
  "opt_outs",
  {
    tenantId: text("tenant_id").notNull(),
    phoneHash: text("phone_hash").notNull(),
    awb: text("awb").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  // Keyed per shipment, like the TMS's own opted_out flag (and our STOP reply: "no more messages about this order").
  (t) => [primaryKey({ columns: [t.tenantId, t.awb] }), index("opt_outs_phone_idx").on(t.tenantId, t.phoneHash)],
);

export const brandSettings = pgTable("brand_settings", {
  brand: text("brand").primaryKey(),
  tone: text("tone").notNull().default("friendly"),
  allowedActions: text("allowed_actions").array().notNull().default(sql`'{reattempt,address_update,prepaid,rto}'::text[]`),
  languages: text("languages").array().notNull().default(sql`'{en,hinglish,hi,ta}'::text[]`),
  opsContact: text("ops_contact").notNull().default("1800-200-3355"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const llmCalls = pgTable("llm_calls", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  conversationId: uuid("conversation_id"),
  /** "agent" (understanding a customer reply, counted in cost per rescue) or "copilot" (ops questions). */
  purpose: text("purpose").notNull().default("agent"),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  latencyMs: integer("latency_ms").notNull().default(0),
  ok: boolean("ok").notNull().default(true),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/** Every HTTP call to the TMS (for the integration-health view). */
export const tmsCalls = pgTable(
  "tms_calls",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    tenantId: text("tenant_id").notNull(),
    method: text("method").notNull(),
    path: text("path").notNull(),
    status: integer("status"),
    attempt: integer("attempt").notNull(),
    ms: integer("ms").notNull(),
    replay: boolean("replay").notNull().default(false),
    idempotencyKey: text("idempotency_key"),
    error: text("error"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("tms_calls_idx").on(t.createdAt)],
);
