import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { opsUser } from "@/lib/opsUser";
import { addTimeline, startConversation } from "@/lib/service/conversations";
import { getTenant } from "@/lib/service/tenants";

/** "Contact" button on a not-yet-contacted NDR: start the chat now. */
export async function POST(req: Request) {
  const ndrId = (await readJson<{ ndrId: string }>(req))?.ndrId;
  if (!ndrId) return jsonError("ndrId required", 400);
  const [ndr] = await db().select().from(schema.ndrs).where(eq(schema.ndrs.ndrId, ndrId)).limit(1);
  const tenant = ndr && (await getTenant(ndr.tenantId));
  if (!ndr || !tenant) return jsonError("NDR not found", 404);
  const { conv, created } = await startConversation(tenant, ndr, "web");
  if (created) await addTimeline(conv, "CONTACT_REQUESTED", "ops", { by: await opsUser() });
  return Response.json({ id: conv.id });
}
