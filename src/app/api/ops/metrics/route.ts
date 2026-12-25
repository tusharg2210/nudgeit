import { metrics } from "@/lib/service/ops";

export async function GET(req: Request) {
  const days = Math.min(90, Math.max(1, Number(new URL(req.url).searchParams.get("days") ?? 7) || 7));
  return Response.json(await metrics(days));
}
