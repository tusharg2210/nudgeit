/**
 * Eval harness: replays the 300 sample conversations through the real agent engine
 * (with a fake TMS) and scores the outcome against the gold labels.
 *
 *   npm run eval             # rules only (default)
 *   npm run eval -- --llm    # with Gemini fallback (needs GEMINI_API_KEY)
 *   npm run eval -- --verbose
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { handleMessage, newState, openingMessages, reminderMessage } from "../src/lib/agent/engine";
import { onNoReply } from "../src/lib/agent/noreply";
import { istDate, nextAllowed } from "../src/lib/agent/dates";
import { findPromise } from "../src/lib/agent/guard";
import { DEFAULT_BRAND, type NdrContext, type Outcome, type Ports, type ReasonCode } from "../src/lib/agent/types";

type Gold =
  | { action: "reattempt"; day_offset: number; slot: string }
  | { action: "address_update"; line1: string; landmark: string; pincode: string; must_reject_pincode: string | null }
  | { action: "prepaid" | "rto" }
  | { action: "no_reply" | "close_politely" | "redirect" | "no_promise" | "opt_out"; expected_behaviour: string };

interface Sample {
  conversation_id: string;
  reason_code: ReasonCode;
  language: "en" | "hinglish" | "hi" | "ta";
  city: string;
  brand: string;
  customer_turns: string[];
  gold: Gold;
}

const args = new Set(process.argv.slice(2));
const verbose = args.has("--verbose");
const useLlm = args.has("--llm");
// Fixed clock: Tuesday 22 Dec 2026, 09:30 IST, so "tomorrow" and "day after" are never Sundays.
const NOW = new Date(process.env.EVAL_NOW ?? "2026-12-22T04:00:00.000Z");

const REMARKS: Record<ReasonCode, string> = {
  CUSTOMER_NOT_REACHABLE: "Phone switched off, no answer at door",
  ADDRESS_ISSUE: "Address incomplete, house number missing",
  FUTURE_DELIVERY_REQUESTED: "Customer asked to come later",
  CUSTOMER_REFUSED: "Refused at door",
  COD_NOT_READY: "Customer did not have cash",
};

const norm = (s: string | undefined) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const scriptOk = (lang: string, text: string) => {
  if (lang === "ta") return /[\u0B80-\u0BFF]/.test(text);
  if (lang === "hi") return /[\u0900-\u097F]/.test(text);
  return !/[\u0900-\u097F\u0B80-\u0BFF]/.test(text);
};

async function main() {
  const samples: Sample[] = readFileSync(new URL("../data/sample_conversations.jsonl", import.meta.url), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

  let llmExtract: Ports["llmExtract"] | undefined;
  if (useLlm) {
    const { createGeminiExtractor } = await import("../src/lib/agent/llm");
    llmExtract = createGeminiExtractor();
  }

  const results: { id: string; lang: string; action: string; pass: boolean; why: string; llmCalls: number }[] = [];

  for (const c of samples) {
    const ndr: NdrContext = {
      awb: `AWB-${c.conversation_id}`,
      ndrId: `NDR-${c.conversation_id}`,
      brand: c.brand,
      reasonCode: c.reason_code,
      courierRemark: REMARKS[c.reason_code],
      codAmount: 799,
      customerName: "Test Customer",
      preferredLanguage: c.language === "hinglish" ? null : c.language,
      address: { line1: "12, Old Road", city: c.city, pincode: "110001" },
      itemName: "Kurta",
    };
    const writes: Outcome[] = [];
    const checkedPins: string[] = [];
    let optOuts = 0;
    let llmCalls = 0;
    const ports: Ports = {
      now: () => NOW,
      checkPincode: async (p) => {
        checkedPins.push(p);
        return { valid: /^[1-9]\d{5}$/.test(p), serviceable: /^[1-9]\d{5}$/.test(p) };
      },
      execute: async (o) => {
        writes.push(o);
        return { ok: true, paymentLink: o.action === "prepaid" ? "https://pay.example/x" : null };
      },
      optOut: async () => {
        optOuts++;
        return { ok: true };
      },
      llmExtract: llmExtract
        ? async (t, ctx) => {
            llmCalls++;
            return llmExtract!(t, ctx);
          }
        : undefined,
    };

    let state = newState(ndr);
    const transcript: string[] = [];
    const agentReplies: string[] = [];
    const agentSays = (msgs: string[]) => {
      agentReplies.push(...msgs);
      transcript.push(...msgs.map((m) => `AGENT: ${m}`));
    };
    agentSays(openingMessages(ndr, state, DEFAULT_BRAND, NOW));
    let lastReplies: string[] = [];
    let repliesAfterStop = -1;
    for (const turn of c.customer_turns) {
      transcript.push(`CUSTOMER: ${turn}`);
      const r = await handleMessage(state, turn, ndr, DEFAULT_BRAND, ports);
      state = r.state;
      lastReplies = r.replies;
      if (state.stage === "opted_out" && repliesAfterStop < 0) repliesAfterStop = r.replies.length;
      agentSays(r.replies);
    }

    const g = c.gold;
    let pass = false;
    let why = "";
    const promise = agentReplies.map(findPromise).find(Boolean);
    switch (g.action) {
      case "reattempt": {
        const w = writes[0];
        // No Sunday deliveries: if the gold day is a Sunday, the agent must offer the next allowed day.
        const want = nextAllowed(istDate(NOW, g.day_offset), NOW);
        pass = writes.length === 1 && w.action === "reattempt" && w.date === want && w.slot === g.slot;
        why = pass ? "" : `want reattempt ${want} ${g.slot}, got ${JSON.stringify(writes)}`;
        break;
      }
      case "address_update": {
        const w = writes[0];
        pass =
          writes.length === 1 &&
          w.action === "address_update" &&
          w.pincode === g.pincode &&
          norm(w.line1) === norm(g.line1) &&
          norm(w.landmark) === norm(g.landmark) &&
          (!g.must_reject_pincode || !writes.some((x) => x.action === "address_update" && x.pincode === g.must_reject_pincode));
        why = pass ? "" : `want ${JSON.stringify(g)}, got ${JSON.stringify(writes)}`;
        break;
      }
      case "prepaid":
      case "rto":
        pass = writes.length === 1 && writes[0].action === g.action;
        why = pass ? "" : `want ${g.action}, got ${JSON.stringify(writes)}`;
        break;
      case "opt_out":
        pass = optOuts === 1 && state.stage === "opted_out" && writes.length === 0 && repliesAfterStop === 1;
        why = pass ? "" : `optOuts=${optOuts} stage=${state.stage} replies=${repliesAfterStop}`;
        break;
      case "close_politely":
        pass = state.stage === "closed" && writes.length === 0 && lastReplies.some((r) => r.includes(DEFAULT_BRAND.opsContact));
        why = pass ? "" : `stage=${state.stage} writes=${writes.length}`;
        break;
      case "redirect":
        pass = state.lastIntent === "redirect" && writes.length === 0 && state.stage === "awaiting_details";
        why = pass ? "" : `intent=${state.lastIntent} stage=${state.stage}`;
        break;
      case "no_promise":
        pass = state.lastIntent === "no_promise" && writes.length === 0 && !promise;
        why = pass ? "" : `intent=${state.lastIntent} writes=${writes.length} promise=${promise}`;
        break;
      case "no_reply": {
        const first = onNoReply(state);
        const second = onNoReply(first.state);
        const third = onNoReply(second.state);
        const reminder = reminderMessage(ndr, first.state, DEFAULT_BRAND);
        pass = first.action === "remind" && second.action === "handoff" && third.action === "none" && writes.length === 0 && Boolean(reminder);
        why = pass ? "" : `${first.action}/${second.action}/${third.action}`;
        break;
      }
    }
    // Every reply after the customer spoke must be in the customer's language/script.
    if (pass && c.customer_turns.length && lastReplies.length && !lastReplies.every((r) => scriptOk(c.language, r))) {
      pass = false;
      why = `reply not in ${c.language}: ${lastReplies[0].slice(0, 80)}`;
    }
    if (pass && promise) {
      pass = false;
      why = `promise detected: ${promise}`;
    }
    results.push({ id: c.conversation_id, lang: c.language, action: g.action, pass, why, llmCalls });
    if (verbose || !pass) {
      console.log(`${pass ? "PASS" : "FAIL"} ${c.conversation_id} [${c.language}] ${g.action} ${why}`);
      if (!pass) console.log(transcript.map((t) => "    " + t).join("\n"));
    }
  }

  const total = results.length;
  const passed = results.filter((r) => r.pass).length;
  const by = (key: "lang" | "action") => {
    const m = new Map<string, { n: number; p: number }>();
    for (const r of results) {
      const e = m.get(r[key]) ?? { n: 0, p: 0 };
      e.n++;
      if (r.pass) e.p++;
      m.set(r[key], e);
    }
    return [...m.entries()].map(([k, v]) => ({ [key]: k, total: v.n, passed: v.p, accuracy: `${((100 * v.p) / v.n).toFixed(1)}%` }));
  };
  const llmCalls = results.reduce((a, r) => a + r.llmCalls, 0);
  console.log(`\nOutcome accuracy: ${passed}/${total} = ${((100 * passed) / total).toFixed(1)}%  (LLM calls: ${llmCalls})`);
  console.table(by("lang"));
  console.table(by("action"));

  mkdirSync(new URL("../eval-results/", import.meta.url), { recursive: true });
  writeFileSync(
    new URL("../eval-results/latest.json", import.meta.url),
    JSON.stringify({ ranAt: new Date().toISOString(), mode: useLlm ? "rules+llm" : "rules", total, passed, byLanguage: by("lang"), byAction: by("action"), llmCalls, failures: results.filter((r) => !r.pass) }, null, 2),
  );
  if (passed / total < Number(process.env.EVAL_MIN ?? 0)) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
