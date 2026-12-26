/**
 * Response types for the browser, derived from the server functions that build them,
 * so a page can never drift from its API. Type-only imports: no server code reaches the client bundle.
 */
import type { chatView } from "./service/conversations";
export type { CopilotAnswer } from "./service/copilot";
import type { conversationDetail, counts, listForOps, metrics, settingsOverview } from "./service/ops";

/** A value after JSON.stringify + JSON.parse: Dates arrive as strings. */
type Json<T> = T extends Date ? string : T extends readonly (infer U)[] ? Json<U>[] : T extends object ? { [K in keyof T]: Json<T[K]> } : T;
type ApiOf<F extends (...args: never[]) => Promise<unknown>> = Json<NonNullable<Awaited<ReturnType<F>>>>;

export type Counts = ApiOf<typeof counts>;
export type ConversationList = ApiOf<typeof listForOps>;
export type ConversationDetail = ApiOf<typeof conversationDetail>;
export type Metrics = ApiOf<typeof metrics>;
export type Settings = ApiOf<typeof settingsOverview>;
export type ChatView = ApiOf<typeof chatView>;
