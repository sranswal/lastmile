import { afterEach, describe, expect, it } from "vitest";
import { SCENARIO_LIMITS } from "../../src/server/analytics/sandbox";
import {
  deploymentScenarioLimits,
  scenarioFromForm,
} from "../../src/server/analytics/scenario-input";

const form =
  (values: Record<string, string>) =>
  (k: string): string | null =>
    values[k] ?? null;

describe("deployment scenario limits", () => {
  afterEach(() => {
    delete process.env.SANDBOX_MAX_PATHS;
    delete process.env.SANDBOX_MAX_HORIZON_DAYS;
  });

  it("uses the built-in limits when nothing is configured", () => {
    expect(deploymentScenarioLimits({})).toEqual({
      maxPaths: SCENARIO_LIMITS.maxPaths,
      maxHorizonDays: SCENARIO_LIMITS.maxHorizonDays,
      lowered: false,
    });
  });

  it("can lower the limits but never raise them, and ignores invalid values", () => {
    expect(
      deploymentScenarioLimits({ SANDBOX_MAX_PATHS: "50", SANDBOX_MAX_HORIZON_DAYS: "28" }),
    ).toEqual({
      maxPaths: 50,
      maxHorizonDays: 28,
      lowered: true,
    });
    const raised = deploymentScenarioLimits({
      SANDBOX_MAX_PATHS: "5000",
      SANDBOX_MAX_HORIZON_DAYS: "400",
    });
    expect(raised.maxPaths).toBe(SCENARIO_LIMITS.maxPaths);
    expect(raised.maxHorizonDays).toBe(SCENARIO_LIMITS.maxHorizonDays);
    for (const bad of ["0", "-3", "2.5", "abc", ""])
      expect(deploymentScenarioLimits({ SANDBOX_MAX_PATHS: bad }).maxPaths).toBe(
        SCENARIO_LIMITS.maxPaths,
      );
    expect(deploymentScenarioLimits({ SANDBOX_MAX_HORIZON_DAYS: "3" }).maxHorizonDays).toBe(
      SCENARIO_LIMITS.maxHorizonDays,
    );
  });

  it("caps parsed scenarios to the deployment limits", () => {
    process.env.SANDBOX_MAX_PATHS = "40";
    process.env.SANDBOX_MAX_HORIZON_DAYS = "21";
    const s = scenarioFromForm(form({ preset: "oxytocin-surge", paths: "200", horizonDays: "56" }));
    expect(s?.paths).toBe(40);
    expect(s?.horizonDays).toBe(21);
    const small = scenarioFromForm(
      form({ preset: "oxytocin-surge", paths: "10", horizonDays: "14" }),
    );
    expect(small?.paths).toBe(10);
    expect(small?.horizonDays).toBe(14);
  });
});
