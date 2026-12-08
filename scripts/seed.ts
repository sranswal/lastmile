import "dotenv/config";
import { parseArgs } from "node:util";
import { todayUtc } from "../src/lib/dates";
import { DATASET_REFERENCE_DATE, DATASET_SEED } from "../src/seed/aaranya";
import { createPool } from "../src/server/db/pool";
import { loadAaranyaExploration, loadSimulatedNetwork, SeedRefusedError } from "../src/seed/load";

/*
 * Loads a simulated network into the exploration workspace.
 *   pnpm db:seed                       the original Northfield network (local development and tests);
 *                                      refuses if any facility exists in the database
 *   pnpm db:seed --dataset aaranya     the Aaranya District Health Network; refuses unless the
 *                                      exploration workspace is empty, leaves everything else alone
 */
const { values } = parseArgs({
  options: {
    dataset: { type: "string", default: "northfield" },
    seed: { type: "string" },
    "as-of": { type: "string" },
    "allow-existing": { type: "boolean", default: false },
  },
});
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const aaranya = values.dataset === "aaranya";
if (!aaranya && values.dataset !== "northfield") {
  console.error("--dataset must be northfield or aaranya");
  process.exit(1);
}
const anchorDate = values["as-of"] ?? (aaranya ? DATASET_REFERENCE_DATE : todayUtc());
if (!/^\d{4}-\d{2}-\d{2}$/.test(anchorDate)) {
  console.error("--as-of must be YYYY-MM-DD");
  process.exit(1);
}
const seed = Number(values.seed ?? (aaranya ? DATASET_SEED : 20260101));
const pool = createPool(url, 2);
try {
  const summary = aaranya
    ? await loadAaranyaExploration(pool, { seed, anchorDate })
    : await loadSimulatedNetwork(pool, {
        seed,
        anchorDate,
        allowExisting: values["allow-existing"],
      });
  console.log(
    `Simulated network loaded (${values.dataset}, anchor ${anchorDate}, seed ${seed}):`,
    summary,
  );
} catch (error) {
  if (error instanceof SeedRefusedError) {
    console.error(error.message);
    process.exit(2);
  }
  throw error;
} finally {
  await pool.end();
}
