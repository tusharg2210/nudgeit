import { metrics } from "@/lib/service/ops";

export async function GET(req: Request) {
  const raw = Number(new URL(req.url).searchParams.get("days") ?? 7);
  const days = raw === 0 ? 0 : Math.min(90, Math.max(1, raw || 7)); // 0 = all time
  return Response.json(await metrics(days));
}
