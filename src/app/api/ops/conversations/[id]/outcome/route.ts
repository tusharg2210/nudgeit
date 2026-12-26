import { z } from "zod";
import { SLOTS } from "@/lib/agent/types";
import { jsonError, readJson } from "@/lib/http";
import { opsUser } from "@/lib/opsUser";
import { opsApplyOutcome } from "@/lib/service/conversations";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reattempt"), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), slot: z.enum(SLOTS) }),
  z.object({ action: z.literal("address_update"), line1: z.string().min(3), landmark: z.string().default(""), city: z.string().default(""), pincode: z.string().regex(/^[1-9]\d{5}$/) }),
  z.object({ action: z.literal("prepaid") }),
  z.object({ action: z.literal("rto"), reason: z.string().default("Confirmed by ops") }),
]);

/** Ops applies an outcome by hand (same idempotent outbox as the agent). */
export async function POST(req: Request, ctx: RouteContext<"/api/ops/conversations/[id]/outcome">) {
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError("Invalid outcome", 400);
  const r = await opsApplyOutcome((await ctx.params).id, parsed.data, await opsUser());
  return Response.json(r, { status: r.ok ? 200 : 422 });
}
