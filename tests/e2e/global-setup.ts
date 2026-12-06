import { createPool } from "../../src/server/db/pool";
import { todayUtc } from "../../src/lib/dates";
import { loadSimulatedNetwork } from "../../src/seed/load";
import resetTestDatabase from "../integration/global-setup";
import { testDatabaseUrl } from "../integration/test-db";

/** Rebuilds the isolated test database and loads the simulated network anchored on today. */
export default async function setup() {
  await resetTestDatabase();
  const pool = createPool(testDatabaseUrl(), 2);
  try {
    await loadSimulatedNetwork(pool, { seed: 20260101, anchorDate: todayUtc() });
  } finally {
    await pool.end();
  }
}
