import { addDays } from "../lib/dates";
import { forecastWith, METHOD_LABEL, type MethodId } from "./benchmark";
import type { DemandEstimate, Observation } from "./demand";
import type { Policy } from "./policy";

/*
 * Adaptive demand model selection, per facility and medicine.
 *
 * Each candidate method forecasts 7-day windows at past origins, using only history before each
 * origin. Methods are scored on those windows with an asymmetric loss: under-forecasting counts
 * 1.25 times over-forecasting, because running out is worse than holding extra stock. The method
 * with the lowest score wins, except that a simpler method within 5% of the best is preferred.
 * Simplicity order: 90-day mean, 28-day mean, 7-day mean, the LASTMILE weighted estimate, then
 * Croston (only for intermittent series).
 *
 * Safeguards:
 *   - Fewer than 8 scorable windows: no selection. The forecast is the higher of the weighted
 *     estimate and the 28-day mean (a conservative fallback).
 *   - When the weighted estimate detects rising demand, the forecast never goes below it, so a
 *     long average cannot hide a surge.
 * Windows with a stockout-censored or missing day are not scored, for any method.
 */

export const SIMPLICITY: MethodId[] = ["mean_90", "ma_28", "ma_7", "lastmile", "croston_sba"];
export const SELECTION = {
  windowDays: 7,
  /** Origins considered for selection: windows must end before the forecast day. */
  lookbackOrigins: 28,
  minWindows: 8,
  underWeight: 1.25,
  simplerWithin: 0.05,
};

export interface MethodScore {
  method: MethodId;
  windows: number;
  score: number;
  mae: number;
  bias: number;
}

export interface ModelChoice {
  method: MethodId | "fallback";
  label: string;
  windows: number;
  scores: MethodScore[];
  reason: string;
}

export interface ScoredWindow {
  forecasts: Partial<Record<MethodId, number | null>>;
  actual: number;
}

/** Chooses among methods from already-scored windows. Pure and deterministic. */
export function chooseModel(windows: ScoredWindow[], methods: MethodId[]): ModelChoice {
  const usable = windows.filter((w) => methods.every((m) => w.forecasts[m] != null));
  const n = usable.length;
  const scores: MethodScore[] = methods.map((m) => {
    let loss = 0;
    let abs = 0;
    let err = 0;
    for (const w of usable) {
      const e = (w.forecasts[m] as number) - w.actual;
      abs += Math.abs(e);
      err += e;
      loss += e < 0 ? -e * SELECTION.underWeight : e;
    }
    return {
      method: m,
      windows: n,
      score: n ? loss / n : Infinity,
      mae: n ? abs / n : Infinity,
      bias: n ? err / n : 0,
    };
  });
  if (n < SELECTION.minWindows)
    return {
      method: "fallback",
      label: "Conservative fallback",
      windows: n,
      scores,
      reason: `Only ${n} fully observed past windows (at least ${SELECTION.minWindows} are needed to compare methods), so the higher of the weighted estimate and the 28-day mean is used.`,
    };
  const best = Math.min(...scores.map((s) => s.score));
  const order = (m: MethodId) => SIMPLICITY.indexOf(m);
  const chosen = [...scores]
    .filter((s) => s.score <= best * (1 + SELECTION.simplerWithin) + 1e-9)
    .sort((a, b) => order(a.method) - order(b.method))[0]!;
  const top = [...scores].sort(
    (a, b) => a.score - b.score || order(a.method) - order(b.method),
  )[0]!;
  const reason =
    chosen.method === top.method
      ? `${METHOD_LABEL[chosen.method]} had the lowest error on ${n} past 7-day windows (under-forecasts weighted ${SELECTION.underWeight}x).`
      : `${METHOD_LABEL[chosen.method]} is simpler and within ${Math.round(SELECTION.simplerWithin * 100)}% of the best method (${METHOD_LABEL[top.method]}) on ${n} past 7-day windows.`;
  return { method: chosen.method, label: METHOD_LABEL[chosen.method], windows: n, scores, reason };
}

/** Past 7-day windows before `origin`, scored for each method. History before each window only. */
export function selectionWindows(
  observations: Observation[],
  origin: string,
  policy: Policy,
  methods: MethodId[],
  cache?: Map<string, number | null>,
): ScoredWindow[] {
  const byDay = new Map(observations.map((o) => [o.day, o]));
  const out: ScoredWindow[] = [];
  const h = SELECTION.windowDays;
  for (let back = SELECTION.lookbackOrigins + h; back >= h; back--) {
    const start = addDays(origin, -back);
    const days = Array.from({ length: h }, (_, i) => byDay.get(addDays(start, i)));
    if (days.some((o) => !o || o.status !== "observed")) continue;
    const forecasts: ScoredWindow["forecasts"] = {};
    for (const m of methods) {
      const k = `${m}:${start}`;
      let f = cache?.get(k);
      if (f === undefined) {
        const daily = forecastWith(m, observations, start, policy);
        f = daily === null ? null : daily * h;
        cache?.set(k, f);
      }
      forecasts[m] = f;
    }
    out.push({ forecasts, actual: days.reduce((s, o) => s + o!.quantity, 0) });
  }
  return out;
}

const choiceMemo = new Map<string, ModelChoice>();

export function candidateMethods(observations: Observation[]): MethodId[] {
  const observed = observations.filter((o) => o.status === "observed");
  const intermittent =
    observed.length > 0 && observed.filter((o) => o.quantity === 0).length / observed.length > 0.5;
  return intermittent ? [...SIMPLICITY] : SIMPLICITY.filter((m) => m !== "croston_sba");
}

/**
 * Applies adaptive selection to a base estimate (from estimateDemand at the same as-of day).
 * Returns the estimate with the chosen daily rate and the selection evidence. Variability and
 * evidence levels are unchanged: they describe the observed history, not the method.
 */
export function adaptDemand(
  base: DemandEstimate,
  observations: Observation[],
  asOf: string,
  policy: Policy,
  cache?: Map<string, number | null>,
): DemandEstimate & { model: ModelChoice; baseDailyDemand: number | null } {
  if (base.dailyDemand === null) {
    return {
      ...base,
      baseDailyDemand: null,
      model: {
        method: "fallback",
        label: "No forecast",
        windows: 0,
        scores: [],
        reason: "Too little history to forecast.",
      },
    };
  }
  const methods = candidateMethods(observations);
  // The choice is a pure function of the history, the day, and the policy, so it is reused.
  let h = 2166136261;
  for (const o of observations) {
    const s = `${o.day}${o.quantity}${o.status[0]}`;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  const memoKey = `${asOf}|${policy.version}|${observations.length}|${h >>> 0}`;
  let choice = choiceMemo.get(memoKey);
  if (!choice) {
    choice = chooseModel(selectionWindows(observations, asOf, policy, methods, cache), methods);
    if (choiceMemo.size > 5000) choiceMemo.clear();
    choiceMemo.set(memoKey, choice);
  }
  let rate: number;
  if (choice.method === "fallback") {
    rate = Math.max(base.dailyDemand, forecastWith("ma_28", observations, asOf, policy) ?? 0);
  } else {
    rate = forecastWith(choice.method, observations, asOf, policy) ?? base.dailyDemand;
  }
  const notes = [...base.notes];
  if (base.trend.direction === "rising" && rate < base.dailyDemand) {
    rate = base.dailyDemand;
    notes.push("Demand is rising, so the forecast is kept at the surge-aware estimate.");
  }
  return {
    ...base,
    dailyDemand: rate,
    baseDailyDemand: base.dailyDemand,
    method: `${choice.label}, chosen by rolling past-window comparison (stockout-censored and missing days excluded)`,
    model: choice,
    notes,
  };
}
