import "dotenv/config";
import { parseArgs } from "node:util";
import { todayUtc } from "../src/lib/dates";
import { createPool } from "../src/server/db/pool";
import { loadSimulatedNetwork, SeedRefusedError } from "../src/seed/load";

const { values } = parseArgs({
  options: {
    seed: { type: "string", default: "20260101" },
    "as-of": { type: "string" },
    "allow-existing": { type: "boolean", default: false },
  },
});

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const anchorDate = values["as-of"] ?? todayUtc();
if (!/^\d{4}-\d{2}-\d{2}$/.test(anchorDate)) {
  console.error("--as-of must be YYYY-MM-DD");
  process.exit(1);
}

const pool = createPool(url, 2);
try {
  const summary = await loadSimulatedNetwork(pool, {
    seed: Number(values.seed),
    anchorDate,
    allowExisting: values["allow-existing"],
  });
  console.log(`Simulated network loaded (anchor ${anchorDate}, seed ${values.seed}):`, summary);
} catch (error) {
  if (error instanceof SeedRefusedError) {
    console.error(error.message);
    process.exit(2);
  }
  throw error;
} finally {
  await pool.end();
}
