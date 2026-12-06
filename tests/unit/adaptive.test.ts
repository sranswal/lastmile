import { describe, expect, it } from "vitest";
import { adaptDemand, chooseModel } from "../../src/domain/adaptive";
import { estimateDemand, type Observation } from "../../src/domain/demand";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import { addDays } from "../../src/lib/dates";

const ASOF = "2026-12-05";
const series = (
  n: number,
  f: (i: number) => number,
  status: (i: number) => Observation["status"] = () => "observed",
): Observation[] =>
  Array.from({ length: n }, (_, i) => ({
    day: addDays(ASOF, -n + i),
    quantity: f(i),
    status: status(i),
  }));
const adapt = (obs: Observation[], asOf = ASOF) =>
  adaptDemand(estimateDemand(obs, asOf, DEFAULT_POLICY), obs, asOf, DEFAULT_POLICY);

describe("adaptive demand model selection", () => {
  it("uses no data on or after the forecast day", () => {
    const obs = series(90, (i) => 10 + (i % 5));
    const extra = [
      ...obs,
      { day: ASOF, quantity: 999, status: "observed" as const },
      { day: addDays(ASOF, 3), quantity: 999, status: "observed" as const },
    ];
    expect(adapt(extra).dailyDemand).toBe(adapt(obs).dailyDemand);
    expect(adapt(extra).model).toEqual(adapt(obs).model);
  });

  it("prefers the simplest method when methods perform alike", () => {
    const a = adapt(series(90, () => 12));
    expect(a.model?.method).toBe("mean_90");
    expect(a.dailyDemand).toBeCloseTo(12, 6);
  });

  it("never lets a long average hide rising demand", () => {
    const obs = series(90, (i) => (i < 76 ? 10 : 30));
    const a = adapt(obs);
    const weighted = estimateDemand(obs, ASOF, DEFAULT_POLICY);
    expect(weighted.trend.direction).toBe("rising");
    expect(a.dailyDemand!).toBeGreaterThanOrEqual(weighted.dailyDemand!);
  });

  it("falls back conservatively when there are too few clean windows", () => {
    const obs = series(20, (i) => 8 + (i % 3));
    const a = adapt(obs);
    expect(a.model?.method).toBe("fallback");
    const weighted = estimateDemand(obs, ASOF, DEFAULT_POLICY).dailyDemand!;
    expect(a.dailyDemand!).toBeGreaterThanOrEqual(weighted);
  });

  it("does not score windows containing stockout-censored or missing days", () => {
    const clean = adapt(series(90, (i) => 10 + (i % 4)));
    const dirty = adapt(
      series(
        90,
        (i) => 10 + (i % 4),
        (i) => (i % 9 === 0 ? "censored" : "observed"),
      ),
    );
    expect(dirty.model!.windows).toBeLessThan(clean.model!.windows);
  });

  it("penalizes under-forecasting more than over-forecasting", () => {
    const windows = Array.from({ length: 10 }, () => ({
      forecasts: { mean_90: 90, ma_28: 110 },
      actual: 100,
    }));
    // Equal absolute error, but mean_90 under-forecasts: the 28-day mean is chosen.
    expect(chooseModel(windows, ["mean_90", "ma_28"]).method).toBe("ma_28");
  });

  it("is deterministic", () => {
    const obs = series(90, (i) => 5 + ((i * 7) % 6));
    expect(adapt(obs)).toEqual(adapt(obs));
  });
});
