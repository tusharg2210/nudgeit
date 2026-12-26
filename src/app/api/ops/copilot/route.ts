import { z } from "zod";
import { jsonError, readJson } from "@/lib/http";
import { askCopilot } from "@/lib/service/copilot";

export const maxDuration = 60;

const Body = z.object({
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().trim().min(1).max(4000) })).min(1).max(30),
  conversationId: z.uuid().optional(),
});

/** Ops copilot: a question from the ops desk, answered from live data (read-only). */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success || parsed.data.messages.at(-1)?.role !== "user") return jsonError("Ask a question", 400);
  return Response.json(await askCopilot(parsed.data.messages, parsed.data.conversationId));
}
