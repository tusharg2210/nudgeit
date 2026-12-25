import { z } from "zod";
import { asc, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { brandSettings, saveBrandSettings } from "@/lib/service/brands";
import { opsTenant } from "@/lib/service/tenants";

const Brand = z.object({
  brand: z.string().min(1).max(60),
  tone: z.enum(["friendly", "formal"]),
  allowedActions: z.array(z.enum(["reattempt", "address_update", "prepaid", "rto"])).min(1),
  languages: z.array(z.enum(["en", "hinglish", "hi", "ta"])).min(1),
  opsContact: z.string().min(3).max(40),
});

export async function GET() {
  const brands = await db().selectDistinct({ brand: schema.ndrs.brand }).from(schema.ndrs).orderBy(asc(schema.ndrs.brand));
  const list = await Promise.all(brands.map(async (b) => ({ brand: b.brand, ...(await brandSettings(b.brand)) })));
  const t = await opsTenant();
  const ndrCount = (await db().select({ n: sql<number>`count(*)`.mapWith(Number) }).from(schema.ndrs))[0].n;
  return Response.json({
    brands: list,
    tms: t ? { name: t.name, id: t.id, polling: t.pollEnabled, autoContact: t.autoContact, lastPolledAt: t.lastPolledAt, ndrs: ndrCount } : null,
    evalHooks: process.env.ENABLE_EVAL_HOOKS === "true",
  });
}

export async function PUT(req: Request) {
  const parsed = Brand.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid settings" }, { status: 400 });
  const { brand, ...s } = parsed.data;
  await saveBrandSettings(brand, s);
  return Response.json({ ok: true });
}
