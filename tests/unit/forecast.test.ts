import { describe, expect, it } from "vitest";
import { assessStockout, type AssessInput, type BatchRecord } from "../../src/domain/assess";
import { interventionDeadline } from "../../src/domain/deadline";
import { estimateDemand, type Observation } from "../../src/domain/demand";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import { projectInventory } from "../../src/domain/projection";
import { addDays } from "../../src/lib/dates";

const ASOF = "2026-12-05";
const NOW = new Date("2026-12-05T06:00:00Z");

/** Daily history ending yesterday: quantity(offsetFromYesterday) for `days` days. */
function history(
  days: number,
  qty: (i: number) => number,
  status: Observation["status"] = "observed",
): Observation[] {
  return Array.from({ length: days }, (_, i) => ({
    day: addDays(ASOF, -days + i),
    quantity: qty(i),
    status,
  }));
}

function batch(over: Partial<BatchRecord> & { onHand: number }): BatchRecord {
  return {
    id: 1,
    expiryDate: "2099-01-01",
    status: "active",
    reserved: 0,
    quarantined: 0,
    ...over,
  };
}

function input(over: Partial<AssessInput> = {}): AssessInput {
  return {
    asOf: ASOF,
    now: NOW,
    tier: 2,
    observations: history(60, () => 10),
    batches: [batch({ onHand: 100 })],
    orders: [],
    leadTimeDays: 7,
    inventoryUpdatedAt: new Date("2026-12-05T05:00:00Z"),
    policy: DEFAULT_POLICY,
    ...over,
  };
}

describe("demand estimation", () => {
  it("estimates a constant demand", () => {
    const d = estimateDemand(
      history(60, () => 10),
      ASOF,
      DEFAULT_POLICY,
    );
    expect(d.dailyDemand).toBeCloseTo(10, 5);
    expect(d.evidence).toBe("adequate");
  });

  it("returns no estimate when there is too little history", () => {
    const d = estimateDemand(
      history(3, () => 10),
      ASOF,
      DEFAULT_POLICY,
    );
    expect(d.dailyDemand).toBeNull();
    expect(d.evidence).toBe("insufficient");
  });

  it("returns no estimate when there is no history at all", () => {
    expect(estimateDemand([], ASOF, DEFAULT_POLICY).dailyDemand).toBeNull();
  });

  it("does not read stockout-censored days as zero demand", () => {
    const obs = [
      ...history(40, () => 10),
      ...history(10, () => 0, "censored").map((o) => ({ ...o, day: addDays(o.day, -60) })),
    ];
    const d = estimateDemand(obs, ASOF, DEFAULT_POLICY);
    expect(d.dailyDemand).toBeCloseTo(10, 5);
    expect(d.censoredDays).toBe(10);
  });

  it("does not read missing days as zero demand and reports them", () => {
    const obs = history(60, () => 10).filter((_, i) => i < 20 || i > 29);
    const d = estimateDemand(obs, ASOF, DEFAULT_POLICY);
    expect(d.dailyDemand).toBeCloseTo(10, 5);
    expect(d.missingDays).toBe(10);
  });

  it("keeps true zero demand as zero", () => {
    const d = estimateDemand(
      history(30, () => 0),
      ASOF,
      DEFAULT_POLICY,
    );
    expect(d.dailyDemand).toBe(0);
    expect(d.dailyStdDev).toBe(0);
  });

  it("follows a surge instead of lagging behind it", () => {
    const obs = history(60, (i) => (i >= 50 ? 20 : 10));
    const d = estimateDemand(obs, ASOF, DEFAULT_POLICY);
    expect(d.trend.direction).toBe("rising");
    expect(d.dailyDemand).toBeCloseTo(20, 5);
  });

  it("downgrades evidence when much of the window is censored", () => {
    const obs = [
      ...history(30, () => 10),
      ...history(20, () => 0, "censored").map((o) => ({ ...o, day: addDays(o.day, -30) })),
    ];
    expect(estimateDemand(obs, ASOF, DEFAULT_POLICY).evidence).toBe("limited");
  });
});

describe("inventory projection", () => {
  it("depletes at stock divided by demand", () => {
    const r = projectInventory({
      asOf: ASOF,
      batches: [{ id: 1, expiryDate: "2099-01-01", units: 100 }],
      supplies: [],
      cumulativeDemand: (t) => 10 * t,
      horizonDays: 28,
    });
    expect(r.stockoutDay).toBeCloseTo(10, 5);
    expect(r.unmetUnits).toBeCloseTo(180, 5);
  });

  it("reports no stockout when stock lasts the horizon", () => {
    const r = projectInventory({
      asOf: ASOF,
      batches: [{ id: 1, expiryDate: "2099-01-01", units: 1000 }],
      supplies: [],
      cumulativeDemand: (t) => 10 * t,
      horizonDays: 28,
    });
    expect(r.stockoutDay).toBeNull();
    expect(r.unmetUnits).toBe(0);
  });

  it("loses units that expire before they can be used", () => {
    const r = projectInventory({
      asOf: ASOF,
      batches: [{ id: 1, expiryDate: addDays(ASOF, 4), units: 100 }], // 5 usable days x 10/day leaves 50
      supplies: [],
      cumulativeDemand: (t) => 10 * t,
      horizonDays: 10,
    });
    expect(r.expiryLosses[0]).toMatchObject({ units: 50, day: 5 });
  });

  it("uses a batch through its expiry date but not after", () => {
    const r = projectInventory({
      asOf: ASOF,
      batches: [{ id: 1, expiryDate: ASOF, units: 100 }],
      supplies: [],
      cumulativeDemand: (t) => 10 * t,
      horizonDays: 3,
    });
    expect(r.endBalances[0]).toBe(90);
    expect(r.endBalances[1]).toBe(0);
  });

  it("consumes the earliest-expiring batch first", () => {
    const r = projectInventory({
      asOf: ASOF,
      batches: [
        { id: "late", expiryDate: "2099-01-01", units: 50 },
        { id: "early", expiryDate: addDays(ASOF, 6), units: 50 },
      ],
      supplies: [],
      cumulativeDemand: (t) => 10 * t,
      horizonDays: 10,
    });
    expect(r.expiryLosses).toHaveLength(0);
  });

  it("adds supply on its arrival day", () => {
    const r = projectInventory({
      asOf: ASOF,
      batches: [{ id: 1, expiryDate: "2099-01-01", units: 50 }],
      supplies: [{ quantity: 100, arrivalDay: 3 }],
      cumulativeDemand: (t) => 10 * t,
      horizonDays: 28,
    });
    expect(r.stockoutDay).toBeCloseTo(15, 5);
  });

  it("never lets the balance go negative", () => {
    const r = projectInventory({
      asOf: ASOF,
      batches: [{ id: 1, expiryDate: "2099-01-01", units: 5 }],
      supplies: [],
      cumulativeDemand: (t) => 10 * t,
      horizonDays: 10,
    });
    expect(Math.min(...r.endBalances)).toBeGreaterThanOrEqual(0);
  });
});

describe("stockout assessment", () => {
  it("flags a stockout with expected and pessimistic timing", () => {
    const a = assessStockout(
      input({
        batches: [batch({ onHand: 100 })],
        observations: history(60, (i) => 10 + (i % 3) - 1),
      }),
    );
    expect(a.stockoutInDays).toBeCloseTo(10, 0);
    expect(a.pessimisticStockoutInDays).not.toBeNull();
    expect(a.pessimisticStockoutInDays!).toBeLessThanOrEqual(a.stockoutInDays!);
    expect(a.severity).not.toBe("none");
  });

  it("says no stockout is projected when stock outlasts the horizon", () => {
    const a = assessStockout(input({ batches: [batch({ onHand: 5000 })] }));
    expect(a.noStockoutWithinHorizon).toBe(true);
    expect(a.stockoutInDays).toBeNull();
    expect(a.pessimisticStockoutInDays).toBeNull();
    expect(a.severity).toBe("none");
  });

  it("handles zero demand without invalid values", () => {
    const a = assessStockout(
      input({ observations: history(30, () => 0), batches: [batch({ onHand: 10 })] }),
    );
    expect(a.demand.dailyDemand).toBe(0);
    expect(a.noStockoutWithinHorizon).toBe(true);
    expect(Number.isFinite(a.safetyStock!)).toBe(true);
    expect(a.severity).toBe("none");
  });

  it("reports unknown severity rather than inventing a forecast without evidence", () => {
    const a = assessStockout(input({ observations: history(3, () => 10) }));
    expect(a.severity).toBe("unknown");
    expect(a.stockoutInDays).toBeNull();
    expect(a.procurementDeadline).toBeNull();
  });

  it("excludes reserved, quarantined, expired, and held stock from usable units", () => {
    const a = assessStockout(
      input({
        batches: [
          batch({ id: 1, onHand: 100, reserved: 30, quarantined: 10 }),
          batch({ id: 2, onHand: 50, expiryDate: addDays(ASOF, -1) }),
          batch({ id: 3, onHand: 40, status: "quarantined" }),
          batch({ id: 4, onHand: 20, status: "recalled" }),
        ],
      }),
    );
    expect(a.stock).toEqual({
      physical: 210,
      usable: 60,
      reserved: 30,
      quarantined: 10,
      expired: 50,
      held: 60,
    });
  });

  it("counts only confirmed, not-overdue orders as incoming supply", () => {
    const a = assessStockout(
      input({
        batches: [batch({ onHand: 50 })],
        orders: [
          { id: 1, quantity: 200, expectedOn: addDays(ASOF, 3), status: "confirmed" },
          { id: 2, quantity: 300, expectedOn: addDays(ASOF, 3), status: "delayed" },
          { id: 3, quantity: 400, expectedOn: addDays(ASOF, -2), status: "confirmed" },
          { id: 4, quantity: 500, expectedOn: addDays(ASOF, 3), status: "cancelled" },
        ],
      }),
    );
    expect(a.incoming.countedUnits).toBe(200);
    expect(a.incoming.excluded.map((e) => e.orderId).sort()).toEqual([2, 3]);
  });

  it("does not mask a stockout that happens before late supply arrives", () => {
    const a = assessStockout(
      input({
        batches: [batch({ onHand: 50 })],
        orders: [{ id: 1, quantity: 500, expectedOn: addDays(ASOF, 17), status: "confirmed" }],
      }),
    );
    expect(a.stockoutInDays).toBeCloseTo(5, 0);
  });

  it("raises tier-1 severity one level", () => {
    const tier2 = assessStockout(input({ tier: 2, batches: [batch({ onHand: 200 })] }));
    const tier1 = assessStockout(input({ tier: 1, batches: [batch({ onHand: 200 })] }));
    const order = ["none", "low", "moderate", "high", "critical"];
    expect(order.indexOf(tier1.severity)).toBe(order.indexOf(tier2.severity) + 1);
  });

  it("rolls stale inventory forward and ignores receipts it cannot confirm", () => {
    const fresh = assessStockout(input({ batches: [batch({ onHand: 200 })] }));
    const stale = assessStockout(
      input({
        batches: [batch({ onHand: 200 })],
        inventoryUpdatedAt: new Date("2026-11-25T06:00:00Z"),
        orders: [{ id: 1, quantity: 1000, expectedOn: addDays(ASOF, 2), status: "confirmed" }],
      }),
    );
    expect(stale.freshness.state).toBe("stale");
    expect(stale.stockoutInDays!).toBeLessThan(fresh.stockoutInDays!);
    expect(stale.incoming.countedUnits).toBe(0);
  });

  it("separates safety stock, reorder point, and usable stock", () => {
    const a = assessStockout(input({ tier: 1 }));
    expect(a.safetyStock!).toBeGreaterThanOrEqual(7 * 10 - 1e-6);
    expect(a.reorderPoint!).toBeGreaterThan(a.safetyStock!);
  });

  it("gives a procurement deadline that is missed when the lead time is too long", () => {
    const a = assessStockout(input({ batches: [batch({ onHand: 100 })], leadTimeDays: 14 }));
    expect(a.procurementDeadline?.state).toBe("window_missed");
  });
});

describe("intervention deadline", () => {
  const base = { approvalHours: 4, dispatchPrepHours: 4, deliveryHours: 6, bufferHours: 12 };
  it("counts each component once", () => {
    const d = interventionDeadline({ ...base, hoursToPessimisticStockout: 126 }, DEFAULT_POLICY);
    expect(d.requiredHours).toBe(26);
    expect(d.hoursRemaining).toBe(100);
    expect(d.state).toBe("sufficient_window");
  });
  it("classifies action soon, immediate, and missed", () => {
    expect(
      interventionDeadline({ ...base, hoursToPessimisticStockout: 26 + 48 }, DEFAULT_POLICY).state,
    ).toBe("action_soon");
    expect(
      interventionDeadline({ ...base, hoursToPessimisticStockout: 26 + 10 }, DEFAULT_POLICY).state,
    ).toBe("immediate");
    expect(
      interventionDeadline({ ...base, hoursToPessimisticStockout: 26 }, DEFAULT_POLICY).state,
    ).toBe("immediate");
    expect(
      interventionDeadline({ ...base, hoursToPessimisticStockout: 25.9 }, DEFAULT_POLICY).state,
    ).toBe("window_missed");
  });
  it("is unavailable without a stockout estimate", () => {
    expect(
      interventionDeadline({ ...base, hoursToPessimisticStockout: null }, DEFAULT_POLICY).state,
    ).toBe("unavailable");
  });
});
