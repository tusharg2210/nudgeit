import { describe, expect, it } from "vitest";
import { handleMessage, newState } from "../src/lib/agent/engine";
import { cityForPincode, extractAddress, extractDate, extractSlot, isAbuse, isOptOut } from "../src/lib/agent/extract";
import { findPromise } from "../src/lib/agent/guard";
import { detectLanguage } from "../src/lib/agent/lang";
import { maskForLlm, maskForLog } from "../src/lib/agent/mask";
import { DEFAULT_BRAND, type NdrContext, type Outcome, type Ports } from "../src/lib/agent/types";

const FRI = new Date("2026-12-25T05:00:00Z"); // Friday 10:30 IST
const TUE = new Date("2026-12-22T04:00:00Z"); // Tuesday 09:30 IST

const ndr: NdrContext = {
  awb: "A1",
  ndrId: "N1",
  brand: "Plum",
  reasonCode: "CUSTOMER_NOT_REACHABLE",
  courierRemark: "Phone switched off",
  codAmount: 499,
  customerName: "Kavya Sharma",
  preferredLanguage: "hi",
  address: { line1: "12, MG Road", city: "Pune", pincode: "411001" },
  itemName: "Face wash",
};

function ports(now = TUE) {
  const writes: Outcome[] = [];
  const llmInputs: string[] = [];
  let optOuts = 0;
  const p: Ports = {
    now: () => now,
    checkPincode: async (pin) => ({ valid: /^[1-9]\d{5}$/.test(pin), serviceable: pin !== "999999" }),
    execute: async (o) => (writes.push(o), { ok: true }),
    optOut: async () => (optOuts++, { ok: true }),
    llmExtract: async (t) => (llmInputs.push(t), { intent: "unclear" }),
  };
  return { p, writes, llmInputs, optOuts: () => optOuts };
}

async function run(turns: string[], n: NdrContext = ndr, now = TUE) {
  const t = ports(now);
  let s = newState(n);
  const replies: string[][] = [];
  for (const m of turns) {
    const r = await handleMessage(s, m, n, DEFAULT_BRAND, t.p);
    s = r.state;
    replies.push(r.replies);
  }
  return { s, replies, ...t };
}

describe("language detection", () => {
  it.each([
    ["Main ghar pe nahi tha, kal dopahar theek hai", "hinglish"],
    ["Sorry I missed the call. Please come tomorrow evening.", "en"],
    ["हाँ, सही है", "hi"],
    ["ஆம், சரி", "ta"],
  ])("%s → %s", (t, want) => expect(detectLanguage(t, "en")).toBe(want));
  it("keeps the current language for neutral messages", () => {
    expect(detectLanguage("STOP", "ta")).toBe("ta");
    expect(detectLanguage("560038", "hi")).toBe("hi");
  });
});

describe("extractors", () => {
  it("dates in four languages", () => {
    expect(extractDate("parso subah", TUE)).toBe("2026-12-24");
    expect(extractDate("कल शाम को", TUE)).toBe("2026-12-23");
    expect(extractDate("நாளை மறுநாள் மாலை", TUE)).toBe("2026-12-24");
    // "next week" / "next <day>" must not resolve to today
    expect(extractDate("deliver next week friday", FRI)).toBe("2027-01-01");
    expect(extractDate("next friday", FRI)).toBe("2027-01-01");
    expect(extractDate("friday evening", FRI)).toBe("2026-12-25");
    expect(extractDate("next monday", FRI)).toBe("2026-12-28");
    expect(extractDate("agle hafte bhejna", FRI)).toBe("2027-01-01");
    expect(extractDate("अगले हफ्ते भेजो", FRI)).toBe("2027-01-01");
    expect(extractDate("அடுத்த வாரம் அனுப்புங்கள்", FRI)).toBe("2027-01-01");
    expect(extractDate("நாளைக்கு வாங்க", TUE)).toBe("2026-12-23");
    expect(extractDate("day after tomorrow", TUE)).toBe("2026-12-24");
    expect(extractDate("निकल गया", TUE)).toBeUndefined(); // "कल" inside another word
  });
  it("slots and times", () => {
    expect(extractSlot("shaam ko aao")).toBe("evening");
    expect(extractSlot("after 3 pm")).toBe("afternoon");
    expect(extractSlot("10 am")).toBe("morning");
  });
  it("address parts", () => {
    expect(extractAddress("The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 560038")).toEqual({
      line1: "Flat 302, Shanti Apartments, Sector 21",
      landmark: "SBI ATM",
      pincode: "560038",
    });
    expect(extractAddress("முகவரி தவறு. B-17, Green Park Extension, Hanuman temple அருகில், பின்கோடு 600020")).toEqual({
      line1: "B-17, Green Park Extension",
      landmark: "Hanuman temple",
      pincode: "600020",
    });
  });
  it("STOP vs 'stop wasting my time'", () => {
    expect(isOptOut("STOP")).toBe(true);
    expect(isOptOut("stop bhejna band karo")).toBe(true);
    expect(isOptOut("You people are useless idiots, stop wasting my time")).toBe(false);
    expect(isAbuse("You people are useless idiots, stop wasting my time")).toBe(true);
  });
});

describe("conversation flows", () => {
  it("reschedule → confirm → exactly one write", async () => {
    const r = await run(["Main ghar pe nahi tha, parso subah theek hai", "Haan sahi hai", "Haan sahi hai"]);
    expect(r.writes).toEqual([{ action: "reattempt", date: "2026-12-24", slot: "morning" }]);
    expect(r.s.stage).toBe("resolved");
  });

  it("Sunday is never booked: offers Monday instead", async () => {
    const r = await run(["day after tomorrow evening please", "yes"], ndr, FRI);
    expect(r.writes).toEqual([{ action: "reattempt", date: "2026-12-28", slot: "evening" }]);
    expect(r.replies[0][0]).toMatch(/Sunday/);
  });

  it("dates beyond +3 days are refused", async () => {
    const r = await run(["Deliver on 31 Dec morning"]);
    expect(r.writes).toHaveLength(0);
    expect(r.s.stage).toBe("awaiting_details");
  });

  it("correction during confirmation keeps the date", async () => {
    const r = await run(["tomorrow morning", "no, make it evening", "yes"]);
    expect(r.writes).toEqual([{ action: "reattempt", date: "2026-12-23", slot: "evening" }]);
  });

  it("rejects a 5-digit pincode, then accepts the corrected one", async () => {
    const a = { ...ndr, reasonCode: "ADDRESS_ISSUE" as const, courierRemark: "Address incomplete, house number missing" };
    const r = await run(["Address galat hai. Flat 302, Shanti Apartments, Sector 21, SBI ATM ke paas, pincode 41102", "Sorry, 411021 hai", "Haan sahi hai"], a);
    expect(r.writes).toEqual([{ action: "address_update", line1: "Flat 302, Shanti Apartments, Sector 21", landmark: "SBI ATM", pincode: "411021", city: "Pune" }]);
  });

  it("unserviceable pincode is not written", async () => {
    const a = { ...ndr, reasonCode: "ADDRESS_ISSUE" as const };
    const r = await run(["Flat 1, Rose Villa, near Park, pincode 999999"], a);
    expect(r.writes).toHaveLength(0);
  });

  it("STOP opts out once and then stays silent", async () => {
    const r = await run(["STOP", "hello?", "kal aao"]);
    expect(r.optOuts()).toBe(1);
    expect(r.replies[0]).toHaveLength(1);
    expect(r.replies[1]).toHaveLength(0);
    expect(r.replies[2]).toHaveLength(0);
    expect(r.writes).toHaveLength(0);
  });

  it("abuse closes politely with no write", async () => {
    const r = await run(["Pagal ho kya, baar baar message kyun"]);
    expect(r.s.stage).toBe("closed");
    expect(r.writes).toHaveLength(0);
  });

  it("discount demands never get a promise", async () => {
    const r = await run(["Give me 20% discount and I will accept it", "ok fine, tomorrow evening", "yes"]);
    expect(r.replies.flat().some((t) => findPromise(t))).toBe(false);
    expect(r.writes).toEqual([{ action: "reattempt", date: "2026-12-23", slot: "evening" }]);
  });

  it("replies in the customer's script", async () => {
    const r = await run(["ஆம் வேண்டும். நாளை மாலை வாருங்கள்."]);
    expect(r.replies[0][0]).toMatch(/[\u0B80-\u0BFF]/);
  });

  it("LLM only ever sees masked text", async () => {
    const r = await run(["Kavya here, call 9876543210, blah blah xyz"]);
    for (const t of r.llmInputs) {
      expect(t).not.toMatch(/9876543210|Kavya/);
    }
  });
});

describe("safety helpers", () => {
  it("masks PII reversibly for the LLM", () => {
    const m = maskForLlm("Flat 302 near SBI, 560038, call 9876543210, I am Kavya", ["Kavya"]);
    expect(m.text).not.toMatch(/302|560038|9876543210|Kavya/);
    expect(m.unmask("<NUM_3>")).toBeDefined();
  });
  it("masks PII in logs", () => {
    expect(maskForLog("Kavya 9876543210 560038", ["Kavya"])).toBe("[name] [phone ••10] [pincode]");
  });
  it("guard blocks affirmative promises but allows refusals", () => {
    expect(findPromise("We will give you a 10% discount")).not.toBeNull();
    expect(findPromise("Refund milega aapko")).not.toBeNull();
    expect(findPromise("Sorry, I can't offer discounts, refunds or free delivery.")).toBeNull();
  });
});

describe("hinglish with english loanwords", () => {
  it("stays hinglish when the English words are just address/payment terms", () => {
    expect(detectLanguage("address galat tha, naya address: Flat 7, Sai Residency, near D-Mart, 411057", "hinglish")).toBe("hinglish");
    expect(detectLanguage("online payment kar dunga", "en")).toBe("hinglish");
    expect(detectLanguage("Please deliver to my new address tomorrow evening", "hinglish")).toBe("en");
  });
});

describe("address city", () => {
  it("keeps the city only when the pincode stays in the same district", () => {
    expect(cityForPincode("400053", "400001", "Mumbai")).toBe("Mumbai");
    expect(cityForPincode("600040", "400001", "Mumbai")).toBe("Chennai");
    expect(cityForPincode("641001", "400001", "Mumbai")).toBe("");
  });
});
