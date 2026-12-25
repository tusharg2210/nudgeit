import path from "node:path";

/** Runs once when the Next.js server starts (from instrumentation.ts). */
export async function boot() {
  if (!process.env.DATABASE_URL) {
    console.warn("[boot] DATABASE_URL not set: skipping migrations and worker");
    return;
  }
  try {
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const { db } = await import("./db");
    await Promise.race([
      migrate(db(), { migrationsFolder: path.join(process.cwd(), "drizzle") }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("migration timeout")), 30_000)),
    ]);
    console.log("[boot] migrations applied");
  } catch (e) {
    console.error("[boot] migration failed:", e instanceof Error ? e.message : e);
  }
  try {
    const { ensureOpsTenant } = await import("./service/tenants");
    const t = await ensureOpsTenant();
    console.log(t ? `[boot] ops tenant ready (${t.id})` : "[boot] no ops tenant (set OPS_TMS_API_KEY)");
  } catch (e) {
    console.error("[boot] ops tenant setup failed:", e instanceof Error ? e.message : e);
  }
  const publicUrl = process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL;
  if (process.env.TELEGRAM_BOT_TOKEN && publicUrl?.startsWith("https://")) {
    try {
      const { registerTelegramWebhook } = await import("./service/channels");
      await registerTelegramWebhook(publicUrl);
      console.log("[boot] telegram webhook registered");
    } catch (e) {
      console.error("[boot] telegram webhook failed:", e instanceof Error ? e.message : e);
    }
  }
  if (process.env.WORKER_ENABLED !== "false") {
    const { startWorker } = await import("./service/worker");
    startWorker();
  }
}
