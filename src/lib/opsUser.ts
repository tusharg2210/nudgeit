import { cookies } from "next/headers";
import { SESSION_COOKIE, verifySession } from "./auth";

export async function opsUser(): Promise<string> {
  return (await verifySession((await cookies()).get(SESSION_COOKIE)?.value)) ?? "ops";
}
