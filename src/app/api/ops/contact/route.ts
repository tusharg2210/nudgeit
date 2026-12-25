import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addTimeline, startConversation } from "@/lib/service/conversations";
import { getTenant } from "@/lib/service/tenants";
import { opsUser } from "@/lib/opsUser";

/** "Contact" button on a not-yet-contacted NDR: start the chat now. */
export async function POST(req: Request) {
  const { ndrId } = (await req.json().catch(() => ({}))) as { ndrId?: string };
  if (!ndrId) return Response.json({ error: "ndrId required" }, { status: 400 });
  const ndr = (await db().select().from(schema.ndrs).where(eq(schema.ndrs.ndrId, ndrId)).limit(1))[0];
  if (!ndr) return Response.json({ error: "NDR not found" }, { status: 404 });
  const tenant = await getTenant(ndr.tenantId);
  if (!tenant) return Response.json({ error: "Tenant not found" }, { status: 404 });
  const { conv, created } = await startConversation(tenant, ndr, "web");
  if (created) await addTimeline(conv, "CONTACT_REQUESTED", "ops", { by: await opsUser() });
  return Response.json({ id: conv.id, created });
}
