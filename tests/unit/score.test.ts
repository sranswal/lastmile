import { describe, expect, it } from "vitest";
import { assessStockout } from "../../src/domain/assess";
import { DEFAULT_POLICY, type Tier } from "../../src/domain/policy";
import { bandFor, scoreFacility, type PairInput } from "../../src/domain/score";
import { addDays } from "../../src/lib/dates";

const ASOF = "2026-12-05";
const NOW = new Date("2026-12-05T06:00:00Z");

function pair(
  onHand: number,
  opts: { tier?: Tier; days?: number; alt?: number; lead?: number } = {},
): PairInput {
  const days = opts.days ?? 60;
  const assessment = assessStockout({
    asOf: ASOF,
    now: NOW,
    tier: opts.tier ?? 2,
    observations: Array.from({ length: days }, (_, i) => ({
      day: addDays(ASOF, -days + i),
      quantity: 10 + ((i % 3) - 1),
      status: "observed" as const,
    })),
    batches: [
      { id: 1, expiryDate: "2099-01-01", status: "active", onHand, reserved: 0, quarantined: 0 },
    ],
    orders: [],
    leadTimeDays: opts.lead ?? 7,
    inventoryUpdatedAt: NOW,
    policy: DEFAULT_POLICY,
  });
  return { medicineName: "M", tier: opts.tier ?? 2, assessment, alternativeSources: opts.alt ?? 2 };
}

describe("Medicine Security Score", () => {
  it("is high for a well-stocked facility and low for a depleted one", () => {
    const good = scoreFacility({
      pairs: [pair(5000), pair(5000, { tier: 1 })],
      orders: [{ status: "confirmed", overdue: false }],
      freshness: "fresh",
      policy: DEFAULT_POLICY,
    });
    const bad = scoreFacility({
      pairs: [pair(20), pair(10, { tier: 1 })],
      orders: [{ status: "delayed", overdue: false }],
      freshness: "stale",
      policy: DEFAULT_POLICY,
    });
    expect(good.score!).toBeGreaterThanOrEqual(80);
    expect(bad.score!).toBeLessThan(40);
    expect(good.status).toBe("definitive");
  });

  it("does not let missing evidence improve the score; it is excluded and disclosed", () => {
    const s = scoreFacility({
      pairs: [pair(5000)],
      orders: [],
      freshness: "fresh",
      policy: DEFAULT_POLICY,
    });
    const reliability = s.dimensions.find((d) => d.id === "replenishment_reliability")!;
    const critical = s.dimensions.find((d) => d.id === "critical_availability")!;
    expect(reliability.value).toBeNull();
    expect(critical.value).toBeNull();
    expect(s.coverage).toBeCloseTo(0.6, 6);
    expect(s.status).toBe("provisional");
  });

  it("is unavailable when too little evidence exists", () => {
    const s = scoreFacility({
      pairs: [pair(500, { days: 3 })],
      orders: [],
      freshness: "unknown",
      policy: DEFAULT_POLICY,
    });
    expect(s.status).toBe("unavailable");
    expect(s.score).toBeNull();
  });

  it("raises a critical alert and caps the band for a Tier 1 medicine past its supply window", () => {
    const pairs = [
      pair(5000),
      pair(5000),
      pair(5000),
      pair(5000),
      pair(5000),
      pair(30, { tier: 1, lead: 14 }),
    ];
    const s = scoreFacility({
      pairs,
      orders: [{ status: "confirmed", overdue: false }],
      freshness: "fresh",
      policy: DEFAULT_POLICY,
    });
    expect(s.criticalAlerts.length).toBe(1);
    expect(["secure", "watch"]).not.toContain(s.displayedBand);
  });

  it("uses the approved band thresholds", () => {
    expect(bandFor(80)).toBe("secure");
    expect(bandFor(79)).toBe("watch");
    expect(bandFor(60)).toBe("watch");
    expect(bandFor(59)).toBe("at_risk");
    expect(bandFor(40)).toBe("at_risk");
    expect(bandFor(39)).toBe("critical");
  });

  it("is deterministic", () => {
    const input = {
      pairs: [pair(300), pair(60, { tier: 1 })],
      orders: [],
      freshness: "fresh" as const,
      policy: DEFAULT_POLICY,
    };
    expect(scoreFacility(input)).toEqual(scoreFacility(input));
  });
});
