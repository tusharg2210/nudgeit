import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { hashKey, TmsClient } from "../tms/client";
import { decrypt, encrypt } from "./crypto";
import { maskForLog } from "../agent/mask";

export type Tenant = typeof schema.tenants.$inferSelect;

/** Find or register the tenant for a TMS API key. */
export async function tenantForKey(apiKey: string, source: "ops" | "eval", name?: string): Promise<Tenant> {
  const id = hashKey(apiKey);
  const found = await db().select().from(schema.tenants).where(eq(schema.tenants.id, id)).limit(1);
  if (found[0]) return found[0];
  const [row] = await db()
    .insert(schema.tenants)
    .values({ id, name: name ?? (source === "eval" ? `Eval ${id.slice(0, 6)}` : `TMS ${id.slice(0, 6)}`), apiKeyEnc: encrypt(apiKey), source })
    .onConflictDoNothing()
    .returning();
  return row ?? (await db().select().from(schema.tenants).where(eq(schema.tenants.id, id)).limit(1))[0];
}

export async function getTenant(id: string): Promise<Tenant | undefined> {
  return (await db().select().from(schema.tenants).where(eq(schema.tenants.id, id)).limit(1))[0];
}

const clients = new Map<string, TmsClient>();

/** TMS client for a tenant. Every HTTP call is logged (without PII) for the integration view. */
export function clientFor(t: Tenant): TmsClient {
  let c = clients.get(t.id);
  if (!c) {
    c = new TmsClient({
      apiKey: decrypt(t.apiKeyEnc),
      onCall: (log) => {
        db()
          .insert(schema.tmsCalls)
          .values({
            tenantId: t.id,
            method: log.method,
            path: maskForLog(log.path.replace(/\?.*$/, "")),
            status: log.status,
            attempt: log.attempt,
            ms: log.ms,
            replay: log.replay,
            idempotencyKey: log.idempotencyKey,
            error: log.error,
          })
          .catch(() => {});
      },
    });
    clients.set(t.id, c);
  }
  return c;
}

/**
 * The ops console needs a TMS account. If OPS_TMS_API_KEY is set we use it; otherwise (sandbox only)
 * we create one sandbox tenant once and keep it, so the live link works with nobody configuring it.
 */
export async function ensureOpsTenant(): Promise<Tenant | null> {
  const existing = (await db().select().from(schema.tenants).where(eq(schema.tenants.source, "ops")).limit(1))[0];
  if (existing) return existing;
  let apiKey = process.env.OPS_TMS_API_KEY;
  if (!apiKey) {
    if (process.env.AUTO_SANDBOX_TENANT === "false") return null;
    const base = process.env.TMS_BASE_URL ?? "https://d2fx6o52qv8n2b.cloudfront.net";
    for (let attempt = 0; attempt < 4 && !apiKey; attempt++) {
      try {
        const res = await fetch(`${base}/v1/sandbox/tenants`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "nudgeit ops" }),
          signal: AbortSignal.timeout(10_000),
        });
        if (res.ok) apiKey = ((await res.json()) as { api_key: string }).api_key;
      } catch {}
      if (!apiKey) await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
    if (!apiKey) return null;
  }
  const t = await tenantForKey(apiKey, "ops", "Dellivery (sandbox)");
  await db().update(schema.tenants).set({ source: "ops", pollEnabled: true, autoContact: true, name: "Dellivery (sandbox)" }).where(eq(schema.tenants.id, t.id));
  return { ...t, source: "ops", pollEnabled: true, autoContact: true };
}

export async function opsTenant(): Promise<Tenant | null> {
  return (await db().select().from(schema.tenants).where(eq(schema.tenants.source, "ops")).limit(1))[0] ?? null;
}
