export type Lang = "en" | "hinglish" | "hi" | "ta";
export type Slot = "morning" | "afternoon" | "evening";
export type ReasonCode =
  | "CUSTOMER_NOT_REACHABLE"
  | "ADDRESS_ISSUE"
  | "FUTURE_DELIVERY_REQUESTED"
  | "CUSTOMER_REFUSED"
  | "COD_NOT_READY";

export type Stage =
  | "awaiting_details"
  | "awaiting_confirmation"
  | "resolved"
  | "closed"
  | "opted_out"
  | "needs_human";

export type Outcome =
  | { action: "reattempt"; date: string; slot: Slot }
  | { action: "address_update"; line1: string; landmark: string; pincode: string; city: string }
  | { action: "prepaid" }
  | { action: "rto"; reason: string };

export type ActionName = Outcome["action"];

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
  allowedActions: ["reattempt", "address_update", "prepaid", "rto"],
  languages: ["en", "hinglish", "hi", "ta"],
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
