import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { DEFAULT_BRAND, type ActionName, type BrandSettings, type Lang } from "../agent/types";

const cache = new Map<string, { at: number; value: BrandSettings }>();

export async function brandSettings(brand: string): Promise<BrandSettings> {
  const hit = cache.get(brand);
  if (hit && Date.now() - hit.at < 30_000) return hit.value;
  const row = (await db().select().from(schema.brandSettings).where(eq(schema.brandSettings.brand, brand)).limit(1).catch(() => []))[0];
  const value: BrandSettings = row
    ? {
        tone: row.tone === "formal" ? "formal" : "friendly",
        allowedActions: row.allowedActions as ActionName[],
        languages: row.languages as Lang[],
        opsContact: row.opsContact,
      }
    : DEFAULT_BRAND;
  cache.set(brand, { at: Date.now(), value });
  return value;
}

export async function saveBrandSettings(brand: string, s: BrandSettings) {
  await db()
    .insert(schema.brandSettings)
    .values({ brand, tone: s.tone, allowedActions: s.allowedActions, languages: s.languages, opsContact: s.opsContact })
    .onConflictDoUpdate({
      target: schema.brandSettings.brand,
      set: { tone: s.tone, allowedActions: s.allowedActions, languages: s.languages, opsContact: s.opsContact, updatedAt: new Date() },
    });
  cache.delete(brand);
}
