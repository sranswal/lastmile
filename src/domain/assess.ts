import { diffDays } from "../lib/dates";
import { interventionDeadline, type Deadline } from "./deadline";
import { adaptDemand } from "./adaptive";
import { estimateDemand, type DemandEstimate, type Observation } from "./demand";
import type { Policy, Tier } from "./policy";
import { projectInventory, type ProjectionBatch, type ProjectionSupply } from "./projection";

export interface BatchRecord {
  id: number;
  batchNumber?: string;
  unitCost?: number | null;
  expiryDate: string;
  status: "active" | "quarantined" | "recalled" | "damaged";
  onHand: number;
  reserved: number;
  quarantined: number;
}

export interface OrderRecord {
  id: number;
  quantity: number;
  expectedOn: string;
  status: "confirmed" | "delayed" | "received" | "cancelled";
}

export type Severity = "critical" | "high" | "moderate" | "low" | "none" | "unknown";

export interface StockSummary {
  /** Everything physically present, including held and expired stock. */
  physical: number;
  /** Active, unexpired units not reserved or quarantined. This is what the facility can dispense or transfer from. */
  usable: number;
  reserved: number;
  quarantined: number;
  expired: number;
  /** Units in batches that are quarantined, recalled, or damaged as a whole. */
  held: number;
}

export interface IncomingSummary {
  countedUnits: number;
  /** `orderId` is a purchase order id, or a transfer id when `source` is "transfer". */
  counted: {
    source?: "order" | "transfer";
    orderId: number | string;
    quantity: number;
    arrivalDay: number;
  }[];
  excluded: { orderId: number | string; quantity: number; reason: string }[];
}

export interface Assessment {
  policyVersion: string;
  asOf: string;
  tier: Tier;
  demand: DemandEstimate;
  stock: StockSummary;
  incoming: IncomingSummary;
  freshness: {
    state: "fresh" | "stale" | "unknown";
    ageHours: number | null;
    rolledForwardDays: number;
  };
  leadTimeDays: number;
  leadTimeAssumed: boolean;
  safetyStock: number | null;
  /** Units at which procurement should already be triggered: expected lead-time demand plus safety stock. */
  reorderPoint: number | null;
  /** Expected days of cover from the as-of day, or null when none is projected within the horizon. */
  stockoutInDays: number | null;
  /** Pessimistic (roughly P10) days to stockout, or null when none within the horizon. */
  pessimisticStockoutInDays: number | null;
  noStockoutWithinHorizon: boolean;
  safetyStockBreachDay: number | null;
  expectedUnmetUnits: number | null;
  pessimisticUnmetUnits: number | null;
  expiryLossUnits: number | null;
  severity: Severity;
  /** Deadline for the procurement path. Transfer deadlines use route times and are computed with donor discovery. */
  procurementDeadline: Deadline | null;
  projection: { day: number; expected: number; pessimistic: number }[];
  notes: string[];
}

export interface AssessInput {
  asOf: string;
  now: Date;
  tier: Tier;
  observations: Observation[];
  batches: BatchRecord[];
  orders: OrderRecord[];
  /** Approved transfers still on their way to this facility. Proposals are never passed here. */
  incomingTransfers?: { id: string; quantity: number; expectedOn: string }[];
  leadTimeDays: number | null;
  inventoryUpdatedAt: Date | null;
  policy: Policy;
}

const HOURS_PER_DAY = 24;

export function summarizeStock(batches: BatchRecord[], asOf: string): StockSummary {
  let physical = 0;
  let usable = 0;
  let reserved = 0;
  let quarantined = 0;
  let expired = 0;
  let held = 0;
  for (const b of batches) {
    physical += b.onHand;
    if (b.status !== "active") {
      held += b.onHand;
    } else if (b.expiryDate < asOf) {
      expired += b.onHand;
    } else {
      reserved += b.reserved;
      quarantined += b.quarantined;
      usable += Math.max(0, b.onHand - b.reserved - b.quarantined);
    }
  }
  return { physical, usable, reserved, quarantined, expired, held };
}

function escalate(s: Severity): Severity {
  return s === "low" ? "moderate" : s === "moderate" ? "high" : s === "high" ? "critical" : s;
}

/**
 * Forecasts and flags a potential stockout for one facility and medicine.
 *
 * Supply counted: confirmed orders expected today or later. Delayed, overdue, cancelled, and
 * received orders are not counted, and proposed transfers are never counted. If inventory data is
 * stale, expected demand since the last report is deducted first and no receipts are assumed.
 */
export function assessStockout(input: AssessInput): Assessment {
  const { policy, asOf } = input;
  const tierPolicy = policy.tiers[input.tier];
  const notes: string[] = [];
  const weighted = estimateDemand(input.observations, asOf, policy);
  const demand: DemandEstimate =
    policy.demandModel === "adaptive"
      ? adaptDemand(weighted, input.observations, asOf, policy)
      : weighted;
  const stock = summarizeStock(input.batches, asOf);

  const leadTimeAssumed = input.leadTimeDays === null;
  const leadTimeDays = input.leadTimeDays ?? policy.defaultLeadTimeDays;
  if (leadTimeAssumed)
    notes.push(`No supplier lead time on record; assuming ${leadTimeDays} days.`);

  const ageHours = input.inventoryUpdatedAt
    ? (input.now.getTime() - input.inventoryUpdatedAt.getTime()) / 3_600_000
    : null;
  const freshnessState =
    ageHours === null ? "unknown" : ageHours > policy.staleAfterHours ? "stale" : "fresh";
  const rolledForwardDays =
    freshnessState === "stale" && input.inventoryUpdatedAt
      ? Math.min(
          60,
          Math.max(0, diffDays(input.inventoryUpdatedAt.toISOString().slice(0, 10), asOf)),
        )
      : 0;
  if (freshnessState === "stale") {
    notes.push(
      `Inventory was last reported ${Math.round((ageHours ?? 0) / HOURS_PER_DAY)} days ago. Expected demand since then has been deducted and no receipts are assumed.`,
    );
  } else if (freshnessState === "unknown") {
    notes.push("Inventory report time is unknown.");
  }

  const incoming: IncomingSummary = { countedUnits: 0, counted: [], excluded: [] };
  const supplies: ProjectionSupply[] = [];
  for (const o of input.orders) {
    if (o.status === "received" || o.status === "cancelled") continue;
    if (o.status === "delayed") {
      incoming.excluded.push({
        orderId: o.id,
        quantity: o.quantity,
        reason: "Delayed with no reliable arrival date",
      });
      continue;
    }
    const arrivalDay = diffDays(asOf, o.expectedOn);
    if (arrivalDay < 0) {
      incoming.excluded.push({
        orderId: o.id,
        quantity: o.quantity,
        reason: "Overdue: expected date has passed without receipt",
      });
      continue;
    }
    if (freshnessState === "stale" && rolledForwardDays > 0) {
      incoming.excluded.push({
        orderId: o.id,
        quantity: o.quantity,
        reason: "Receipt status unknown because the inventory report is stale",
      });
      continue;
    }
    incoming.counted.push({ orderId: o.id, quantity: o.quantity, arrivalDay });
    incoming.countedUnits += o.quantity;
    supplies.push({ quantity: o.quantity, arrivalDay });
  }
  for (const tr of input.incomingTransfers ?? []) {
    if (tr.quantity <= 0) continue;
    // A late shipment is still physically on its way, so it counts from today rather than being dropped.
    const arrivalDay = Math.max(0, diffDays(asOf, tr.expectedOn));
    incoming.counted.push({
      source: "transfer",
      orderId: tr.id,
      quantity: tr.quantity,
      arrivalDay,
    });
    incoming.countedUnits += tr.quantity;
    supplies.push({ quantity: tr.quantity, arrivalDay });
  }

  const base = {
    policyVersion: policy.version,
    asOf,
    tier: input.tier,
    demand,
    stock,
    incoming,
    freshness: { state: freshnessState, ageHours, rolledForwardDays } as Assessment["freshness"],
    leadTimeDays,
    leadTimeAssumed,
  };

  if (demand.dailyDemand === null || demand.dailyStdDev === null) {
    notes.push(...demand.notes);
    return {
      ...base,
      safetyStock: null,
      reorderPoint: null,
      stockoutInDays: null,
      pessimisticStockoutInDays: null,
      noStockoutWithinHorizon: false,
      safetyStockBreachDay: null,
      expectedUnmetUnits: null,
      pessimisticUnmetUnits: null,
      expiryLossUnits: null,
      severity: "unknown",
      procurementDeadline: null,
      projection: [],
      notes,
    };
  }

  const lambda = demand.dailyDemand;
  const sigma = demand.dailyStdDev;
  const safetyStock = Math.max(
    tierPolicy.z * sigma * Math.sqrt(leadTimeDays),
    tierPolicy.minCoverDays * lambda,
  );
  const reorderPoint = lambda * leadTimeDays + safetyStock;

  const batches: ProjectionBatch[] = input.batches
    .filter((b) => b.status === "active")
    .map((b) => ({
      id: b.id,
      expiryDate: b.expiryDate,
      units: Math.max(0, b.onHand - b.reserved - b.quarantined),
    }));

  const horizon = policy.horizonDays;
  const expected = projectInventory({
    asOf,
    batches,
    supplies,
    cumulativeDemand: (t) => lambda * t,
    horizonDays: horizon,
    elapsedDays: rolledForwardDays,
  });
  // Normal approximation of the 90th percentile of cumulative demand, so depletion is reached at
  // about the 10th percentile of stockout time. Not a calibrated probability.
  const pessimistic = projectInventory({
    asOf,
    batches,
    supplies,
    cumulativeDemand: (t) => lambda * t + policy.pessimisticZ * sigma * Math.sqrt(t),
    horizonDays: horizon,
    elapsedDays: rolledForwardDays,
  });

  const safetyBreach = expected.endBalances.findIndex((b) => b < safetyStock);
  const stockoutInDays = expected.stockoutDay === null ? null : Math.max(0, expected.stockoutDay);
  const pessimisticStockoutInDays =
    pessimistic.stockoutDay === null ? null : Math.max(0, pessimistic.stockoutDay);
  const noStockoutWithinHorizon = expected.stockoutDay === null && pessimistic.stockoutDay === null;

  let severity: Severity = "none";
  if (pessimisticStockoutInDays !== null) {
    const d = pessimisticStockoutInDays;
    severity =
      d <= policy.severityDays.critical
        ? "critical"
        : d <= policy.severityDays.high
          ? "high"
          : d <= policy.severityDays.moderate
            ? "moderate"
            : "low";
  } else if (safetyBreach >= 0) {
    severity = "low";
  }
  if (input.tier === 1 && severity !== "none") severity = escalate(severity);

  const nowOffsetHours = (input.now.getTime() - Date.parse(`${asOf}T00:00:00Z`)) / 3_600_000;
  const hoursToPessimisticStockout =
    pessimisticStockoutInDays === null
      ? null
      : Math.max(0, pessimisticStockoutInDays * HOURS_PER_DAY - nowOffsetHours);
  const procurementDeadline =
    severity === "none" || noStockoutWithinHorizon
      ? null
      : interventionDeadline(
          {
            hoursToPessimisticStockout,
            approvalHours: policy.approvalHours,
            dispatchPrepHours: 0,
            deliveryHours: leadTimeDays * HOURS_PER_DAY,
            bufferHours: tierPolicy.bufferHours,
          },
          policy,
        );

  notes.push(...demand.notes);
  if (stock.expired > 0)
    notes.push(`${stock.expired} expired unit(s) are excluded from usable stock.`);
  if (stock.held > 0)
    notes.push(`${stock.held} unit(s) in quarantined, recalled, or damaged batches are excluded.`);
  if (incoming.excluded.length > 0)
    notes.push(`${incoming.excluded.length} order(s) are not counted as incoming supply.`);

  const projection = expected.endBalances.map((e, day) => ({
    day,
    expected: e,
    pessimistic: pessimistic.endBalances[day] ?? 0,
  }));

  return {
    ...base,
    safetyStock,
    reorderPoint,
    stockoutInDays,
    pessimisticStockoutInDays,
    noStockoutWithinHorizon,
    safetyStockBreachDay: safetyBreach >= 0 ? safetyBreach : null,
    expectedUnmetUnits: expected.unmetUnits,
    pessimisticUnmetUnits: pessimistic.unmetUnits,
    expiryLossUnits: expected.expiryLosses.reduce((s, l) => s + l.units, 0),
    severity,
    procurementDeadline,
    projection,
    notes,
  };
}
