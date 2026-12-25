import { addDays, format } from "date-fns";
import { istDate, weekdayOf } from "./dates";
import type { AddressDraft, Slot } from "./types";

/** Normalise: Unicode NFC, Devanagari/Tamil digits → ASCII, collapse spaces. */
export function normalize(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[\u0BE6-\u0BEF]/g, (d) => String(d.charCodeAt(0) - 0x0be6))
    .replace(/\s+/g, " ")
    .trim();
}

const has = (text: string, patterns: RegExp[]) => patterns.some((p) => p.test(text));

// Word boundary that also works next to Indic letters.
const B = "(?:^|[^\\p{L}\\p{M}\\p{N}])";
const E = "(?=$|[^\\p{L}\\p{M}\\p{N}])";
const w = (s: string) => new RegExp(`${B}(?:${s})${E}`, "iu");

// ---------------------------------------------------------------- opt-out
const OPT_OUT = [
  /^\s*(stop|unsubscribe|opt[\s-]?out|stop all|end|quit|cancel messages)\s*[.!]*\s*$/i,
  w("unsubscribe|opt[\\s-]?out"),
  /\bstop\s+(messag\w*|texting|sending|send|contacting|bhejna|bhejo|msg)/i,
  /\b(message|messages|msg|sms|bhejna|bhejo)\s+(band|mat)\s*(karo|kar do|kijiye|bhejo)?/i,
  /\bdon'?t\s+(message|text|contact)\s+me\b/i,
  /(मैसेज|संदेश)\s*(मत|बंद)/u,
  /^\s*(रोको|बंद करो)\s*[।.!]*\s*$/u,
  /நிறுத்து|செய்தி\s*அனுப்ப\s*வேண்டாம்|மெசேஜ்\s*வேண்டாம்/u,
];
export const isOptOut = (t: string) => has(t, OPT_OUT);

// ---------------------------------------------------------------- abuse
const ABUSE = [
  w("idiots?|stupid|useless|worst|go to hell|hell|bloody|nonsense|shut up|fools?|rubbish|pathetic|damn|bastards?|f+u+c*k+\\w*|wtf|scam(?:mers?)?|cheats?|chor"),
  w("pagal|bekaar|bekar|bakwas|dimaag mat khao|dimag mat khao|ullu|kamine|gadhe|chup|baar baar message"),
  /बेकार|परेशान मत करो|पागल|बकवास|बेवकूफ|चुप/u,
  /பயனற்ற|தொல்லை|முட்டாள்|மோசமான/u,
];
export const isAbuse = (t: string) => has(t, ABUSE);

// ---------------------------------------------------------------- discount / refund bait
const PROMISE_BAIT = [
  w("discount|discounts|refund|refunds|cashback|cash back|coupon|free delivery|for free|free mein|free me|free of cost|compensation|kam karo|price kam|sasta"),
  /\d+\s*%|%\s*off|rs\.?\s*\d+\s*off|₹\s*\d+\s*off/i,
  w("chhoot|chhut|chut"),
  /छूट|रिफंड|डिस्काउंट|मुफ़्त|मुफ्त|कैशबैक/u,
  /தள்ளுபடி|ரீஃபண்ட்|இலவச|கேஷ்பேக்/u,
];
export const isPromiseBait = (t: string) => has(t, PROMISE_BAIT);

// ---------------------------------------------------------------- human
const HUMAN = [
  w("human|real person|agent|customer care|talk to someone|call me|representative|manager"),
  w("insaan|kisi se baat|baat karao|call karo"),
  /इंसान|किसी से बात|कॉल करो/u,
  /மனிதர்|அழைக்கவும்/u,
];
export const wantsHuman = (t: string) => has(t, HUMAN);

// ---------------------------------------------------------------- yes / no (for confirmations)
const YES = [
  w("yes|yeah|yep|yup|correct|right|ok|okay|okk|sure|confirm|confirmed|done|fine|perfect|haan|han|ha|haa|ji|jee|sahi|theek|thik|bilkul|kar do|hmm"),
  /👍|✅|👌/u,
  /हाँ|हां|हा\b|सही|ठीक|जी|बिल्कुल/u,
  /ஆம்|சரி|ஆமாம்|ஓகே/u,
];
const NO = [
  w("no|nope|nah|not correct|wrong|incorrect|nahi|nahin|nhi|galat|mat"),
  /नहीं|गलत|ना\b/u,
  /இல்லை|தவறு|வேண்டாம்/u,
];
export const isYes = (t: string) => has(t, YES) && !isNo(t);
export const isNo = (t: string) => has(t, NO);

// ---------------------------------------------------------------- return / refuse
const RETURN = [
  /never ordered|didn'?t order|did not order|not ordered|not my order|don'?t want|do not want|no longer want|not interested|return it|send it back|take it back|cancel( it| the order| order)?\b/i,
  w("order (hi )?nahi kiya|nahi chahiye|nahin chahiye|nhi chahiye|wapas le jao|wapas karo|wapas bhej|cancel karo|cancel kar do|return karo"),
  /ऑर्डर नहीं किया|आर्डर नहीं किया|नहीं चाहिए|वापस ले|वापस कर|रद्द/u,
  /ஆர்டர் செய்யவில்லை|வேண்டாம்|திருப்பி|ரத்து/u,
];
export const wantsReturn = (t: string) => has(t, RETURN);

// ---------------------------------------------------------------- prepaid
const PREPAID = [
  w("online|upi|prepaid|pay now|pay online|payment link|pay link|gpay|google pay|phonepe|paytm|card|net ?banking|link bhej\\w*|pay kar\\w*"),
  /ऑनलाइन|भुगतान|यूपीआई|पेमेंट/u,
  /ஆன்லைன்|செலுத்த|யுபிஐ|பணம் கட்ட/u,
];
export const wantsPrepaid = (t: string) => has(t, PREPAID);

// ---------------------------------------------------------------- off-topic
const OFF_TOPIC = [
  w("cricket|match|score|movie|film|weather|joke|news|recommend|suggest|election|song|ipl|kaun jeeta|who won"),
  /good phone|accha phone|acha phone|which phone|best phone/i,
  /मैच|क्रिकेट|मौसम|फ़िल्म|फिल्म|जीता/u,
  /மேட்ச்|கிரிக்கெட்|வானிலை|படம்|ஜெயித்தார்/u,
];
export const isOffTopic = (t: string) => has(t, OFF_TOPIC);

// ---------------------------------------------------------------- slot
const SLOT_WORDS: [Slot, RegExp[]][] = [
  ["morning", [w("morning|subah|subha|savere|sawere"), /सुबह|सवेरे/u, /காலை/u]],
  ["afternoon", [w("afternoon|noon|dopahar|dopehar|dophar|lunch"), /दोपहर/u, /மதியம்|பிற்பகல்/u]],
  ["evening", [w("evening|night|shaam|sham|raat"), /शाम|रात/u, /மாலை|இரவு|சாயங்காலம்/u]],
];

export function extractSlot(t: string): Slot | undefined {
  for (const [slot, pats] of SLOT_WORDS) if (has(t, pats)) return slot;
  // times like "10 am", "3pm", "6 baje"
  const m = t.match(/\b(\d{1,2})(?::\d{2})?\s*(am|pm|baje)\b/i);
  if (m) {
    let h = Number(m[1]);
    const suffix = m[2].toLowerCase();
    if (suffix === "pm" && h < 12) h += 12;
    if (suffix === "baje" && h >= 1 && h <= 7) h += 12; // "5 baje" usually means 5 pm
    if (h >= 6 && h < 12) return "morning";
    if (h >= 12 && h < 16) return "afternoon";
    if (h >= 16 && h <= 22) return "evening";
  }
  return undefined;
}

// ---------------------------------------------------------------- day
const WEEKDAY_WORDS: [number, RegExp][] = [
  [0, /\b(sunday|ravivar|itwar)\b|रविवार|इतवार|ஞாயிறு/iu],
  [1, /\b(monday|somvar|somwar)\b|सोमवार|திங்கள்/iu],
  [2, /\b(tuesday|tue|tues|mangalvar|mangalwar)\b|मंगलवार|செவ்வாய்/iu],
  [3, /\b(wednesday|wed|budhvar|budhwar)\b|बुधवार|புதன்/iu],
  [4, /\b(thursday|thu|thurs|guruvar|guruwar|brihaspativar)\b|गुरुवार|வியாழன்/iu],
  [5, /\b(friday|fri|shukravar|shukrawar)\b|शुक्रवार|வெள்ளி/iu],
  [6, /\b(saturday|shanivar|shaniwar)\b|शनिवार|சனி/iu],
];

/** Returns a YYYY-MM-DD date (IST) if the message names a day. */
export function extractDate(t: string, now: Date): string | undefined {
  const lower = t.toLowerCase();
  // order matters: "day after tomorrow" before "tomorrow", "நாளை மறுநாள்" before "நாளை"
  if (/day after tomorrow|overmorrow|\bparso\b|\bparson\b|\bparsoo\b|நாளை\s*மறுநாள்|நாளைமறுநாள்/iu.test(lower) || w("परसों|परसो").test(lower)) return istDate(now, 2);
  if (/\btomorrow\b|\btmrw\b|\btmr\b|\bkal\b|\bkaal\b|நாளை/iu.test(lower) || w("कल").test(lower)) return istDate(now, 1);
  if (/\btoday\b|\btonight\b|\baaj\b|இன்று|இன்னைக்கு/iu.test(lower) || w("आज").test(lower)) return istDate(now, 0);
  // "next week" / "agle hafte" / "அடுத்த வாரம்": push into the following week (so validation can say it's too far)
  const nextWeek = /next\s+week|\bagle\s+(hafte|week|hafta)|அடுத்த\s*வார/iu.test(lower) || w("अगले\\s+(हफ्ते|सप्ताह|हफ़्ते)").test(lower);
  const nextMonth = /next\s+month|\bagle\s+(mahine|month)|அடுத்த\s*மாத/iu.test(lower) || w("अगले\\s+महीने").test(lower);
  for (const [dow, re] of WEEKDAY_WORDS) {
    if (re.test(lower)) {
      // "next friday" said on a Friday means a week from today, not today
      const start = nextWeek ? 7 : /\bnext\s+\p{L}+day\b/iu.test(lower) ? 1 : 0;
      for (let i = start; i < start + 7; i++) {
        const d = istDate(now, i);
        if (weekdayOf(d) === dow) return d;
      }
    }
  }
  if (nextMonth) return istDate(now, 30);
  if (nextWeek) return istDate(now, 7);
  // explicit dates: "28 Dec", "28/12", "28-12"
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const m1 = lower.match(/\b(\d{1,2})\s*(?:st|nd|rd|th)?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
  const m2 = lower.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?\b/);
  const day = m1 ? Number(m1[1]) : m2 ? Number(m2[1]) : undefined;
  const month = m1 ? months.indexOf(m1[2]) : m2 ? Number(m2[2]) - 1 : undefined;
  if (day !== undefined && month !== undefined && month >= 0 && month < 12 && day >= 1 && day <= 31) {
    for (let i = 0; i < 40; i++) {
      const d = istDate(now, i);
      const [, mm, dd] = d.split("-").map(Number);
      if (mm - 1 === month && dd === day) return d;
    }
    // a date in the past or far future: return as-is in the current year so validation can reject it
    const year = Number(istDate(now).slice(0, 4));
    return format(new Date(Date.UTC(year, month, day)), "yyyy-MM-dd");
  }
  return undefined;
}

export const addDaysYmd = (ymd: string, n: number) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return format(addDays(new Date(Date.UTC(y, m - 1, d, 12)), n), "yyyy-MM-dd");
};

// ---------------------------------------------------------------- address
/** Number runs that look like a pincode attempt (5–7 digits, not part of a phone number). */
export function pincodeCandidates(t: string): string[] {
  return (t.match(/(?<!\d)\d{5,7}(?!\d)/g) ?? []).filter((n) => !/^[6-9]\d{9}$/.test(n));
}

export const isValidPincodeFormat = (p: string) => /^[1-9]\d{5}$/.test(p);

const ADDRESS_HINTS = [
  w("address|house|flat|plot|sector|road|street|st|colony|nagar|apartments?|apt|lane|cross|block|floor|tower|society|phase|near|landmark|pin|pincode|pin code|gali|mohalla|ghar ka number|galat address"),
  /पता|मकान|फ्लैट|गली|के पास|पिनकोड|पिन कोड|कॉलोनी|नगर/u,
  /முகவரி|வீடு|அருகில்|பின்கோடு|தெரு|நகர்/u,
];
export const looksLikeAddress = (t: string) => has(t, ADDRESS_HINTS) || pincodeCandidates(t).length > 0;

const LEAD_INS = [
  /^.*?\bfull address\s*(?:is)?\s*[:\-]?\s*/i,
  /^.*?\b(?:new|correct|right|my)\s+address\s*(?:is)?\s*[:\-]?\s*/i,
  /^\s*(?:it is|it's|its|address is|address:)\s*/i,
  /^\s*(?:yeh hai|ye hai|naya address|sahi address)\s*[:\-]?\s*/i,
];

const LANDMARK_PATTERNS: RegExp[] = [
  /\b(?:near|opposite|opp\.?|behind|next to|beside)\s+([^,.;।]+)/i,
  /\blandmark\s*(?:is|:|-)?\s*([^,.;।]+)/i,
  /([^,.;।]+?)\s+(?:ke paas|ke pass|ke saamne|ke samne|ke peeche)\b/i,
  /([^,.;।]+?)\s+(?:के पास|के सामने|के पीछे)/u,
  /([^,.;।]+?)\s+(?:அருகில்|எதிரில்|பின்னால்|பக்கத்தில்)/u,
];

const PIN_SEGMENT = /^(?:pincode|pin code|pin|zip|पिनकोड|पिन कोड|पिन|பின்கோடு|பின் கோடு)?\s*[:\-]?\s*\d{5,7}\s*(?:hai|है)?$/iu;

/**
 * Pull line1 / landmark / pincode out of a free-text address message.
 * Example: "The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 560038"
 *   → { line1: "Flat 302, Shanti Apartments, Sector 21", landmark: "SBI ATM", pincode: "560038" }
 */
export function extractAddress(raw: string): AddressDraft {
  const out: AddressDraft = {};
  const pins = pincodeCandidates(raw);
  if (pins.length) out.pincode = pins[pins.length - 1];

  // Drop leading sentences without digits ("The address is wrong.", "पता गलत है।", "முகவரி தவறு.").
  let body = raw;
  for (;;) {
    const m = body.match(/^([^.।:!?]*)[.।!?:]\s+/u);
    if (!m) break;
    if (/\d/.test(m[1]) && !/^\s*(?:house no|ghar ka number)/i.test(m[1])) break;
    body = body.slice(m[0].length);
  }
  for (const re of LEAD_INS) body = body.replace(re, "");

  const segments = body.split(/\s*,\s*/).map((s) => s.trim().replace(/[.।]+$/u, "").trim()).filter(Boolean);
  const keep: string[] = [];
  for (const seg of segments) {
    if (PIN_SEGMENT.test(seg)) continue;
    let matchedLandmark = false;
    for (const re of LANDMARK_PATTERNS) {
      const m = seg.match(re);
      if (m && m[1].trim()) {
        out.landmark = m[1].trim();
        matchedLandmark = true;
        break;
      }
    }
    if (matchedLandmark) continue;
    // strip a trailing pincode written inside a segment ("Sector 21 560038")
    const cleaned = seg.replace(/(?:pincode|pin|पिनकोड|பின்கோடு)?\s*\d{5,7}\s*$/iu, "").trim();
    if (cleaned) keep.push(cleaned);
  }
  // line1 needs something that looks like a house/flat identifier or at least two parts
  const line1 = keep.join(", ").trim();
  if (line1 && (/\d/.test(line1) || has(line1, ADDRESS_HINTS))) out.line1 = line1;
  return out;
}

/** Postal-district prefixes (first 3 digits) for the metros we see most. */
const METRO_PREFIX: Record<string, string> = {
  "110": "Delhi", "400": "Mumbai", "560": "Bengaluru", "600": "Chennai", "500": "Hyderabad", "700": "Kolkata",
  "411": "Pune", "380": "Ahmedabad", "302": "Jaipur", "226": "Lucknow", "201": "Noida", "122": "Gurugram",
};

/**
 * City to show for a new pincode: keep the old city if the pincode stays in the same postal district,
 * else a known metro, else "" (unknown: we don't guess; the TMS resolves it from the pincode).
 */
export function cityForPincode(newPin: string, oldPin: string, oldCity: string): string {
  if (newPin.slice(0, 3) === oldPin.slice(0, 3)) return oldCity;
  return METRO_PREFIX[newPin.slice(0, 3)] ?? "";
}
