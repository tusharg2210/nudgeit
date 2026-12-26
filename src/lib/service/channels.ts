import { createHash } from "node:crypto";
import type { schema } from "../db";

type Conversation = typeof schema.conversations.$inferSelect;

const TG = () => process.env.TELEGRAM_BOT_TOKEN;

async function telegram(method: string, body: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${TG()}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: unknown; description?: string };
  if (!json.ok) throw new Error(`telegram ${method}: ${json.description ?? res.status}`);
  return json.result;
}

/** Send a text message to a Telegram chat. */
export const sendTelegram = (chatId: string, text: string) => telegram("sendMessage", { chat_id: chatId, text, disable_web_page_preview: true });

/** Secret Telegram must echo in X-Telegram-Bot-Api-Secret-Token (derived, never the bot token itself). */
export const telegramSecret = () => createHash("sha256").update(`tg|${process.env.APP_SECRET ?? ""}`).digest("hex").slice(0, 48);

let botName: string | null | undefined;
export async function telegramBotUsername(): Promise<string | null> {
  if (!TG()) return null;
  if (botName !== undefined) return botName;
  try {
    botName = ((await telegram("getMe", {})) as { username: string }).username;
  } catch {
    botName = null;
  }
  return botName;
}

/** Point Telegram at our webhook (on boot, when the app has a public URL). */
export async function registerTelegramWebhook(publicUrl: string) {
  if (!TG()) return false;
  await telegram("setWebhook", { url: `${publicUrl.replace(/\/$/, "")}/api/telegram`, secret_token: telegramSecret(), allowed_updates: ["message"], drop_pending_updates: true });
  return true;
}

/**
 * Deliver an outgoing message to the customer's channel.
 * - web / eval: the message is already stored; the WhatsApp-style chat page reads it from the DB.
 * - telegram: also pushed to the customer's Telegram chat.
 * Callers must go through `send()` in conversations.ts (opt-out + promise checks), never call this directly.
 */
export async function deliverToChannel(conv: Conversation, text: string): Promise<void> {
  if (conv.telegramChatId && TG()) await sendTelegram(conv.telegramChatId, text);
}
