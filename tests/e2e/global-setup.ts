import { todayUtc } from "../../src/lib/dates";
import { adminAuth } from "../../src/server/auth/admin-core";
import { createPool } from "../../src/server/db/pool";
import { seedDemoUsers } from "../../src/seed/demo-users";
import { loadSimulatedNetwork } from "../../src/seed/load";
import resetTestDatabase from "../integration/global-setup";
import { testDatabaseUrl } from "../integration/test-db";

/** Rebuilds the isolated test database, loads the simulated network, and creates emulator accounts. */
export default async function setup() {
  await resetTestDatabase();
  const pool = createPool(testDatabaseUrl(), 2);
  try {
    await loadSimulatedNetwork(pool, { seed: 20260101, anchorDate: todayUtc() });
    await seedDemoUsers(adminAuth(), pool);
  } finally {
    await pool.end();
  }
}
