import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createPool } from "../../src/server/db/pool";
import { testDatabaseUrl } from "./test-db";

/** Rebuilds the isolated test database schema from the committed migrations before each run. */
export default async function setup() {
  const pool = createPool(testDatabaseUrl(), 1);
  try {
    await pool.query("DROP SCHEMA IF EXISTS public CASCADE");
    await pool.query("DROP SCHEMA IF EXISTS drizzle CASCADE");
    await pool.query("CREATE SCHEMA public");
    await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  } finally {
    await pool.end();
  }
}
