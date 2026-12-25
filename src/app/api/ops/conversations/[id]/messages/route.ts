import { opsSendMessage } from "@/lib/service/conversations";
import { opsUser } from "@/lib/opsUser";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const { text } = (await req.json().catch(() => ({}))) as { text?: string };
  if (!text?.trim()) return Response.json({ error: "Message is empty" }, { status: 400 });
  const r = await opsSendMessage(id, text.trim().slice(0, 1000), await opsUser());
  return Response.json(r, { status: r.ok ? 200 : 422 });
}
