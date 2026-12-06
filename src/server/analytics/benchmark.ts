import {
  benchmarkSeries,
  summarizeScores,
  type MethodId,
  type MethodSummary,
} from "../../domain/benchmark";
import { DEFAULT_POLICY, type Policy } from "../../domain/policy";
import { calibrateSeries, type CalibrationCounts } from "../../domain/uncertainty";
import type { NetworkSnapshot } from "./network";

export interface NetworkBenchmark {
  series: number;
  /** Pooled over all series: volume-weighted, so high-volume medicines count more. */
  pooled: MethodSummary[];
  /** Series where each method had the lowest windowed absolute error. Ties count for each. */
  wins: Record<string, number>;
  /** Median of each method's per-series WAPE: every series counts equally. */
  medianWape: Record<string, number | null>;
  intermittent: { series: number; pooled: MethodSummary[] };
  /** How often actual demand exceeded the 90th-percentile bound, by horizon. Target about 10%. */
  calibration: CalibrationCounts[];
  windowDays: number;
  evaluationDays: number;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Rolling-origin comparison of forecast methods over every series in the snapshot. Deterministic. */
export function networkForecastBenchmark(
  snapshot: NetworkSnapshot,
  policy: Policy = DEFAULT_POLICY,
): NetworkBenchmark {
  const regular: ReturnType<typeof benchmarkSeries>["scores"] = [];
  const intermittentScores: typeof regular = [];
  const wins: Record<string, number> = {};
  const wapes: Record<string, number[]> = {};
  let series = 0;
  let intermittentSeries = 0;
  let windowDays = 7;
  let evaluationDays = 28;
  for (const [, obs] of snapshot.records.observations) {
    const b = benchmarkSeries(obs, snapshot.asOf, policy);
    windowDays = b.windowDays;
    evaluationDays = b.evaluationDays;
    const scored = b.scores.filter((s) => s.origins > 0);
    if (!scored.length) continue;
    series++;
    const common = scored.filter((s) => s.method !== "croston_sba");
    regular.push(...common);
    if (b.intermittent) {
      intermittentSeries++;
      intermittentScores.push(...scored);
    }
    const best = Math.min(...common.map((s) => s.absError));
    for (const s of common) {
      if (s.absError === best) wins[s.method] = (wins[s.method] ?? 0) + 1;
      if (s.actual > 0) (wapes[s.method] ??= []).push(s.absError / s.actual);
    }
  }
  const calibration = [7, 14].map((h) => {
    const total: CalibrationCounts = {
      horizonDays: h,
      windows: 0,
      normalExceeded: 0,
      bootstrapExceeded: 0,
    };
    for (const [k, obs] of snapshot.records.observations) {
      const c = calibrateSeries(obs, snapshot.asOf, policy, {
        horizonDays: h,
        paths: 100,
        seed: k,
      });
      total.windows += c.windows;
      total.normalExceeded += c.normalExceeded;
      total.bootstrapExceeded += c.bootstrapExceeded;
    }
    return total;
  });
  const methods: MethodId[] = ["lastmile", "mean_90", "ma_28", "ma_7"];
  return {
    calibration,
    series,
    pooled: summarizeScores(regular),
    wins: Object.fromEntries(methods.map((m) => [m, wins[m] ?? 0])),
    medianWape: Object.fromEntries(methods.map((m) => [m, median(wapes[m] ?? [])])),
    intermittent: { series: intermittentSeries, pooled: summarizeScores(intermittentScores) },
    windowDays,
    evaluationDays,
  };
}
