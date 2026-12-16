import { config } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

config({ path: ".env.local" });

async function main() {
  const testDbUrl = process.env.DATABASE_URL_TEST;
  if (!testDbUrl) {
    throw new Error("DATABASE_URL_TEST must be set in .env.local to migrate the test database.");
  }

  const url = new URL(testDbUrl);
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  const hasSslMode = url.searchParams.has("sslmode");

  const pool = new Pool({
    connectionString: testDbUrl,
    ...(!isLocal && !hasSslMode ? { ssl: { rejectUnauthorized: false } } : {}),
  });

  try {
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder: "./drizzle" });
    console.log("Test database migrations applied successfully.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Failed to migrate test database:", err instanceof Error ? err.message : err);
  process.exit(1);
});
