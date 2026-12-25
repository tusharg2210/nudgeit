import { z } from "zod";
import { handleCustomerMessage } from "@/lib/service/conversations";

export const maxDuration = 60;

const Body = z.object({ text: z.string() });
const Uuid = z.string().uuid();

/** Grader hook: deliver one customer message; respond once the agent has finished acting (incl. TMS write-back). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (process.env.ENABLE_EVAL_HOOKS !== "true") return Response.json({ error: "not found" }, { status: 404 });
  const { id } = await ctx.params;
  if (!Uuid.safeParse(id).success) return Response.json({ error: "conversation not found" }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "body must be {text}" }, { status: 400 });
  try {
    const res = await handleCustomerMessage(id, parsed.data.text, { budgetMs: 25_000 });
    if (!res) return Response.json({ error: "conversation not found" }, { status: 404 });
    return Response.json({ messages: res.replies.map((text) => ({ text })) });
  } catch (e) {
    console.error("[eval] message failed:", e instanceof Error ? e.message : e);
    return Response.json({ error: "internal error" }, { status: 500 });
  }
}
