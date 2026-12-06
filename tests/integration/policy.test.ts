import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import { validateTransfer } from "../../src/domain/redistribution";
import { todayUtc, addDays } from "../../src/lib/dates";
import { loadNetworkSnapshot } from "../../src/server/analytics/network";
import { partiesFromSnapshot } from "../../src/server/analytics/plan";
import { ForbiddenError, type Actor, type Role } from "../../src/server/auth/permissions";
import { createPool } from "../../src/server/db/pool";
import { recordOpeningStock } from "../../src/server/inventory/operations";
import { createFacility, createMedicine, createRoute } from "../../src/server/network/master-data";
import {
  activatePolicy,
  listPolicyVersions,
  loadActivePolicy,
  loadPolicyVersion,
  PolicyError,
} from "../../src/server/policy/service";
import { testDatabaseUrl } from "./test-db";

let pool: Pool;
const WS = "operational";
const tag = randomUUID().slice(0, 6).toUpperCase();
const today = todayUtc();

async function user(email: string, grants: { role: Role; facilityId: string | null }[], ws = WS) {
  const { rows } = await pool.query<{ id: string }>(
    "INSERT INTO app_user (firebase_uid, email) VALUES ($1, $2) RETURNING id",
    [`uid-${randomUUID()}`, email],
  );
  for (const g of grants)
    await pool.query(
      "INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,$2,$3,$4)",
      [rows[0]!.id, ws, g.role, g.facilityId],
    );
  return { userId: rows[0]!.id, email, workspace: ws, grants } satisfies Actor;
}

const params = (p = DEFAULT_POLICY) => {
  const { version: _v, ...rest } = structuredClone(p);
  void _v;
  return rest;
};

let admin: Actor;
beforeAll(async () => {
  pool = createPool(testDatabaseUrl(), 4);
  admin = await user(`policy-admin-${tag}@example.test`, [
    { role: "network_administrator", facilityId: null },
  ]);
});
afterAll(async () => {
  await pool.end();
});

describe("versioned policy", () => {
  it("rejects invalid values and inconsistent relationships, with readable reasons", async () => {
    const bad = params();
    bad.score.weights.coverage = 50; // weights no longer total 100
    bad.severityDays.high = 1; // below critical
    const e = await activatePolicy(pool, admin, {
      parameters: bad,
      note: "test",
      confirmed: true,
    }).catch((x) => x);
    expect(e).toBeInstanceOf(PolicyError);
    expect((e as PolicyError).problems.join(" ")).toMatch(/add up to 100/);
    expect((e as PolicyError).problems.join(" ")).toMatch(/critical to high/);
    const notNumber = { ...params(), horizonDays: "28" };
    await expect(
      activatePolicy(pool, admin, { parameters: notNumber, note: "test", confirmed: true }),
    ).rejects.toBeInstanceOf(PolicyError);
  });

  it("requires confirmation, a reason, and the policy permission", async () => {
    await expect(
      activatePolicy(pool, admin, { parameters: params(), note: "x", confirmed: false }),
    ).rejects.toThrow(/Confirm/);
    // A member without the policy permission (no network-wide administrator role).
    const operator = await user(`policy-op-${tag}@example.test`, []);
    await expect(
      activatePolicy(pool, operator, { parameters: params(), note: "reason", confirmed: true }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("activates an immutable new version, keeps history, and isolates workspaces", async () => {
    const before = await loadActivePolicy(pool, WS);
    const next = params(before);
    next.approvalHours = before.approvalHours + 2;
    const r = await activatePolicy(pool, admin, {
      parameters: next,
      note: "Longer approvals",
      confirmed: true,
    });
    const active = await loadActivePolicy(pool, WS);
    expect(active.version).toBe(r.version);
    expect(active.approvalHours).toBe(before.approvalHours + 2);
    expect((await loadActivePolicy(pool, "exploration")).version).toBe(DEFAULT_POLICY.version);
    // The previous version is still loadable for reproducing past results.
    expect((await loadPolicyVersion(pool, WS, before.version))?.approvalHours).toBe(
      before.approvalHours,
    );
    await expect(
      pool.query("UPDATE policy_version SET parameters = '{}'::jsonb WHERE version = $1", [
        r.version,
      ]),
    ).rejects.toThrow(/immutable/);
    await expect(
      pool.query("DELETE FROM policy_version WHERE version = $1", [r.version]),
    ).rejects.toThrow(/cannot be deleted/);
    const versions = await listPolicyVersions(pool, WS);
    expect(versions.filter((v) => v.retiredAt === null)).toHaveLength(1);
    const audit = await pool.query("SELECT detail FROM audit_event WHERE entity_id = $1", [
      r.version,
    ]);
    expect(audit.rows[0].detail.changes).toEqual([
      { path: "approvalHours", before: before.approvalHours, after: before.approvalHours + 2 },
    ]);
    await expect(
      activatePolicy(pool, admin, { parameters: next, note: "same again", confirmed: true }),
    ).rejects.toThrow(/Nothing changed/);
  });

  it("records the version used and revalidates stale proposals under the active policy", async () => {
    const donor = await createFacility(pool, admin, {
      code: `PD-${tag}`,
      name: "Donor",
      type: "district_hospital",
    });
    const recipient = await createFacility(pool, admin, {
      code: `PR-${tag}`,
      name: "Recipient",
      type: "primary_health_centre",
    });
    const med = await createMedicine(pool, admin, {
      code: `PM-${tag}`,
      name: "Med",
      substance: "s",
      strength: "1",
      form: "tablet",
      unit: "tablet",
      tier: 2,
      storage: "ambient",
    });
    await createRoute(pool, admin, {
      fromFacilityId: donor,
      toFacilityId: recipient,
      travelHours: 2,
      transportCost: 10,
      coldChain: false,
      available: true,
      bothDirections: true,
    });
    const exp = addDays(today, 60);
    await recordOpeningStock(pool, admin, {
      facilityId: donor,
      medicineId: med,
      batchNumber: "B1",
      expiryDate: exp,
      quantity: 2000,
      idempotencyKey: randomUUID(),
      asOf: today,
    });
    await recordOpeningStock(pool, admin, {
      facilityId: recipient,
      medicineId: med,
      batchNumber: "B2",
      expiryDate: exp,
      quantity: 20,
      idempotencyKey: randomUUID(),
      asOf: today,
    });
    for (let d = 1; d <= 30; d++) {
      for (const [f, q] of [
        [donor, 30],
        [recipient, 15],
      ] as const)
        await pool.query(
          "INSERT INTO consumption_record (facility_id, medicine_id, day, quantity, status) VALUES ($1,$2,$3,$4,'observed')",
          [f, med, addDays(today, -d), q],
        );
    }
    const s1 = await loadNetworkSnapshot(pool, { workspace: WS });
    const pair = s1.pairs.find((p) => p.facility.id === recipient)!;
    expect(pair.assessment.policyVersion).toBe(s1.policy.version);
    const donorBatch = s1.batches.get(`${donor}|${med}`)![0]!;
    const candidate = {
      donorFacilityId: donor,
      recipientFacilityId: recipient,
      medicineId: med,
      outcome: "prevents_stockout" as const,
      lines: [{ batchId: donorBatch.id, quantity: 100 }],
    };
    const input = (s: typeof s1) => ({
      asOf: s.asOf,
      now: s.generatedAt,
      policy: s.policy,
      parties: partiesFromSnapshot(s),
      routes: s.routes,
    });
    expect(
      validateTransfer(input(s1), candidate).checks.find((c) => c.id === "batch_eligibility")
        ?.passed,
    ).toBe(true);

    // A stricter shelf-life rule makes the same proposal ineligible under the new active policy.
    const stricter = params(await loadActivePolicy(pool, WS));
    stricter.minShelfLifeAtReceiptDays = 120;
    const r = await activatePolicy(pool, admin, {
      parameters: stricter,
      note: "Stricter shelf life",
      confirmed: true,
    });
    const s2 = await loadNetworkSnapshot(pool, { workspace: WS });
    expect(s2.policy.version).toBe(r.version);
    const v2 = validateTransfer(input(s2), candidate);
    expect(v2.ok).toBe(false);
    expect(v2.checks.find((c) => c.id === "batch_eligibility")?.passed).toBe(false);

    // Reproducing with the original version gives the original assessment.
    const old = await loadPolicyVersion(pool, WS, s1.policy.version);
    const s3 = await loadNetworkSnapshot(pool, {
      workspace: WS,
      policy: old!,
      now: s1.generatedAt,
    });
    const again = s3.pairs.find((p) => p.facility.id === recipient)!;
    expect(again.assessment.pessimisticStockoutInDays).toBe(
      pair.assessment.pessimisticStockoutInDays,
    );
    expect(again.assessment.policyVersion).toBe(s1.policy.version);
  });
});
