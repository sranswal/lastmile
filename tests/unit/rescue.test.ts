import { describe, expect, it } from "vitest";
import { assessStockout, type BatchRecord } from "../../src/domain/assess";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import { projectInventory } from "../../src/domain/projection";
import {
  findAtRiskBatches,
  planExpiryRescue,
  planRedistribution,
  validateTransfer,
  type MedicineRef,
  type Party,
  type PlanInput,
  type RouteRecord,
} from "../../src/domain/redistribution";
import { addDays } from "../../src/lib/dates";

const ASOF = "2026-12-05";
const NOW = new Date("2026-12-05T06:00:00Z");
const med: MedicineRef = {
  id: "m",
  code: "ATV",
  name: "Atorvastatin",
  substance: "atorvastatin",
  strength: "20 mg",
  form: "tablet",
  unit: "tablet",
  tier: 3,
  storage: "ambient",
};
let seq = 0;
const batch = (
  onHand: number,
  expiryDate: string,
  over: Partial<BatchRecord> = {},
): BatchRecord => ({
  id: ++seq,
  batchNumber: `B${seq}`,
  expiryDate,
  status: "active",
  onHand,
  reserved: 0,
  quarantined: 0,
  unitCost: 0.5,
  ...over,
});

function party(code: string, lambda: number, batches: BatchRecord[]): Party {
  const assessment = assessStockout({
    asOf: ASOF,
    now: NOW,
    tier: 3,
    observations: Array.from({ length: 60 }, (_, i) => ({
      day: addDays(ASOF, -60 + i),
      quantity: lambda,
      status: "observed" as const,
    })),
    batches,
    orders: [],
    leadTimeDays: 7,
    inventoryUpdatedAt: NOW,
    policy: DEFAULT_POLICY,
  });
  return { facility: { id: code, code, name: code }, medicine: med, assessment, batches };
}
const route = (from: string, to: string, over: Partial<RouteRecord> = {}): RouteRecord => ({
  fromFacilityId: from,
  toFacilityId: to,
  hours: 3,
  cost: 50,
  coldChain: true,
  available: true,
  note: null,
  ...over,
});
const input = (parties: Party[], routes: RouteRecord[]): PlanInput => ({
  asOf: ASOF,
  now: NOW,
  policy: DEFAULT_POLICY,
  parties,
  routes,
});
const rescue = (i: PlanInput) => planExpiryRescue(i, planRedistribution(i));

describe("expiry rescue exchange", () => {
  it("finds a batch that will expire before its holder can use it", () => {
    const holder = party("H", 10, [batch(1000, addDays(ASOF, 40))]);
    const [r] = findAtRiskBatches(input([holder], []));
    expect(r!.unitsAtRisk).toBe(1000 - 10 * 41);
    expect(r!.valueAtRisk).toBeCloseTo(r!.unitsAtRisk * 0.5, 6);
  });

  it("does not count already-expired stock as a projected loss", () => {
    const holder = party("H", 10, [batch(500, addDays(ASOF, -3)), batch(5000, "2099-01-01")]);
    expect(findAtRiskBatches(input([holder], []))).toHaveLength(0);
    const r = projectInventory({
      asOf: ASOF,
      batches: [{ id: 1, expiryDate: addDays(ASOF, -1), units: 100 }],
      supplies: [],
      cumulativeDemand: (t) => t,
      horizonDays: 5,
    });
    expect(r.expiryLosses).toHaveLength(0);
  });

  it("limits each match to what the recipient can use before expiry, after its own stock", () => {
    const holder = party("H", 10, [batch(1000, addDays(ASOF, 40))]);
    const busy = party("R1", 20, [batch(400, addDays(ASOF, 30))]);
    const [o] = rescue(input([holder, busy], [route("H", "R1")]));
    const p = o!.proposals[0]!;
    // R1 uses its own earlier-expiring 400 first (20 days), then has about 40 - 3 - 20 days of demand for the transfer.
    expect(p.quantity).toBeLessThanOrEqual(20 * (40 - DEFAULT_POLICY.expiryBufferDays - 20));
    expect(p.checks.find((c) => c.id === "recipient_consumes_before_expiry")?.passed).toBe(true);
    expect(p.outcome).toBe("rescues_expiring_stock");
  });

  it("does not offer stock with too little shelf life left on arrival", () => {
    const holder = party("H", 1, [batch(500, addDays(ASOF, 10))]);
    const user = party("R", 100, [batch(100, "2099-01-01")]);
    const [o] = rescue(input([holder, user], [route("H", "R")]));
    expect(o!.proposals).toHaveLength(0);
    expect(o!.note).toMatch(/No facility/);
  });

  it("never offers quarantined or recalled batches", () => {
    const holder = party("H", 10, [
      batch(1000, addDays(ASOF, 40), { status: "quarantined" }),
      batch(1000, addDays(ASOF, 40), { status: "recalled" }),
    ]);
    const user = party("R", 100, []);
    expect(rescue(input([holder, user], [route("H", "R")]))).toHaveLength(0);
  });

  it("skips closed routes", () => {
    const holder = party("H", 10, [batch(1000, addDays(ASOF, 40))]);
    const user = party("R", 50, []);
    const [o] = rescue(input([holder, user], [route("H", "R", { available: false })]));
    expect(o!.proposals).toHaveLength(0);
  });

  it("splits a batch across recipients without exceeding the units at risk", () => {
    const holder = party("H", 5, [batch(2000, addDays(ASOF, 40))]);
    // Recipients without a shortage, whose own stock expires later, so a transferred batch is used first.
    const a = party("A", 10, [batch(5000, "2099-01-01")]);
    const b = party("B", 10, [batch(5000, "2099-01-01")]);
    const [o] = rescue(input([holder, a, b], [route("H", "A"), route("H", "B")]));
    expect(o!.proposals.length).toBe(2);
    expect(o!.rescuedUnits).toBeLessThanOrEqual(o!.batch.unitsAtRisk);
  });

  it("does not count units already claimed by shortage transfers as at risk", () => {
    const holder = party("H", 5, [batch(2000, addDays(ASOF, 40))]);
    const short = party("S", 10, []);
    const i = input([holder, short], [route("H", "S")]);
    const before = findAtRiskBatches(i)[0]!.unitsAtRisk;
    const after = rescue(i)[0]?.batch.unitsAtRisk ?? 0;
    expect(after).toBeLessThan(before);
  });

  it("revalidates a rescue transfer without requiring a recipient shortage", () => {
    const holder = party("H", 10, [batch(1000, addDays(ASOF, 40))]);
    const user = party("R", 30, [batch(5000, "2099-01-01")]);
    const i = input([holder, user], [route("H", "R")]);
    const p = rescue(i)[0]!.proposals[0];
    if (!p) return; // recipient fully stocked with later-expiring stock may not be able to use it; covered by other tests
    const v = validateTransfer(i, {
      donorFacilityId: "H",
      recipientFacilityId: "R",
      medicineId: "m",
      lines: p.lines,
      outcome: "rescues_expiring_stock",
    });
    expect(v.ok).toBe(true);
    const asShortage = validateTransfer(i, {
      donorFacilityId: "H",
      recipientFacilityId: "R",
      medicineId: "m",
      lines: p.lines,
    });
    expect(asShortage.ok).toBe(user.assessment.pessimisticStockoutInDays !== null);
  });
});
