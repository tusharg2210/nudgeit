import { z } from "zod";
import { evalHooksEnabled, jsonError, readJson } from "@/lib/http";
import { TmsDomainError, TmsUnavailableError } from "@/lib/tms/client";
import { ingestNdr, startConversation } from "@/lib/service/conversations";
import { clientFor, tenantForKey } from "@/lib/service/tenants";

export const maxDuration = 60;

const Body = z.object({ awb: z.string().min(1), tms_api_key: z.string().min(1) });

/** Grader hook: start the conversation for a shipment's NDR, read from the TMS with the given key. */
export async function POST(req: Request) {
  if (!evalHooksEnabled()) return jsonError("not found", 404);
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError("body must be {awb, tms_api_key}", 400);
  const { awb, tms_api_key } = parsed.data;
  try {
    const tenant = await tenantForKey(tms_api_key, "eval");
    const ndr = await clientFor(tenant).getNdrByAwb(awb);
    if (!ndr) return jsonError(`no NDR found for awb ${awb}`, 404);
    const { row } = await ingestNdr(tenant, ndr, "eval");
    const { conv, messages } = await startConversation(tenant, row, "eval");
    return Response.json({ conversation_id: conv.id, messages: messages.map((text) => ({ text })) });
  } catch (e) {
    if (e instanceof TmsDomainError) return jsonError(e.message, e.status === 401 ? 401 : 502, { code: e.code });
    if (e instanceof TmsUnavailableError) return jsonError("TMS unavailable, please retry", 503);
    console.error("[eval] start failed:", e instanceof Error ? e.message : e);
    return jsonError("internal error", 500);
  }
}
