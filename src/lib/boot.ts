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
  if (process.env.WORKER_ENABLED !== "false") {
    const { startWorker } = await import("./service/worker");
    startWorker();
  }
}
