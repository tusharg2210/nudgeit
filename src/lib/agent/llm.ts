import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import type { LlmExtraction, Lang, ReasonCode, Stage } from "./types";

/**
 * Gemini is only a fallback for messages the rules can't understand.
 * It receives MASKED text (no names, phones, addresses or pincodes) and returns strict JSON.
 * It never writes customer-facing text.
 */

export interface LlmUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  ok: boolean;
}

const SCHEMA = {
  type: "object",
  properties: {
    intent: {
      type: "string",
      enum: ["reschedule", "address", "prepaid", "return", "yes", "no", "discount", "abuse", "stop", "human", "off_topic", "unclear"],
    },
    day_offset: { type: ["integer", "null"], description: "Days from today for a reschedule: 0=today, 1=tomorrow, 2=day after tomorrow" },
    slot: { type: ["string", "null"], enum: ["morning", "afternoon", "evening", null] },
    line1: { type: ["string", "null"], description: "House/flat and street part of the address, keep placeholders like <NUM_1> as-is" },
    landmark: { type: ["string", "null"] },
    pincode: { type: ["string", "null"], description: "The pincode placeholder or digits as written" },
  },
  required: ["intent"],
};

const SYSTEM = `You classify ONE customer reply in a delivery-rescue chat for an Indian courier.
The customer may write English, Hinglish (Hindi in Roman script), Hindi (Devanagari) or Tamil.
Personal data is replaced by placeholders like <NUM_1>, <NAME_1>; copy placeholders exactly, never invent digits.
Intents:
- reschedule: wants delivery on a day/time (fill day_offset and slot if stated; morning<12, afternoon 12-16, evening after 16)
- address: gives or corrects the delivery address (fill line1, landmark, pincode)
- prepaid: wants to pay online / UPI instead of cash
- return: does not want the order / never ordered / cancel
- yes / no: confirms or rejects the agent's last question
- discount: asks for a discount, refund, cashback or freebie
- abuse: insults or angry rudeness
- stop: asks to stop messages / unsubscribe
- human: asks for a human or a call
- off_topic: unrelated to the delivery
- unclear: anything else
Return only JSON.`;

export function createGeminiExtractor(opts?: {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  onUsage?: (u: LlmUsage) => void;
}) {
  const apiKey = opts?.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) return undefined;
  const model = opts?.model ?? process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  const timeoutMs = opts?.timeoutMs ?? 6000;

  return async function extract(
    maskedText: string,
    ctx: { reason: ReasonCode; stage: Stage; lang: Lang },
  ): Promise<LlmExtraction | null> {
    const started = Date.now();
    try {
      const res = await ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Failure reason: ${ctx.reason}. Conversation stage: ${ctx.stage}. Customer language so far: ${ctx.lang}.\nCustomer reply: """${maskedText}"""`,
              },
            ],
          },
        ],
        config: {
          systemInstruction: SYSTEM,
          responseMimeType: "application/json",
          responseJsonSchema: SCHEMA,
          temperature: 0,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          abortSignal: AbortSignal.timeout(timeoutMs),
        },
      });
      const u = res.usageMetadata;
      opts?.onUsage?.({
        model,
        inputTokens: u?.promptTokenCount ?? 0,
        outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
        latencyMs: Date.now() - started,
        ok: true,
      });
      const parsed = JSON.parse(res.text ?? "null") as LlmExtraction | null;
      if (!parsed || typeof parsed.intent !== "string") return null;
      return parsed;
    } catch {
      opts?.onUsage?.({ model, inputTokens: 0, outputTokens: 0, latencyMs: Date.now() - started, ok: false });
      return null;
    }
  };
}
