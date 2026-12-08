import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DATASET_REFERENCE_AT, DATASET_REFERENCE_DATE, DATASET_SEED } from "../../src/seed/aaranya";
import { loadAaranyaExploration, SeedRefusedError } from "../../src/seed/load";
import { loadNetworkSnapshot } from "../../src/server/analytics/network";
import { planFromSnapshot } from "../../src/server/analytics/plan";
import { createPool } from "../../src/server/db/pool";
import { reconcileInventory } from "../../src/server/inventory/service";
import { testDatabaseUrl } from "./test-db";

/*
 * The production initialization path, on its own throwaway database so the exploration workspace
 * starts empty: an administrator, an operational workspace, and audit history already exist, as
 * in production, and must be left exactly as they were.
 */
const NAME = "lastmile_aaranya_test";
let admin: Pool;
let pool: Pool;

beforeAll(async () => {
  admin = createPool(testDatabaseUrl(), 1);
  await admin.query(`DROP DATABASE IF EXISTS ${NAME}`);
  await admin.query(`CREATE DATABASE ${NAME}`);
  const url = new URL(testDatabaseUrl());
  url.pathname = `/${NAME}`;
  pool = createPool(url.toString(), 4);
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  const u = await pool.query<{ id: string }>(
    "INSERT INTO app_user (firebase_uid, email) VALUES ('uid-admin', 'admin@example.test') RETURNING id",
  );
  await pool.query(
    "INSERT INTO membership (user_id, workspace, role) VALUES ($1,'exploration','network_administrator'), ($1,'operational','network_administrator')",
    [u.rows[0]!.id],
  );
  await pool.query(
    "INSERT INTO audit_event (actor_label, action, entity_type, entity_id, workspace) VALUES ('bootstrap','admin.bootstrapped','user',$1,'exploration')",
    [u.rows[0]!.id],
  );
  await pool.query(
    "INSERT INTO facility (code, name, type, workspace) VALUES ('OPS-1','Real facility','district_hospital','operational')",
  );
}, 120_000);

afterAll(async () => {
  await pool?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${NAME}`);
  await admin.end();
});

describe("Aaranya exploration initialization", () => {
  it("seeds only the exploration workspace, reconciled and with provenance", async () => {
    const summary = await loadAaranyaExploration(pool, {
      seed: DATASET_SEED,
      anchorDate: DATASET_REFERENCE_DATE,
    });
    expect(summary).toMatchObject({ facilities: 12, medicines: 35, suppliers: 6 });
    expect(await reconcileInventory(pool)).toEqual([]);

    const counts = (
      await pool.query(
        `SELECT (SELECT count(*) FROM facility WHERE workspace='exploration')::int ef,
                (SELECT count(*) FROM facility WHERE workspace='operational')::int opf,
                (SELECT count(*) FROM inventory_batch b JOIN facility f ON f.id=b.facility_id WHERE f.workspace='operational')::int opb,
                (SELECT count(*) FROM membership)::int members,
                (SELECT count(*) FROM audit_event)::int audit,
                (SELECT count(*) FROM app_user)::int users`,
      )
    ).rows[0];
    expect(counts).toEqual({ ef: 12, opf: 1, opb: 0, members: 2, audit: 1, users: 1 });

    const setting = (
      await pool.query(
        "SELECT currency, reference_at, dataset FROM workspace_setting WHERE workspace='exploration'",
      )
    ).rows[0];
    expect(setting.currency).toBe("INR");
    expect(setting.reference_at.toISOString()).toBe(new Date(DATASET_REFERENCE_AT).toISOString());
    expect(setting.dataset).toMatchObject({
      id: "aaranya",
      seed: DATASET_SEED,
      referenceDate: DATASET_REFERENCE_DATE,
    });
    expect(setting.dataset.sources.length).toBeGreaterThanOrEqual(5);
  });

  it("is evaluated at its reference time and contains the designed situations", async () => {
    const snap = await loadNetworkSnapshot(pool, { workspace: "exploration" });
    expect(snap.asOf).toBe(DATASET_REFERENCE_DATE);
    const plan = planFromSnapshot(snap, snap.policy);
    const riverbend = plan.recipients.find(
      (r) => r.recipient.code === "AAR-CHC1" && r.medicine.code === "OXY",
    );
    expect(riverbend?.proposals.length).toBeGreaterThan(0);
    const kesarpur = plan.recipients.find(
      (r) => r.recipient.code === "AAR-CHC2" && r.medicine.code === "AMXC",
    );
    expect(
      kesarpur?.decisions.some(
        (d) => d.status === "rejected" && d.code === "incompatible_formulation",
      ),
    ).toBe(true);
    const kolipara = plan.recipients.find(
      (r) => r.recipient.code === "AAR-PHC3" && r.medicine.code === "ORS",
    );
    expect(
      kolipara?.decisions.some((d) => d.status === "rejected" && d.code === "route_unavailable"),
    ).toBe(true);
    // The operational workspace keeps the live clock.
    const ops = await loadNetworkSnapshot(pool, { workspace: "operational" });
    expect(snap.generatedAt.toISOString()).toBe(new Date(DATASET_REFERENCE_AT).toISOString());
    expect(Math.abs(ops.generatedAt.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it("refuses to run twice and changes nothing when it refuses", async () => {
    const before = (await pool.query("SELECT count(*)::int n FROM inventory_movement")).rows[0].n;
    await expect(
      loadAaranyaExploration(pool, { seed: DATASET_SEED, anchorDate: DATASET_REFERENCE_DATE }),
    ).rejects.toBeInstanceOf(SeedRefusedError);
    expect((await pool.query("SELECT count(*)::int n FROM inventory_movement")).rows[0].n).toBe(
      before,
    );
  });
});
