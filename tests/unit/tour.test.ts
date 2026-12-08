import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { DEFAULT_POLICY } from "../../src/domain/policy";
import {
  AARANYA,
  DATASET_REFERENCE_AT,
  DATASET_REFERENCE_DATE,
  DATASET_SEED,
} from "../../src/seed/aaranya";
import { simulatedRecords } from "../../src/seed/memory";
import { assessRecords } from "../../src/server/analytics/network";
import { planFromSnapshot } from "../../src/server/analytics/plan";
import { procurementFromSnapshot } from "../../src/server/analytics/procurement";
import { rescueFromSnapshot } from "../../src/server/analytics/rescue";
import { buildTour } from "../../src/server/analytics/tour";

describe("guided tour", () => {
  it("follows a real shortage through every module with figures from the engines", () => {
    const records = simulatedRecords(
      DATASET_SEED,
      DATASET_REFERENCE_DATE,
      new Date(DATASET_REFERENCE_AT),
      "guest",
      AARANYA,
    );
    const snap = assessRecords(records, DEFAULT_POLICY);
    const plan = planFromSnapshot(snap, DEFAULT_POLICY);
    const tour = buildTour(
      snap,
      plan,
      procurementFromSnapshot(snap, plan, DEFAULT_POLICY),
      rescueFromSnapshot(snap, plan),
      { precomputedScenarioId: "oxytocin-surge" },
    );
    expect(tour.steps.map((s) => s.module)).toEqual([
      "Pulse",
      "Foresight",
      "Lifeline",
      "Rescue",
      "Source",
      "Sandbox",
      "Ask Lastmile",
    ]);
    const focus = tour.focus!;
    const r = plan.recipients.find(
      (x) => x.recipient.code === focus.facilityCode && x.medicine.code === focus.medicineCode,
    )!;
    // The focal shortage is life-saving and has both a feasible plan and a rejected donor.
    expect(r.medicine.tier).toBe(1);
    expect(r.proposals.length).toBeGreaterThan(0);
    expect(r.decisions.some((d) => d.status === "rejected")).toBe(true);
    expect(tour.steps[1]!.href).toBe(`/foresight/${focus.facilityCode}/${focus.medicineCode}`);
    expect(tour.steps[2]!.finding).toContain(`${r.proposals.length} feasible transfer`);
    expect(tour.steps[5]!.href).toBe("/sandbox/showcase/oxytocin-surge");
    expect(tour.steps[6]!.href.startsWith("/ask?q=")).toBe(true);
  });
});
