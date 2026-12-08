import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import {
  AARANYA,
  DATASET_REFERENCE_AT,
  DATASET_REFERENCE_DATE,
  DATASET_SEED,
  DATASET_VERSION,
} from "../../src/seed/aaranya";
import { simulatedRecords } from "../../src/seed/memory";
import { fingerprint, runSandbox } from "../../src/server/analytics/sandbox";
import showcase from "../../src/data/showcase-scenarios.json";

/*
 * The public demonstration shows precomputed Sandbox results. They must have been computed from
 * exactly the records guests see, and rerunning them must reproduce the stored outcome.
 */
const guest = () =>
  simulatedRecords(
    DATASET_SEED,
    DATASET_REFERENCE_DATE,
    new Date(DATASET_REFERENCE_AT),
    "guest",
    AARANYA,
  );

describe("precomputed demonstration scenarios", () => {
  it("were computed from the current guest records and dataset version", () => {
    expect(showcase.dataset.version).toBe(DATASET_VERSION);
    expect(showcase.dataset.seed).toBe(DATASET_SEED);
    expect(showcase.policyVersion).toBe(DEFAULT_POLICY.version);
    expect(showcase.inputFingerprint).toBe(fingerprint(guest()));
  });

  it("reproduce exactly when rerun through the Sandbox engine", { timeout: 120_000 }, () => {
    const stored = showcase.scenarios.find((s) => s.id === "supplier-delay")!;
    const again = runSandbox(guest(), stored.result.scenario as never, DEFAULT_POLICY);
    expect(again.dataFingerprint).toBe(stored.result.dataFingerprint);
    expect(again.strategies).toEqual(stored.result.strategies);
  });
});
