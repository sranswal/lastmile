import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import { policyDiff, validatePolicy, type PolicyParameters } from "../../src/domain/policy-schema";

const parameters = (): PolicyParameters => structuredClone(DEFAULT_POLICY);

describe("policy relationships", () => {
  const invalid: [string, (p: PolicyParameters) => void][] = [
    [
      "adequateObservedDays",
      (p) => {
        p.adequateObservedDays = p.minObservedDays - 1;
      },
    ],
    [
      "minObservedDays",
      (p) => {
        p.historyWindowDays = 28;
        p.minObservedDays = 30;
      },
    ],
    [
      "severityDays",
      (p) => {
        p.severityDays.high = p.severityDays.critical - 1;
      },
    ],
    [
      "severityDays.moderate",
      (p) => {
        p.severityDays.moderate = p.horizonDays + 1;
      },
    ],
    [
      "soonWindowHours",
      (p) => {
        p.soonWindowHours = p.sufficientWindowHours;
      },
    ],
    [
      "criticalityWeight",
      (p) => {
        p.criticalityWeight[3] = p.criticalityWeight[1] + 1;
      },
    ],
    [
      "score.weights",
      (p) => {
        p.score.weights.coverage += 1;
      },
    ],
    [
      "score.unavailableBelowCoverage",
      (p) => {
        p.score.unavailableBelowCoverage = 1;
      },
    ],
    [
      "score.bands",
      (p) => {
        p.score.bands.watch = p.score.bands.secure;
      },
    ],
    [
      "score.criticalCoverDays",
      (p) => {
        p.score.fullCoverDays = 1;
        p.score.criticalCoverDays = 2;
      },
    ],
  ];
  it.each(invalid)("rejects inconsistent %s with a field-specific explanation", (path, change) => {
    const policy = parameters();
    change(policy);
    const result = validatePolicy(policy);
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.problems.some((problem) => problem.startsWith(`${path}:`))).toBe(true);
  });

  it.each([NaN, Infinity, -Infinity, "28", 7.5])(
    "rejects non-finite, coerced or fractional horizons: %s",
    (horizonDays) => {
      expect(validatePolicy({ ...parameters(), horizonDays }).ok).toBe(false);
    },
  );

  it("accepts consistent equality boundaries", () => {
    const policy = parameters();
    policy.adequateObservedDays = policy.minObservedDays;
    policy.severityDays = { critical: 7, high: 7, moderate: 7 };
    policy.horizonDays = 7;
    policy.criticalityWeight = { 1: 1, 2: 1, 3: 1 };
    policy.score.unavailableBelowCoverage = policy.score.provisionalBelowCoverage;
    policy.score.criticalCoverDays = policy.score.fullCoverDays;
    expect(validatePolicy(policy).ok).toBe(true);
  });

  it("reports nested operational changes and excludes score version metadata", () => {
    const before = parameters();
    const after = parameters();
    after.tiers[1].bufferHours += 1;
    after.score.version = "new";
    expect(policyDiff(before, after)).toEqual([
      {
        path: "tiers.1.bufferHours",
        before: before.tiers[1].bufferHours,
        after: after.tiers[1].bufferHours,
      },
    ]);
    expect(policyDiff(before, before)).toEqual([]);
  });
});
