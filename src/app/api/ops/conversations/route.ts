import { listForOps } from "@/lib/service/ops";

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const data = await listForOps({
    view: p.get("view") === "backlog" ? "backlog" : "conversations",
    stage: p.get("stage") || undefined,
    reason: p.get("reason") || undefined,
    lang: p.get("lang") || undefined,
    q: p.get("q")?.trim() || undefined,
    page: Number(p.get("page") ?? 1) || 1,
  });
  return Response.json(data);
}
