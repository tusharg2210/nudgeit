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
