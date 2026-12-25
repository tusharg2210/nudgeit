import type { ConvState } from "./types";

/**
 * What to do when the customer hasn't replied in time.
 * Rule from the client: exactly one reminder, then hand the conversation to the ops desk.
 */
export function onNoReply(state: ConvState): { state: ConvState; action: "remind" | "handoff" | "none" } {
  const s = structuredClone(state);
  if (s.stage !== "awaiting_details" && s.stage !== "awaiting_confirmation") return { state: s, action: "none" };
  if (!s.reminderSent) {
    s.reminderSent = true;
    return { state: s, action: "remind" };
  }
  s.stage = "needs_human";
  return { state: s, action: "handoff" };
}
