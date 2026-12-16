import { resetEnvCache } from "@/lib/env";

const testDbUrl = process.env.DATABASE_URL_TEST;
if (!testDbUrl) {
  throw new Error(
    "DATABASE_URL_TEST must be set in .env.local (or environment) to run integration tests.",
  );
}

// Force integration tests to use DATABASE_URL_TEST and never the development DATABASE_URL.
process.env.DATABASE_URL = testDbUrl;
resetEnvCache();
