import { describe, expect, it } from "vitest";
import { benchmarkSeries, forecastWith } from "../../src/domain/benchmark";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import type { Observation } from "../../src/domain/demand";
import { addDays } from "../../src/lib/dates";
import { networkForecastBenchmark } from "../../src/server/analytics/benchmark";
import { calibrateSeries } from "../../src/domain/uncertainty";
import { assessRecords } from "../../src/server/analytics/network";
import { runSandbox } from "../../src/server/analytics/sandbox";
import { ASOF, records } from "./fixtures";

const series = (
  n: number,
  f: (i: number) => number,
  status: (i: number) => Observation["status"] = () => "observed",
) =>
  Array.from({ length: n }, (_, i) => ({
    day: addDays(ASOF, -n + i),
    quantity: f(i),
    status: status(i),
  }));

describe("forecast method benchmark", () => {
  it("never uses data on or after the forecast origin", () => {
    const obs = series(80, (i) => 10 + (i % 4));
    const origin = addDays(ASOF, -20);
    const changed = obs.map((o) => (o.day >= origin ? { ...o, quantity: o.quantity * 50 } : o));
    for (const m of ["lastmile", "mean_90", "ma_28", "ma_7", "croston_sba"] as const)
      expect(forecastWith(m, changed, origin, DEFAULT_POLICY)).toBe(
        forecastWith(m, obs, origin, DEFAULT_POLICY),
      );
  });

  it("skips censored and missing windows for every method alike", () => {
    const obs = series(
      80,
      () => 10,
      (i) => (i === 70 ? "censored" : "observed"),
    ).filter((_, i) => i !== 60);
    const b = benchmarkSeries(obs, ASOF, DEFAULT_POLICY);
    const origins = new Set(b.scores.map((s) => s.origins));
    expect(origins.size).toBe(1);
    expect(b.skipped).toBeGreaterThan(0);
  });

  it("scores a flat series perfectly with every method", () => {
    const b = benchmarkSeries(
      series(80, () => 12),
      ASOF,
      DEFAULT_POLICY,
    );
    for (const s of b.scores) expect(s.absError).toBeCloseTo(0, 6);
  });

  it("adds Croston only for intermittent demand", () => {
    expect(
      benchmarkSeries(
        series(80, () => 5),
        ASOF,
        DEFAULT_POLICY,
      ).scores.some((s) => s.method === "croston_sba"),
    ).toBe(false);
    expect(
      benchmarkSeries(
        series(80, (i) => (i % 3 === 0 ? 6 : 0)),
        ASOF,
        DEFAULT_POLICY,
      ).scores.some((s) => s.method === "croston_sba"),
    ).toBe(true);
  });

  it("is reproducible on the simulated network", { timeout: 60_000 }, () => {
    const s = assessRecords(records());
    const a = networkForecastBenchmark(s);
    const b = networkForecastBenchmark(assessRecords(records()));
    expect(a).toEqual(b);
    expect(a.series).toBeGreaterThan(50);
    for (const m of a.pooled) expect(m.origins).toBeGreaterThan(0);
  });
});

describe("uncertainty calibration", () => {
  it("is reproducible and scores only fully observed windows", () => {
    const obs = series(
      90,
      (i) => 10 + ((i * 7) % 5),
      (i) => (i === 80 ? "censored" : "observed"),
    );
    const a = calibrateSeries(obs, ASOF, DEFAULT_POLICY, { horizonDays: 7, seed: "x" });
    const b = calibrateSeries(obs, ASOF, DEFAULT_POLICY, { horizonDays: 7, seed: "x" });
    expect(a).toEqual(b);
    expect(a.windows).toBeGreaterThan(0);
    expect(a.windows).toBeLessThan(28);
  });
});

describe("allocation benchmark", () => {
  it("compares strategies reproducibly under the same paths", { timeout: 120_000 }, () => {
    const scenario = {
      name: "baseline",
      events: [],
      horizonDays: 21,
      paths: 4,
      seed: 11,
      compareAllocation: true,
    };
    const a = runSandbox(records(), scenario);
    const b = runSandbox(records(), scenario);
    expect(a.allocation).toEqual(b.allocation);
    expect(a.allocation!.map((o) => o.id)).toEqual([
      "portfolio",
      "marginal",
      "lastmile",
      "fcfs",
      "nearest",
      "largest_surplus",
    ]);
    // The LASTMILE allocation is the same plan the redistribution-only strategy uses.
    const redistribution = a.strategies.find((s) => s.id === "redistribution")!;
    expect(a.allocation![0]!.stockoutDays).toBeCloseTo(redistribution.stockoutDays, 1);
    expect(a.allocationNotes!.length).toBeGreaterThan(0);
  });
});
