import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handleCustomerMessage } from "@/lib/service/conversations";
import { telegramBotUsername } from "@/lib/service/channels";

async function byToken(token: string) {
  return (await db().select().from(schema.conversations).where(eq(schema.conversations.chatToken, token)).limit(1))[0];
}

/** Customer chat (WhatsApp-style page). The token in the link is the only credential; no PII beyond first name is returned. */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const conv = await byToken(token);
  if (!conv) return Response.json({ error: "Chat not found" }, { status: 404 });
  const [ndr] = await db().select({ name: schema.ndrs.customerName, brand: schema.ndrs.brand, item: schema.ndrs.itemName }).from(schema.ndrs).where(eq(schema.ndrs.ndrId, conv.ndrId)).limit(1);
  const msgs = await db()
    .select({ id: schema.messages.id, direction: schema.messages.direction, sender: schema.messages.sender, body: schema.messages.body, createdAt: schema.messages.createdAt })
    .from(schema.messages)
    .where(eq(schema.messages.conversationId, conv.id))
    .orderBy(asc(schema.messages.id));
  return Response.json({
    brand: conv.brand,
    firstName: ndr?.name.split(" ")[0] ?? "",
    item: ndr?.item,
    awb: conv.awb,
    stage: conv.stage,
    lang: conv.lang,
    takeover: conv.takeover,
    telegram: await telegramBotUsername().then((u) => (u ? `https://t.me/${u}?start=${token}` : null)),
    messages: msgs,
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const conv = await byToken(token);
  if (!conv) return Response.json({ error: "Chat not found" }, { status: 404 });
  const { text } = (await req.json().catch(() => ({}))) as { text?: string };
  if (!text?.trim()) return Response.json({ error: "Message is empty" }, { status: 400 });
  const res = await handleCustomerMessage(conv.id, text.trim().slice(0, 1000));
  return Response.json({ replies: res?.replies ?? [] });
}
