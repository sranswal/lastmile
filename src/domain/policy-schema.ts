import { z } from "zod";
import type { Policy } from "./policy";

/*
 * Validation for editable operational policy. Ranges keep values physically meaningful; the
 * refinements check relationships between parameters. Units are stated in each message.
 */

const int = (min: number, max: number, unit: string) =>
  z
    .number({ message: `must be a number (${unit})` })
    .int(`must be a whole number of ${unit}`)
    .min(min, `must be at least ${min} ${unit}`)
    .max(max, `must be at most ${max} ${unit}`);
const num = (min: number, max: number, unit: string) =>
  z
    .number({ message: `must be a number (${unit})` })
    .min(min, `must be at least ${min} ${unit}`)
    .max(max, `must be at most ${max} ${unit}`);

const tier = z.object({
  z: num(0, 4, "standard deviations"),
  minCoverDays: int(0, 90, "days"),
  bufferHours: num(0, 168, "hours"),
});

export const policySchema = z
  .object({
    demandModel: z.enum(["adaptive", "weighted"]),
    horizonDays: int(7, 56, "days"),
    historyWindowDays: int(28, 365, "days"),
    ewmaHalfLifeDays: num(1, 90, "days"),
    minObservedDays: int(3, 60, "days"),
    adequateObservedDays: int(3, 120, "days"),
    maxCensoredShare: num(0, 1, "(share of days)"),
    risingRatio: num(1.01, 5, "(ratio)"),
    pessimisticZ: num(0, 4, "standard deviations"),
    tiers: z.object({ 1: tier, 2: tier, 3: tier }),
    approvalHours: num(0, 168, "hours"),
    dispatchPrepHours: num(0, 168, "hours"),
    defaultLeadTimeDays: int(1, 365, "days"),
    staleAfterHours: num(1, 720, "hours"),
    sufficientWindowHours: num(1, 720, "hours"),
    soonWindowHours: num(0, 720, "hours"),
    severityDays: z.object({
      critical: num(0, 56, "days"),
      high: num(0, 56, "days"),
      moderate: num(0, 56, "days"),
    }),
    minShelfLifeAtReceiptDays: int(0, 365, "days"),
    expiryBufferDays: int(0, 90, "days"),
    criticalityWeight: z.object({
      1: num(0.1, 20, "(weight)"),
      2: num(0.1, 20, "(weight)"),
      3: num(0.1, 20, "(weight)"),
    }),
    accessUpliftMax: num(0, 2, "(share)"),
    limitedSourceCount: int(0, 20, "routes"),
    reviewPeriodDays: int(1, 180, "days"),
    slowRouteHours: num(0, 168, "hours"),
    score: z.object({
      version: z.string(),
      weights: z.object({
        coverage: int(0, 100, "points"),
        critical_availability: int(0, 100, "points"),
        expiry_exposure: int(0, 100, "points"),
        replenishment_reliability: int(0, 100, "points"),
        alternative_supply: int(0, 100, "points"),
        data_quality: int(0, 100, "points"),
      }),
      provisionalBelowCoverage: num(0, 1, "(share of weight)"),
      unavailableBelowCoverage: num(0, 1, "(share of weight)"),
      fullCoverDays: int(1, 120, "days"),
      criticalCoverDays: int(0, 60, "days"),
      fullAlternativeSources: int(1, 20, "sources"),
      bands: z.object({
        secure: int(1, 100, "points"),
        watch: int(1, 100, "points"),
        atRisk: int(1, 100, "points"),
      }),
    }),
  })
  .superRefine((p, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    if (p.adequateObservedDays < p.minObservedDays)
      issue(["adequateObservedDays"], "must be at least the minimum observed days");
    if (p.minObservedDays > p.historyWindowDays)
      issue(["minObservedDays"], "cannot exceed the history window");
    const s = p.severityDays;
    if (!(s.critical <= s.high && s.high <= s.moderate))
      issue(["severityDays"], "must increase from critical to high to moderate");
    if (s.moderate > p.horizonDays)
      issue(["severityDays", "moderate"], "cannot exceed the forecast horizon");
    if (p.soonWindowHours >= p.sufficientWindowHours)
      issue(["soonWindowHours"], "must be shorter than the sufficient-window threshold");
    const w = p.criticalityWeight;
    if (!(w[1] >= w[2] && w[2] >= w[3]))
      issue(["criticalityWeight"], "tier 1 must weigh at least tier 2, and tier 2 at least tier 3");
    const total = Object.values(p.score.weights).reduce((a, b) => a + b, 0);
    if (total !== 100)
      issue(["score", "weights"], `must add up to 100 points (currently ${total})`);
    if (p.score.unavailableBelowCoverage > p.score.provisionalBelowCoverage)
      issue(["score", "unavailableBelowCoverage"], "cannot exceed the provisional threshold");
    const b = p.score.bands;
    if (!(b.secure > b.watch && b.watch > b.atRisk))
      issue(["score", "bands"], "must decrease from secure to watch to at risk");
    if (p.score.criticalCoverDays > p.score.fullCoverDays)
      issue(["score", "criticalCoverDays"], "cannot exceed the full-cover days");
  });

export type PolicyParameters = Omit<Policy, "version">;

/** Validates parameters; returns readable problems or the parsed parameters. */
export function validatePolicy(
  input: unknown,
): { ok: true; value: PolicyParameters } | { ok: false; problems: string[] } {
  const r = policySchema.safeParse(input);
  if (r.success) return { ok: true, value: r.data as PolicyParameters };
  return {
    ok: false,
    problems: r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
  };
}

/** Parameter-level differences between two policies, for review and audit. */
export function policyDiff(
  before: PolicyParameters,
  after: PolicyParameters,
): { path: string; before: unknown; after: unknown }[] {
  const out: { path: string; before: unknown; after: unknown }[] = [];
  const walk = (a: unknown, b: unknown, path: string) => {
    if (a && b && typeof a === "object" && typeof b === "object") {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
        walk(
          (a as Record<string, unknown>)[k],
          (b as Record<string, unknown>)[k],
          path ? `${path}.${k}` : k,
        );
    } else if (a !== b) out.push({ path, before: a, after: b });
  };
  walk(before, after, "");
  return out.filter((d) => d.path !== "score.version");
}
