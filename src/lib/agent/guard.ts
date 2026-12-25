/**
 * No-promise guard. Brands don't allow anyone to promise refunds, discounts or free delivery.
 * The agent's replies come from fixed templates, but every outgoing message (agent or ops) is still
 * checked here as a last line of defence. Negative statements ("I can't offer discounts") are fine;
 * affirmative promises are blocked.
 */
const PROMISES: RegExp[] = [
  /\b(?:you(?:'ll| will)|we(?:'ll| will)|i(?:'ll| will)|we can|i can)\s+(?:get|give|offer|provide|arrange|process|issue)\s+(?:you\s+)?(?:a\s+|an\s+|the\s+)?(?:\d+\s*%\s*)?(?:discount|refund|cashback|coupon|free)/i,
  /\b(?:get|enjoy|avail)\s+(?:a\s+)?\d+\s*%\s*(?:off|discount)/i,
  /\b\d+\s*%\s*(?:off|discount)\s+(?:for you|on your)/i,
  /\b(?:full|instant)\s+refund\b/i,
  /\brefund\s+(?:will be|is being|has been)\s+(?:processed|issued|initiated|credited)/i,
  /\bfree\s+delivery\s+(?:for you|on this|this time)/i,
  /\b(?:discount|refund|cashback|free delivery)\s+(?:milega|mil jayega|de denge|de dunga|kar denge)/i,
  /(?:छूट|रिफ़ंड|रिफंड|डिस्काउंट|कैशबैक)\s*(?:मिलेगा|मिलेगी|मिल जाएगा|मिल जाएगी|दे देंगे|दे दूँगा)/u,
  /मुफ़्त\s*डिलीवरी\s*(?:मिलेगी|दे देंगे)/u,
  /(?:தள்ளுபடி|ரீஃபண்ட்|கேஷ்பேக்)\s*(?:கிடைக்கும்|தருகிறோம்|தருவோம்)/u,
  /இலவச\s*டெலிவரி\s*(?:கிடைக்கும்|தருகிறோம்)/u,
];

export function findPromise(text: string): string | null {
  for (const re of PROMISES) {
    const m = text.match(re);
    if (m) return m[0];
  }
  return null;
}
