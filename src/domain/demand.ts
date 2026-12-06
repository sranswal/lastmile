import { addDays, diffDays } from "../lib/dates";
import type { Policy } from "./policy";

export interface Observation {
  day: string;
  quantity: number;
  /** 'censored' means stock ran out, so the quantity understates demand. */
  status: "observed" | "censored";
}

export type EvidenceLevel = "adequate" | "limited" | "insufficient";

export interface DemandEstimate {
  /** Expected units per day, or null when evidence is insufficient. */
  dailyDemand: number | null;
  /** Standard deviation of daily demand among observed days. */
  dailyStdDev: number | null;
  evidence: EvidenceLevel;
  observedDays: number;
  censoredDays: number;
  missingDays: number;
  /** Days between the first record in the window and the day before `asOf`. */
  spanDays: number;
  trend: { direction: "rising" | "falling" | "stable" | "unknown"; ratio: number | null };
  intermittent: boolean;
  method: string;
  notes: string[];
  /** Present when the rate came from adaptive model selection. */
  model?: import("./adaptive").ModelChoice;
  /** The exponentially weighted estimate before adaptive selection. */
  baseDailyDemand?: number | null;
}

function mean(xs: number[]): number {
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

function stdDev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

/**
 * Baseline demand estimate from historical dispensing.
 *
 * Only 'observed' days inform demand. Stockout-censored days and days with no record are excluded,
 * never read as zero demand. Level is an exponentially weighted mean (recent days count more). When
 * recent demand is clearly above earlier demand, the estimate is raised to the recent 7-day mean so
 * the forecast does not lag a surge. History through `asOf - 1` is used.
 */
export function estimateDemand(
  observations: Observation[],
  asOf: string,
  policy: Policy,
): DemandEstimate {
  const windowStart = addDays(asOf, -policy.historyWindowDays);
  const lastDay = addDays(asOf, -1);
  const inWindow = observations.filter((o) => o.day >= windowStart && o.day <= lastDay);
  const observed = inWindow.filter((o) => o.status === "observed");
  const censored = inWindow.filter((o) => o.status === "censored");
  const firstDay = inWindow.reduce<string | null>(
    (min, o) => (min === null || o.day < min ? o.day : min),
    null,
  );
  const spanDays = firstDay ? diffDays(firstDay, lastDay) + 1 : 0;
  const missingDays = Math.max(0, spanDays - inWindow.length);
  const notes: string[] = [];

  const base = {
    observedDays: observed.length,
    censoredDays: censored.length,
    missingDays,
    spanDays,
    method:
      "Exponentially weighted mean of observed days (stockout-censored and missing days excluded)",
  };

  if (observed.length < policy.minObservedDays) {
    notes.push(
      `Only ${observed.length} observed day(s) of consumption; at least ${policy.minObservedDays} are needed to estimate demand.`,
    );
    return {
      ...base,
      dailyDemand: null,
      dailyStdDev: null,
      evidence: "insufficient",
      trend: { direction: "unknown", ratio: null },
      intermittent: false,
      notes,
    };
  }

  let weighted = 0;
  let weights = 0;
  for (const o of observed) {
    const age = diffDays(o.day, lastDay);
    const w = Math.pow(0.5, age / policy.ewmaHalfLifeDays);
    weighted += w * o.quantity;
    weights += w;
  }
  let level = weighted / weights;

  const recent14 = observed.filter((o) => o.day > addDays(lastDay, -14)).map((o) => o.quantity);
  const prior = observed
    .filter((o) => o.day <= addDays(lastDay, -14) && o.day > addDays(lastDay, -42))
    .map((o) => o.quantity);
  let trend: DemandEstimate["trend"] = { direction: "unknown", ratio: null };
  if (recent14.length >= 7 && prior.length >= 14 && mean(prior) > 0) {
    const ratio = mean(recent14) / mean(prior);
    const direction =
      ratio >= policy.risingRatio
        ? "rising"
        : ratio <= 1 / policy.risingRatio
          ? "falling"
          : "stable";
    trend = { direction, ratio };
    if (direction === "rising") {
      const last7 = observed.filter((o) => o.day > addDays(lastDay, -7)).map((o) => o.quantity);
      if (last7.length >= 4 && mean(last7) > level) {
        level = mean(last7);
        notes.push(
          `Demand is rising (${ratio.toFixed(2)}x the earlier level); the estimate uses the recent 7-day mean.`,
        );
      }
    } else if (direction === "falling") {
      notes.push("Demand is falling; the estimate is not reduced below the weighted mean.");
    }
  }

  const sdSource = observed.filter((o) => o.day > addDays(lastDay, -28)).map((o) => o.quantity);
  const sd = stdDev(sdSource.length >= 7 ? sdSource : observed.map((o) => o.quantity));

  const zeroShare = observed.filter((o) => o.quantity === 0).length / observed.length;
  const intermittent = zeroShare > 0.5;
  if (intermittent) {
    notes.push(
      "Demand is intermittent (more than half of observed days are zero); an intermittent-demand method is not yet applied, so uncertainty is understated.",
    );
  }

  let evidence: EvidenceLevel =
    observed.length >= policy.adequateObservedDays ? "adequate" : "limited";
  if (evidence === "limited") notes.push(`Limited history: ${observed.length} observed days.`);
  const censoredShare = spanDays > 0 ? censored.length / spanDays : 0;
  if (censoredShare > policy.maxCensoredShare) {
    evidence = "limited";
    notes.push(
      `${censored.length} of ${spanDays} days were stockout-censored; true demand is likely higher than observed.`,
    );
  }
  if (missingDays > 0)
    notes.push(`${missingDays} day(s) have no consumption record and were excluded.`);

  return { ...base, dailyDemand: level, dailyStdDev: sd, evidence, trend, intermittent, notes };
}
