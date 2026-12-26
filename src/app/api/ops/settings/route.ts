import { z } from "zod";
import { ACTIONS, LANGS } from "@/lib/agent/types";
import { jsonError, readJson } from "@/lib/http";
import { saveBrandSettings } from "@/lib/service/brands";
import { settingsOverview } from "@/lib/service/ops";

const Brand = z.object({
  brand: z.string().min(1).max(60),
  tone: z.enum(["friendly", "formal"]),
  allowedActions: z.array(z.enum(ACTIONS)).min(1),
  languages: z.array(z.enum(LANGS)).min(1),
  opsContact: z.string().min(3).max(40),
});

export async function GET() {
  return Response.json(await settingsOverview());
}

export async function PUT(req: Request) {
  const parsed = Brand.safeParse(await readJson(req));
  if (!parsed.success) return jsonError("Invalid settings", 400);
  const { brand, ...settings } = parsed.data;
  await saveBrandSettings(brand, settings);
  return Response.json({ ok: true });
}
