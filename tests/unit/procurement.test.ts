import { describe, expect, it } from "vitest";
import { assessStockout, type BatchRecord, type OrderRecord } from "../../src/domain/assess";
import { DEFAULT_POLICY } from "../../src/domain/policy";
import {
  chooseSupplier,
  recommendProcurement,
  type SupplierOption,
} from "../../src/domain/procurement";
import type { RecipientPlan, TransferProposal } from "../../src/domain/redistribution";
import { addDays } from "../../src/lib/dates";

const ASOF = "2026-12-05";
const NOW = new Date("2026-12-05T06:00:00Z");
const supplier = (over: Partial<SupplierOption> = {}): SupplierOption => ({
  supplierId: "s1",
  supplierName: "Supplier A",
  leadTimeDays: 7,
  unitCost: 2,
  ...over,
});

function assess(
  onHand: number,
  opts: { orders?: OrderRecord[]; lambda?: number; batches?: BatchRecord[] } = {},
) {
  const lambda = opts.lambda ?? 10;
  return assessStockout({
    asOf: ASOF,
    now: NOW,
    tier: 2,
    observations: Array.from({ length: 60 }, (_, i) => ({
      day: addDays(ASOF, -60 + i),
      quantity: lambda + ((i % 3) - 1),
      status: "observed" as const,
    })),
    batches: opts.batches ?? [
      { id: 1, expiryDate: "2099-01-01", status: "active", onHand, reserved: 0, quarantined: 0 },
    ],
    orders: opts.orders ?? [],
    leadTimeDays: 7,
    inventoryUpdatedAt: new Date("2026-12-05T05:00:00Z"),
    policy: DEFAULT_POLICY,
  });
}

const planWith = (quantity: number, hours = 10): RecipientPlan =>
  ({
    proposals: [{ quantity, timing: { totalHours: hours } } as unknown as TransferProposal],
  }) as unknown as RecipientPlan;

describe("procurement recommendations", () => {
  it("orders up to lead time plus cycle plus safety stock", () => {
    const a = assess(150);
    const r = recommendProcurement({
      assessment: a,
      plan: undefined,
      suppliers: [supplier()],
      policy: DEFAULT_POLICY,
    })!;
    const target = a.demand.dailyDemand! * (7 + DEFAULT_POLICY.reviewPeriodDays) + a.safetyStock!;
    expect(r.quantity).toBe(Math.ceil(target - 150));
    expect(r.estimatedCost).toBeCloseTo(r.quantity * 2, 6);
  });

  it("recommends nothing when stock covers the target", () => {
    expect(
      recommendProcurement({
        assessment: assess(5000),
        plan: undefined,
        suppliers: [supplier()],
        policy: DEFAULT_POLICY,
      }),
    ).toBeNull();
  });

  it("counts confirmed orders, so it does not order twice", () => {
    const withOrder = assess(150, {
      orders: [{ id: 1, quantity: 100, expectedOn: addDays(ASOF, 3), status: "confirmed" }],
    });
    const without = assess(150);
    const a = recommendProcurement({
      assessment: withOrder,
      plan: undefined,
      suppliers: [supplier()],
      policy: DEFAULT_POLICY,
    })!;
    const b = recommendProcurement({
      assessment: without,
      plan: undefined,
      suppliers: [supplier()],
      policy: DEFAULT_POLICY,
    })!;
    expect(b.quantity - a.quantity).toBe(100);
  });

  it("does not treat a delayed order as supply", () => {
    const delayed = assess(150, {
      orders: [{ id: 1, quantity: 300, expectedOn: addDays(ASOF, 3), status: "delayed" }],
    });
    const base = assess(150);
    const a = recommendProcurement({
      assessment: delayed,
      plan: undefined,
      suppliers: [supplier()],
      policy: DEFAULT_POLICY,
    })!;
    const b = recommendProcurement({
      assessment: base,
      plan: undefined,
      suppliers: [supplier()],
      policy: DEFAULT_POLICY,
    })!;
    expect(a.quantity).toBe(b.quantity);
  });

  it("shows both quantities when transfers are proposed and never double counts them", () => {
    const a = assess(150);
    const r = recommendProcurement({
      assessment: a,
      plan: planWith(100),
      suppliers: [supplier()],
      policy: DEFAULT_POLICY,
    })!;
    expect(r.quantityWithoutTransfers - r.quantity).toBe(100);
    expect(r.proposedTransferUnits).toBe(100);
  });

  it("subtracts units already requested", () => {
    const a = assess(150);
    const base = recommendProcurement({
      assessment: a,
      plan: undefined,
      suppliers: [supplier()],
      policy: DEFAULT_POLICY,
    })!;
    const r = recommendProcurement({
      assessment: a,
      plan: undefined,
      suppliers: [supplier()],
      policy: DEFAULT_POLICY,
      requestedUnits: 50,
    })!;
    expect(base.quantity - r.quantity).toBe(50);
  });

  it("flags an emergency when normal supply arrives after the stockout", () => {
    const r = recommendProcurement({
      assessment: assess(20),
      plan: undefined,
      suppliers: [supplier({ leadTimeDays: 10 })],
      policy: DEFAULT_POLICY,
    })!;
    expect(r.urgency).toBe("emergency");
    expect(r.shortfallBeforeArrival).toBeGreaterThan(0);
    expect(r.latestOrderInDays!).toBeLessThan(0);
  });

  it("is not an emergency when a timely transfer covers the gap", () => {
    const r = recommendProcurement({
      assessment: assess(20),
      plan: planWith(400, 10),
      suppliers: [supplier({ leadTimeDays: 10 })],
      policy: DEFAULT_POLICY,
    });
    expect(r?.urgency).not.toBe("emergency");
  });

  it("excludes stock expected to expire unused from the inventory position", () => {
    const fresh = assess(0, {
      batches: [
        {
          id: 1,
          expiryDate: "2099-01-01",
          status: "active",
          onHand: 200,
          reserved: 0,
          quarantined: 0,
        },
      ],
    });
    const expiring = assess(0, {
      batches: [
        {
          id: 1,
          expiryDate: addDays(ASOF, 5),
          status: "active",
          onHand: 200,
          reserved: 0,
          quarantined: 0,
        },
      ],
    });
    const a = recommendProcurement({
      assessment: fresh,
      plan: undefined,
      suppliers: [supplier()],
      policy: DEFAULT_POLICY,
    })!;
    const b = recommendProcurement({
      assessment: expiring,
      plan: undefined,
      suppliers: [supplier()],
      policy: DEFAULT_POLICY,
    })!;
    expect(b.quantity).toBeGreaterThan(a.quantity);
  });

  it("makes no recommendation without a demand estimate", () => {
    const thin = assessStockout({
      ...{
        asOf: ASOF,
        now: NOW,
        tier: 2 as const,
        observations: [],
        batches: [],
        orders: [],
        leadTimeDays: 7,
        inventoryUpdatedAt: NOW,
        policy: DEFAULT_POLICY,
      },
    });
    expect(
      recommendProcurement({
        assessment: thin,
        plan: undefined,
        suppliers: [supplier()],
        policy: DEFAULT_POLICY,
      }),
    ).toBeNull();
  });
});

describe("supplier choice", () => {
  const cheapSlow = supplier({ supplierId: "a", supplierName: "A", leadTimeDays: 12, unitCost: 1 });
  const fastDear = supplier({ supplierId: "b", supplierName: "B", leadTimeDays: 3, unitCost: 3 });
  it("takes the cheapest supplier that arrives before the stockout", () => {
    expect(chooseSupplier([cheapSlow, fastDear], 20, DEFAULT_POLICY)!.supplierId).toBe("a");
  });
  it("takes the fastest when none arrives in time", () => {
    expect(chooseSupplier([cheapSlow, fastDear], 2, DEFAULT_POLICY)!.supplierId).toBe("b");
  });
  it("returns null without suppliers", () => {
    expect(chooseSupplier([], 5, DEFAULT_POLICY)).toBeNull();
  });
});
