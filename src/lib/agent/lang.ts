import type { Lang } from "./types";

const TAMIL = /[\u0B80-\u0BFF]/;
const DEVANAGARI = /[\u0900-\u097F]/;

// Common Roman-script Hindi words. Matching any of these marks a message as Hinglish.
const HINGLISH_WORDS = [
  "hai", "hain", "haan", "han", "nahi", "nahin", "nhi", "kal", "parso", "parson", "aaj", "subah", "dopahar",
  "shaam", "sham", "raat", "karo", "kar", "kardo", "bhej", "bhejo", "bhejna", "ghar", "galat", "paas", "pe",
  "mein", "main", "tha", "thi", "theek", "thik", "sahi", "chahiye", "jao", "aao", "aa", "bhaiya", "bhai", "kya",
  "kyun", "kyu", "toh", "do", "dena", "lunga", "lungi", "phir", "pehle", "abhi", "wapas", "maine", "hi", "ho",
  "tum", "log", "aap", "ji", "accha", "acha", "batao", "baje", "wala", "wale", "kaun", "jeeta", "band", "baar",
  "dimaag", "mat", "khao", "pagal", "bekaar", "sakta", "sakti", "hoon", "hu", "kab", "kahan", "ka", "ki", "ke",
];

// Common English function words, to tell English apart from Hinglish.
const ENGLISH_WORDS = [
  "the", "is", "it", "i", "you", "me", "my", "please", "deliver", "tomorrow", "today", "day", "after", "morning",
  "afternoon", "evening", "want", "was", "can", "will", "and", "in", "to", "for", "of", "this", "that", "yes",
  "no", "correct", "address", "wrong", "send", "come", "works", "sorry", "missed", "call", "never", "ordered",
  "return", "cancel", "pay", "online", "instead", "did", "not", "have", "cash", "anymore", "what", "who",
  "people", "are", "give", "accept", "recommend", "good", "phone", "near", "landmark", "missing", "full",
];

const HINGLISH_SET = new Set(HINGLISH_WORDS);
/** English loanwords everyone uses in Hinglish too ("naya address", "online payment"): no signal either way. */
const NEUTRAL = new Set([
  "address", "flat", "near", "landmark", "pincode", "pin", "road", "street", "lane", "apartment", "apartments", "residency",
  "society", "building", "floor", "house", "tower", "sector", "colony", "block", "nagar", "delivery", "deliver", "order",
  "courier", "cash", "online", "payment", "pay", "link", "number", "phone", "call", "ok", "okay", "please", "sorry", "thanks",
  "thank", "you", "sir", "madam", "mart",
]);
const ENGLISH_SET = new Set(ENGLISH_WORDS);

/**
 * Detect the language of a customer message.
 * Script decides Tamil and Hindi. Roman script is split into Hinglish vs English by word lists.
 * Very short or neutral messages ("STOP", "560038", "ok") keep the current conversation language.
 */
export function detectLanguage(text: string, current: Lang): Lang {
  if (TAMIL.test(text)) return "ta";
  if (DEVANAGARI.test(text)) return "hi";
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length === 0) return current;
  let hinglish = 0;
  let english = 0;
  for (const w of words) {
    if (NEUTRAL.has(w)) continue;
    if (HINGLISH_SET.has(w)) hinglish++;
    if (ENGLISH_SET.has(w)) english++;
  }
  // "hi", "do", "main" etc. overlap with English; require a real signal.
  if (hinglish >= 1 && hinglish >= english) return "hinglish";
  if (english >= 2 || (english >= 1 && words.length <= 3 && hinglish === 0 && words.length > 1)) return "en";
  return current;
}

/** Language for the opening message, from the NDR's preferred_language. */
export function openingLanguage(preferred: string | null | undefined): Lang {
  const p = (preferred ?? "").toLowerCase();
  if (p === "hi" || p === "hindi") return "hi";
  if (p === "ta" || p === "tamil") return "ta";
  if (p === "hinglish") return "hinglish";
  return "en";
}
