import { z } from "zod";
import { ingestNdr, startConversation } from "@/lib/service/conversations";
import { clientFor, ensureOpsTenant } from "@/lib/service/tenants";

const Body = z.object({
  reason: z.enum(["CUSTOMER_NOT_REACHABLE", "ADDRESS_ISSUE", "FUTURE_DELIVERY_REQUESTED", "CUSTOMER_REFUSED", "COD_NOT_READY"]),
  language: z.enum(["en", "hinglish", "hi", "ta"]),
  name: z.string().trim().min(1).max(40).default("Demo Customer"),
});

const hits = new Map<string, number[]>();
function limited(ip: string, max = 8, windowMs = 60_000) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > max;
}

/** Public: create a fresh sandbox NDR and start its chat (the "Try it" page). */
export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (limited(ip)) return Response.json({ error: "Too many demo chats, wait a minute" }, { status: 429 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Pick a reason and a language" }, { status: 400 });
  const tenant = await ensureOpsTenant();
  if (!tenant) return Response.json({ error: "TMS is not connected" }, { status: 503 });
  try {
    const { data: ndr } = await clientFor(tenant).createSandboxNdr({ reason_code: parsed.data.reason, language: parsed.data.language, customer_name: parsed.data.name });
    const { row } = await ingestNdr(tenant, ndr, "demo");
    const { conv } = await startConversation(tenant, row, "web");
    return Response.json({ id: conv.id, token: conv.chatToken, awb: row.awb });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "TMS error, try again" }, { status: 502 });
  }
}
