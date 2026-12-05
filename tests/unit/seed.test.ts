import { describe, expect, it } from "vitest";
import { generateNetwork } from "../../src/seed/generate";
import { addDays } from "../../src/lib/dates";

const ANCHOR = "2026-12-01";
const data = generateNetwork(20260101, ANCHOR);
const bkey = (f: string, m: string, b: string) => `${f}|${m}|${b}`;

describe("simulated network generator", () => {
  it("is deterministic for the same seed and anchor", () => {
    const again = generateNetwork(20260101, ANCHOR);
    expect(again).toEqual(data);
  });

  it("changes when the seed changes", () => {
    const other = generateNetwork(7, ANCHOR);
    expect(other.consumption).not.toEqual(data.consumption);
  });

  it("builds the intended network composition", () => {
    const count = (type: string) => data.facilities.filter((f) => f.type === type).length;
    expect(data.facilities).toHaveLength(12);
    expect(count("regional_warehouse")).toBe(1);
    expect(count("district_hospital")).toBe(1);
    expect(count("sub_district_hospital")).toBe(2);
    expect(count("community_health_centre")).toBe(3);
    expect(count("primary_health_centre")).toBe(5);
    expect(data.medicines).toHaveLength(20);
    expect(data.facilities.every((f) => f.code.startsWith("SIM-"))).toBe(true);
  });

  it("never lets a batch balance go negative at any point in the ledger", () => {
    const running = new Map<string, number>();
    const ordered = [...data.movements].sort((a, b) =>
      a.day < b.day ? -1 : a.day > b.day ? 1 : b.delta - a.delta,
    );
    for (const m of ordered) {
      const k = bkey(m.facilityCode, m.medicineCode, m.batchNumber);
      const next = (running.get(k) ?? 0) + m.delta;
      expect(next).toBeGreaterThanOrEqual(0);
      running.set(k, next);
    }
  });

  it("keeps consumption records consistent with ledger consumption", () => {
    const ledger = new Map<string, number>();
    for (const m of data.movements) {
      if (m.kind !== "consumption") continue;
      const k = `${m.facilityCode}|${m.medicineCode}|${m.day}`;
      ledger.set(k, (ledger.get(k) ?? 0) - m.delta);
    }
    for (const c of data.consumption) {
      expect(c.quantity).toBe(ledger.get(`${c.facilityCode}|${c.medicineCode}|${c.day}`) ?? 0);
    }
  });

  it("marks stockout days as censored and keeps true zero demand observed", () => {
    const pcm = data.consumption.filter(
      (c) => c.facilityCode === "SIM-PHC2" && c.medicineCode === "PCM",
    );
    expect(pcm.filter((c) => c.status === "censored").length).toBeGreaterThanOrEqual(5);
    expect(data.consumption.some((c) => c.status === "observed" && c.quantity === 0)).toBe(true);
  });

  it("includes data gaps as missing days rather than zero rows", () => {
    const rows = data.consumption.filter(
      (c) => c.facilityCode === "SIM-SDH1" && c.medicineCode === "MET",
    );
    const days = new Set(rows.map((r) => r.day));
    for (let off = -45; off <= -36; off++) expect(days.has(addDays(ANCHOR, off))).toBe(false);
    expect(days.has(addDays(ANCHOR, -35))).toBe(true);
  });

  it("holds expired and quarantined batches that consumption never touched", () => {
    const expired = data.batches.find(
      (b) => b.facilityCode === "SIM-CHC1" && b.medicineCode === "PCM" && b.expiryDate < ANCHOR,
    );
    expect(expired).toBeDefined();
    const held = data.batches.find((b) => b.status === "quarantined");
    expect(held).toBeDefined();
    for (const b of [expired!, held!]) {
      const consumed = data.movements.filter(
        (m) =>
          m.kind === "consumption" &&
          m.batchNumber === b.batchNumber &&
          m.facilityCode === b.facilityCode,
      );
      expect(consumed).toHaveLength(0);
    }
  });

  it("reports a stale facility with older inventory timestamps and no recent records", () => {
    const stale = data.facilities.find((f) => f.code === "SIM-PHC5")!;
    expect(stale.inventoryUpdatedAt < `${addDays(ANCHOR, -15)}T00:00:00Z`).toBe(true);
    const latest = data.consumption
      .filter((c) => c.facilityCode === "SIM-PHC5")
      .map((c) => c.day)
      .sort()
      .pop()!;
    expect(latest < addDays(ANCHOR, -15)).toBe(true);
  });

  it("limits history for a newly stocked medicine", () => {
    const rows = data.consumption.filter(
      (c) => c.facilityCode === "SIM-PHC1" && c.medicineCode === "FEF",
    );
    expect(rows.length).toBeLessThanOrEqual(6);
  });

  it("only counts confirmed or delayed orders and includes a delayed one", () => {
    expect(data.purchaseOrders.some((p) => p.status === "delayed")).toBe(true);
    expect(data.purchaseOrders.every((p) => p.quantity > 0)).toBe(true);
  });

  it("includes a closed route and a slowed route", () => {
    expect(data.routes.some((r) => !r.available)).toBe(true);
    const slowed = data.routes.find((r) => r.from === "SIM-HUB" && r.to === "SIM-CHC3")!;
    const normal = data.routes.find((r) => r.from === "SIM-HUB" && r.to === "SIM-CHC1")!;
    expect(slowed.note).toBe("Road works");
    expect(normal.note).toBeNull();
  });
});
