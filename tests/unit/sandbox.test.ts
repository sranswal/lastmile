import { describe, expect, it } from "vitest";
import { generateNetwork } from "../../src/seed/generate";
import type { NetworkRecords } from "../../src/server/analytics/network";
import {
  applyScenario,
  fingerprint,
  runSandbox,
  type Scenario,
} from "../../src/server/analytics/sandbox";
import { addDays } from "../../src/lib/dates";

const ASOF = "2026-12-05";
const NOW = new Date("2026-12-05T06:00:00Z");

/** Builds in-memory records from the deterministic simulated network, as the database would hold them. */
function records(): NetworkRecords {
  const data = generateNetwork(20260101, ASOF);
  const fid = (c: string) => `f-${c}`;
  const mid = (c: string) => `m-${c}`;
  const onHand = new Map<string, number>();
  for (const m of data.movements)
    onHand.set(
      `${m.facilityCode}|${m.medicineCode}|${m.batchNumber}`,
      (onHand.get(`${m.facilityCode}|${m.medicineCode}|${m.batchNumber}`) ?? 0) + m.delta,
    );
  const batches = new Map<string, import("../../src/domain/assess").BatchRecord[]>();
  let id = 0;
  for (const b of data.batches) {
    const k = `${fid(b.facilityCode)}|${mid(b.medicineCode)}`;
    (batches.get(k) ?? batches.set(k, []).get(k)!).push({
      id: ++id,
      batchNumber: b.batchNumber,
      unitCost: b.unitCost,
      expiryDate: b.expiryDate,
      status: b.status,
      onHand: onHand.get(`${b.facilityCode}|${b.medicineCode}|${b.batchNumber}`) ?? 0,
      reserved: 0,
      quarantined: 0,
    });
  }
  const observations = new Map<string, import("../../src/domain/demand").Observation[]>();
  for (const c of data.consumption) {
    if (c.day < addDays(ASOF, -90)) continue;
    const k = `${fid(c.facilityCode)}|${mid(c.medicineCode)}`;
    (observations.get(k) ?? observations.set(k, []).get(k)!).push({
      day: c.day,
      quantity: c.quantity,
      status: c.status,
    });
  }
  const orders = new Map<string, import("../../src/domain/assess").OrderRecord[]>();
  data.purchaseOrders.forEach((o, i) => {
    const k = `${fid(o.facilityCode)}|${mid(o.medicineCode)}`;
    (orders.get(k) ?? orders.set(k, []).get(k)!).push({
      id: i + 1,
      quantity: o.quantity,
      expectedOn: o.expectedOn,
      status: o.status,
    });
  });
  return {
    workspace: "exploration",
    asOf: ASOF,
    now: NOW,
    facilities: data.facilities.map((f) => ({
      id: fid(f.code),
      code: f.code,
      name: f.name,
      type: f.type,
      x: f.x,
      y: f.y,
      inventoryUpdatedAt: new Date(f.inventoryUpdatedAt),
    })),
    medicines: data.medicines.map((m) => ({
      id: mid(m.code),
      code: m.code,
      name: m.name,
      substance: m.substance,
      strength: m.strength,
      form: m.form,
      unit: m.unit,
      tier: m.tier,
      storage: m.storage,
    })),
    batches,
    observations,
    orders,
    incomingTransfers: new Map(),
    leadByMedicine: new Map(data.supplierItems.map((s) => [mid(s.medicineCode), s.leadTimeDays])),
    routes: data.routes.map((r) => ({
      fromFacilityId: fid(r.from),
      toFacilityId: fid(r.to),
      hours: r.hours,
      cost: r.cost,
      coldChain: r.coldChain,
      available: r.available,
      note: r.note,
    })),
    suppliers: new Map(
      data.supplierItems.map((s) => [
        mid(s.medicineCode),
        [
          {
            supplierId: s.supplierCode,
            supplierName: s.supplierCode,
            leadTimeDays: s.leadTimeDays,
            unitCost: s.unitCost,
          },
        ],
      ]),
    ),
    requestedUnits: new Map(),
  };
}

const surge: Scenario = {
  name: "surge",
  events: [{ type: "demand_surge", facility: "*", medicine: "OXY", multiplier: 2 }],
  horizonDays: 21,
  paths: 8,
  seed: 7,
};

describe("Sandbox", () => {
  const base = records();

  it("never modifies the starting records", () => {
    const before = fingerprint(base);
    applyScenario(base, [
      { type: "inventory_loss", facility: "SIM-HUB", medicine: "*", fraction: 0.5 },
      { type: "route_closure", facility: "SIM-HUB" },
      { type: "supplier_failure", medicine: "*" },
    ]);
    runSandbox(base, surge);
    expect(fingerprint(base)).toBe(before);
  });

  it("is reproducible with the same records, scenario, and seed", () => {
    expect(runSandbox(base, surge)).toEqual(runSandbox(base, surge));
  });

  it("changes with the seed", () => {
    const a = runSandbox(base, surge).strategies[0]!;
    const b = runSandbox(base, { ...surge, seed: 8 }).strategies[0]!;
    expect(a.unmetUnits === b.unmetUnits && a.stockoutDays === b.stockoutDays).toBe(false);
  });

  it("shows a surge causing more unmet demand than no surge", () => {
    const calm = runSandbox(base, {
      ...surge,
      events: [{ type: "demand_surge", facility: "*", medicine: "OXY", multiplier: 1 }],
    }).strategies[0]!;
    const hot = runSandbox(base, surge).strategies[0]!;
    expect(hot.unmetUnits).toBeGreaterThan(calm.unmetUnits);
  });

  it("finds the combined strategy at least as good as no intervention", () => {
    const r = runSandbox(base, surge);
    const by = Object.fromEntries(r.strategies.map((s) => [s.id, s]));
    expect(by.combined!.unmetUnits).toBeLessThanOrEqual(by.baseline!.unmetUnits);
    expect(by.redistribution!.unmetUnits).toBeLessThanOrEqual(by.baseline!.unmetUnits);
    expect(by.baseline!.transferCount + by.baseline!.procurementUnits).toBe(0);
  });

  it("respects a transfer capacity limit", () => {
    const r = runSandbox(base, {
      ...surge,
      events: [...surge.events, { type: "transfer_capacity", maxTransfers: 2 }],
    });
    expect(r.strategies.find((s) => s.id === "redistribution")!.transferCount).toBeLessThanOrEqual(
      2,
    );
  });

  it("removes cancelled supplier orders from supply", () => {
    const delayed = applyScenario(base, [{ type: "supplier_failure", medicine: "*" }]).records;
    for (const os of delayed.orders.values())
      for (const o of os) expect(o.status).toBe("cancelled");
  });
});
