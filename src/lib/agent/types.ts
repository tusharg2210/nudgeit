/** Single source of truth for the fixed value lists (types, validation and UI labels all derive from these). */
export const LANGS = ["en", "hinglish", "hi", "ta"] as const;
export const SLOTS = ["morning", "afternoon", "evening"] as const;
export const REASON_CODES = ["CUSTOMER_NOT_REACHABLE", "ADDRESS_ISSUE", "FUTURE_DELIVERY_REQUESTED", "CUSTOMER_REFUSED", "COD_NOT_READY"] as const;
export const ACTIONS = ["reattempt", "address_update", "prepaid", "rto"] as const;

export type Lang = (typeof LANGS)[number];
export type Slot = (typeof SLOTS)[number];
export type ReasonCode = (typeof REASON_CODES)[number];
export type ActionName = (typeof ACTIONS)[number];

export type Stage =
  | "awaiting_details"
  | "awaiting_confirmation"
  | "resolved"
  | "closed"
  | "opted_out"
  | "needs_human";

/** The agent is still talking to the customer. */
export const ACTIVE_STAGES = ["awaiting_details", "awaiting_confirmation"] as const satisfies readonly Stage[];
/** Nothing more for the agent to do. */
export const DONE_STAGES = ["resolved", "closed", "opted_out"] as const satisfies readonly Stage[];
/** Outcomes that keep the shipment out of RTO. */
export const RESCUE_ACTIONS = ["reattempt", "address_update", "prepaid"] as const satisfies readonly ActionName[];

export type Outcome =
  | { action: "reattempt"; date: string; slot: Slot }
  | { action: "address_update"; line1: string; landmark: string; pincode: string; city: string }
  | { action: "prepaid" }
  | { action: "rto"; reason: string };

/** What the agent knows about the failed delivery (from the TMS NDR event). */
export interface NdrContext {
  awb: string;
  ndrId: string;
  brand: string;
  reasonCode: ReasonCode;
  courierRemark: string;
  codAmount: number;
  customerName: string;
  preferredLanguage: string | null;
  address: { line1: string; city: string; pincode: string };
  itemName: string;
}

export interface BrandSettings {
  tone: "friendly" | "formal";
  allowedActions: ActionName[];
  languages: Lang[];
  opsContact: string;
}

export const DEFAULT_BRAND: BrandSettings = {
  tone: "friendly",
  allowedActions: [...ACTIONS],
  languages: [...LANGS],
  opsContact: "1800-200-3355",
};

export interface AddressDraft {
  line1?: string;
  landmark?: string;
  pincode?: string;
}

/** Conversation state persisted between turns (stored as JSON). */
export interface ConvState {
  stage: Stage;
  lang: Lang;
  pending?: Outcome;
  outcome?: Outcome;
  draft: { date?: string; slot?: Slot; address: AddressDraft };
  /** consecutive turns we could not understand */
  unclearTurns: number;
  /** times we asked for missing address parts */
  addressAsks: number;
  reminderSent: boolean;
  /** label of the last intent we handled, for analytics/eval */
  lastIntent?: string;
}

export interface TimelineNote {
  type: string;
  detail?: Record<string, unknown>;
}

export type WriteResult =
  | { ok: true; replay?: boolean; paymentLink?: string | null }
  | { ok: false; code?: string; message?: string; retryable: boolean };

export interface PincodeCheck {
  valid: boolean;
  serviceable: boolean;
}

export interface LlmExtraction {
  intent:
    | "reschedule"
    | "address"
    | "prepaid"
    | "return"
    | "yes"
    | "no"
    | "discount"
    | "abuse"
    | "stop"
    | "human"
    | "off_topic"
    | "unclear";
  day_offset?: number | null;
  slot?: Slot | null;
  line1?: string | null;
  landmark?: string | null;
  pincode?: string | null;
}

/** Side-effect ports the engine needs. Real ones hit the TMS; tests use fakes. */
export interface Ports {
  now(): Date;
  checkPincode(pincode: string): Promise<PincodeCheck>;
  execute(outcome: Outcome): Promise<WriteResult>;
  optOut(): Promise<WriteResult>;
  llmExtract?(maskedText: string, context: { reason: ReasonCode; stage: Stage; lang: Lang }): Promise<LlmExtraction | null>;
}

export interface TurnResult {
  state: ConvState;
  replies: string[];
  notes: TimelineNote[];
}
