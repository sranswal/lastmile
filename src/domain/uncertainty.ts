import { addDays } from "../lib/dates";
import { hashString, mulberry32 } from "../seed/rng";
import { estimateDemand, type Observation } from "./demand";
import type { Policy } from "./policy";

/*
 * Calibration check for the pessimistic demand bound. The pessimistic stockout estimate assumes
 * cumulative demand over t days stays below  lambda*t + z*sigma*sqrt(t)  about 90% of the time
 * (z = policy.pessimisticZ). This measures how often actual demand exceeded that bound at past
 * origins, and compares it with a seeded Monte Carlo bound that resamples the last 28 observed days
 * (bootstrap). A well-calibrated 90th-percentile bound is exceeded about 10% of the time.
 * Only fully observed windows are scored; history before each origin is all either method sees.
 */

export interface CalibrationCounts {
  horizonDays: number;
  windows: number;
  normalExceeded: number;
  bootstrapExceeded: number;
}

export function calibrateSeries(
  observations: Observation[],
  asOf: string,
  policy: Policy,
  opts: { horizonDays: number; evaluationDays?: number; paths?: number; seed?: string },
): CalibrationCounts {
  const h = opts.horizonDays;
  const evaluationDays = opts.evaluationDays ?? 28;
  const paths = opts.paths ?? 400;
  const byDay = new Map(observations.map((o) => [o.day, o]));
  const out: CalibrationCounts = {
    horizonDays: h,
    windows: 0,
    normalExceeded: 0,
    bootstrapExceeded: 0,
  };
  for (let back = evaluationDays + h; back > h; back--) {
    const origin = addDays(asOf, -back);
    const window = Array.from({ length: h }, (_, i) => byDay.get(addDays(origin, i)));
    if (window.some((o) => !o || o.status !== "observed")) continue;
    const history = observations.filter((o) => o.day < origin);
    const est = estimateDemand(history, origin, policy);
    if (est.dailyDemand === null || est.dailyStdDev === null) continue;
    const recent = history
      .filter((o) => o.status === "observed" && o.day >= addDays(origin, -28))
      .map((o) => o.quantity);
    if (recent.length < policy.minObservedDays) continue;
    const actual = window.reduce((s, o) => s + o!.quantity, 0);
    const normal = est.dailyDemand * h + policy.pessimisticZ * est.dailyStdDev * Math.sqrt(h);
    const rng = mulberry32(hashString(`${opts.seed ?? "cal"}:${origin}:${h}`));
    const sums: number[] = [];
    for (let p = 0; p < paths; p++) {
      let s = 0;
      for (let d = 0; d < h; d++) s += recent[Math.floor(rng() * recent.length)]!;
      sums.push(s);
    }
    sums.sort((a, b) => a - b);
    const bootstrap = sums[Math.floor(0.9 * (paths - 1))]!;
    out.windows++;
    if (actual > normal) out.normalExceeded++;
    if (actual > bootstrap) out.bootstrapExceeded++;
  }
  return out;
}
