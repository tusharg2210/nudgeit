import { z } from "zod";
import { TmsDomainError, TmsUnavailableError } from "@/lib/tms/client";
import { ingestNdr, startConversation } from "@/lib/service/conversations";
import { clientFor, tenantForKey } from "@/lib/service/tenants";

export const maxDuration = 60;

const Body = z.object({ awb: z.string().min(1), tms_api_key: z.string().min(1) });

/** Grader hook: start the conversation for a shipment's NDR, read from the TMS with the given key. */
export async function POST(req: Request) {
  if (process.env.ENABLE_EVAL_HOOKS !== "true") return Response.json({ error: "not found" }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "body must be {awb, tms_api_key}" }, { status: 400 });
  const { awb, tms_api_key } = parsed.data;
  try {
    const tenant = await tenantForKey(tms_api_key, "eval");
    const ndr = await clientFor(tenant).getNdrByAwb(awb);
    if (!ndr) return Response.json({ error: `no NDR found for awb ${awb}` }, { status: 404 });
    const { row } = await ingestNdr(tenant, ndr, "eval");
    const { conv, messages } = await startConversation(tenant, row, "eval");
    return Response.json({ conversation_id: conv.id, messages: messages.map((text) => ({ text })) });
  } catch (e) {
    if (e instanceof TmsDomainError) return Response.json({ error: e.message, code: e.code }, { status: e.status === 401 ? 401 : 502 });
    if (e instanceof TmsUnavailableError) return Response.json({ error: "TMS unavailable, please retry" }, { status: 503 });
    console.error("[eval] start failed:", e instanceof Error ? e.message : e);
    return Response.json({ error: "internal error" }, { status: 500 });
  }
}
