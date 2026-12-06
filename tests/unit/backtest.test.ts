import { describe, expect, it } from "vitest";
import { backtestDemand } from "../../src/domain/backtest";
import type { Observation } from "../../src/domain/demand";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import { addDays } from "../../src/lib/dates";

const ASOF = "2026-12-05";
const hist = (
  days: number,
  q: (i: number) => number,
  status: (i: number) => Observation["status"] = () => "observed",
): Observation[] =>
  Array.from({ length: days }, (_, i) => ({
    day: addDays(ASOF, -days + i),
    quantity: q(i),
    status: status(i),
  }));

describe("demand backtest", () => {
  it("has zero error on perfectly constant demand", () => {
    const b = backtestDemand(
      hist(90, () => 10),
      ASOF,
      DEFAULT_POLICY,
    );
    expect(b.origins).toBe(28);
    expect(b.mae).toBeCloseTo(0, 6);
    expect(b.wape).toBeCloseTo(0, 6);
    expect(b.bias).toBeCloseTo(0, 6);
  });

  it("reports a negative bias when demand steps up after the origin", () => {
    const b = backtestDemand(
      hist(90, (i) => (i >= 75 ? 30 : 10)),
      ASOF,
      DEFAULT_POLICY,
    );
    expect(b.bias!).toBeLessThan(0);
    expect(b.mae!).toBeGreaterThan(0);
  });

  it("skips windows that contain stockout-censored or missing days", () => {
    const censored = backtestDemand(
      hist(
        90,
        () => 10,
        (i) => (i >= 80 ? "censored" : "observed"),
      ),
      ASOF,
      DEFAULT_POLICY,
    );
    expect(censored.skipped).toBeGreaterThan(0);
    const gappy = backtestDemand(
      hist(90, () => 10).filter((_, i) => i !== 70),
      ASOF,
      DEFAULT_POLICY,
    );
    expect(gappy.skipped).toBeGreaterThan(0);
  });

  it("returns no metrics without enough history, and no WAPE when actual demand is zero", () => {
    expect(
      backtestDemand(
        hist(5, () => 10),
        ASOF,
        DEFAULT_POLICY,
      ).mae,
    ).toBeNull();
    const zero = backtestDemand(
      hist(90, () => 0),
      ASOF,
      DEFAULT_POLICY,
    );
    expect(zero.wape).toBeNull();
    expect(zero.mae).toBe(0);
  });
});
