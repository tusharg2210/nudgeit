/**
 * Minimal ops login: one shared ops account from env (demo credentials are shown on the login page
 * so judges can get in). Session = signed cookie. Uses Web Crypto so it also works in proxy.ts.
 */
import { DEMO_LOGIN } from "./demo";

export const SESSION_COOKIE = "nudgeit_session";
export const SESSION_DAYS = 7;
const enc = new TextEncoder();

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(process.env.APP_SECRET ?? "dev-secret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return Buffer.from(sig).toString("base64url");
}

export async function createSession(user: string): Promise<string> {
  const payload = `${Buffer.from(user).toString("base64url")}.${Date.now() + SESSION_DAYS * 86_400_000}`;
  return `${payload}.${await hmac(payload)}`;
}

export async function verifySession(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [u, exp, sig] = parts;
  if (Number(exp) < Date.now()) return null;
  if ((await hmac(`${u}.${exp}`)) !== sig) return null;
  return Buffer.from(u, "base64url").toString();
}

export function checkCredentials(user: string, pass: string): boolean {
  return user === (process.env.OPS_USERNAME ?? DEMO_LOGIN.username) && pass === (process.env.OPS_PASSWORD ?? DEMO_LOGIN.password);
}
