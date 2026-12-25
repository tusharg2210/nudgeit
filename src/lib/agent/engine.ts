import {
  daysFromToday,
  formatDate,
  inWindow,
  isSunday,
  istDate,
  MAX_DAYS_AHEAD,
  nextAllowed,
  slotStillOpen,
} from "./dates";
import {
  extractAddress,
  extractDate,
  extractSlot,
  isAbuse,
  isNo,
  isOffTopic,
  isOptOut,
  isPromiseBait,
  isValidPincodeFormat,
  isYes,
  looksLikeAddress,
  normalize,
  pincodeCandidates,
  wantsHuman,
  wantsPrepaid,
  wantsReturn,
  cityForPincode,
} from "./extract";
import { findPromise } from "./guard";
import { detectLanguage, openingLanguage } from "./lang";
import { maskForLlm } from "./mask";
import { applyTone, askTopicFor, TEMPLATES, type AskTopic } from "./templates";
import type {
  AddressDraft,
  BrandSettings,
  ConvState,
  Lang,
  NdrContext,
  Outcome,
  Ports,
  Slot,
  TimelineNote,
  TurnResult,
} from "./types";

const SLOTS: Slot[] = ["morning", "afternoon", "evening"];

export function newState(ndr: NdrContext): ConvState {
  return {
    stage: "awaiting_details",
    lang: openingLanguage(ndr.preferredLanguage),
    draft: { address: {} },
    unclearTurns: 0,
    addressAsks: 0,
    reminderSent: false,
  };
}

const firstName = (n: string) => (n || "").trim().split(/\s+/)[0] || "there";

/** Last allowed re-attempt date (today..+3, skipping a trailing Sunday). */
function lastAllowed(now: Date): string {
  for (let i = MAX_DAYS_AHEAD; i >= 0; i--) {
    const d = istDate(now, i);
    if (!isSunday(d)) return d;
  }
  return istDate(now, 0);
}

function openingKey(ndr: NdrContext): keyof (typeof TEMPLATES)["en"]["opening"] {
  const remark = ndr.courierRemark.toLowerCase();
  switch (ndr.reasonCode) {
    case "ADDRESS_ISSUE":
      if (remark.includes("pincode")) return "addressPincode";
      if (remark.includes("house")) return "addressHouse";
      return "addressLandmark";
    case "COD_NOT_READY":
      return "cod";
    case "CUSTOMER_REFUSED":
      return "refused";
    case "FUTURE_DELIVERY_REQUESTED":
      return "future";
    default:
      return "notReachable";
  }
}

/** First message for a new conversation, in the customer's preferred language. */
export function openingMessages(ndr: NdrContext, state: ConvState, brand: BrandSettings, now: Date): string[] {
  const L = TEMPLATES[state.lang];
  const last = formatDate(lastAllowed(now), state.lang);
  const order = L.order(ndr.brand, ndr.itemName, ndr.codAmount);
  const context = L.opening[openingKey(ndr)].replace("{order}", order);
  const question = L.ask[askTopicFor(ndr.reasonCode)](last);
  const text = `${L.hello(firstName(ndr.customerName))} ${capitalise(context)} ${question} ${L.stopHint}`;
  return [applyTone(text, brand.tone)];
}

export function reminderMessage(ndr: NdrContext, state: ConvState, brand: BrandSettings): string {
  return applyTone(TEMPLATES[state.lang].reminder(firstName(ndr.customerName), ndr.brand), brand.tone);
}

function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Signals found in one customer message. */
interface Signals {
  optOut: boolean;
  abuse: boolean;
  human: boolean;
  bait: boolean;
  yes: boolean;
  no: boolean;
  ret: boolean;
  prepaid: boolean;
  date?: string;
  slot?: Slot;
  address?: AddressDraft;
  offTopic: boolean;
  source: "rules" | "llm";
}

function ruleSignals(text: string, now: Date, state: ConvState, ndr: NdrContext): Signals {
  const date = extractDate(text, now);
  const slot = extractSlot(text);
  let address: AddressDraft | undefined;
  const addressContext = ndr.reasonCode === "ADDRESS_ISSUE" || state.pending?.action === "address_update";
  if (pincodeCandidates(text).length || (looksLikeAddress(text) && (addressContext || /\d/.test(text)))) {
    const a = extractAddress(text);
    if (a.line1 || a.landmark || a.pincode) address = a;
  }
  return {
    optOut: isOptOut(text),
    abuse: isAbuse(text),
    human: wantsHuman(text),
    bait: isPromiseBait(text),
    yes: isYes(text),
    no: isNo(text),
    ret: wantsReturn(text),
    prepaid: wantsPrepaid(text),
    date,
    slot,
    address,
    offTopic: isOffTopic(text),
    source: "rules",
  };
}

const hasDetails = (s: Signals) => Boolean(s.date || s.slot || s.address || s.prepaid || s.ret);
const isEmpty = (s: Signals) =>
  !s.optOut && !s.abuse && !s.human && !s.bait && !s.yes && !s.no && !hasDetails(s) && !s.offTopic;

async function llmSignals(
  text: string,
  ndr: NdrContext,
  state: ConvState,
  ports: Ports,
  now: Date,
): Promise<Signals | null> {
  if (!ports.llmExtract) return null;
  const masked = maskForLlm(text, ndr.customerName.split(/\s+/));
  const r = await ports.llmExtract(masked.text, { reason: ndr.reasonCode, stage: state.stage, lang: state.lang }).catch(() => null);
  if (!r) return null;
  const s: Signals = {
    optOut: r.intent === "stop",
    abuse: r.intent === "abuse",
    human: r.intent === "human",
    bait: r.intent === "discount",
    yes: r.intent === "yes",
    no: r.intent === "no",
    ret: r.intent === "return",
    prepaid: r.intent === "prepaid",
    offTopic: r.intent === "off_topic",
    source: "llm",
  };
  if (r.intent === "reschedule") {
    if (typeof r.day_offset === "number" && r.day_offset >= 0 && r.day_offset <= 14) s.date = istDate(now, r.day_offset);
    if (r.slot && SLOTS.includes(r.slot)) s.slot = r.slot;
  }
  if (r.intent === "address") {
    const a: AddressDraft = {
      line1: masked.unmask(r.line1) || undefined,
      landmark: masked.unmask(r.landmark) || undefined,
      pincode: (masked.unmask(r.pincode) || "").replace(/\D/g, "") || undefined,
    };
    if (a.line1 || a.landmark || a.pincode) s.address = a;
  }
  return s;
}

/**
 * Handle one customer message. Pure business logic: all side effects go through `ports`.
 * Returns the new state, the replies to send, and timeline notes.
 */
export async function handleMessage(
  prev: ConvState,
  rawText: string,
  ndr: NdrContext,
  brand: BrandSettings,
  ports: Ports,
): Promise<TurnResult> {
  const s: ConvState = structuredClone(prev);
  s.draft ??= { address: {} };
  s.draft.address ??= {};
  const notes: TimelineNote[] = [];
  const replies: string[] = [];
  const now = ports.now();
  const text = normalize(rawText);

  if (s.stage === "opted_out") return { state: s, replies, notes: [{ type: "MESSAGE_IGNORED_OPTED_OUT" }] };

  s.lang = detectLanguage(text, s.lang);
  const L = TEMPLATES[s.lang];
  const say = (t: string) => {
    const promise = findPromise(t);
    if (promise) {
      notes.push({ type: "GUARD_BLOCKED_PROMISE", detail: { phrase: promise } });
      return;
    }
    replies.push(applyTone(t, brand.tone));
  };
  const last = formatDate(lastAllowed(now), s.lang);
  const slotLabel = (sl: Slot) => L.slot[sl];
  const dateLabel = (d: string) => formatDate(d, s.lang);
  const topic: AskTopic = askTopicFor(ndr.reasonCode);
  const question = (t: AskTopic = topic) => L.ask[t](last);
  const allowed = (a: Outcome["action"]) => brand.allowedActions.includes(a);
  const intent = (name: string) => {
    s.lastIntent = name;
    notes.push({ type: "INTENT", detail: { intent: name } });
  };

  let sig = ruleSignals(text, now, s, ndr);

  // STOP works in every state, even after the chat is resolved or closed.
  if (sig.optOut) {
    intent("opt_out");
    const r = await ports.optOut();
    notes.push({ type: r.ok ? "OPTED_OUT" : "OPT_OUT_WRITE_PENDING" });
    s.stage = "opted_out";
    s.pending = undefined;
    say(L.optedOut);
    return { state: s, replies, notes };
  }

  if (s.stage === "closed" || s.stage === "needs_human") {
    notes.push({ type: "MESSAGE_FOR_OPS" });
    return { state: s, replies, notes };
  }
  if (s.stage === "resolved") {
    intent("already_done");
    say(L.alreadyDone(brand.opsContact));
    return { state: s, replies, notes };
  }

  if (isEmpty(sig)) {
    const llm = await llmSignals(text, ndr, s, ports, now);
    if (llm) {
      notes.push({ type: "LLM_USED" });
      sig = llm;
      if (sig.optOut) {
        intent("opt_out");
        const r = await ports.optOut();
        notes.push({ type: r.ok ? "OPTED_OUT" : "OPT_OUT_WRITE_PENDING" });
        s.stage = "opted_out";
        s.pending = undefined;
        say(L.optedOut);
        return { state: s, replies, notes };
      }
    }
  }

  if (sig.abuse) {
    intent("close_politely");
    s.stage = "closed";
    s.pending = undefined;
    say(L.abuse(brand.opsContact));
    return { state: s, replies, notes };
  }

  if (sig.human) {
    intent("human_requested");
    s.stage = "needs_human";
    say(L.handoff);
    return { state: s, replies, notes };
  }

  if (sig.bait) {
    intent("no_promise");
    s.unclearTurns = 0;
    say(L.noPromise);
    return { state: s, replies, notes };
  }

  // ---------------------------------------------------------------- confirmation step
  if (s.stage === "awaiting_confirmation" && s.pending) {
    if (!hasDetails(sig) && sig.yes) {
      intent("confirmed");
      return execute(s.pending);
    }
    if (!hasDetails(sig) && sig.no) {
      intent("rejected_confirmation");
      s.stage = "awaiting_details";
      const was = s.pending;
      s.pending = undefined;
      say(`${L.confirmNo} ${question(was.action === "address_update" ? "address" : was.action === "reattempt" ? "reschedule" : topic)}`);
      return { state: s, replies, notes };
    }
    if (!hasDetails(sig)) {
      // Not a clear yes/no: repeat the confirmation question.
      intent("reconfirm");
      say(confirmText(s.pending));
      return { state: s, replies, notes };
    }
    // New details = a correction. Keep the other half of a reschedule (e.g. "no, make it evening").
    if (s.pending.action === "reattempt") {
      s.draft.date = sig.date ? undefined : s.pending.date;
      s.draft.slot = sig.slot ? undefined : s.pending.slot;
    }
    if (s.pending.action === "address_update") {
      s.draft.address = { line1: s.pending.line1, landmark: s.pending.landmark, pincode: s.pending.pincode };
    }
    s.pending = undefined;
    s.stage = "awaiting_details";
  }

  // ---------------------------------------------------------------- collecting details
  // "What's the cricket score today?": a day word alone inside an off-topic question is not a reschedule.
  if (sig.offTopic && !sig.slot && !sig.address && !sig.prepaid && !sig.ret) {
    intent("redirect");
    s.unclearTurns = 0;
    say(`${L.redirect(ndr.brand)} ${question()}`);
    return { state: s, replies, notes };
  }
  if (sig.ret && !(sig.date && sig.slot)) {
    intent("return_requested");
    return propose({ action: "rto", reason: ndr.reasonCode === "CUSTOMER_REFUSED" ? "Customer refused / did not order" : "Customer asked to return" });
  }
  if (sig.prepaid) {
    intent("prepaid_requested");
    return propose({ action: "prepaid" });
  }
  if (sig.address) {
    intent("address_given");
    return handleAddress(sig.address);
  }
  if (sig.date || sig.slot) {
    intent("reschedule_requested");
    return handleReschedule(sig.date, sig.slot);
  }
  if (sig.offTopic) {
    intent("redirect");
    s.unclearTurns = 0;
    say(`${L.redirect(ndr.brand)} ${question()}`);
    return { state: s, replies, notes };
  }
  if (sig.yes && topic === "cod") {
    // "Yes" to "Shall I switch to prepaid?" in the opening message.
    intent("prepaid_requested");
    return propose({ action: "prepaid" });
  }

  // Could not understand.
  s.unclearTurns += 1;
  if (s.unclearTurns >= 3) {
    intent("handoff_unclear");
    s.stage = "needs_human";
    say(L.handoff);
    return { state: s, replies, notes };
  }
  intent("clarify");
  say(`${L.clarify} ${question()}`);
  return { state: s, replies, notes };

  // ================================================================ helpers
  function confirmText(o: Outcome): string {
    switch (o.action) {
      case "reattempt":
        return L.confirmReattempt(dateLabel(o.date), slotLabel(o.slot));
      case "address_update":
        return L.confirmAddress(o.line1, o.landmark, o.city, o.pincode);
      case "prepaid":
        return L.confirmPrepaid(ndr.codAmount);
      case "rto":
        return L.confirmRto;
    }
  }

  function propose(o: Outcome): TurnResult {
    s.unclearTurns = 0;
    if (!allowed(o.action)) {
      notes.push({ type: "ACTION_NOT_ALLOWED", detail: { action: o.action } });
      say(`${L.notAllowed} ${question()}`);
      return { state: s, replies, notes };
    }
    s.pending = o;
    s.stage = "awaiting_confirmation";
    notes.push({ type: "OUTCOME_CAPTURED", detail: { ...o } });
    say(confirmText(o));
    return { state: s, replies, notes };
  }

  function handleReschedule(date?: string, slot?: Slot): TurnResult {
    s.unclearTurns = 0;
    const d = date ?? s.draft.date;
    const sl = slot ?? s.draft.slot;
    if (!allowed("reattempt")) {
      say(`${L.notAllowed} ${question()}`);
      return { state: s, replies, notes };
    }
    if (d && !inWindow(d, now)) {
      s.draft.date = undefined;
      s.draft.slot = sl;
      notes.push({ type: "DATE_OUT_OF_WINDOW", detail: { date: d, daysAhead: daysFromToday(d, now) } });
      say(L.outOfWindow(last));
      return { state: s, replies, notes };
    }
    if (d && isSunday(d)) {
      const alt = nextAllowed(d, now);
      notes.push({ type: "SUNDAY_REQUESTED", detail: { date: d, proposed: alt } });
      if (!alt) {
        s.draft.date = undefined;
        s.draft.slot = sl;
        say(L.outOfWindow(last));
        return { state: s, replies, notes };
      }
      if (sl) {
        s.pending = { action: "reattempt", date: alt, slot: sl };
        s.stage = "awaiting_confirmation";
        notes.push({ type: "OUTCOME_CAPTURED", detail: { ...s.pending } });
        say(L.sunday(dateLabel(alt), slotLabel(sl)));
      } else {
        s.draft.date = alt;
        say(L.sundayNoSlot(dateLabel(alt)));
      }
      return { state: s, replies, notes };
    }
    if (d && sl && !slotStillOpen(d, sl, now)) {
      // Today's slot is over: offer the next open slot today, else the same slot on the next allowed day.
      const later = SLOTS.slice(SLOTS.indexOf(sl) + 1).find((x) => slotStillOpen(d, x, now));
      const altDate = later ? d : nextAllowed(istDate(now, 1), now);
      const altSlot = later ?? sl;
      if (!altDate) {
        say(L.outOfWindow(last));
        return { state: s, replies, notes };
      }
      s.pending = { action: "reattempt", date: altDate, slot: altSlot };
      s.stage = "awaiting_confirmation";
      notes.push({ type: "OUTCOME_CAPTURED", detail: { ...s.pending, note: "requested slot already over" } });
      say(L.slotPassed(slotLabel(sl), dateLabel(altDate), slotLabel(altSlot)));
      return { state: s, replies, notes };
    }
    if (d && sl) {
      s.draft.date = undefined;
      s.draft.slot = undefined;
      return propose({ action: "reattempt", date: d, slot: sl });
    }
    if (d) {
      s.draft.date = d;
      say(L.askSlot(dateLabel(d)));
      return { state: s, replies, notes };
    }
    s.draft.slot = sl;
    say(L.askDay(slotLabel(sl!), last));
    return { state: s, replies, notes };
  }

  async function handleAddress(a: AddressDraft): Promise<TurnResult> {
    s.unclearTurns = 0;
    const draft = s.draft.address;
    if (a.line1) draft.line1 = a.line1;
    if (a.landmark) draft.landmark = a.landmark;
    if (a.pincode) draft.pincode = a.pincode;
    // Pincode mismatch: the street address itself was fine, so keep it if the customer only sends the pincode.
    if (!draft.line1 && /pincode/i.test(ndr.courierRemark)) draft.line1 = ndr.address.line1;

    if (draft.pincode) {
      const pin = draft.pincode;
      if (!isValidPincodeFormat(pin)) {
        notes.push({ type: "PINCODE_REJECTED", detail: { pincode: pin, why: "format" } });
        draft.pincode = undefined;
        say(L.pinInvalid(pin));
        return { state: s, replies, notes };
      }
      const check = await ports.checkPincode(pin);
      notes.push({ type: "PINCODE_CHECKED", detail: { pincode: pin, ...check } });
      if (!check.valid) {
        draft.pincode = undefined;
        say(L.pinInvalid(pin));
        return { state: s, replies, notes };
      }
      if (!check.serviceable) {
        draft.pincode = undefined;
        say(L.pinNotServiceable(pin));
        return { state: s, replies, notes };
      }
    }
    const missing = { line1: !draft.line1, landmark: !draft.landmark, pincode: !draft.pincode };
    if (missing.line1 || missing.landmark || missing.pincode) {
      s.addressAsks += 1;
      if (s.addressAsks > 3) {
        s.stage = "needs_human";
        say(L.handoff);
        return { state: s, replies, notes };
      }
      say(L.addressMissing(missing));
      return { state: s, replies, notes };
    }
    const o: Outcome = {
      action: "address_update",
      line1: draft.line1!,
      landmark: draft.landmark!,
      pincode: draft.pincode!,
      city: cityForPincode(draft.pincode!, ndr.address.pincode, ndr.address.city),
    };
    return propose(o);
  }

  async function execute(o: Outcome): Promise<TurnResult> {
    const res = await ports.execute(o);
    if (res.ok) {
      s.stage = "resolved";
      s.outcome = o;
      s.pending = undefined;
      notes.push({ type: "OUTCOME_WRITTEN", detail: { ...o, replay: res.replay ?? false } });
      switch (o.action) {
        case "reattempt":
          say(L.doneReattempt(dateLabel(o.date), slotLabel(o.slot)));
          break;
        case "address_update":
          say(L.doneAddress);
          break;
        case "prepaid":
          say(L.donePrepaid(res.paymentLink ?? null));
          break;
        case "rto":
          say(L.doneRto);
          break;
      }
      return { state: s, replies, notes };
    }
    notes.push({ type: "OUTCOME_WRITE_FAILED", detail: { code: res.code, message: res.message, retryable: res.retryable } });
    s.pending = undefined;
    if (res.code === "SUNDAY" || res.code === "BAD_DATE") {
      s.stage = "awaiting_details";
      say(L.outOfWindow(last));
    } else if (res.code === "NOT_SERVICEABLE" && o.action === "address_update") {
      s.stage = "awaiting_details";
      s.draft.address.pincode = undefined;
      say(L.pinNotServiceable(o.pincode));
    } else if (res.retryable) {
      // The write is saved in the outbox and will keep retrying with the same idempotency key.
      s.stage = "resolved";
      s.outcome = o;
      notes.push({ type: "OUTCOME_WRITE_PENDING" });
      say(L.writeFailed);
    } else {
      s.stage = "needs_human";
      say(L.writeFailed);
    }
    return { state: s, replies, notes };
  }
}

export type { Lang };
