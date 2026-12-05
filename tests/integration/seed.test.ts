import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../../src/server/db/pool";
import { reconcileInventory } from "../../src/server/inventory/service";
import { loadSimulatedNetwork, SeedRefusedError } from "../../src/seed/load";
import { testDatabaseUrl } from "./test-db";

let pool: Pool;

beforeAll(async () => {
  pool = createPool(testDatabaseUrl(), 4);
});
afterAll(async () => {
  await pool.end();
});

describe("simulated network loading", () => {
  it("loads a network whose balances reconcile exactly to the ledger", async () => {
    const summary = await loadSimulatedNetwork(pool, {
      seed: 20260101,
      anchorDate: "2026-12-01",
      allowExisting: true,
    });
    expect(summary.facilities).toBe(12);
    expect(await reconcileInventory(pool)).toEqual([]);

    const { rows } = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM inventory_batch b JOIN facility f ON f.id = b.facility_id WHERE f.code LIKE 'SIM-%' AND f.is_simulated AND f.workspace = 'exploration'",
    );
    expect(rows[0]!.n).toBe(summary.batches);
  });

  it("refuses to seed over existing data, and never alters it", async () => {
    const before = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM inventory_movement",
    );
    await expect(
      loadSimulatedNetwork(pool, { seed: 1, anchorDate: "2026-12-01" }),
    ).rejects.toBeInstanceOf(SeedRefusedError);
    const after = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM inventory_movement",
    );
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
  });

  it("aborts atomically when the simulated network already exists", async () => {
    const before = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM facility");
    await expect(
      loadSimulatedNetwork(pool, { seed: 20260101, anchorDate: "2026-12-01", allowExisting: true }),
    ).rejects.toThrow();
    const after = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM facility");
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
  });
});
