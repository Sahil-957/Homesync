import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { env } from "@/server/env";

function createClient() {
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: env.VERCEL ? 5 : 10,
    connectionTimeoutMillis: 10_000,
  });
  // Vercel pauses idle instances. This closes idle connections first, so none is stale on resume.
  if (env.VERCEL) attachDatabasePool(pool);
  const adapter = new PrismaPg(pool, { disposeExternalPool: true });
  return new PrismaClient({ adapter, log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"] });
}

// Reuse one client across hot reloads in development.
const globalForDb = globalThis as unknown as { homesyncDb?: ReturnType<typeof createClient> };
export const db = globalForDb.homesyncDb ?? createClient();
if (env.NODE_ENV !== "production") globalForDb.homesyncDb = db;

export type Tx = Prisma.TransactionClient;

/** Runs a multi-step business operation atomically. Any error rolls everything back. */
export function transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(work, { maxWait: 10_000, timeout: 20_000 });
}
