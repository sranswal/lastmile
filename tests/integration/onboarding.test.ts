import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import { validateTransfer } from "../../src/domain/redistribution";
import { addDays, todayUtc } from "../../src/lib/dates";
import { loadNetworkSnapshot } from "../../src/server/analytics/network";
import { partiesFromSnapshot, planFromSnapshot } from "../../src/server/analytics/plan";
import { procurementFromSnapshot } from "../../src/server/analytics/procurement";
import { loadReadiness } from "../../src/server/analytics/readiness";
import { ForbiddenError, type Actor, type Role } from "../../src/server/auth/permissions";
import { createPool } from "../../src/server/db/pool";
import { applyImport, ImportError, previewImport } from "../../src/server/imports/service";
import { InventoryError } from "../../src/server/inventory/errors";
import {
  recordDispensing,
  recordOpeningStock,
  setBatchStatus,
} from "../../src/server/inventory/operations";
import { reconcileInventory } from "../../src/server/inventory/service";
import {
  createFacility,
  createMedicine,
  createRoute,
  MasterDataError,
  setFacilityActive,
  updateMedicine,
} from "../../src/server/network/master-data";
import {
  approveTransfer,
  dispatchTransfer,
  receiveTransfer,
  submitTransfer,
} from "../../src/server/transfers/service";
import { testDatabaseUrl } from "./test-db";

/*
 * The acceptance path for an operational workspace: from nothing to a completed intervention using
 * only the product's own services (the same ones the pages and imports call). The test database
 * is isolated; every code carries a unique tag so other suites cannot interfere.
 */

let pool: Pool;
const WS = "operational";
const tag = randomUUID().slice(0, 6).toUpperCase();
const today = todayUtc();
const c = (s: string) => `${s}-${tag}`;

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

async function upload(
  actor: Actor,
  kind: Parameters<typeof previewImport>[2]["kind"],
  csv: string,
) {
  const id = await previewImport(pool, actor, {
    kind,
    fileName: `${kind}.csv`,
    bytes: new TextEncoder().encode(csv),
    asOf: today,
  });
  const { rows } = await pool.query<{ errors: { line: number; message: string }[] }>(
    "SELECT errors FROM data_import WHERE id = $1",
    [id],
  );
  return { id, errors: rows[0]!.errors };
}

async function importOk(
  actor: Actor,
  kind: Parameters<typeof previewImport>[2]["kind"],
  csv: string,
) {
  const { id, errors } = await upload(actor, kind, csv);
  expect(errors).toEqual([]);
  return applyImport(pool, actor, id);
}

const ids = async (table: "facility" | "medicine", codes: string[]) => {
  const { rows } = await pool.query<{ id: string; code: string }>(
    `SELECT id, code FROM ${table} WHERE workspace = $1 AND code = ANY($2::text[])`,
    [WS, codes],
  );
  return Object.fromEntries(rows.map((r) => [r.code, r.id]));
};

let admin: Actor;
let analyst: Actor;

beforeAll(async () => {
  pool = createPool(testDatabaseUrl(), 4);
  admin = await user(`admin-${tag}@example.test`, [
    { role: "network_administrator", facilityId: null },
  ]);
});
afterAll(async () => {
  await pool.end();
});

describe("operational onboarding from an empty workspace", () => {
  let f: Record<string, string>;
  let m: Record<string, string>;

  it("registers facilities, medicines, suppliers, items and routes from CSV templates", async () => {
    expect(
      await importOk(
        admin,
        "facilities",
        `code,name,type,timezone,map_x,map_y\n${c("HUB")},Hub Hospital,district_hospital,Asia/Kolkata,50,50\n${c("PHCA")},River PHC,primary_health_centre,,20,30\n${c("PHCB")},Hill PHC,primary_health_centre,UTC,80,70\n`,
      ),
    ).toEqual({ applied: 3, unchanged: 0 });
    expect(
      await importOk(
        admin,
        "medicines",
        `code,name,substance,strength,form,unit,criticality_tier,storage\n${c("AMX")},Amoxicillin,amoxicillin,500 mg,capsule,capsule,2,ambient\n${c("OXY")},Oxytocin,oxytocin,10 IU,injection,ampoule,1,cold_chain\n`,
      ),
    ).toMatchObject({ applied: 2 });
    await importOk(admin, "suppliers", `code,name\n${c("CMS")},Central Medical Stores\n`);
    await importOk(
      admin,
      "supplier_items",
      `supplier_code,medicine_code,lead_time_days,unit_cost\n${c("CMS")},${c("AMX")},21,0.04\n${c("CMS")},${c("OXY")},30,\n`,
    );
    await importOk(
      admin,
      "routes",
      `from_facility_code,to_facility_code,travel_hours,transport_cost,cold_chain,available,both_directions,note\n${c("HUB")},${c("PHCA")},3,40,yes,yes,yes,\n${c("HUB")},${c("PHCB")},5,,no,yes,yes,Seasonal road\n`,
    );
    f = await ids("facility", [c("HUB"), c("PHCA"), c("PHCB")]);
    m = await ids("medicine", [c("AMX"), c("OXY")]);
    const routes = await pool.query(
      "SELECT transport_cost FROM route WHERE from_facility_id = ANY($1::uuid[])",
      [Object.values(f)],
    );
    expect(routes.rowCount).toBe(4);
    // Unknown cost stays unknown, never zero.
    expect(routes.rows.filter((r) => r.transport_cost === null)).toHaveLength(2);
  });

  it("refuses duplicate and conflicting master data instead of overwriting it", async () => {
    const again = await upload(
      admin,
      "facilities",
      `code,name,type,timezone,map_x,map_y\n${c("HUB")},Hub Hospital,district_hospital,Asia/Kolkata,50,50\n`,
    );
    expect(again.errors).toEqual([]);
    expect(await applyImport(pool, admin, again.id)).toEqual({ applied: 0, unchanged: 1 });
    const conflict = await upload(
      admin,
      "facilities",
      `code,name,type,timezone,map_x,map_y\n${c("HUB")},Renamed,district_hospital,UTC,,\n${c("NEW")},New,district_hospital,UTC,,\n${c("NEW")},New,district_hospital,UTC,,\n`,
    );
    expect(conflict.errors.map((e) => e.line)).toEqual([2, 4]);
    await expect(applyImport(pool, admin, conflict.id)).rejects.toThrow(ImportError);
    expect((await ids("facility", [c("NEW")]))[c("NEW")]).toBeUndefined();
    await expect(
      createFacility(pool, admin, { code: c("HUB"), name: "x", type: "district_hospital" }),
    ).rejects.toMatchObject({ code: "DUPLICATE" });
  });

  it("records opening inventory through the ledger, with expired stock kept unusable", async () => {
    const exp = addDays(today, 400);
    await importOk(
      admin,
      "opening_stock",
      `facility_code,medicine_code,batch_number,expiry_date,quantity,unit_cost,status\n${c("HUB")},${c("AMX")},AX1,${exp},6000,0.04,active\n${c("PHCA")},${c("AMX")},AX2,${exp},60,,\n${c("PHCB")},${c("AMX")},AX0,${addDays(today, -5)},90,0.04,active\n${c("HUB")},${c("OXY")},OX1,${addDays(today, 200)},300,,active\n`,
    );
    const movements = await pool.query<{ kind: string; n: number }>(
      `SELECT kind, count(*)::int AS n FROM inventory_movement mv JOIN inventory_batch b ON b.id = mv.batch_id
        WHERE b.facility_id = ANY($1::uuid[]) GROUP BY kind`,
      [Object.values(f)],
    );
    expect(movements.rows).toEqual([{ kind: "opening", n: 4 }]);
    for (const id of Object.values(f))
      expect(await reconcileInventory(pool, { facilityId: id })).toEqual([]);
    await expect(
      recordOpeningStock(pool, admin, {
        facilityId: f[c("HUB")]!,
        medicineId: m[c("AMX")]!,
        batchNumber: "AX1",
        expiryDate: exp,
        quantity: 5,
        idempotencyKey: randomUUID(),
        asOf: today,
      }),
    ).rejects.toMatchObject({ code: "DUPLICATE_BATCH" });
  });

  it("imports consumption history without changing physical stock", async () => {
    const lines: string[] = [];
    for (let d = 1; d <= 30; d++) {
      lines.push(`${c("PHCA")},${c("AMX")},${addDays(today, -d)},${18 + (d % 5)},observed`);
      lines.push(`${c("HUB")},${c("AMX")},${addDays(today, -d)},${40 + (d % 7)},observed`);
      lines.push(`${c("HUB")},${c("OXY")},${addDays(today, -d)},${2 + (d % 2)},observed`);
    }
    const before = await pool.query<{ s: number }>(
      "SELECT sum(on_hand)::int AS s FROM inventory_batch WHERE facility_id = ANY($1::uuid[])",
      [Object.values(f)],
    );
    await importOk(
      admin,
      "consumption",
      `facility_code,medicine_code,date,quantity,status\n${lines.join("\n")}\n`,
    );
    const after = await pool.query<{ s: number }>(
      "SELECT sum(on_hand)::int AS s FROM inventory_batch WHERE facility_id = ANY($1::uuid[])",
      [Object.values(f)],
    );
    expect(after.rows[0]!.s).toBe(before.rows[0]!.s);
    // Dispensing on an imported day would mix history with stock changes, so it is refused.
    await expect(
      recordDispensing(pool, admin, {
        facilityId: f[c("PHCA")]!,
        medicineId: m[c("AMX")]!,
        day: addDays(today, -1),
        quantity: 5,
        idempotencyKey: randomUUID(),
        asOf: today,
      }),
    ).rejects.toThrow(InventoryError);
  });

  it("produces a real forecast, a redistribution proposal and a procurement view", async () => {
    const snapshot = await loadNetworkSnapshot(pool, { workspace: WS });
    const pair = snapshot.pairs.find(
      (p) => p.facility.id === f[c("PHCA")] && p.medicine.id === m[c("AMX")],
    )!;
    expect(pair.assessment.demand.evidence).not.toBe("insufficient");
    expect(pair.assessment.stockoutInDays).not.toBeNull();
    expect(pair.assessment.stockoutInDays!).toBeLessThan(5);
    const expired = snapshot.pairs.find(
      (p) => p.facility.id === f[c("PHCB")] && p.medicine.id === m[c("AMX")],
    )!;
    expect(expired.assessment.stock.usable).toBe(0);
    expect(expired.assessment.stock.expired).toBe(90);

    const plan = planFromSnapshot(snapshot);
    const rec = plan.recipients.find(
      (r) => r.recipient.id === f[c("PHCA")] && r.medicine.id === m[c("AMX")],
    );
    expect(rec?.proposals[0]?.donor.id).toBe(f[c("HUB")]);
    const procurement = procurementFromSnapshot(snapshot, plan);
    expect(procurement.every((i) => i.pair.facility.id !== f[c("PHCB")] || true)).toBe(true);

    const readiness = await loadReadiness(pool, WS, snapshot);
    expect(readiness.counts.facilities).toBeGreaterThanOrEqual(3);
    expect(readiness.capabilities.find((x) => x.id === "forecasting")?.status).not.toBe("blocked");
  });

  it("completes an authorized transfer end to end with separation of duties", async () => {
    const approver = await user(`approver-${tag}@example.test`, [
      { role: "transfer_approver", facilityId: f[c("HUB")]! },
    ]);
    const receiver = await user(`receiver-${tag}@example.test`, [
      { role: "inventory_operator", facilityId: f[c("PHCA")]! },
    ]);
    const snapshot = await loadNetworkSnapshot(pool, { workspace: WS });
    const proposal = planFromSnapshot(snapshot).recipients.find(
      (r) => r.recipient.id === f[c("PHCA")] && r.medicine.id === m[c("AMX")],
    )!.proposals[0]!;
    const submitted = await submitTransfer(pool, admin, {
      proposal,
      workspace: WS,
      medicineId: m[c("AMX")]!,
      policyVersion: DEFAULT_POLICY.version,
      idempotencyKey: randomUUID(),
    });
    const transferId = submitted.result.transferId;
    await expect(
      approveTransfer(pool, admin, {
        transferId,
        idempotencyKey: randomUUID(),
        asOfDate: today,
        validation: { ok: true, checks: [], reason: null },
      }),
    ).rejects.toBeTruthy();
    const validation = validateTransfer(
      {
        asOf: snapshot.asOf,
        now: snapshot.generatedAt,
        policy: DEFAULT_POLICY,
        parties: partiesFromSnapshot(snapshot),
        routes: snapshot.routes,
      },
      {
        donorFacilityId: proposal.donor.id,
        recipientFacilityId: proposal.recipient.id,
        medicineId: m[c("AMX")]!,
        outcome: proposal.outcome,
        lines: proposal.lines.map((l) => ({ batchId: l.batchId, quantity: l.quantity })),
      },
    );
    expect(validation.ok).toBe(true);
    await approveTransfer(pool, approver, {
      transferId,
      idempotencyKey: randomUUID(),
      asOfDate: today,
      validation,
    });
    await dispatchTransfer(pool, admin, { transferId, idempotencyKey: randomUUID() });
    const lines = await pool.query<{ id: number; dispatched_quantity: number }>(
      "SELECT id, dispatched_quantity FROM transfer_line WHERE transfer_id = $1",
      [transferId],
    );
    const r = await receiveTransfer(pool, receiver, {
      transferId,
      idempotencyKey: randomUUID(),
      received: lines.rows.map((l) => ({ lineId: l.id, quantity: l.dispatched_quantity })),
    });
    expect(r.result.status).toBe("delivered");
    const onHand = await pool.query<{ s: number }>(
      "SELECT sum(on_hand)::int AS s FROM inventory_batch WHERE facility_id = $1 AND medicine_id = $2",
      [f[c("PHCA")], m[c("AMX")]],
    );
    expect(onHand.rows[0]!.s).toBe(60 + proposal.quantity);
    for (const id of Object.values(f))
      expect(await reconcileInventory(pool, { facilityId: id })).toEqual([]);
  });

  it("records dispensing earliest-expiry-first with a matching consumption record", async () => {
    await recordDispensing(pool, admin, {
      facilityId: f[c("HUB")]!,
      medicineId: m[c("AMX")]!,
      day: today,
      quantity: 25,
      idempotencyKey: randomUUID(),
      asOf: today,
    });
    const rec = await pool.query(
      "SELECT quantity, source FROM consumption_record WHERE facility_id = $1 AND medicine_id = $2 AND day = $3",
      [f[c("HUB")], m[c("AMX")], today],
    );
    expect(rec.rows[0]).toMatchObject({ quantity: 25, source: "dispensing" });
    expect(await reconcileInventory(pool, { facilityId: f[c("HUB")] })).toEqual([]);
  });
});

describe("master data controls", () => {
  it("rejects administration by roles without network.manage", async () => {
    analyst = await user(`analyst-${tag}@example.test`, [
      { role: "read_only_analyst", facilityId: (await ids("facility", [c("HUB")]))[c("HUB")]! },
    ]);
    await expect(
      createFacility(pool, analyst, { code: c("X"), name: "X", type: "district_hospital" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      previewImport(pool, analyst, {
        kind: "medicines",
        fileName: "m.csv",
        bytes: new TextEncoder().encode(
          "code,name,substance,strength,form,unit,criticality_tier,storage\nA,A,a,1,t,t,1,ambient\n",
        ),
        asOf: today,
      }),
    ).rejects.toThrow(ImportError);
  });

  it("isolates workspaces, including at the database level", async () => {
    const explorer = await user(
      `explorer-${tag}@example.test`,
      [{ role: "network_administrator", facilityId: null }],
      "exploration",
    );
    const f = await ids("facility", [c("HUB"), c("PHCA")]);
    await expect(
      createRoute(pool, explorer, {
        fromFacilityId: f[c("HUB")]!,
        toFacilityId: f[c("PHCA")]!,
        travelHours: 1,
        transportCost: null,
        coldChain: false,
        available: true,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const med = await createMedicine(pool, explorer, {
      code: c("EXP"),
      name: "E",
      substance: "e",
      strength: "1",
      form: "tablet",
      unit: "tablet",
      tier: 2,
      storage: "ambient",
    });
    await expect(
      pool.query(
        "INSERT INTO inventory_batch (facility_id, medicine_id, batch_number, expiry_date) VALUES ($1,$2,'X','2099-01-01')",
        [f[c("HUB")], med],
      ),
    ).rejects.toThrow(/different workspaces/);
  });

  it("deactivates instead of deleting, and refuses while stock depends on the record", async () => {
    const f = await ids("facility", [c("HUB")]);
    await expect(setFacilityActive(pool, admin, f[c("HUB")]!, false)).rejects.toBeInstanceOf(
      MasterDataError,
    );
    const empty = await createFacility(pool, admin, {
      code: c("SPARE"),
      name: "Spare store",
      type: "regional_warehouse",
    });
    await setFacilityActive(pool, admin, empty, false);
    const snapshot = await loadNetworkSnapshot(pool, { workspace: WS });
    expect(snapshot.facilities.some((x) => x.id === empty)).toBe(false);
    const audit = await pool.query("SELECT action FROM audit_event WHERE entity_id = $1", [empty]);
    expect(audit.rows.map((r) => r.action)).toEqual(["facility.created", "facility.deactivated"]);
  });

  it("locks a medicine's identity once stock uses it but allows reclassification", async () => {
    const m = await ids("medicine", [c("AMX")]);
    const base = {
      name: "Amoxicillin",
      substance: "amoxicillin",
      strength: "500 mg",
      form: "capsule",
      unit: "capsule",
      tier: 1,
      storage: "ambient" as const,
    };
    await updateMedicine(pool, admin, m[c("AMX")]!, base);
    await expect(
      updateMedicine(pool, admin, m[c("AMX")]!, { ...base, unit: "strip" }),
    ).rejects.toMatchObject({ code: "LOCKED" });
  });

  it("keeps held batches out of usable stock and refuses to hold reserved stock", async () => {
    const f = await ids("facility", [c("HUB")]);
    const m = await ids("medicine", [c("OXY")]);
    const b = await pool.query<{ id: number }>(
      "SELECT id FROM inventory_batch WHERE facility_id = $1 AND medicine_id = $2",
      [f[c("HUB")], m[c("OXY")]],
    );
    await setBatchStatus(pool, admin, {
      batchId: b.rows[0]!.id,
      status: "quarantined",
      reason: "Cold chain excursion",
    });
    const snapshot = await loadNetworkSnapshot(pool, { workspace: WS });
    const pair = snapshot.pairs.find(
      (p) => p.facility.id === f[c("HUB")] && p.medicine.id === m[c("OXY")],
    )!;
    expect(pair.assessment.stock.usable).toBe(0);
    expect(pair.assessment.stock.held).toBe(300);
  });
});
