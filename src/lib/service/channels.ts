import type { schema } from "../db";

type Conversation = typeof schema.conversations.$inferSelect;

/**
 * Deliver an outgoing message to the customer's channel.
 * - web / eval: the message is already stored; the WhatsApp-style chat page reads it from the DB.
 * - telegram: also pushed to the customer's Telegram chat.
 * Callers must go through `send()` in conversations.ts (opt-out + promise checks), never call this directly.
 */
export async function deliverToChannel(conv: Conversation, text: string): Promise<void> {
  if (conv.telegramChatId && process.env.TELEGRAM_BOT_TOKEN) {
    const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: conv.telegramChatId, text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`telegram ${res.status}`);
  }
}
