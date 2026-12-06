import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import {
  planObjective,
  validateTransfer,
  type AllocationStrategy,
  type PlanInput,
} from "../../src/domain/redistribution";
import { assessRecords } from "../../src/server/analytics/network";
import { partiesFromSnapshot, planFromSnapshot } from "../../src/server/analytics/plan";
import { runSandbox } from "../../src/server/analytics/sandbox";
import { records } from "./fixtures";

// The causes were found with the weighted demand model; pin it so the regression stays specific.
const POLICY = { ...DEFAULT_POLICY, demandModel: "weighted" as const };
const snapshot = assessRecords(records(), POLICY);
const input: PlanInput = {
  asOf: snapshot.asOf,
  now: snapshot.generatedAt,
  policy: POLICY,
  parties: partiesFromSnapshot(snapshot),
  routes: snapshot.routes,
};
const STRATEGIES: AllocationStrategy[] = [
  "portfolio",
  "marginal",
  "lastmile",
  "fcfs",
  "nearest",
  "largest_surplus",
];
const plans = Object.fromEntries(
  STRATEGIES.map((s) => [s, planFromSnapshot(snapshot, POLICY, s)]),
) as Record<AllocationStrategy, ReturnType<typeof planFromSnapshot>>;
const find = (s: AllocationStrategy, facility: string, medicine: string) =>
  plans[s].recipients.find((r) => r.recipient.code === facility && r.medicine.code === medicine);

describe("allocation strategies", () => {
  it("all pass the same hard checks, keep donor safety stock, and never double-claim units", () => {
    for (const s of STRATEGIES) {
      const claimed = new Map<number, number>();
      for (const r of plans[s].recipients)
        for (const p of r.proposals) {
          expect(p.checks.filter((c) => c.hard).every((c) => c.passed)).toBe(true);
          expect(p.donorAfter.minBalance).toBeGreaterThanOrEqual(p.donorAfter.safetyStock - 1e-6);
          for (const l of p.lines)
            claimed.set(l.batchId, (claimed.get(l.batchId) ?? 0) + l.quantity);
        }
      for (const list of snapshot.batches.values())
        for (const b of list)
          expect(claimed.get(b.id) ?? 0).toBeLessThanOrEqual(
            Math.max(0, b.onHand - b.reserved - b.quarantined),
          );
    }
  });

  it("each proposal still validates on its own against current records", () => {
    for (const s of ["portfolio", "marginal"] as const)
      for (const r of plans[s].recipients)
        for (const p of r.proposals.slice(0, 1)) {
          const v = validateTransfer(input, {
            donorFacilityId: p.donor.id,
            recipientFacilityId: p.recipient.id,
            medicineId: p.medicine.id,
            outcome: p.outcome,
            lines: p.lines.map((l) => ({ batchId: l.batchId, quantity: l.quantity })),
          });
          expect(
            v.checks
              .filter((c) => c.hard && c.id !== "shortage_still_predicted")
              .every((c) => c.passed),
          ).toBe(true);
        }
  });

  it("does not let the most urgent shortage take safety-stock top-ups a competing shortage needs", () => {
    // Cause found in the baseline: Riverbend took its full horizon-plus-safety-stock need from
    // every oxytocin donor, leaving Lakeside's shortage with nothing.
    expect(find("lastmile", "SIM-CHC3", "OXY")!.proposals).toHaveLength(0);
    const lakeside = find("marginal", "SIM-CHC3", "OXY")!;
    expect(lakeside.proposals.length).toBeGreaterThan(0);
    expect(lakeside.residual.pessimistic.unmetUnits).toBeLessThan(
      find("lastmile", "SIM-CHC3", "OXY")!.residual.pessimistic.unmetUnits,
    );
  });

  it("sizes from the projected shortfall when confirmed supply arrives too late", () => {
    // Cause found in the baseline: quantity need ignored that confirmed supply arrives after the
    // stockout, so a 32-unit shortfall was sized as a 2-unit need.
    const base = find("lastmile", "SIM-PHC5", "AMXS")!;
    expect(base.needUnits).toBeLessThan(base.residual.pessimistic.unmetUnits);
    expect(find("marginal", "SIM-PHC5", "AMXS")!.residual.pessimistic.unmetUnits).toBeLessThan(
      base.residual.pessimistic.unmetUnits,
    );
  });

  it("skips token shipments", () => {
    for (const r of plans.marginal.recipients)
      for (const p of r.proposals.filter((x) =>
        x.rationale.some((t) => t.includes("weighted days")),
      ))
        expect(p.quantity).toBeGreaterThanOrEqual(2);
  });

  it("the plan in use is never worse than its candidates on the planning objective", () => {
    const used = planObjective(input, plans.portfolio).weightedUnmetDays;
    for (const s of ["marginal", "lastmile"] as const)
      expect(used).toBeLessThanOrEqual(planObjective(input, plans[s]).weightedUnmetDays + 0.01);
    expect(plans.portfolio.selection?.map((c) => c.strategy)).toEqual(["marginal", "lastmile"]);
  });
});

describe("independent evaluation", () => {
  it("is reproducible on a network not used for development", { timeout: 180_000 }, () => {
    const scenario = {
      name: "independent",
      events: [{ type: "route_closure" as const, facility: "SIM-HUB" }],
      horizonDays: 21,
      paths: 4,
      seed: 909,
      compareAllocation: true,
    };
    const a = runSandbox(records(777), scenario);
    const b = runSandbox(records(777), scenario);
    expect(a.allocation).toEqual(b.allocation);
    expect(a.allocation!.every((o) => o.donorsHarmed === 0)).toBe(true);
  });
});
