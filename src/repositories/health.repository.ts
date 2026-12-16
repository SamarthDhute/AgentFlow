import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";

export const healthRepository = {
  async ping(): Promise<void> {
    const db = getDb();
    await db.execute(sql`SELECT 1`);
  },
};
