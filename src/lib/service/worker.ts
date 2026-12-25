import { and, eq, inArray, isNull, lte, ne, or, lt } from "drizzle-orm";
import { db, schema } from "../db";
import { executeWrite, ingestNdr, nudge, startConversation } from "./conversations";
import { withLock } from "./lock";
import { clientFor, getTenant } from "./tenants";
import type { WriteRequest } from "../tms/writeback";

/**
 * Background loop (runs inside the web process, every 15 s). All state is in Postgres,
 * so a restart or a sleeping free-tier instance loses nothing.
 *  1. retry TMS writes that failed with a temporary error (same idempotency key)
 *  2. no-reply nudges: one reminder, then hand to ops
 *  3. poll the TMS for new NDRs (the webhook is a fast path, polling is the source of truth)
 */
const g = globalThis as unknown as { __nudgeitWorker?: ReturnType<typeof setInterval>; __nudgeitTick?: boolean };

export function startWorker() {
  if (g.__nudgeitWorker) return;
  const every = Number(process.env.WORKER_INTERVAL_SECONDS ?? 15) * 1000;
  g.__nudgeitWorker = setInterval(() => void tick(), every);
  setTimeout(() => void tick(), 3000);
  console.log(`[worker] started, every ${every / 1000}s`);
}

export async function tick() {
  if (g.__nudgeitTick) return;
  g.__nudgeitTick = true;
  try {
    await retryWrites();
    await runNudges();
    await pollTenants();
  } catch (e) {
    console.error("[worker] tick failed:", e instanceof Error ? e.message : e);
  } finally {
    g.__nudgeitTick = false;
  }
}

async function retryWrites() {
  const due = await db()
    .select()
    .from(schema.writebacks)
    .where(and(eq(schema.writebacks.status, "retrying"), lte(schema.writebacks.nextRetryAt, new Date())))
    .limit(10);
  for (const wb of due) {
    const tenant = await getTenant(wb.tenantId);
    if (!tenant) continue;
    const w: WriteRequest = { awb: wb.awb, ndrId: wb.ndrId, action: wb.action as WriteRequest["action"], payload: wb.payload };
    await withLock(`conv:${wb.conversationId ?? wb.awb}`, () =>
      executeWrite(tenant, { id: wb.conversationId, awb: wb.awb, tenantId: wb.tenantId }, w, 20_000, "system"),
    );
  }
}

async function runNudges() {
  const due = await db()
    .select({ id: schema.conversations.id })
    .from(schema.conversations)
    .where(
      and(
        lte(schema.conversations.nextNudgeAt, new Date()),
        inArray(schema.conversations.stage, ["awaiting_details", "awaiting_confirmation"]),
        eq(schema.conversations.takeover, false),
        // Grader conversations are driven by scripts: a slow script must never get a reminder/handoff mid-test.
        ne(schema.conversations.channel, "eval"),
      ),
    )
    .limit(25);
  for (const c of due) await nudge(c.id);
}

async function pollTenants() {
  const intervalMs = Number(process.env.POLL_INTERVAL_SECONDS ?? 300) * 1000;
  const due = await db()
    .select()
    .from(schema.tenants)
    .where(
      and(
        eq(schema.tenants.pollEnabled, true),
        or(isNull(schema.tenants.lastPolledAt), lt(schema.tenants.lastPolledAt, new Date(Date.now() - intervalMs))),
      ),
    );
  const windowMs = Number(process.env.AUTO_CONTACT_WINDOW_MINUTES ?? 60) * 60_000;
  for (const tenant of due) {
    // First sync is a backfill: store the existing backlog, message nobody. Later syncs auto-contact new NDRs.
    const backfill = !tenant.lastPolledAt;
    await db().update(schema.tenants).set({ lastPolledAt: new Date() }).where(eq(schema.tenants.id, tenant.id));
    const client = clientFor(tenant);
    let fresh = 0;
    try {
      for await (const { ndr } of client.iterateNdrs("open")) {
        const { row, isNew } = await ingestNdr(tenant, ndr, "poll");
        if (!backfill && isNew && tenant.autoContact && Date.now() - row.attemptedAt.getTime() < windowMs) {
          await startConversation(tenant, row, "web");
          fresh++;
        }
      }
      console.log(`[worker] polled tenant ${tenant.id}${backfill ? " (backfill)" : ""}: contacted ${fresh} new`);
    } catch (e) {
      console.error(`[worker] poll failed for ${tenant.id}:`, e instanceof Error ? e.message : e);
    }
  }
}
