import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { requireEnvVar } from "@/lib/env";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  agentflowPool?: Pool;
  agentflowDb?: Database;
};

function createPool(connectionString: string): Pool {
  const url = new URL(connectionString);
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  const hasSslMode = url.searchParams.has("sslmode");

  return new Pool({
    connectionString,
    max: 10,
    ...(!isLocal && !hasSslMode ? { ssl: { rejectUnauthorized: false } } : {}),
  });
}

export function getDb(): Database {
  if (globalForDb.agentflowDb) {
    return globalForDb.agentflowDb;
  }

  const connectionString = requireEnvVar("DATABASE_URL");
  const pool = globalForDb.agentflowPool ?? createPool(connectionString);
  const db = drizzle(pool, { schema });

  globalForDb.agentflowPool = pool;
  globalForDb.agentflowDb = db;

  return db;
}

export async function closeDb(): Promise<void> {
  if (globalForDb.agentflowPool) {
    await globalForDb.agentflowPool.end();
    globalForDb.agentflowPool = undefined;
    globalForDb.agentflowDb = undefined;
  }
}
