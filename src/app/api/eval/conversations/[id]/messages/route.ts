import { z } from "zod";
import { evalHooksEnabled, jsonError, readJson } from "@/lib/http";
import { handleCustomerMessage } from "@/lib/service/conversations";

export const maxDuration = 60;

const Body = z.object({ text: z.string() });

/** Grader hook: deliver one customer message; respond once the agent has finished acting (incl. TMS write-back). */
export async function POST(req: Request, ctx: RouteContext<"/api/eval/conversations/[id]/messages">) {
  if (!evalHooksEnabled()) return jsonError("not found", 404);
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError("conversation not found", 404);
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError("body must be {text}", 400);
  try {
    const res = await handleCustomerMessage(id, parsed.data.text, { budgetMs: 25_000 });
    if (!res) return jsonError("conversation not found", 404);
    return Response.json({ messages: res.replies.map((text) => ({ text })) });
  } catch (e) {
    console.error("[eval] message failed:", e instanceof Error ? e.message : e);
    return jsonError("internal error", 500);
  }
}
