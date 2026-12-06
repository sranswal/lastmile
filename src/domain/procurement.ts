import type { Assessment } from "./assess";
import type { Policy, Tier } from "./policy";
import { projectInventory } from "./projection";
import type { RecipientPlan } from "./redistribution";

/*
 * Procurement recommendations (order-up-to policy).
 *
 *   inventory position = usable stock + confirmed incoming supply (orders and approved transfers)
 *   target position    = expected demand over (lead time + review period) + safety stock
 *   order quantity     = target position - inventory position, plus units expected to expire unused
 *
 * Proposed transfers are not counted as supply. Instead every recommendation shows two
 * quantities: what to order if the proposed transfers are approved, and what to order if they are
 * not. Redistribution is preferred when it arrives before the stockout; procurement covers what
 * redistribution cannot.
 */

export interface SupplierOption {
  supplierId: string;
  supplierName: string;
  leadTimeDays: number;
  /** Null when the price is not known. */
  unitCost: number | null;
}

export type Urgency = "emergency" | "order_now" | "order_soon" | "planned";

export interface ProcurementRecommendation {
  tier: Tier;
  urgency: Urgency;
  /** Units to order assuming the proposed transfers are approved. */
  quantity: number;
  /** Units to order if none of the proposed transfers go ahead. */
  quantityWithoutTransfers: number;
  proposedTransferUnits: number;
  supplier: SupplierOption | null;
  estimatedCost: number | null;
  reorderPoint: number;
  inventoryPosition: number;
  targetPosition: number;
  /** Days from today by which the order must be placed, or null when it is already late. */
  latestOrderInDays: number | null;
  /** Days from today until a normal order would arrive. */
  arrivalInDays: number;
  /** Pessimistic unmet units before a normal order could arrive, after proposed transfers. */
  shortfallBeforeArrival: number;
  reasons: string[];
}

export function recommendProcurement(input: {
  assessment: Assessment;
  plan: RecipientPlan | undefined;
  suppliers: SupplierOption[];
  policy: Policy;
  /** Units already requested on purchase orders awaiting confirmation. Not counted as supply, but not re-recommended. */
  requestedUnits?: number;
}): ProcurementRecommendation | null {
  const { assessment: a, policy } = input;
  const lambda = a.demand.dailyDemand;
  const sigma = a.demand.dailyStdDev;
  if (
    lambda === null ||
    sigma === null ||
    a.safetyStock === null ||
    a.reorderPoint === null ||
    lambda === 0
  )
    return null;

  const supplier = chooseSupplier(input.suppliers, a.pessimisticStockoutInDays, policy);
  const leadDays = supplier?.leadTimeDays ?? a.leadTimeDays;
  const approvalDays = policy.approvalHours / 24;
  const arrivalInDays = leadDays + approvalDays;
  const transferUnits = input.plan?.proposals.reduce((s, p) => s + p.quantity, 0) ?? 0;

  const expiryLoss = a.expiryLossUnits ?? 0;
  const inventoryPosition = a.stock.usable + a.incoming.countedUnits - expiryLoss;
  const targetPosition = lambda * (leadDays + policy.reviewPeriodDays) + a.safetyStock;
  const requested = input.requestedUnits ?? 0;
  const without = Math.max(0, Math.ceil(targetPosition - inventoryPosition - requested));
  const withTransfers = Math.max(
    0,
    Math.ceil(targetPosition - inventoryPosition - transferUnits - requested),
  );

  // Pessimistic projection including proposed transfers, to see whether stock lasts until a normal order arrives.
  const extra = (input.plan?.proposals ?? []).map((p) => ({
    quantity: p.quantity,
    arrivalDay: Math.ceil(p.timing.totalHours / 24),
  }));
  const pess = projectInventory({
    asOf: a.asOf,
    batches: [
      { id: "usable", expiryDate: "9999-12-31", units: Math.max(0, a.stock.usable - expiryLoss) },
    ],
    supplies: [
      ...a.incoming.counted.map((c) => ({ quantity: c.quantity, arrivalDay: c.arrivalDay })),
      ...extra,
    ],
    cumulativeDemand: (t) => lambda * t + policy.pessimisticZ * sigma * Math.sqrt(t),
    horizonDays: Math.max(policy.horizonDays, Math.ceil(arrivalInDays) + 1),
    elapsedDays: a.freshness.rolledForwardDays,
  });
  const arrivalDay = Math.ceil(arrivalInDays);
  const shortfallBeforeArrival = pessShortfall(pess.endBalances, lambda, sigma, policy, arrivalDay);
  const breachDay = pess.endBalances.findIndex((b) => b < a.safetyStock!);
  const latestOrderInDays = breachDay < 0 ? null : breachDay - arrivalInDays;

  if (without === 0 && withTransfers === 0 && breachDay < 0) return null;
  if (withTransfers === 0 && shortfallBeforeArrival === 0 && breachDay < 0) return null;

  let urgency: Urgency;
  const reasons: string[] = [];
  if (shortfallBeforeArrival > 0) {
    urgency = "emergency";
    reasons.push(
      `A normal order arrives in about ${arrivalInDays.toFixed(1)} days, after the projected stockout. About ${Math.round(shortfallBeforeArrival)} units of demand would go unmet first, even with the proposed transfers. An emergency supply route is needed.`,
    );
  } else if (latestOrderInDays !== null && latestOrderInDays <= 0) {
    urgency = "order_now";
    reasons.push("Stock falls below safety stock before a normal order would arrive. Order now.");
  } else if (latestOrderInDays !== null && latestOrderInDays <= 7) {
    urgency = "order_soon";
    reasons.push(
      `Order within ${latestOrderInDays.toFixed(1)} days to arrive before stock falls below safety stock.`,
    );
  } else {
    urgency = "planned";
    reasons.push("Inventory position is below the order-up-to target; order in the normal cycle.");
  }
  if (inventoryPosition <= a.reorderPoint)
    reasons.push(
      `Inventory position ${Math.round(inventoryPosition)} is at or below the reorder point ${Math.round(a.reorderPoint)}.`,
    );
  if (transferUnits > 0) {
    reasons.push(
      `${transferUnits} units are proposed for transfer and are not yet counted as supply. If they are approved, order ${withTransfers}; if not, order ${without}.`,
    );
  }
  if (requested > 0)
    reasons.push(`${requested} units are already requested on orders awaiting confirmation.`);
  if (expiryLoss > 0)
    reasons.push(
      `${Math.round(expiryLoss)} units on hand are expected to expire unused and are not counted.`,
    );
  if (!supplier)
    reasons.push("No supplier is on record for this medicine; lead time is the policy default.");
  if (a.demand.evidence !== "adequate")
    reasons.push(`Demand evidence is ${a.demand.evidence}; review the quantity before ordering.`);

  const quantity =
    withTransfers > 0
      ? withTransfers
      : urgency === "emergency"
        ? Math.max(withTransfers, Math.ceil(shortfallBeforeArrival))
        : 0;
  if (quantity === 0 && without === 0) return null;
  return {
    tier: a.tier,
    urgency,
    quantity,
    quantityWithoutTransfers: without,
    proposedTransferUnits: transferUnits,
    supplier,
    estimatedCost: supplier && supplier.unitCost !== null ? quantity * supplier.unitCost : null,
    reorderPoint: a.reorderPoint,
    inventoryPosition,
    targetPosition,
    latestOrderInDays,
    arrivalInDays,
    shortfallBeforeArrival,
    reasons,
  };
}

function pessShortfall(
  endBalances: number[],
  lambda: number,
  sigma: number,
  policy: Policy,
  arrivalDay: number,
): number {
  // Pessimistic unmet demand accrues on days with zero balance; approximate it from the same demand curve.
  let unmet = 0;
  for (let d = 0; d < Math.min(arrivalDay, endBalances.length); d++) {
    if ((endBalances[d] ?? 0) <= 0) {
      const z = policy.pessimisticZ;
      unmet += lambda + z * sigma * (Math.sqrt(d + 1) - Math.sqrt(d));
    }
  }
  return unmet;
}

/** Cheapest supplier that can deliver before the pessimistic stockout, else the fastest. Ties by name. */
export function chooseSupplier(
  options: SupplierOption[],
  pessimisticStockoutInDays: number | null,
  policy: Policy,
): SupplierOption | null {
  if (options.length === 0) return null;
  const approvalDays = policy.approvalHours / 24;
  const inTime = options.filter(
    (o) =>
      pessimisticStockoutInDays === null ||
      o.leadTimeDays + approvalDays <= pessimisticStockoutInDays,
  );
  const pool = inTime.length > 0 ? inTime : options;
  return [...pool].sort((a, b) =>
    inTime.length > 0
      ? (a.unitCost ?? Infinity) - (b.unitCost ?? Infinity) ||
        a.leadTimeDays - b.leadTimeDays ||
        a.supplierName.localeCompare(b.supplierName)
      : a.leadTimeDays - b.leadTimeDays ||
        (a.unitCost ?? Infinity) - (b.unitCost ?? Infinity) ||
        a.supplierName.localeCompare(b.supplierName),
  )[0]!;
}
