/**
 * PII masking.
 * - maskForLlm: reversible. Replaces names, phone numbers, pincodes, house numbers and emails with
 *   placeholders before text goes to the LLM; `unmask` restores them in the LLM's answer.
 * - maskForLog: one-way. Used for every log line.
 */

export interface Masked {
  text: string;
  unmask(s: string | null | undefined): string | undefined;
}

const PHONE = /(?:\+?91[\s-]?)?(?<!\d)[6-9]\d{9}(?!\d)/g;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/g;
const NUMBER = /(?<![\p{L}\d])[A-Za-z]?-?\d+[A-Za-z]?(?![\p{L}\d])/gu; // 302, B-17, 560038, 21A

export function maskForLlm(text: string, names: string[] = []): Masked {
  const map = new Map<string, string>();
  let i = 0;
  const token = (kind: string, value: string) => {
    const t = `<${kind}_${++i}>`;
    map.set(t, value);
    return t;
  };
  let out = text.replace(EMAIL, (m) => token("EMAIL", m)).replace(PHONE, (m) => token("PHONE", m));
  for (const n of names.filter((x) => x && x.length >= 3)) {
    out = out.replace(new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), (m) => token("NAME", m));
  }
  out = out.replace(NUMBER, (m) => token("NUM", m));
  return {
    text: out,
    unmask(s) {
      if (s == null) return undefined;
      return s.replace(/<(?:EMAIL|PHONE|NAME|NUM)_\d+>/g, (t) => map.get(t) ?? t);
    },
  };
}

export function maskForLog(text: string, names: string[] = []): string {
  let out = text
    .replace(EMAIL, "[email]")
    .replace(PHONE, (m) => `[phone ••${m.slice(-2)}]`)
    .replace(/(?<!\d)\d{6}(?!\d)/g, "[pincode]");
  for (const n of names.filter((x) => x && x.length >= 3)) {
    out = out.replace(new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), "[name]");
  }
  return out;
}

/** Show only the last 4 digits of a phone number in the ops console. */
export const maskPhone = (p: string) => (p.length >= 4 ? `••••••${p.slice(-4)}` : "••••");

