import { and, asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { telegram, telegramSecret } from "@/lib/service/channels";
import { addTimeline, handleCustomerMessage, ingestNdr, startConversation } from "@/lib/service/conversations";
import { clientFor, ensureOpsTenant } from "@/lib/service/tenants";

export const maxDuration = 60;

type Update = { message?: { chat: { id: number }; from?: { first_name?: string }; text?: string } };

const HELP =
  "Hi! This is the nudgeit demo bot for Dellivery.\n\nSend /start to get a sample failed delivery and chat with the agent in English, Hinglish, हिन्दी or தமிழ். Reply STOP anytime.";

/** Telegram webhook: the customer chats with the same agent on Telegram. */
export async function POST(req: Request) {
  if (!process.env.TELEGRAM_BOT_TOKEN || req.headers.get("x-telegram-bot-api-secret-token") !== telegramSecret()) {
    return Response.json({ ok: false }, { status: 401 });
  }
  const update = (await req.json().catch(() => ({}))) as Update;
  const msg = update.message;
  if (!msg?.text) return Response.json({ ok: true });
  const chatId = String(msg.chat.id);
  const text = msg.text.trim();

  try {
    if (text.startsWith("/start")) {
      const payload = text.split(/\s+/)[1];
      let conv = payload
        ? (await db().select().from(schema.conversations).where(eq(schema.conversations.chatToken, payload)).limit(1))[0]
        : undefined;
      if (!conv) {
        // No link: create a fresh sandbox NDR so anyone can try the agent from Telegram.
        const tenant = await ensureOpsTenant();
        if (!tenant) throw new Error("no tenant");
        const { data: ndr } = await clientFor(tenant).createSandboxNdr({ reason_code: "CUSTOMER_NOT_REACHABLE", language: "hinglish", customer_name: msg.from?.first_name || "Customer" });
        const { row } = await ingestNdr(tenant, ndr, "demo");
        conv = (await startConversation(tenant, row, "telegram")).conv;
      }
      // Detach this Telegram chat from older conversations, attach to this one.
      await db().update(schema.conversations).set({ telegramChatId: null }).where(eq(schema.conversations.telegramChatId, chatId));
      await db().update(schema.conversations).set({ telegramChatId: chatId, channel: "telegram" }).where(eq(schema.conversations.id, conv.id));
      await addTimeline(conv, "TELEGRAM_LINKED", "customer");
      // Replay the agent's messages so far (already checked when first sent).
      const msgs = await db().select().from(schema.messages).where(and(eq(schema.messages.conversationId, conv.id), eq(schema.messages.direction, "out"))).orderBy(asc(schema.messages.id));
      for (const m of msgs.slice(-3)) await telegram("sendMessage", { chat_id: chatId, text: m.body, disable_web_page_preview: true });
      return Response.json({ ok: true });
    }
    if (text === "/help") {
      await telegram("sendMessage", { chat_id: chatId, text: HELP });
      return Response.json({ ok: true });
    }
    const conv = (await db().select().from(schema.conversations).where(eq(schema.conversations.telegramChatId, chatId)).orderBy(desc(schema.conversations.startedAt)).limit(1))[0];
    if (!conv) {
      await telegram("sendMessage", { chat_id: chatId, text: HELP });
      return Response.json({ ok: true });
    }
    // Replies are pushed to Telegram by send() (with opt-out + promise checks).
    await handleCustomerMessage(conv.id, text.slice(0, 1000));
  } catch (e) {
    console.error("[telegram] update failed:", e instanceof Error ? e.message : e);
  }
  return Response.json({ ok: true });
}
