import { cookies } from "next/headers";
import { checkCredentials, createSession, SESSION_COOKIE, SESSION_DAYS } from "@/lib/auth";
import { jsonError, readJson } from "@/lib/http";

export async function POST(req: Request) {
  const { username = "", password = "" } = (await readJson<{ username: string; password: string }>(req)) ?? {};
  if (!checkCredentials(username, password)) return jsonError("Wrong email or password", 401);
  (await cookies()).set(SESSION_COOKIE, await createSession(username), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
  return Response.json({ ok: true });
}

export async function DELETE() {
  (await cookies()).delete(SESSION_COOKIE);
  return Response.json({ ok: true });
}
