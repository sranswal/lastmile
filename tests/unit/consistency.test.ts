import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import { assessRecords } from "../../src/server/analytics/network";
import { expiryExposure } from "../../src/server/analytics/expiry";
import { interventionsFromSnapshot } from "../../src/server/analytics/interventions";
import { planFromSnapshot } from "../../src/server/analytics/plan";
import { procurementFromSnapshot } from "../../src/server/analytics/procurement";
import { rescueFromSnapshot } from "../../src/server/analytics/rescue";
import { records } from "./fixtures";

/* Cross-screen consistency on the deterministic simulated network. */

const snapshot = assessRecords(records());
const plan = planFromSnapshot(snapshot);
const procurement = procurementFromSnapshot(snapshot, plan);
const rescue = rescueFromSnapshot(snapshot, plan);
const interventions = interventionsFromSnapshot(snapshot, plan, procurement);

describe("expiry metrics", () => {
  const e = expiryExposure(snapshot, rescue);

  it("near-term exposure equals the per-pair forecast over the same horizon", () => {
    const fromAssessments = snapshot.pairs.reduce(
      (s, p) => s + (p.assessment.expiryLossUnits ?? 0),
      0,
    );
    // Batch-level figures are rounded to whole units; the sum may differ by rounding only.
    expect(Math.abs(e.nearTerm.units - fromAssessments)).toBeLessThanOrEqual(e.nearTerm.batches);
    expect(e.nearTerm.horizonDays).toBe(DEFAULT_POLICY.horizonDays);
  });

  it("orders the horizons: near-term within planning, rescue within what is at risk", () => {
    expect(e.nearTerm.units).toBeLessThanOrEqual(e.planning.units);
    expect(e.afterProposals.units).toBeLessThanOrEqual(e.planning.units);
    expect(e.rescuable.units).toBeLessThanOrEqual(e.afterProposals.units);
    expect(e.planning.units).toBeGreaterThan(0);
  });

  it("never counts expired stock as at risk of expiring", () => {
    expect(e.expired.units).toBe(
      snapshot.pairs.reduce((s, p) => s + p.assessment.stock.expired, 0),
    );
  });
});

describe("coordinated interventions", () => {
  it("never claims prevention unless the combined pessimistic projection has no stockout", () => {
    for (const s of interventions.values()) {
      if (s.status === "transfer_prevents") expect(s.combined?.stockoutDay).toBeNull();
      if (s.combined?.stockoutDay !== null && s.combined)
        expect(s.status).not.toBe("transfer_prevents");
    }
  });

  it("never proposes the same donor units twice", () => {
    const used = new Map<number, number>();
    for (const r of plan.recipients)
      for (const p of r.proposals)
        for (const l of p.lines) used.set(l.batchId, (used.get(l.batchId) ?? 0) + l.quantity);
    for (const list of snapshot.batches.values())
      for (const b of list)
        expect(used.get(b.id) ?? 0).toBeLessThanOrEqual(
          Math.max(0, b.onHand - b.reserved - b.quarantined),
        );
  });

  it("shows cumulative step results that only improve", () => {
    for (const s of interventions.values()) {
      let unmet = s.baseline.unmetUnits;
      for (const step of s.steps) {
        expect(step.cumulative.unmetUnits).toBeLessThanOrEqual(unmet);
        unmet = step.cumulative.unmetUnits;
      }
    }
  });

  it("does not report an emergency when a transfer can still prevent the stockout", () => {
    for (const p of snapshot.pairs) {
      const s = interventions.get(`${p.facility.id}|${p.medicine.id}`);
      if (s?.status === "transfer_prevents") expect(s.label).not.toMatch(/emergency/i);
      if (
        p.assessment.procurementDeadline?.state === "window_missed" &&
        s?.status === "transfer_prevents"
      )
        expect(s.earliestFeasible === "transfer" || s.steps.length > 0).toBe(true);
    }
  });

  it("explains the audited Riverbend oxytocin plan step by step", () => {
    const key = "f-SIM-CHC1|m-OXY";
    const s = interventions.get(key);
    const r = plan.recipients.find((x) => `${x.recipient.id}|${x.medicine.id}` === key);
    expect(s).toBeDefined();
    expect(r).toBeDefined();
    expect(s!.steps.length).toBe(r!.proposals.length);
    const first = s!.steps[0];
    if (first && first.cumulative.stockoutDay !== null) {
      // A step that only delays the stockout is described as such, never as prevention.
      expect(first.role).not.toMatch(/^Prevents/);
    }
    if (s!.combined?.stockoutDay === null) {
      expect(s!.status).toBe("transfer_prevents");
      expect(s!.detail).toMatch(/Conditional on approval/);
    } else {
      expect(s!.detail).not.toMatch(/no stockout is projected/);
    }
    expect(s!.approvals.length).toBeGreaterThanOrEqual(s!.steps.length);
  });
});
