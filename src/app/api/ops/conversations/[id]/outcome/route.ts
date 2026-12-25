import { z } from "zod";
import { opsApplyOutcome } from "@/lib/service/conversations";
import { opsUser } from "@/lib/opsUser";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reattempt"), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), slot: z.enum(["morning", "afternoon", "evening"]) }),
  z.object({ action: z.literal("address_update"), line1: z.string().min(3), landmark: z.string().default(""), city: z.string().default(""), pincode: z.string().regex(/^[1-9]\d{5}$/) }),
  z.object({ action: z.literal("prepaid") }),
  z.object({ action: z.literal("rto"), reason: z.string().default("Confirmed by ops") }),
]);

/** Ops applies an outcome by hand (same idempotent outbox as the agent). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid outcome" }, { status: 400 });
  const r = await opsApplyOutcome(id, parsed.data, await opsUser());
  return Response.json(r, { status: r.ok ? 200 : 422 });
}
