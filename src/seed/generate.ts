import { addDays, dayOfWeek } from "../lib/dates";
import {
  FACILITIES,
  MEDICINES,
  SUPPLIERS,
  SUPPLIER_LEAD_DAYS,
  type FacilitySpec,
  type MedicineSpec,
} from "./catalogue";
import { gaussian, hashString, mulberry32 } from "./rng";
import {
  FACILITY_STALE_DAYS,
  PAIR_PROFILES,
  ROUTE_OVERRIDES,
  type PairProfile,
  type RouteOverride,
} from "./scenarios";

export const HISTORY_DAYS = 120;

/** Everything that distinguishes one simulated network from another. The generator logic is shared. */
export interface NetworkDefinition {
  facilities: FacilitySpec[];
  medicines: MedicineSpec[];
  suppliers: { code: string; name: string }[];
  /** Supplier, lead time, and unit cost for each medicine (by catalogue position). */
  supplierItem: (
    m: MedicineSpec,
    index: number,
  ) => { supplierCode: string; leadTimeDays: number; unitCost: number };
  profiles: Record<string, PairProfile>;
  staleDays: Record<string, number>;
  routeOverrides: Record<string, RouteOverride>;
  historyDays: number;
  /** Day offsets of routine replenishment receipts after the opening stock. */
  receiptOffsets: number[];
  /** Demand patterns that apply to a medicine at every facility; pair profiles override them. */
  medicineProfiles?: Record<string, PairProfile>;
  /** Prefix stripped from facility codes when numbering purchase orders. */
  codePrefix: string;
  /** Transport cost for a route of schematic distance dist, in the network's currency. */
  routeCost: (dist: number) => number;
}

export interface SeedBatch {
  facilityCode: string;
  medicineCode: string;
  batchNumber: string;
  expiryDate: string;
  status: "active" | "quarantined" | "recalled" | "damaged";
  unitCost: number;
}

export interface SeedMovement {
  facilityCode: string;
  medicineCode: string;
  batchNumber: string;
  kind: "receipt" | "consumption";
  /** Positive for receipts, negative for consumption. */
  delta: number;
  day: string;
}

export interface SeedConsumption {
  facilityCode: string;
  medicineCode: string;
  day: string;
  quantity: number;
  status: "observed" | "censored";
}

export interface SeedPurchaseOrder {
  poNumber: string;
  facilityCode: string;
  medicineCode: string;
  supplierCode: string;
  quantity: number;
  unitCost: number;
  orderedOn: string;
  expectedOn: string;
  status: "confirmed" | "delayed";
}

export interface SeedRoute {
  from: string;
  to: string;
  hours: number;
  cost: number;
  coldChain: boolean;
  available: boolean;
  note: string | null;
}

export interface SeedData {
  seed: number;
  anchorDate: string;
  facilities: (FacilitySpec & { inventoryUpdatedAt: string })[];
  medicines: MedicineSpec[];
  suppliers: { code: string; name: string }[];
  supplierItems: {
    supplierCode: string;
    medicineCode: string;
    leadTimeDays: number;
    unitCost: number;
  }[];
  routes: SeedRoute[];
  batches: SeedBatch[];
  movements: SeedMovement[];
  consumption: SeedConsumption[];
  purchaseOrders: SeedPurchaseOrder[];
}

const DOW_FACTOR = [0.7, 1.05, 1.05, 1.05, 1.05, 1.05, 0.8];

/** Seasonal demand: a smooth cycle around 1 that peaks at peakOff. */
function seasonFactor(profile: PairProfile, off: number): number {
  const s = profile.seasonal;
  if (!s) return 1;
  return 1 + s.amplitude * Math.cos((2 * Math.PI * (off - s.peakOff)) / s.periodDays);
}

function trendFactor(profile: PairProfile, off: number): number {
  if (!profile.surge) return 1;
  const { startOff, multiplier } = profile.surge;
  if (off < startOff) return 1;
  return 1 + (multiplier - 1) * Math.min(1, (off - startOff + 1) / 7);
}

interface Receipt {
  off: number;
  qty: number;
  expiryOff: number;
  status: SeedBatch["status"];
  noConsume: boolean;
}

interface SimBatch {
  receipt: Receipt;
  number: string;
  remaining: number;
  expiryDate: string;
}

interface SimOutput {
  batches: SimBatch[];
  consumption: SeedConsumption[];
  movements: SeedMovement[];
  stock: number;
}

function simulate(args: {
  anchor: string;
  facilityCode: string;
  medicineCode: string;
  receipts: Receipt[];
  demand: Map<number, number>;
  firstOff: number;
  lastOff: number;
  missing: [number, number][];
}): SimOutput {
  const { anchor, receipts, demand, firstOff, lastOff } = args;
  const batches: SimBatch[] = [];
  const consumption: SeedConsumption[] = [];
  const movements: SeedMovement[] = [];
  const sorted = [...receipts].sort((a, b) => a.off - b.off);
  let counter = 0;

  for (let off = firstOff; off <= lastOff; off++) {
    const day = addDays(anchor, off);
    for (const r of sorted.filter((x) => x.off === off)) {
      const compact = day.replace(/-/g, "").slice(2);
      const number = `${args.medicineCode}-${compact}-${++counter}`;
      batches.push({
        receipt: r,
        number,
        remaining: r.qty,
        expiryDate: addDays(anchor, r.expiryOff),
      });
      movements.push({
        facilityCode: args.facilityCode,
        medicineCode: args.medicineCode,
        batchNumber: number,
        kind: "receipt",
        delta: r.qty,
        day,
      });
    }
    const wanted = demand.get(off) ?? 0;
    const usable = batches
      .filter(
        (b) =>
          !b.receipt.noConsume &&
          b.receipt.status === "active" &&
          b.expiryDate >= day &&
          b.remaining > 0,
      )
      .sort((a, b) => (a.expiryDate < b.expiryDate ? -1 : a.expiryDate > b.expiryDate ? 1 : 0));
    const available = usable.reduce((s, b) => s + b.remaining, 0);
    let toIssue = Math.min(wanted, available);
    const issued = toIssue;
    for (const b of usable) {
      if (toIssue === 0) break;
      const take = Math.min(b.remaining, toIssue);
      b.remaining -= take;
      toIssue -= take;
      movements.push({
        facilityCode: args.facilityCode,
        medicineCode: args.medicineCode,
        batchNumber: b.number,
        kind: "consumption",
        delta: -take,
        day,
      });
    }
    // Zero stock at the start of the day, or demand that exceeded stock, hides true demand.
    const censored = available === 0 || issued < wanted;
    const isMissing = args.missing.some(([from, to]) => off >= from && off <= to);
    if (!isMissing) {
      consumption.push({
        facilityCode: args.facilityCode,
        medicineCode: args.medicineCode,
        day,
        quantity: issued,
        status: censored ? "censored" : "observed",
      });
    }
  }
  const lastDay = addDays(anchor, lastOff);
  const stock = batches
    .filter((b) => !b.receipt.noConsume && b.receipt.status === "active" && b.expiryDate >= lastDay)
    .reduce((s, b) => s + b.remaining, 0);
  return { batches, consumption, movements, stock };
}

function generatePair(
  def: NetworkDefinition,
  seed: number,
  anchor: string,
  fac: FacilitySpec,
  med: MedicineSpec,
  staleDays: number,
  supplierCode: string,
  leadTimeDays: number,
) {
  const key = `${fac.code}:${med.code}`;
  const profile: PairProfile = { ...def.medicineProfiles?.[med.code], ...def.profiles[key] };
  const rng = mulberry32(hashString(`${seed}:${key}`));
  const base = Math.max(1, med.dhDaily * fac.scale);
  const history = def.historyDays;
  const firstOff = profile.firstOff ?? -history;
  const lastOff = -1 - staleDays;

  // The random stream is consumed in a fixed order so profiles never shift other pairs' data.
  const demand = new Map<number, number>();
  // Intermittent use (a medicine dispensed on only some days) draws from its own stream, so pairs
  // without it consume the main stream exactly as before.
  const sparse = profile.intermittent
    ? mulberry32(hashString(`${seed}:${key}:intermittent`))
    : null;
  for (let off = -history; off <= -1; off++) {
    const mean =
      base *
      DOW_FACTOR[dayOfWeek(addDays(anchor, off))]! *
      trendFactor(profile, off) *
      seasonFactor(profile, off);
    const noise = gaussian(rng) * Math.sqrt(mean) * 0.8;
    let q = Math.max(0, Math.round(mean + noise));
    if (sparse) {
      const share = profile.intermittent!.activeShare;
      q = sparse() < share ? Math.max(1, Math.round(q / share)) : 0;
    }
    demand.set(off, q);
  }
  const defaultCover = 30 + Math.floor(rng() * 30);
  const poDraw = rng();
  const poQtyDraw = rng();
  const poOffDraw = rng();
  const poOrderedDraw = rng();

  const shelf = med.shelfLifeDays;
  const mk = (off: number, qty: number): Receipt => ({
    off,
    qty,
    expiryOff: off + shelf,
    status: "active",
    noConsume: false,
  });

  // Scenarios with an explicit cover target tune the monthly receipt (day -30) so stock can sit well
  // below the routine level; other pairs tune a receipt a few days before their last record.
  const explicitTarget = profile.targetCoverDays !== undefined;
  const tuneOff = explicitTarget ? Math.min(lastOff - 4, -30) : lastOff - 4;

  const receipts: Receipt[] = [mk(firstOff, Math.round((profile.initialCoverDays ?? 40) * base))];
  for (const off of def.receiptOffsets) {
    if (off <= firstOff + 10) continue;
    if (explicitTarget && off === tuneOff) continue;
    const override = profile.receiptOverrides?.[off];
    if (override === null) continue;
    receipts.push(mk(override ?? off, Math.round(30 * base * 1.12)));
  }
  for (const x of profile.extraBatches ?? []) {
    receipts.push({
      off: x.off,
      qty: x.qty,
      expiryOff: x.expiryOff,
      status: x.status ?? "active",
      noConsume: x.noConsume ?? false,
    });
  }

  // Latest receipt is sized so that stock at the anchor matches the scenario's target cover.
  const missing = profile.missing ?? [];
  const before = simulate({
    anchor,
    facilityCode: fac.code,
    medicineCode: med.code,
    receipts,
    demand,
    firstOff,
    lastOff: tuneOff - 1,
    missing,
  });
  let after = 0;
  for (let off = tuneOff; off <= lastOff; off++) after += demand.get(off) ?? 0;
  const rate = base * trendFactor(profile, lastOff);
  const target = Math.round((profile.targetCoverDays ?? defaultCover) * rate);
  const tuneQty = profile.tuningQty ?? Math.max(0, Math.round(target - before.stock + after));
  if (tuneQty > 0 && tuneOff > firstOff) {
    receipts.push({
      off: tuneOff,
      qty: tuneQty,
      expiryOff: profile.tuningExpiryOff ?? tuneOff + shelf,
      status: "active",
      noConsume: false,
    });
  }
  const result = simulate({
    anchor,
    facilityCode: fac.code,
    medicineCode: med.code,
    receipts,
    demand,
    firstOff,
    lastOff,
    missing,
  });

  const batches: SeedBatch[] = result.batches.map((b) => ({
    facilityCode: fac.code,
    medicineCode: med.code,
    batchNumber: b.number,
    expiryDate: b.expiryDate,
    status: b.receipt.status,
    unitCost: med.unitCost,
  }));

  // Open orders: routine pattern unless the scenario sets or removes one.
  let po: SeedPurchaseOrder | null = null;
  const poSpec =
    profile.po !== undefined
      ? profile.po
      : poDraw < 0.35
        ? {
            qty: Math.round(base * (20 + poQtyDraw * 15)),
            expectedOff: 3 + Math.floor(poOffDraw * 14),
            status: "confirmed" as const,
          }
        : null;
  if (poSpec) {
    po = {
      poNumber: `${def.codePrefix}PO-${fac.code.replace(def.codePrefix, "")}-${med.code}-1`,
      facilityCode: fac.code,
      medicineCode: med.code,
      supplierCode,
      quantity: poSpec.qty,
      unitCost: med.unitCost,
      orderedOn: addDays(anchor, poSpec.expectedOff - leadTimeDays - Math.floor(poOrderedDraw * 2)),
      expectedOn: addDays(anchor, poSpec.expectedOff),
      status: poSpec.status,
    };
  }
  return { batches, movements: result.movements, consumption: result.consumption, po };
}

function buildRoutes(def: NetworkDefinition): SeedRoute[] {
  const routes: SeedRoute[] = [];
  for (const a of def.facilities) {
    for (const b of def.facilities) {
      if (a.code === b.code) continue;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const hub = a.type === "regional_warehouse" || b.type === "regional_warehouse";
      if (!hub && dist > 45) continue;
      const override = def.routeOverrides[`${a.code}>${b.code}`];
      routes.push({
        from: a.code,
        to: b.code,
        hours: Math.round((1 + dist * 0.11 + (override?.extraHours ?? 0)) * 10) / 10,
        cost: def.routeCost(dist),
        coldChain: a.type !== "primary_health_centre" && b.type !== "primary_health_centre",
        available: override?.available ?? true,
        note: override?.note ?? null,
      });
    }
  }
  return routes;
}

/** The original fictional network. Its seeds 20260101, 777, and 4242 are the benchmark fixtures. */
export const NORTHFIELD: NetworkDefinition = {
  facilities: FACILITIES,
  medicines: MEDICINES,
  suppliers: SUPPLIERS,
  supplierItem: (m, i) => {
    const leadOverrides: Record<string, number> = { OXY: 10, INS: 11 };
    const supplierCode =
      m.storage === "cold_chain" ? "SIM-SUP-C" : i % 2 === 0 ? "SIM-SUP-A" : "SIM-SUP-B";
    const leadTimeDays =
      leadOverrides[m.code] ?? SUPPLIER_LEAD_DAYS[supplierCode]! + (hashString(m.code) % 4) - 1;
    return { supplierCode, leadTimeDays, unitCost: m.unitCost };
  },
  profiles: PAIR_PROFILES,
  staleDays: FACILITY_STALE_DAYS,
  routeOverrides: ROUTE_OVERRIDES,
  historyDays: HISTORY_DAYS,
  receiptOffsets: [-90, -60, -30],
  codePrefix: "SIM-",
  routeCost: (dist) => Math.round(35 + dist * 2.6),
};

/**
 * Builds a whole simulated network in memory. Pure and deterministic for a given definition,
 * seed, and anchor date. Without a definition it builds the original network, unchanged.
 */
export function generateNetwork(
  seed: number,
  anchorDate: string,
  def: NetworkDefinition = NORTHFIELD,
): SeedData {
  const supplierItems = def.medicines.map((m, i) => ({
    medicineCode: m.code,
    ...def.supplierItem(m, i),
  }));

  const batches: SeedBatch[] = [];
  const movements: SeedMovement[] = [];
  const consumption: SeedConsumption[] = [];
  const purchaseOrders: SeedPurchaseOrder[] = [];

  for (const fac of def.facilities) {
    const staleDays = def.staleDays[fac.code] ?? 0;
    for (const med of def.medicines) {
      if (!med.carriedBy.includes(fac.type)) continue;
      const item = supplierItems.find((s) => s.medicineCode === med.code)!;
      const r = generatePair(
        def,
        seed,
        anchorDate,
        fac,
        med,
        staleDays,
        item.supplierCode,
        item.leadTimeDays,
      );
      batches.push(...r.batches);
      movements.push(...r.movements);
      consumption.push(...r.consumption);
      if (r.po) purchaseOrders.push(r.po);
    }
  }

  return {
    seed,
    anchorDate,
    facilities: def.facilities.map((f) => ({
      ...f,
      inventoryUpdatedAt: `${addDays(anchorDate, -(def.staleDays[f.code] ?? 0))}T06:00:00Z`,
    })),
    medicines: def.medicines,
    suppliers: def.suppliers,
    supplierItems: supplierItems.map((s) => ({
      supplierCode: s.supplierCode,
      medicineCode: s.medicineCode,
      leadTimeDays: s.leadTimeDays,
      unitCost: s.unitCost,
    })),
    routes: buildRoutes(def),
    batches,
    movements,
    consumption,
    purchaseOrders,
  };
}
