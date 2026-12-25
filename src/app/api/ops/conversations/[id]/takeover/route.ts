import { setTakeover } from "@/lib/service/conversations";
import { opsUser } from "@/lib/opsUser";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const { on } = (await req.json().catch(() => ({}))) as { on?: boolean };
  const conv = await setTakeover(id, on !== false, await opsUser());
  return conv ? Response.json({ ok: true, takeover: conv.takeover }) : Response.json({ error: "not found" }, { status: 404 });
}
