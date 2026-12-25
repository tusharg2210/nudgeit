import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

function key(): Buffer {
  const secret = process.env.APP_SECRET;
  if (!secret) throw new Error("APP_SECRET is not set");
  return createHash("sha256").update(secret).digest();
}

/** AES-256-GCM: used for TMS API keys stored in the database. */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

export function decrypt(blob: string): string {
  const [iv, tag, enc] = blob.split(".").map((p) => Buffer.from(p, "base64"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

/** Phone numbers are matched for opt-out by salted hash, never stored in the opt-out table in plain text. */
export function hashPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "").slice(-10);
  return createHash("sha256").update(`${process.env.APP_SECRET ?? ""}|${digits}`).digest("hex");
}

export const randomToken = (bytes = 12) => randomBytes(bytes).toString("base64url");
