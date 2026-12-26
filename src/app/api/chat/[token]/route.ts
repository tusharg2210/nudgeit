import { jsonError, readJson } from "@/lib/http";
import { chatView, conversationByToken, handleCustomerMessage } from "@/lib/service/conversations";

/** Customer chat (WhatsApp-style page). */
export async function GET(_req: Request, ctx: RouteContext<"/api/chat/[token]">) {
  const view = await chatView((await ctx.params).token);
  return view ? Response.json(view) : jsonError("Chat not found", 404);
}

export async function POST(req: Request, ctx: RouteContext<"/api/chat/[token]">) {
  const conv = await conversationByToken((await ctx.params).token);
  if (!conv) return jsonError("Chat not found", 404);
  const text = (await readJson<{ text: string }>(req))?.text?.trim();
  if (!text) return jsonError("Message is empty", 400);
  const res = await handleCustomerMessage(conv.id, text.slice(0, 1000));
  return Response.json({ replies: res?.replies ?? [] });
}
