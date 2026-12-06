import { addDays } from "../lib/dates";
import { adaptDemand } from "./adaptive";
import { estimateDemand, type Observation } from "./demand";
import type { Policy } from "./policy";

/*
 * Forecast method benchmark. Every method is scored on the same rolling origins and the same
 * future windows, using only history before each origin (no future data). Windows with a
 * stockout-censored or missing day are skipped for every method, because dispensing then
 * understates demand. An origin is scored only when every compared method can produce a forecast,
 * so the comparison is like for like.
 *
 * Croston's method (Syntetos-Boylan corrected) is included only for series where more than half
 * of observed days are zero, the case it is designed for.
 */

export type MethodId = "lastmile" | "mean_90" | "ma_28" | "ma_7" | "croston_sba" | "adaptive";

export const METHOD_LABEL: Record<MethodId, string> = {
  lastmile: "Weighted estimate with surge detection",
  mean_90: "Historical mean (90 days)",
  ma_28: "Moving average (28 days)",
  ma_7: "Moving average (7 days)",
  croston_sba: "Croston (SBA), intermittent demand",
  adaptive: "Adaptive selection (in use)",
};

export interface MethodScore {
  method: MethodId;
  origins: number;
  /** Sums, so scores can be pooled across series. */
  absError: number;
  error: number;
  actual: number;
}

export interface SeriesBenchmark {
  windowDays: number;
  evaluationDays: number;
  intermittent: boolean;
  scores: MethodScore[];
  skipped: number;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

function observedBefore(obs: Observation[], origin: string, days: number): number[] {
  const start = addDays(origin, -days);
  return obs
    .filter((o) => o.status === "observed" && o.day >= start && o.day < origin)
    .map((o) => o.quantity);
}

function croston(series: number[], alpha = 0.1): number | null {
  let z: number | null = null; // demand size
  let p: number | null = null; // interval
  let gap = 1;
  for (const x of series) {
    if (x > 0) {
      z = z === null ? x : z + alpha * (x - z);
      p = p === null ? gap : p + alpha * (gap - p);
      gap = 1;
    } else gap++;
  }
  if (z === null || p === null) return series.length ? 0 : null;
  return (1 - alpha / 2) * (z / p);
}

export function forecastWith(
  method: MethodId,
  observations: Observation[],
  origin: string,
  policy: Policy,
  cache?: Map<string, number | null>,
): number | null {
  switch (method) {
    case "adaptive": {
      // Selection sees only windows that end before the origin, so this is a held-out forecast.
      const history = observations.filter((o) => o.day < origin);
      return adaptDemand(estimateDemand(history, origin, policy), history, origin, policy, cache)
        .dailyDemand;
    }
    case "lastmile":
      return estimateDemand(
        observations.filter((o) => o.day < origin),
        origin,
        policy,
      ).dailyDemand;
    case "mean_90": {
      const xs = observedBefore(observations, origin, 90);
      return xs.length >= policy.minObservedDays ? mean(xs) : null;
    }
    case "ma_28": {
      const xs = observedBefore(observations, origin, 28);
      return xs.length >= policy.minObservedDays ? mean(xs) : null;
    }
    case "ma_7": {
      const xs = observedBefore(observations, origin, 7);
      return xs.length >= 4 ? mean(xs) : null;
    }
    case "croston_sba": {
      const xs = observedBefore(observations, origin, 90);
      return xs.length >= policy.minObservedDays ? croston(xs) : null;
    }
  }
}

export function benchmarkSeries(
  observations: Observation[],
  asOf: string,
  policy: Policy,
  opts: { evaluationDays?: number; windowDays?: number } = {},
): SeriesBenchmark {
  const evaluationDays = opts.evaluationDays ?? 28;
  const windowDays = opts.windowDays ?? 7;
  const observed = observations.filter((o) => o.status === "observed");
  const intermittent =
    observed.length > 0 && observed.filter((o) => o.quantity === 0).length / observed.length > 0.5;
  const methods: MethodId[] = ["adaptive", "lastmile", "mean_90", "ma_28", "ma_7"];
  if (intermittent) methods.push("croston_sba");
  const cache = new Map<string, number | null>();
  const scores = new Map<MethodId, MethodScore>(
    methods.map((m) => [m, { method: m, origins: 0, absError: 0, error: 0, actual: 0 }]),
  );
  const byDay = new Map(observations.map((o) => [o.day, o]));
  let skipped = 0;
  for (let back = evaluationDays + windowDays; back > windowDays; back--) {
    const origin = addDays(asOf, -back);
    const window = Array.from({ length: windowDays }, (_, i) => byDay.get(addDays(origin, i)));
    if (window.some((o) => !o || o.status !== "observed")) {
      skipped++;
      continue;
    }
    const forecasts = methods.map((m) => forecastWith(m, observations, origin, policy, cache));
    if (forecasts.some((f) => f === null)) {
      skipped++;
      continue;
    }
    const actual = window.reduce((s, o) => s + o!.quantity, 0);
    methods.forEach((m, i) => {
      const f = forecasts[i]! * windowDays;
      const s = scores.get(m)!;
      s.origins++;
      s.absError += Math.abs(f - actual);
      s.error += f - actual;
      s.actual += actual;
    });
  }
  return { windowDays, evaluationDays, intermittent, scores: [...scores.values()], skipped };
}

export interface MethodSummary {
  method: MethodId;
  label: string;
  origins: number;
  /** Mean absolute error of a window total, units. */
  mae: number | null;
  /** Pooled absolute error / pooled actual; null when actual is zero. */
  wape: number | null;
  /** Mean (forecast - actual) per window. */
  bias: number | null;
}

export function summarizeScores(scores: MethodScore[]): MethodSummary[] {
  const pooled = new Map<MethodId, MethodScore>();
  for (const s of scores) {
    const p = pooled.get(s.method) ?? {
      method: s.method,
      origins: 0,
      absError: 0,
      error: 0,
      actual: 0,
    };
    p.origins += s.origins;
    p.absError += s.absError;
    p.error += s.error;
    p.actual += s.actual;
    pooled.set(s.method, p);
  }
  return [...pooled.values()].map((p) => ({
    method: p.method,
    label: METHOD_LABEL[p.method],
    origins: p.origins,
    mae: p.origins ? p.absError / p.origins : null,
    wape: p.origins && p.actual > 0 ? p.absError / p.actual : null,
    bias: p.origins ? p.error / p.origins : null,
  }));
}
