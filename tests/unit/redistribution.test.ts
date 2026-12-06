import { describe, expect, it } from "vitest";
import { assessStockout, type BatchRecord } from "../../src/domain/assess";
import type { Observation } from "../../src/domain/demand";
import { DEFAULT_POLICY, type Tier } from "../../src/domain/policy";
import { priorityWeight } from "../../src/domain/priority";
import {
  planRedistribution,
  type MedicineRef,
  type Party,
  type RouteRecord,
} from "../../src/domain/redistribution";
import { addDays } from "../../src/lib/dates";

const ASOF = "2026-12-05";
const NOW = new Date("2026-12-05T06:00:00Z");

const med = (over: Partial<MedicineRef> = {}): MedicineRef => ({
  id: "m-oxy",
  code: "OXY",
  name: "Oxytocin injection",
  substance: "oxytocin",
  strength: "10 IU/mL",
  form: "injection",
  unit: "ampoule",
  tier: 2,
  storage: "ambient",
  ...over,
});

function history(lambda: number): Observation[] {
  return Array.from({ length: 60 }, (_, i) => ({
    day: addDays(ASOF, -60 + i),
    quantity: lambda,
    status: "observed" as const,
  }));
}

let batchSeq = 0;
const batch = (over: Partial<BatchRecord> & { onHand: number }): BatchRecord => ({
  id: ++batchSeq,
  batchNumber: `B${batchSeq}`,
  expiryDate: "2099-01-01",
  status: "active",
  reserved: 0,
  quarantined: 0,
  ...over,
});

function party(
  code: string,
  opts: {
    lambda: number;
    batches: BatchRecord[];
    medicine?: MedicineRef;
    reportedHoursAgo?: number;
    tier?: Tier;
  },
): Party {
  const medicine = opts.medicine ?? med();
  const assessment = assessStockout({
    asOf: ASOF,
    now: NOW,
    tier: opts.tier ?? medicine.tier,
    observations: history(opts.lambda),
    batches: opts.batches,
    orders: [],
    leadTimeDays: 7,
    inventoryUpdatedAt: new Date(NOW.getTime() - (opts.reportedHoursAgo ?? 1) * 3_600_000),
    policy: DEFAULT_POLICY,
  });
  return { facility: { id: code, code, name: code }, medicine, assessment, batches: opts.batches };
}

const route = (from: string, to: string, over: Partial<RouteRecord> = {}): RouteRecord => ({
  fromFacilityId: from,
  toFacilityId: to,
  hours: 3,
  cost: 100,
  coldChain: true,
  available: true,
  note: null,
  ...over,
});

const plan = (parties: Party[], routes: RouteRecord[]) =>
  planRedistribution({ asOf: ASOF, now: NOW, policy: DEFAULT_POLICY, parties, routes });

const shortRecipient = () => party("R", { lambda: 10, batches: [batch({ onHand: 60 })] });
const richDonor = (code = "D") => party(code, { lambda: 5, batches: [batch({ onHand: 2000 })] });

describe("redistribution planning", () => {
  it("proposes a transfer that prevents a predicted stockout and shows before and after", () => {
    const p = plan([shortRecipient(), richDonor()], [route("D", "R")]);
    const r = p.recipients[0]!;
    const t = r.proposals[0]!;
    expect(t.outcome).toBe("prevents_stockout");
    expect(t.preventsStockout).toBe(true);
    expect(t.recipientBefore.pessimistic.stockoutDay).not.toBeNull();
    expect(t.recipientAfter.pessimistic.stockoutDay).toBeNull();
    expect(t.timing.totalHours).toBe(11);
    expect(t.checks.filter((c) => c.hard).every((c) => c.passed)).toBe(true);
    expect(p.solver.status).toBe("heuristic");
  });

  it("protects the donor's safety stock and own demand", () => {
    const tightDonor = party("D", { lambda: 5, batches: [batch({ onHand: 150 })] });
    const p = plan([shortRecipient(), tightDonor], [route("D", "R")]);
    const r = p.recipients[0]!;
    expect(r.proposals).toHaveLength(0);
    expect(r.decisions.find((d) => d.donor.code === "D")?.code).toBe("donor_safety_stock");
  });

  it("never takes reserved, quarantined, expired, or held units", () => {
    const donor = party("D", {
      lambda: 1,
      batches: [
        batch({ onHand: 300, reserved: 300 }),
        batch({ onHand: 300, quarantined: 300 }),
        batch({ onHand: 300, expiryDate: addDays(ASOF, -2) }),
        batch({ onHand: 300, status: "recalled" }),
        batch({ onHand: 300, status: "damaged" }),
      ],
    });
    const p = plan([shortRecipient(), donor], [route("D", "R")]);
    expect(p.recipients[0]!.proposals).toHaveLength(0);
  });

  it("excludes batches without enough shelf life on arrival", () => {
    const donor = party("D", {
      lambda: 1,
      batches: [batch({ onHand: 500, expiryDate: addDays(ASOF, 10) }), batch({ onHand: 500 })],
    });
    const t = plan([shortRecipient(), donor], [route("D", "R")]).recipients[0]!.proposals[0]!;
    expect(t.lines.every((l) => l.expiryDate >= addDays(ASOF, 14))).toBe(true);
  });

  it("limits near-expiry transfers to what the recipient can use before expiry", () => {
    const recipient = party("R", { lambda: 10, batches: [] });
    const donor = party("D", {
      lambda: 1,
      batches: [batch({ onHand: 1000, expiryDate: addDays(ASOF, 30) })],
    });
    const t = plan([recipient, donor], [route("D", "R")]).recipients[0]!.proposals[0]!;
    expect(t.quantity).toBeGreaterThan(0);
    expect(t.quantity).toBeLessThanOrEqual(270);
    expect(t.checks.find((c) => c.id === "recipient_consumes_before_expiry")?.passed).toBe(true);
  });

  it("does not match different formulations of the same substance", () => {
    const suspension = med({
      id: "m-susp",
      code: "OXS",
      form: "oral suspension",
      strength: "different",
      unit: "bottle",
    });
    const donor = party("D", {
      lambda: 1,
      batches: [batch({ onHand: 5000 })],
      medicine: suspension,
    });
    const p = plan([shortRecipient(), donor], [route("D", "R")]);
    const r = p.recipients[0]!;
    expect(r.proposals).toHaveLength(0);
    expect(r.decisions.find((d) => d.donor.code === "D")?.code).toBe("incompatible_formulation");
  });

  it("rejects cold-chain medicine on a route that cannot keep it cold", () => {
    const cold = med({ storage: "cold_chain" });
    const p = plan(
      [
        party("R", { lambda: 10, batches: [batch({ onHand: 60 })], medicine: cold }),
        party("D", { lambda: 5, batches: [batch({ onHand: 2000 })], medicine: cold }),
      ],
      [route("D", "R", { coldChain: false })],
    );
    expect(p.recipients[0]!.decisions.find((d) => d.donor.code === "D")?.code).toBe(
      "cold_chain_unsupported",
    );
  });

  it("rejects closed routes and missing routes", () => {
    const p = plan(
      [shortRecipient(), richDonor("D1"), richDonor("D2")],
      [route("D1", "R", { available: false, note: "Road flooded" })],
    );
    const d = p.recipients[0]!.decisions;
    expect(d.find((x) => x.donor.code === "D1")?.code).toBe("route_unavailable");
    expect(d.find((x) => x.donor.code === "D2")?.code).toBe("no_route");
  });

  it("rejects a donor whose inventory report is stale", () => {
    const stale = party("D", {
      lambda: 5,
      batches: [batch({ onHand: 2000 })],
      reportedHoursAgo: 24 * 10,
    });
    const p = plan([shortRecipient(), stale], [route("D", "R")]);
    expect(p.recipients[0]!.decisions.find((d) => d.donor.code === "D")?.code).toBe(
      "donor_inventory_stale",
    );
  });

  it("does not claim a late transfer prevents a stockout", () => {
    const recipient = party("R", { lambda: 10, batches: [batch({ onHand: 5 })] });
    const t = plan([recipient, richDonor()], [route("D", "R")]).recipients[0]!.proposals[0]!;
    expect(t.preventsStockout).toBe(false);
    expect(t.outcome).toBe("reduces_shortfall");
    expect(t.timing.deadline.state).toBe("window_missed");
    expect(t.rationale.join(" ")).toMatch(/does not prevent/);
  });

  it("never allocates more than a donor can spare across competing recipients", () => {
    const donor = party("D", { lambda: 5, batches: [batch({ onHand: 400 })] });
    const r1 = party("R1", { lambda: 10, batches: [batch({ onHand: 60 })] });
    const r2 = party("R2", { lambda: 10, batches: [batch({ onHand: 60 })] });
    const p = plan([r1, r2, donor], [route("D", "R1"), route("D", "R2")]);
    const taken = new Map<number, number>();
    for (const rec of p.recipients) {
      for (const t of rec.proposals)
        for (const l of t.lines) taken.set(l.batchId, (taken.get(l.batchId) ?? 0) + l.quantity);
    }
    const donorBatch = donor.batches[0]!;
    expect(taken.get(donorBatch.id) ?? 0).toBeLessThanOrEqual(donorBatch.onHand);
    // Whatever was taken must still leave the donor above its own needs: 5/day over 28 days plus safety stock.
    expect(donorBatch.onHand - (taken.get(donorBatch.id) ?? 0)).toBeGreaterThanOrEqual(
      5 * 28 + 25 - 1e-6,
    );
  });

  it("reports the residual need when donors cannot cover the shortage", () => {
    const smallDonor = party("D", { lambda: 5, batches: [batch({ onHand: 250 })] });
    const r = plan([shortRecipient(), smallDonor], [route("D", "R")]).recipients[0]!;
    expect(r.residual.needUnits).toBeGreaterThan(0);
    expect(r.limitation).toMatch(/could not be sourced/);
  });

  it("does not propose transfers for recipients without a predicted stockout", () => {
    const comfortable = party("R", { lambda: 10, batches: [batch({ onHand: 5000 })] });
    expect(plan([comfortable, richDonor()], [route("D", "R")]).recipients).toHaveLength(0);
  });

  it("is deterministic", () => {
    const parties = [shortRecipient(), richDonor("D1"), richDonor("D2")];
    const routes = [route("D1", "R"), route("D2", "R")];
    expect(plan(parties, routes)).toEqual(plan(parties, routes));
  });
});

describe("allocation priority", () => {
  const base = { feasibleSources: 3, bestTransitHours: 3 };
  it("ranks life-saving medicines above routine ones at equal urgency", () => {
    const t1 = priorityWeight({ ...base, tier: 1, pessimisticStockoutInDays: 5 }, DEFAULT_POLICY);
    const t3 = priorityWeight({ ...base, tier: 3, pessimisticStockoutInDays: 5 }, DEFAULT_POLICY);
    expect(t1.weight).toBeGreaterThan(t3.weight);
  });
  it("ranks sooner stockouts higher", () => {
    const soon = priorityWeight({ ...base, tier: 2, pessimisticStockoutInDays: 1 }, DEFAULT_POLICY);
    const later = priorityWeight(
      { ...base, tier: 2, pessimisticStockoutInDays: 20 },
      DEFAULT_POLICY,
    );
    expect(soon.weight).toBeGreaterThan(later.weight);
  });
  it("bounds the access uplift", () => {
    const none = priorityWeight(
      { tier: 2, pessimisticStockoutInDays: 5, feasibleSources: 0, bestTransitHours: null },
      DEFAULT_POLICY,
    );
    expect(none.access).toBe(DEFAULT_POLICY.accessUpliftMax);
    const some = priorityWeight(
      { tier: 2, pessimisticStockoutInDays: 5, feasibleSources: 1, bestTransitHours: 9 },
      DEFAULT_POLICY,
    );
    expect(some.access).toBeLessThanOrEqual(DEFAULT_POLICY.accessUpliftMax);
    expect(
      priorityWeight({ ...base, tier: 2, pessimisticStockoutInDays: 5 }, DEFAULT_POLICY).access,
    ).toBe(0);
  });
  it("exposes the factors behind the weight", () => {
    const p = priorityWeight({ ...base, tier: 1, pessimisticStockoutInDays: 4 }, DEFAULT_POLICY);
    expect(p.factors).toHaveLength(3);
    expect(p.weight).toBeCloseTo(p.criticality * p.urgency * (1 + p.access), 10);
  });
});
