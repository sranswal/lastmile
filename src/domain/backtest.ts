import { addDays } from "../lib/dates";
import { estimateDemand, type Observation } from "./demand";
import type { Policy } from "./policy";

/*
 * Rolling-origin backtest of the demand estimate. For each origin day in the evaluation window, the
 * estimator sees only history before that day, and its daily rate is compared with what was then
 * dispensed over the next `leadDays` days. Only fully observed future windows are scored: windows
 * containing a stockout-censored or missing day are skipped, because dispensing then understates
 * demand. Results describe past fit on this facility's own history, not future accuracy.
 */

export interface Backtest {
  origins: number;
  skipped: number;
  /** Mean absolute error of the windowed total, in units. */
  mae: number | null;
  /** Weighted absolute percentage error, null when actual demand totals zero. */
  wape: number | null;
  /** Mean (forecast - actual) over the window; positive means the estimate ran high. */
  bias: number | null;
  windowDays: number;
}

export function backtestDemand(
  observations: Observation[],
  asOf: string,
  policy: Policy,
  opts: { evaluationDays?: number; windowDays?: number } = {},
): Backtest {
  const evaluationDays = opts.evaluationDays ?? 28;
  const windowDays = opts.windowDays ?? 7;
  const byDay = new Map(observations.map((o) => [o.day, o]));
  let n = 0;
  let skipped = 0;
  let absErr = 0;
  let err = 0;
  let actualTotal = 0;
  for (let back = evaluationDays + windowDays; back > windowDays; back--) {
    const origin = addDays(asOf, -back);
    const window = Array.from({ length: windowDays }, (_, i) => byDay.get(addDays(origin, i)));
    if (window.some((o) => !o || o.status !== "observed")) {
      skipped++;
      continue;
    }
    const est = estimateDemand(
      observations.filter((o) => o.day < origin),
      origin,
      policy,
    );
    if (est.dailyDemand === null) {
      skipped++;
      continue;
    }
    const actual = window.reduce((s, o) => s + o!.quantity, 0);
    const forecast = est.dailyDemand * windowDays;
    absErr += Math.abs(forecast - actual);
    err += forecast - actual;
    actualTotal += actual;
    n++;
  }
  return {
    origins: n,
    skipped,
    mae: n ? absErr / n : null,
    wape: n && actualTotal > 0 ? absErr / actualTotal : null,
    bias: n ? err / n : null,
    windowDays,
  };
}
