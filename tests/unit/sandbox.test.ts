import { describe, expect, it } from "vitest";
import {
  applyScenario,
  fingerprint,
  runSandbox,
  type Scenario,
} from "../../src/server/analytics/sandbox";
import { records } from "./fixtures";

const surge: Scenario = {
  name: "surge",
  events: [{ type: "demand_surge", facility: "*", medicine: "OXY", multiplier: 2 }],
  horizonDays: 21,
  paths: 8,
  seed: 7,
};

// Each run plays every strategy over seeded demand paths; allow for slower machines.
describe("Sandbox", { timeout: 30_000 }, () => {
  const base = records();

  it("never modifies the starting records", () => {
    const before = fingerprint(base);
    applyScenario(base, [
      { type: "inventory_loss", facility: "SIM-HUB", medicine: "*", fraction: 0.5 },
      { type: "route_closure", facility: "SIM-HUB" },
      { type: "supplier_failure", medicine: "*" },
    ]);
    runSandbox(base, surge);
    expect(fingerprint(base)).toBe(before);
  });

  it("is reproducible with the same records, scenario, and seed", () => {
    expect(runSandbox(base, surge)).toEqual(runSandbox(base, surge));
  });

  it("changes with the seed", () => {
    const a = runSandbox(base, surge).strategies[0]!;
    const b = runSandbox(base, { ...surge, seed: 8 }).strategies[0]!;
    expect(a.unmetUnits === b.unmetUnits && a.stockoutDays === b.stockoutDays).toBe(false);
  });

  it("shows a surge causing more unmet demand than no surge", () => {
    const calm = runSandbox(base, {
      ...surge,
      events: [{ type: "demand_surge", facility: "*", medicine: "OXY", multiplier: 1 }],
    }).strategies[0]!;
    const hot = runSandbox(base, surge).strategies[0]!;
    expect(hot.unmetUnits).toBeGreaterThan(calm.unmetUnits);
  });

  it("finds the combined strategy at least as good as no intervention", () => {
    const r = runSandbox(base, surge);
    const by = Object.fromEntries(r.strategies.map((s) => [s.id, s]));
    expect(by.combined!.unmetUnits).toBeLessThanOrEqual(by.baseline!.unmetUnits);
    expect(by.redistribution!.unmetUnits).toBeLessThanOrEqual(by.baseline!.unmetUnits);
    expect(by.baseline!.transferCount + by.baseline!.procurementUnits).toBe(0);
  });

  it("respects a transfer capacity limit", () => {
    const r = runSandbox(base, {
      ...surge,
      events: [...surge.events, { type: "transfer_capacity", maxTransfers: 2 }],
    });
    expect(r.strategies.find((s) => s.id === "redistribution")!.transferCount).toBeLessThanOrEqual(
      2,
    );
  });

  it("removes cancelled supplier orders from supply", () => {
    const delayed = applyScenario(base, [{ type: "supplier_failure", medicine: "*" }]).records;
    for (const os of delayed.orders.values())
      for (const o of os) expect(o.status).toBe("cancelled");
  });
});
