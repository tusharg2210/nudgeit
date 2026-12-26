import { and, asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { readJson } from "@/lib/http";
import { sendTelegram, telegramSecret } from "@/lib/service/channels";
import { addTimeline, conversationByToken, handleCustomerMessage, startDemoChat } from "@/lib/service/conversations";

export const maxDuration = 60;

type Update = { message?: { chat: { id: number }; from?: { first_name?: string }; text?: string } };

const HELP =
  "Hi! This is the nudgeit demo bot for Dellivery.\n\nSend /start to get a sample failed delivery and chat with the agent in English, Hinglish, हिन्दी or தமிழ். Reply STOP anytime.";

const ok = () => Response.json({ ok: true });

/** /start [chatToken]: link this Telegram chat to an existing conversation, or start a fresh demo one. */
async function linkChat(chatId: string, token: string | undefined, firstName: string | undefined) {
  const conv =
    (token && (await conversationByToken(token))) ||
    (await startDemoChat({ reason: "CUSTOMER_NOT_REACHABLE", language: "hinglish", name: firstName || "Customer" }, "telegram")).conv;
  const C = schema.conversations;
  // A Telegram chat follows one conversation at a time.
  await db().update(C).set({ telegramChatId: null }).where(eq(C.telegramChatId, chatId));
  await db().update(C).set({ telegramChatId: chatId, channel: "telegram" }).where(eq(C.id, conv.id));
  await addTimeline(conv, "TELEGRAM_LINKED", "customer");
  // Replay the agent's latest messages (they already passed the checks in send()).
  const M = schema.messages;
  const sent = await db().select().from(M).where(and(eq(M.conversationId, conv.id), eq(M.direction, "out"))).orderBy(asc(M.id));
  for (const m of sent.slice(-3)) await sendTelegram(chatId, m.body);
}

/** Telegram webhook: the customer chats with the same agent on Telegram. */
export async function POST(req: Request) {
  if (!process.env.TELEGRAM_BOT_TOKEN || req.headers.get("x-telegram-bot-api-secret-token") !== telegramSecret()) {
    return Response.json({ ok: false }, { status: 401 });
  }
  const msg = (await readJson<Update>(req))?.message;
  if (!msg?.text) return ok();
  const chatId = String(msg.chat.id);
  const text = msg.text.trim();
  try {
    if (text.startsWith("/start")) {
      await linkChat(chatId, text.split(/\s+/)[1], msg.from?.first_name);
      return ok();
    }
    const C = schema.conversations;
    const [conv] = text === "/help" ? [] : await db().select().from(C).where(eq(C.telegramChatId, chatId)).orderBy(desc(C.startedAt)).limit(1);
    if (!conv) {
      await sendTelegram(chatId, HELP);
      return ok();
    }
    // Replies are pushed to Telegram by send() (with opt-out + promise checks).
    await handleCustomerMessage(conv.id, text.slice(0, 1000));
  } catch (e) {
    console.error("[telegram] update failed:", e instanceof Error ? e.message : e);
  }
  return ok();
}
