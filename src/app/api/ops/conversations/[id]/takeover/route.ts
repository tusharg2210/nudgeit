import { jsonError, readJson } from "@/lib/http";
import { opsUser } from "@/lib/opsUser";
import { setTakeover } from "@/lib/service/conversations";

export async function POST(req: Request, ctx: RouteContext<"/api/ops/conversations/[id]/takeover">) {
  const on = (await readJson<{ on: boolean }>(req))?.on !== false;
  const conv = await setTakeover((await ctx.params).id, on, await opsUser());
  return conv ? Response.json({ ok: true }) : jsonError("not found", 404);
}
