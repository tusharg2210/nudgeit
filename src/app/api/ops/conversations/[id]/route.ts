import { z } from "zod";
import { conversationDetail } from "@/lib/service/ops";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return Response.json({ error: "not found" }, { status: 404 });
  const d = await conversationDetail(id);
  return d ? Response.json(d) : Response.json({ error: "not found" }, { status: 404 });
}
