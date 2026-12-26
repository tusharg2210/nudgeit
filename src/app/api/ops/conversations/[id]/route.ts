import { z } from "zod";
import { jsonError } from "@/lib/http";
import { conversationDetail } from "@/lib/service/ops";

export async function GET(_req: Request, ctx: RouteContext<"/api/ops/conversations/[id]">) {
  const { id } = await ctx.params;
  const detail = z.uuid().safeParse(id).success ? await conversationDetail(id) : null;
  return detail ? Response.json(detail) : jsonError("not found", 404);
}
