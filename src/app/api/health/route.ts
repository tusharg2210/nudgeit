import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/** Liveness + DB ping. The uptime pinger hits this every 10 minutes (keeps Render and Supabase awake). */
export async function GET() {
  const started = Date.now();
  try {
    await db().execute(sql`select 1`);
    return Response.json({ ok: true, db: "up", ms: Date.now() - started });
  } catch (e) {
    return Response.json({ ok: false, db: "down", error: e instanceof Error ? e.message.slice(0, 120) : "error" }, { status: 503 });
  }
}
