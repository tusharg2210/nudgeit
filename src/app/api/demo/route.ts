import { z } from "zod";
import { LANGS, REASON_CODES } from "@/lib/agent/types";
import { jsonError, readJson } from "@/lib/http";
import { startDemoChat } from "@/lib/service/conversations";
import { TmsUnavailableError } from "@/lib/tms/client";

const Body = z.object({
  reason: z.enum(REASON_CODES),
  language: z.enum(LANGS),
  name: z.string().trim().min(1).max(40).default("Demo Customer"),
});

const hits = new Map<string, number[]>();
function limited(ip: string, max = 8, windowMs = 60_000) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > max;
}

/** Public: create a fresh sandbox NDR and start its chat (the "Try it" page). */
export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (limited(ip)) return jsonError("Too many demo chats, wait a minute", 429);
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return jsonError("Pick a reason and a language", 400);
  try {
    const { conv } = await startDemoChat(parsed.data, "web");
    return Response.json({ token: conv.chatToken });
  } catch (e) {
    if (e instanceof TmsUnavailableError) {
      console.error("[demo] sandbox unavailable:", e.message);
      return jsonError("The courier's test system isn't creating new orders right now. Please try again in a few minutes, or open the ops console to see existing chats.", 503);
    }
    return jsonError(e instanceof Error ? e.message : "TMS error, try again", 502);
  }
}
