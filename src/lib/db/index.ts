import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

type DB = ReturnType<typeof drizzle<typeof schema>>;

const g = globalThis as unknown as { __nudgeitDb?: DB; __nudgeitSql?: ReturnType<typeof postgres> };

export function sqlClient() {
  if (!g.__nudgeitSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    // prepare:false keeps it compatible with Supabase's poolers.
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    g.__nudgeitSql = postgres(url, { prepare: false, max: 5, idle_timeout: 30, connect_timeout: 15, ssl: local ? false : "require" });
  }
  return g.__nudgeitSql;
}

export function db(): DB {
  if (!g.__nudgeitDb) g.__nudgeitDb = drizzle(sqlClient(), { schema });
  return g.__nudgeitDb;
}

export { schema };
