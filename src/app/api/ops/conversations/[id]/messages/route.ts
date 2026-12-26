import { jsonError, readJson } from "@/lib/http";
import { opsUser } from "@/lib/opsUser";
import { opsSendMessage } from "@/lib/service/conversations";

export async function POST(req: Request, ctx: RouteContext<"/api/ops/conversations/[id]/messages">) {
  const text = (await readJson<{ text: string }>(req))?.text?.trim();
  if (!text) return jsonError("Message is empty", 400);
  const r = await opsSendMessage((await ctx.params).id, text.slice(0, 1000), await opsUser());
  return Response.json(r, { status: r.ok ? 200 : 422 });
}
