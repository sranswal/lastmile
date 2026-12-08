import { describe, expect, it } from "vitest";
import { assessStockout, type BatchRecord } from "../../src/domain/assess";
import type { Observation } from "../../src/domain/demand";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import {
  findAtRiskBatches,
  planExpiryRescue,
  planRedistribution,
  type MedicineRef,
  type Party,
  type PlanInput,
  type RouteRecord,
} from "../../src/domain/redistribution";
import { addDays } from "../../src/lib/dates";

/*
 * The challenge's illustrative example as an acceptance scenario. Stock levels are the official
 * ones (Medicine X: A 5, B 100, C 20; Y: A 80, B 10, C 15; Z: A 20, B 15, C 120). The quantities
 * alone do not define a forecast, so these assumptions are stated explicitly:
 *   - 60 days of fully observed daily consumption per facility and medicine (rates below);
 *   - Facility A dispenses 1.25 units of X per day, so its stock covers about four days;
 *   - Facility B dispenses 1 unit of X per day, and its 100 units are one batch expiring in 35 days,
 *     so about 65 would expire unused (outside the 28-day horizon, inside the 120-day rescue look-ahead);
 *   - Facility C dispenses 2 units of X per day and has no surplus;
 *   - all three facilities are linked by open 3-hour routes; the default policy (sim-policy-v2) applies.
 * Nothing below asserts a typed-in answer: each expectation is a property the engines must satisfy.
 */
const ASOF = "2026-12-05";
const NOW = new Date("2026-12-05T06:00:00Z");
const medicine = (code: string): MedicineRef => ({
  id: `m-${code}`,
  code,
  name: `Medicine ${code}`,
  substance: `substance ${code}`,
  strength: "10 mg",
  form: "tablet",
  unit: "tablet",
  tier: 1,
  storage: "ambient",
});
const X = medicine("X");
const Y = medicine("Y");
const Z = medicine("Z");
const history = (rate: number): Observation[] =>
  Array.from({ length: 60 }, (_, i) => ({
    day: addDays(ASOF, -60 + i),
    quantity: rate,
    status: "observed" as const,
  }));
let seq = 0;
const batch = (onHand: number, expiresInDays = 400): BatchRecord => ({
  id: ++seq,
  batchNumber: `B${seq}`,
  expiryDate: addDays(ASOF, expiresInDays),
  status: "active",
  reserved: 0,
  quarantined: 0,
  onHand,
});
function party(facility: string, med: MedicineRef, rate: number, batches: BatchRecord[]): Party {
  const assessment = assessStockout({
    asOf: ASOF,
    now: NOW,
    tier: med.tier,
    observations: history(rate),
    batches,
    orders: [],
    leadTimeDays: 10,
    inventoryUpdatedAt: new Date(NOW.getTime() - 3_600_000),
    policy: DEFAULT_POLICY,
  });
  return {
    facility: { id: facility, code: facility, name: `Facility ${facility}` },
    medicine: med,
    assessment,
    batches,
  };
}
const route = (from: string, to: string): RouteRecord => ({
  fromFacilityId: from,
  toFacilityId: to,
  hours: 3,
  cost: 100,
  coldChain: false,
  available: true,
  note: null,
});

const bExpiring = batch(100, 35);
const parties: Party[] = [
  party("A", X, 1.25, [batch(5)]),
  party("B", X, 1, [bExpiring]),
  party("C", X, 2, [batch(20)]),
  party("A", Y, 1, [batch(80)]),
  party("B", Y, 0.2, [batch(10)]),
  party("C", Y, 0.3, [batch(15)]),
  party("A", Z, 0.4, [batch(20)]),
  party("B", Z, 0.3, [batch(15)]),
  party("C", Z, 2, [batch(120)]),
];
const routes = ["A", "B", "C"].flatMap((f) =>
  ["A", "B", "C"].filter((t) => t !== f).map((t) => route(f, t)),
);
const input: PlanInput = { asOf: ASOF, now: NOW, policy: DEFAULT_POLICY, parties, routes };
const plan = planRedistribution(input);
const of = (f: string, m: MedicineRef) =>
  parties.find((p) => p.facility.id === f && p.medicine.id === m.id)!;

describe("official illustrative example (Medicine X, Facilities A, B, C)", () => {
  it("predicts that Facility A runs out of Medicine X in about four days", () => {
    const a = of("A", X).assessment;
    expect(a.stockoutInDays).toBeGreaterThan(3);
    expect(a.stockoutInDays).toBeLessThanOrEqual(4.5);
    expect(a.pessimisticStockoutInDays).not.toBeNull();
    // Medicines Y and Z are not short anywhere under these consumption rates.
    for (const f of ["A", "B", "C"])
      for (const m of [Y, Z]) expect(of(f, m).assessment.pessimisticStockoutInDays).toBeNull();
  });

  it("sees that part of Facility B's stock would expire before it is used", () => {
    const atRisk = findAtRiskBatches(input).find((b) => b.batchId === bExpiring.id);
    expect(atRisk).toBeDefined();
    expect(atRisk!.unitsAtRisk).toBeGreaterThan(50);
  });

  it("recommends a validated transfer from Facility B that prevents the stockout", () => {
    const r = plan.recipients.find((x) => x.recipient.id === "A" && x.medicine.id === X.id)!;
    expect(r).toBeDefined();
    const fromB = r.proposals.find((t) => t.donor.id === "B")!;
    expect(fromB).toBeDefined();
    expect(fromB.outcome).toBe("prevents_stockout");
    expect(r.residual.pessimistic.stockoutDay).toBeNull();
    // Every hard constraint passed: formulation, shelf life on arrival, route, donor safety stock,
    // and use before expiry at the recipient.
    expect(fromB.checks.filter((c) => c.hard).every((c) => c.passed)).toBe(true);
    // Stock is conserved: the transfer comes from B's real batch and never exceeds it.
    expect(fromB.lines.every((l) => l.batchId === bExpiring.id)).toBe(true);
    expect(fromB.quantity).toBeLessThanOrEqual(bExpiring.onHand);
    expect(fromB.donorAfter.minBalance).toBeGreaterThanOrEqual(fromB.donorAfter.safetyStock);
    // Facility C, which needs its own stock, is not asked to give any.
    expect(r.proposals.some((t) => t.donor.id === "C")).toBe(false);
    const c = r.decisions.find((d) => d.donor.id === "C")!;
    expect(c.status).toBe("rejected");
    expect(c.code).toBe("donor_safety_stock");
  });

  it("reduces the stock that would otherwise expire at Facility B", () => {
    const before = findAtRiskBatches(input).find((b) => b.batchId === bExpiring.id)!.unitsAtRisk;
    const after = planExpiryRescue(input, plan)
      .filter((o) => o.batch.batchId === bExpiring.id)
      .reduce((n, o) => n + o.batch.unitsAtRisk, 0);
    expect(after).toBeLessThan(before);
  });
});
