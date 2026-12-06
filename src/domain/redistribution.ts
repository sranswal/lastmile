import { addDays, diffDays } from "../lib/dates";
import type { Assessment, BatchRecord } from "./assess";
import { interventionDeadline, type Deadline } from "./deadline";
import type { Policy, Tier } from "./policy";
import { priorityWeight, type Priority } from "./priority";
import { projectInventory, type ProjectionResult, type ProjectionSupply } from "./projection";

/*
 * Constraint-aware redistribution.
 *
 * Method: a deterministic, priority-ordered greedy heuristic. It is NOT an optimizer and makes no
 * claim of global optimality. Every proposal passes the same constraint checks (assessTransfer)
 * that are used to size it, so nothing is presented that the checks reject.
 *
 * Proposed transfers are never counted as supply anywhere else: a proposal only becomes supply
 * once it is approved and reserved.
 */

export interface RouteRecord {
  fromFacilityId: string;
  toFacilityId: string;
  hours: number;
  /** Null when the transport cost is not known. */
  cost: number | null;
  coldChain: boolean;
  available: boolean;
  note: string | null;
}

export interface MedicineRef {
  id: string;
  code: string;
  name: string;
  substance: string;
  strength: string;
  form: string;
  unit: string;
  tier: Tier;
  storage: "ambient" | "cold_chain";
}

export interface FacilityRef {
  id: string;
  code: string;
  name: string;
}

/** One facility's position for one medicine. */
export interface Party {
  facility: FacilityRef;
  medicine: MedicineRef;
  assessment: Assessment;
  batches: BatchRecord[];
}

/**
 * How shortages are queued and donors chosen. Every strategy applies the same hard checks (donor
 * safety stock, shelf life, route and cold chain, recipient use before expiry); they differ only in
 * ordering, so they can be compared fairly.
 *   lastmile         priority order (criticality, urgency, access); best outcome, then fastest arrival
 *   fcfs             shortages in queue order (facility code), first useful donor in list order
 *   nearest          priority order; the useful donor with the shortest transit
 *   largest_surplus  priority order; the useful donor able to release the most units
 *   marginal         network-wide: the transfer that removes the most criticality-weighted unmet
 *                    demand goes first, sized to the shortfall; safety stock is topped up afterwards
 *   portfolio        builds the marginal and priority plans and keeps the one with less weighted
 *                    unmet demand (then fewer stockout days, then lower transport cost)
 * "lastmile" is the original priority heuristic, kept as a named baseline.
 */
export type AllocationStrategy =
  "lastmile" | "fcfs" | "nearest" | "largest_surplus" | "marginal" | "portfolio";

export interface PlanInput {
  asOf: string;
  now: Date;
  policy: Policy;
  parties: Party[];
  routes: RouteRecord[];
  /** Defaults to the LASTMILE strategy. */
  allocation?: AllocationStrategy;
}

export type RejectionCode =
  | "donor_demand_unknown"
  | "donor_inventory_stale"
  | "donor_no_stock"
  | "donor_safety_stock"
  | "no_route"
  | "route_unavailable"
  | "cold_chain_unsupported"
  | "arrives_beyond_horizon"
  | "no_eligible_batch"
  | "recipient_cannot_consume_before_expiry"
  | "no_benefit"
  | "incompatible_formulation";

/**
 * Whether a rejection is likely to change on its own. Temporary reasons clear with new data or a
 * reopened route; current-state reasons depend on today's stock and demand; structural reasons
 * need a change to the network itself (a new route, a cold-chain vehicle) or are permanent.
 */
export const REJECTION_NATURE: Record<
  RejectionCode,
  { nature: "temporary" | "current_state" | "structural"; label: string; resolve: string }
> = {
  donor_demand_unknown: {
    nature: "temporary",
    label: "Donor demand unknown",
    resolve: "Record consumption history at the donor.",
  },
  donor_inventory_stale: {
    nature: "temporary",
    label: "Donor inventory stale",
    resolve: "Update the donor's stock count.",
  },
  donor_no_stock: {
    nature: "current_state",
    label: "No usable stock",
    resolve: "None while the donor holds no usable stock.",
  },
  donor_safety_stock: {
    nature: "current_state",
    label: "Would breach donor safety stock",
    resolve: "Changes as the donor's stock and demand change.",
  },
  no_route: {
    nature: "structural",
    label: "No route",
    resolve: "Add a transport route between the facilities.",
  },
  route_unavailable: {
    nature: "temporary",
    label: "Route closed",
    resolve: "Reopen the route when it is passable.",
  },
  cold_chain_unsupported: {
    nature: "structural",
    label: "Cold chain not supported",
    resolve: "Use a cold-chain capable route.",
  },
  arrives_beyond_horizon: {
    nature: "structural",
    label: "Arrives beyond horizon",
    resolve: "Only a faster route would help.",
  },
  no_eligible_batch: {
    nature: "current_state",
    label: "No batch with enough shelf life",
    resolve: "Depends on the donor's batches.",
  },
  recipient_cannot_consume_before_expiry: {
    nature: "current_state",
    label: "Recipient could not use it before expiry",
    resolve: "Depends on the recipient's demand.",
  },
  no_benefit: {
    nature: "current_state",
    label: "No benefit",
    resolve: "A transfer would arrive too late or too small to help.",
  },
  incompatible_formulation: {
    nature: "structural",
    label: "Incompatible formulation",
    resolve: "Different strength or form; never substituted.",
  },
};

export interface Check {
  id: string;
  label: string;
  passed: boolean;
  /** A failed hard check blocks the proposal. A failed advisory check is shown but does not. */
  hard: boolean;
  detail: string;
}

export interface TransferLine {
  batchId: number;
  batchNumber: string | null;
  expiryDate: string;
  quantity: number;
}

export type Outcome =
  | "prevents_stockout"
  | "delays_stockout"
  | "reduces_shortfall"
  | "restores_safety_stock"
  /** Moves stock the donor would otherwise lose to expiry to a facility that can use it in time. */
  | "rescues_expiring_stock";

export interface ProjectionSummary {
  /** Day offset of the stockout, or null when none occurs within the horizon. */
  stockoutDay: number | null;
  unmetUnits: number;
  minBalance: number;
  endBalances: number[];
}

export interface TransferProposal {
  id: string;
  medicine: MedicineRef;
  donor: FacilityRef;
  recipient: FacilityRef;
  lines: TransferLine[];
  quantity: number;
  route: { hours: number; cost: number | null; note: string | null };
  timing: {
    approvalHours: number;
    dispatchPrepHours: number;
    transitHours: number;
    totalHours: number;
    arrivalAt: Date;
    deadline: Deadline;
  };
  outcome: Outcome;
  /** True only when the pessimistic projection shows no stockout within the horizon after this transfer. */
  preventsStockout: boolean;
  recipientBefore: { expected: ProjectionSummary; pessimistic: ProjectionSummary };
  recipientAfter: { expected: ProjectionSummary; pessimistic: ProjectionSummary };
  donorBefore: ProjectionSummary & { safetyStock: number };
  donorAfter: ProjectionSummary & { safetyStock: number };
  checks: Check[];
  rationale: string[];
  estimatedCost: { transport: number | null; stockValue: number | null };
}

export interface DonorDecision {
  donor: FacilityRef;
  status: "selected" | "alternative" | "rejected";
  code: RejectionCode | "selected" | "not_needed";
  detail: string;
  /** Units the donor could contribute, when it was feasible. */
  feasibleUnits?: number;
}

export interface RecipientPlan {
  recipient: FacilityRef;
  medicine: MedicineRef;
  priority: Priority;
  needUnits: number;
  proposals: TransferProposal[];
  decisions: DonorDecision[];
  residual: {
    needUnits: number;
    expected: ProjectionSummary;
    pessimistic: ProjectionSummary;
  };
  /** Present when the stockout cannot be prevented by any feasible transfer. */
  limitation: string | null;
}

export interface RedistributionPlan {
  policyVersion: string;
  asOf: string;
  solver: { method: string; status: "heuristic"; note: string };
  recipients: RecipientPlan[];
  /** Strategy that produced the plan, and the candidates compared when several were built. */
  strategy?: AllocationStrategy;
  selection?: { strategy: AllocationStrategy; objective: PlanObjective }[];
}

/** Planning objective, lower is better, compared in this order. */
export interface PlanObjective {
  /** Sum over shortages of criticality weight x pessimistic unmet units / daily demand. */
  weightedUnmetDays: number;
  /** Facility-medicine days at zero stock in the pessimistic projections. */
  stockoutDays: number;
  /** Known transport cost of the proposed transfers. */
  transportCost: number;
  transfers: number;
}

const HOURS = 24;
/** Furthest look-ahead, in days, when checking that a recipient uses transferred stock before it expires. */
const EXPIRY_CHECK_MAX_DAYS = 365;

interface Ctx {
  asOf: string;
  now: Date;
  policy: Policy;
  nowOffsetHours: number;
}

type Removals = Map<number, number>;

function usableUnits(b: BatchRecord): number {
  return b.status === "active" ? Math.max(0, b.onHand - b.reserved - b.quarantined) : 0;
}

function project(
  ctx: Ctx,
  party: Party,
  opts: {
    pessimistic: boolean;
    removals?: Removals;
    extraSupplies?: ProjectionSupply[];
    horizonDays?: number;
  },
): ProjectionResult {
  const a = party.assessment;
  const lambda = a.demand.dailyDemand ?? 0;
  const sigma = a.demand.dailyStdDev ?? 0;
  const z = ctx.policy.pessimisticZ;
  return projectInventory({
    asOf: ctx.asOf,
    batches: party.batches
      .filter((b) => b.status === "active")
      .map((b) => ({
        id: b.id,
        expiryDate: b.expiryDate,
        units: Math.max(0, usableUnits(b) - (opts.removals?.get(b.id) ?? 0)),
      })),
    supplies: [
      ...a.incoming.counted.map((c) => ({ quantity: c.quantity, arrivalDay: c.arrivalDay })),
      ...(opts.extraSupplies ?? []),
    ],
    cumulativeDemand: opts.pessimistic
      ? (t) => lambda * t + z * sigma * Math.sqrt(t)
      : (t) => lambda * t,
    horizonDays: opts.horizonDays ?? ctx.policy.horizonDays,
    elapsedDays: a.freshness.rolledForwardDays,
  });
}

function summarize(r: ProjectionResult): ProjectionSummary {
  return {
    stockoutDay: r.stockoutDay === null ? null : Math.max(0, r.stockoutDay),
    unmetUnits: r.unmetUnits,
    minBalance: r.endBalances.length ? Math.min(...r.endBalances) : 0,
    endBalances: r.endBalances,
  };
}

/** Units a recipient needs, beyond what it holds and has confirmed, to cover the horizon plus safety stock. */
export function recipientNeed(a: Assessment, policy: Policy): number {
  if (a.demand.dailyDemand === null || a.safetyStock === null) return 0;
  const need =
    a.demand.dailyDemand * policy.horizonDays +
    a.safetyStock +
    (a.expiryLossUnits ?? 0) -
    a.stock.usable -
    a.incoming.countedUnits;
  return Math.max(0, Math.ceil(need));
}

function hoursToStockout(ctx: Ctx, a: Assessment): number | null {
  return a.pessimisticStockoutInDays === null
    ? null
    : Math.max(0, a.pessimisticStockoutInDays * HOURS - ctx.nowOffsetHours);
}

function findRoute(routes: RouteRecord[], from: string, to: string): RouteRecord | undefined {
  return routes.find((r) => r.fromFacilityId === from && r.toFacilityId === to);
}

interface Transfer {
  donor: Party;
  recipient: Party;
  route: RouteRecord;
  lines: TransferLine[];
  arrivalDay: number;
  arrivalDate: string;
  totalHours: number;
}

function transferSupplies(ctx: Ctx, t: Pick<Transfer, "lines" | "arrivalDay">): ProjectionSupply[] {
  return t.lines.map((l) => ({
    id: `xfer-${l.batchId}`,
    quantity: l.quantity,
    arrivalDay: t.arrivalDay,
    expiryDate: addDays(l.expiryDate, -ctx.policy.expiryBufferDays),
  }));
}

/**
 * The single place where a transfer is checked against the constraints. Used both to size a
 * proposal and to describe it, so a proposal can never carry a check that sizing ignored.
 */
export function assessTransfer(
  ctx: Ctx,
  t: Transfer,
  donorRemovals: Removals,
  recipientExtras: ProjectionSupply[],
) {
  const { donor, recipient, route, lines } = t;
  const donorA = donor.assessment;
  const checks: Check[] = [];

  checks.push({
    id: "same_medicine",
    label: "Same medicine, strength, form, and unit",
    passed: donor.medicine.id === recipient.medicine.id,
    hard: true,
    detail: `${donor.medicine.name} ${donor.medicine.strength} (${donor.medicine.form}, ${donor.medicine.unit})`,
  });

  const batchById = new Map(donor.batches.map((b) => [b.id, b]));
  const minLife = ctx.policy.minShelfLifeAtReceiptDays;
  const badBatch = lines.find((l) => {
    const b = batchById.get(l.batchId);
    return !b || b.status !== "active" || b.expiryDate < addDays(t.arrivalDate, minLife);
  });
  checks.push({
    id: "batch_eligibility",
    label: "Batches active, unexpired, with enough shelf life on arrival",
    passed: !badBatch,
    hard: true,
    detail: badBatch
      ? `Batch ${badBatch.batchNumber ?? badBatch.batchId} is ineligible`
      : `All batches are active and have at least ${minLife} days of shelf life on arrival (${t.arrivalDate})`,
  });

  const overDraw = lines.find((l) => {
    const b = batchById.get(l.batchId);
    return !b || l.quantity > usableUnits(b) - (donorRemovals.get(l.batchId) ?? 0);
  });
  checks.push({
    id: "reservations_respected",
    label: "Only unreserved, unquarantined units are taken",
    passed: !overDraw,
    hard: true,
    detail: "Quantities come from units that are neither reserved for another transfer nor on hold",
  });

  checks.push({
    id: "donor_inventory_current",
    label: "Donor inventory report is current",
    passed: donorA.freshness.state === "fresh",
    hard: true,
    detail: `Donor report is ${donorA.freshness.state}`,
  });

  const route_ok = route.available;
  checks.push({
    id: "route_available",
    label: "Route is open",
    passed: route_ok,
    hard: true,
    detail: route_ok
      ? `${route.hours} h transit${route.note ? ` (${route.note})` : ""}`
      : `Route closed: ${route.note ?? "unavailable"}`,
  });
  const coldOk = donor.medicine.storage !== "cold_chain" || route.coldChain;
  checks.push({
    id: "cold_chain",
    label: "Storage requirements met in transit",
    passed: coldOk,
    hard: true,
    detail:
      donor.medicine.storage === "cold_chain"
        ? route.coldChain
          ? "Cold-chain capable route"
          : "Route is not cold-chain capable"
        : "Ambient storage",
  });

  const donorRemovalsAfter = new Map(donorRemovals);
  for (const l of lines)
    donorRemovalsAfter.set(l.batchId, (donorRemovalsAfter.get(l.batchId) ?? 0) + l.quantity);
  const donorBefore = project(ctx, donor, { pessimistic: true, removals: donorRemovals });
  const donorAfter = project(ctx, donor, { pessimistic: true, removals: donorRemovalsAfter });
  const safety = donorA.safetyStock ?? 0;
  const donorSafe =
    donorAfter.stockoutDay === null && Math.min(...donorAfter.endBalances) >= safety;
  checks.push({
    id: "donor_safety_stock",
    label: "Donor keeps its safety stock under pessimistic demand",
    passed: donorSafe,
    hard: true,
    detail: `Lowest projected donor balance ${Math.round(Math.min(...donorAfter.endBalances))} vs safety stock ${Math.round(safety)}`,
  });

  const supplies = transferSupplies(ctx, t);
  // Look past the planning horizon to each transferred batch's expiry, assuming demand continues at the expected rate.
  const lastUse = Math.max(
    0,
    ...lines.map((l) => diffDays(ctx.asOf, addDays(l.expiryDate, -ctx.policy.expiryBufferDays))),
  );
  const recExpAfter = project(ctx, recipient, {
    pessimistic: false,
    extraSupplies: [...recipientExtras, ...supplies],
    // Long-dated stock is checked over at most a year: expiry beyond that is outside operational planning.
    horizonDays: Math.min(EXPIRY_CHECK_MAX_DAYS, Math.max(ctx.policy.horizonDays, lastUse + 2)),
  });
  const lost = recExpAfter.expiryLosses.filter((l) => String(l.batchId).startsWith("xfer-"));
  checks.push({
    id: "recipient_consumes_before_expiry",
    label: "Recipient can use the units before they expire",
    passed: lost.length === 0,
    hard: true,
    detail:
      lost.length === 0
        ? `Projected FEFO use completes at least ${ctx.policy.expiryBufferDays} days before expiry`
        : `${Math.round(lost.reduce((s, l) => s + l.units, 0))} units would expire unused`,
  });

  checks.push({
    id: "recipient_inventory_current",
    label: "Recipient inventory report is current",
    passed: recipient.assessment.freshness.state === "fresh",
    hard: false,
    detail:
      recipient.assessment.freshness.state === "fresh"
        ? "Recipient report is current"
        : "Recipient's inventory report is stale: its true need may differ from this estimate. Confirm stock before dispatch.",
  });

  const hardPass = checks.every((c) => !c.hard || c.passed);
  return { checks, hardPass, donorBefore, donorAfter, donorRemovalsAfter };
}

function allocateLines(
  eligible: { batch: BatchRecord; units: number }[],
  q: number,
): TransferLine[] {
  const lines: TransferLine[] = [];
  let left = q;
  for (const { batch, units } of eligible) {
    if (left <= 0) break;
    const take = Math.min(units, left);
    if (take > 0)
      lines.push({
        batchId: batch.id,
        batchNumber: batch.batchNumber ?? null,
        expiryDate: batch.expiryDate,
        quantity: take,
      });
    left -= take;
  }
  return lines;
}

type Evaluation =
  | { ok: false; code: RejectionCode; detail: string }
  | { ok: true; transfer: Transfer; quantity: number };

function evaluateDonor(
  ctx: Ctx,
  donor: Party,
  recipient: Party,
  routes: RouteRecord[],
  need: number,
  donorRemovals: Removals,
  recipientExtras: ProjectionSupply[],
): Evaluation {
  const p = ctx.policy;
  if (donor.assessment.demand.dailyDemand === null) {
    return {
      ok: false,
      code: "donor_demand_unknown",
      detail:
        "Donor demand cannot be estimated from its history, so its own needs cannot be protected.",
    };
  }
  if (donor.assessment.freshness.state !== "fresh") {
    return {
      ok: false,
      code: "donor_inventory_stale",
      detail: "Donor's inventory report is stale; its stock cannot be relied on.",
    };
  }
  const route = findRoute(routes, donor.facility.id, recipient.facility.id);
  if (!route)
    return {
      ok: false,
      code: "no_route",
      detail: "No transport route exists between these facilities.",
    };
  if (!route.available)
    return {
      ok: false,
      code: "route_unavailable",
      detail: `Route closed: ${route.note ?? "unavailable"}.`,
    };
  if (donor.medicine.storage === "cold_chain" && !route.coldChain) {
    return {
      ok: false,
      code: "cold_chain_unsupported",
      detail: "This medicine needs cold-chain transport and the route does not provide it.",
    };
  }

  const totalHours = p.approvalHours + p.dispatchPrepHours + route.hours;
  const arrivalHoursFromAsOf = ctx.nowOffsetHours + totalHours;
  const arrivalDay = Math.ceil(arrivalHoursFromAsOf / HOURS);
  const arrivalDate = addDays(ctx.asOf, Math.floor(arrivalHoursFromAsOf / HOURS));
  if (arrivalDay >= p.horizonDays) {
    return {
      ok: false,
      code: "arrives_beyond_horizon",
      detail: `Arrival would be after the ${p.horizonDays}-day planning horizon.`,
    };
  }

  const stocked = donor.batches.filter((b) => usableUnits(b) - (donorRemovals.get(b.id) ?? 0) > 0);
  if (stocked.length === 0)
    return {
      ok: false,
      code: "donor_no_stock",
      detail: "Donor has no usable, unreserved stock of this medicine.",
    };
  const eligible = stocked
    .filter((b) => b.expiryDate >= addDays(arrivalDate, p.minShelfLifeAtReceiptDays))
    .sort((a, b) =>
      a.expiryDate < b.expiryDate ? -1 : a.expiryDate > b.expiryDate ? 1 : a.id - b.id,
    )
    .map((batch) => ({ batch, units: usableUnits(batch) - (donorRemovals.get(batch.id) ?? 0) }));
  if (eligible.length === 0) {
    return {
      ok: false,
      code: "no_eligible_batch",
      detail: `No batch would have ${p.minShelfLifeAtReceiptDays} days of shelf life left on arrival.`,
    };
  }

  const build = (q: number): Transfer => ({
    donor,
    recipient,
    route,
    lines: allocateLines(eligible, q),
    arrivalDay,
    arrivalDate,
    totalHours,
  });
  const feasible = (q: number) =>
    assessTransfer(ctx, build(q), donorRemovals, recipientExtras).hardPass;

  let lo = 0;
  let hi = Math.min(
    need,
    eligible.reduce((s, e) => s + e.units, 0),
  );
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (feasible(mid)) lo = mid;
    else hi = mid - 1;
  }
  if (lo === 0) {
    const probe = assessTransfer(ctx, build(1), donorRemovals, recipientExtras);
    const failed = probe.checks.find((c) => c.hard && !c.passed);
    if (failed?.id === "donor_safety_stock") {
      return {
        ok: false,
        code: "donor_safety_stock",
        detail: `Donor has no surplus beyond its own projected needs and safety stock. ${failed.detail}.`,
      };
    }
    if (failed?.id === "recipient_consumes_before_expiry") {
      return { ok: false, code: "recipient_cannot_consume_before_expiry", detail: failed.detail };
    }
    return {
      ok: false,
      code: "donor_safety_stock",
      detail: failed?.detail ?? "No transferable quantity satisfies the constraints.",
    };
  }
  return { ok: true, transfer: build(lo), quantity: lo };
}

const OUTCOME_RANK: Record<Outcome, number> = {
  prevents_stockout: 3,
  delays_stockout: 2,
  reduces_shortfall: 1,
  restores_safety_stock: 1,
  rescues_expiring_stock: 0,
};

function classify(
  before: ProjectionSummary,
  after: ProjectionSummary,
  safetyBefore: boolean,
): Outcome | null {
  if (before.stockoutDay !== null && after.stockoutDay === null) return "prevents_stockout";
  if (
    before.stockoutDay !== null &&
    after.stockoutDay !== null &&
    after.stockoutDay > before.stockoutDay + 1e-9
  )
    return "delays_stockout";
  if (before.unmetUnits - after.unmetUnits > 1e-9) return "reduces_shortfall";
  if (before.stockoutDay === null && safetyBefore) return "restores_safety_stock";
  return null;
}

const PORTFOLIO: AllocationStrategy[] = ["marginal", "lastmile"];

/**
 * Scores a plan on the deterministic pessimistic projections, over every party with a projected
 * stockout (a party the plan does not serve keeps its unserved shortfall).
 */
export function planObjective(input: PlanInput, plan: RedistributionPlan): PlanObjective {
  const served = new Map(plan.recipients.map((r) => [`${r.recipient.id}|${r.medicine.id}`, r]));
  let weighted = 0;
  let days = 0;
  for (const p of input.parties) {
    const a = p.assessment;
    if (a.pessimisticStockoutInDays === null || !a.demand.dailyDemand) continue;
    const r = served.get(`${p.facility.id}|${p.medicine.id}`);
    const unmet = r ? r.residual.pessimistic.unmetUnits : (a.pessimisticUnmetUnits ?? 0);
    const balances = r
      ? r.residual.pessimistic.endBalances
      : a.projection.map((x) => x.pessimistic);
    weighted += (input.policy.criticalityWeight[p.medicine.tier] * unmet) / a.demand.dailyDemand;
    days += balances.filter((b) => b <= 0).length;
  }
  const proposals = plan.recipients.flatMap((r) => r.proposals);
  return {
    weightedUnmetDays: Math.round(weighted * 100) / 100,
    stockoutDays: days,
    transportCost: proposals.reduce((s, p) => s + (p.route.cost ?? 0), 0),
    transfers: proposals.length,
  };
}

const better = (a: PlanObjective, b: PlanObjective) =>
  a.weightedUnmetDays < b.weightedUnmetDays - 0.01 ||
  (Math.abs(a.weightedUnmetDays - b.weightedUnmetDays) <= 0.01 &&
    (a.stockoutDays < b.stockoutDays ||
      (a.stockoutDays === b.stockoutDays &&
        (a.transportCost < b.transportCost ||
          (a.transportCost === b.transportCost && a.transfers < b.transfers)))));

export function planRedistribution(input: PlanInput): RedistributionPlan {
  if ((input.allocation ?? "portfolio") === "portfolio") {
    const candidates = PORTFOLIO.map((allocation) => {
      const plan = planWith({ ...input, allocation });
      return { allocation, plan, objective: planObjective(input, plan) };
    });
    // Ties keep the earlier candidate, so the order of PORTFOLIO is the deterministic tie-break.
    const best = candidates.reduce((x, y) => (better(y.objective, x.objective) ? y : x));
    return {
      ...best.plan,
      solver: {
        method:
          best.allocation === "marginal"
            ? "Marginal-benefit allocation, chosen after comparing candidate plans"
            : "Priority-ordered greedy heuristic, chosen after comparing candidate plans",
        status: "heuristic",
        note: "Candidate plans are compared on criticality-weighted unmet demand, then stockout days, then transport cost. Feasible and explainable, not proven optimal.",
      },
      selection: candidates.map((c) => ({ strategy: c.allocation, objective: c.objective })),
    };
  }
  return planWith(input);
}

function planWith(input: PlanInput): RedistributionPlan {
  const { policy, asOf, now } = input;
  const strategy = input.allocation ?? "lastmile";
  const nowOffsetHours = (now.getTime() - Date.parse(`${asOf}T00:00:00Z`)) / 3_600_000;
  const ctx: Ctx = { asOf, now, policy, nowOffsetHours };

  const byMedicine = new Map<string, Party[]>();
  const bySubstance = new Map<string, Party[]>();
  for (const party of input.parties) {
    (
      byMedicine.get(party.medicine.id) ??
      byMedicine.set(party.medicine.id, []).get(party.medicine.id)!
    ).push(party);
    (
      bySubstance.get(party.medicine.substance) ??
      bySubstance.set(party.medicine.substance, []).get(party.medicine.substance)!
    ).push(party);
  }

  const recipientsOut: RecipientPlan[] = [];

  for (const [, group] of [...byMedicine.entries()].sort((a, b) =>
    a[1][0]!.medicine.code.localeCompare(b[1][0]!.medicine.code),
  )) {
    const removals = new Map<string, Removals>(); // per donor facility
    const removalsFor = (facilityId: string) =>
      removals.get(facilityId) ?? removals.set(facilityId, new Map()).get(facilityId)!;

    const candidates = group
      // Only a predicted stockout justifies moving stock. A safety-stock dip alone is a procurement matter.
      .filter((p) => p.assessment.pessimisticStockoutInDays !== null)
      .map((recipient) => {
        const need = recipientNeed(recipient.assessment, policy);
        const sources = group.filter(
          (d) =>
            d.facility.id !== recipient.facility.id &&
            d.batches.some((b) => usableUnits(b) > 0) &&
            findRoute(input.routes, d.facility.id, recipient.facility.id)?.available,
        );
        const best = sources.length
          ? Math.min(
              ...sources.map(
                (d) => findRoute(input.routes, d.facility.id, recipient.facility.id)!.hours,
              ),
            )
          : null;
        const priority = priorityWeight(
          {
            tier: recipient.medicine.tier,
            pessimisticStockoutInDays: recipient.assessment.pessimisticStockoutInDays,
            feasibleSources: sources.length,
            bestTransitHours: best,
          },
          policy,
        );
        return { recipient, need, priority };
      })
      .filter(
        (c) =>
          c.need > 0 ||
          // The marginal strategy sizes from the projected shortfall, which can exceed the quantity
          // need when confirmed supply arrives after the stockout.
          (strategy === "marginal" && (c.recipient.assessment.pessimisticUnmetUnits ?? 0) > 0.5),
      )
      .sort((a, b) =>
        strategy === "fcfs"
          ? a.recipient.facility.code.localeCompare(b.recipient.facility.code)
          : b.priority.weight - a.priority.weight ||
            (a.recipient.assessment.pessimisticStockoutInDays ?? Infinity) -
              (b.recipient.assessment.pessimisticStockoutInDays ?? Infinity) ||
            a.recipient.facility.code.localeCompare(b.recipient.facility.code),
      );

    type Useful = {
      donor: Party;
      e: Extract<Evaluation, { ok: true }>;
      outcome: Outcome;
      pessAfter: ProjectionSummary;
    };
    interface RState {
      recipient: Party;
      need: number;
      priority: Priority;
      extras: ProjectionSupply[];
      proposals: TransferProposal[];
      decisions: Map<string, DonorDecision>;
      donors: Party[];
      remaining: number;
      stockoutHours: number | null;
      beforeExp: ProjectionSummary;
      beforePess: ProjectionSummary;
      safetyBreached: boolean;
      initialShortfall: number;
    }
    const states: RState[] = candidates.map(({ recipient, need, priority }) => ({
      recipient,
      need,
      priority,
      extras: [],
      proposals: [],
      decisions: new Map(),
      donors: group
        .filter((d) => d.facility.id !== recipient.facility.id)
        .sort((x, y) => x.facility.code.localeCompare(y.facility.code)),
      remaining: need,
      stockoutHours: hoursToStockout(ctx, recipient.assessment),
      beforeExp: summarize(project(ctx, recipient, { pessimistic: false })),
      beforePess: summarize(project(ctx, recipient, { pessimistic: true })),
      safetyBreached: recipient.assessment.safetyStockBreachDay !== null,
      initialShortfall: recipient.assessment.pessimisticUnmetUnits ?? 0,
    }));

    /** Feasible, useful options for one recipient, each sized up to `cap`. Records rejections. */
    const optionsFor = (st: RState, cap: number, only?: Party[]): Useful[] => {
      const evaluated = (only ?? st.donors)
        .filter((d) => !st.proposals.some((p) => p.donor.id === d.facility.id))
        .map((donor) => ({
          donor,
          e: evaluateDonor(
            ctx,
            donor,
            st.recipient,
            input.routes,
            cap,
            removalsFor(donor.facility.id),
            st.extras,
          ),
        }));
      for (const { donor, e } of evaluated) {
        if (!e.ok)
          st.decisions.set(donor.facility.id, {
            donor: donor.facility,
            status: "rejected",
            code: e.code,
            detail: e.detail,
          });
      }
      const useful: Useful[] = [];
      for (const x of evaluated) {
        if (!x.e.ok) continue;
        const pessAfter = summarize(
          project(ctx, st.recipient, {
            pessimistic: true,
            extraSupplies: [...st.extras, ...transferSupplies(ctx, x.e.transfer)],
          }),
        );
        const outcome = classify(st.beforePess, pessAfter, st.safetyBreached);
        if (outcome === null) {
          st.decisions.set(x.donor.facility.id, {
            donor: x.donor.facility,
            status: "rejected",
            code: "no_benefit",
            detail:
              "A feasible transfer would arrive too late or too small to change the recipient's projected shortfall.",
          });
        } else useful.push({ donor: x.donor, e: x.e, outcome, pessAfter });
      }
      return useful;
    };

    /** Turns a chosen option into a proposal and claims its units. */
    const commit = (st: RState, chosen: Useful, selectedBy: string) => {
      const recipient = st.recipient;
      const extras = st.extras;
      const t = chosen.e.transfer;
      const qty = chosen.e.quantity;
      const donorRem = removalsFor(t.donor.facility.id);
      const checked = assessTransfer(ctx, t, donorRem, extras);
      const supplies = transferSupplies(ctx, t);
      const afterExp = summarize(
        project(ctx, recipient, { pessimistic: false, extraSupplies: [...extras, ...supplies] }),
      );
      const afterPess = chosen.pessAfter;
      const stockoutHours = st.stockoutHours;
      const deadline = interventionDeadline(
        {
          hoursToPessimisticStockout: stockoutHours,
          approvalHours: policy.approvalHours,
          dispatchPrepHours: policy.dispatchPrepHours,
          deliveryHours: t.route.hours,
          bufferHours: policy.tiers[recipient.medicine.tier].bufferHours,
        },
        policy,
      );
      const arrivesInTime = stockoutHours === null || t.totalHours <= stockoutHours;
      const outcome = chosen.outcome;
      const donorSummary = (r: ProjectionResult) => ({
        ...summarize(r),
        safetyStock: t.donor.assessment.safetyStock ?? 0,
      });
      const unit = recipient.medicine.unit;
      const rationale: string[] = [
        `${t.donor.facility.name} can release ${qty} ${unit}s and still hold its safety stock under pessimistic demand.`,
        selectedBy.replace("{n}", String(st.donors.length)),
        outcome === "prevents_stockout"
          ? `Arrives in about ${t.totalHours.toFixed(1)} h, before the pessimistic stockout${stockoutHours === null ? "" : ` in ${stockoutHours.toFixed(1)} h`}.`
          : outcome === "delays_stockout"
            ? "Delays the stockout but does not remove it within the horizon."
            : outcome === "reduces_shortfall"
              ? `Arrives after the projected stockout (${stockoutHours === null ? "n/a" : `${stockoutHours.toFixed(1)} h`}). It reduces the shortfall but does not prevent the stockout.`
              : "Restores the recipient's safety stock.",
      ];
      if (!arrivesInTime && outcome !== "reduces_shortfall")
        rationale.push("Timing is tight: arrival is later than the pessimistic stockout estimate.");
      const unitCost = t.donor.batches.find((b) => b.id === t.lines[0]?.batchId)?.unitCost ?? null;
      st.proposals.push({
        id: `${asOf}:${t.donor.facility.code}>${recipient.facility.code}:${recipient.medicine.code}:${st.proposals.length + 1}`,
        medicine: recipient.medicine,
        donor: t.donor.facility,
        recipient: recipient.facility,
        lines: t.lines,
        quantity: qty,
        route: { hours: t.route.hours, cost: t.route.cost, note: t.route.note },
        timing: {
          approvalHours: policy.approvalHours,
          dispatchPrepHours: policy.dispatchPrepHours,
          transitHours: t.route.hours,
          totalHours: t.totalHours,
          arrivalAt: new Date(now.getTime() + t.totalHours * 3_600_000),
          deadline,
        },
        outcome,
        preventsStockout: outcome === "prevents_stockout",
        recipientBefore: { expected: st.beforeExp, pessimistic: st.beforePess },
        recipientAfter: { expected: afterExp, pessimistic: afterPess },
        donorBefore: donorSummary(checked.donorBefore),
        donorAfter: donorSummary(checked.donorAfter),
        checks: [
          ...checked.checks,
          {
            id: "timing",
            label: "Arrives before the pessimistic stockout",
            passed: arrivesInTime,
            hard: false,
            detail:
              stockoutHours === null
                ? "No stockout projected within the horizon"
                : `Arrival in ${t.totalHours.toFixed(1)} h vs pessimistic stockout in ${stockoutHours.toFixed(1)} h`,
          },
        ],
        rationale,
        estimatedCost: {
          transport: t.route.cost,
          stockValue: unitCost === null ? null : unitCost * qty,
        },
      });
      for (const l of t.lines) donorRem.set(l.batchId, (donorRem.get(l.batchId) ?? 0) + l.quantity);
      extras.push(...supplies);
      st.remaining -= qty;
      st.decisions.set(t.donor.facility.id, {
        donor: t.donor.facility,
        status: "selected",
        code: "selected",
        detail: `${qty} ${unit}s, ${outcome.replace(/_/g, " ")}`,
        feasibleUnits: qty,
      });
    };

    const markAlternatives = (st: RState, others: Useful[]) => {
      for (const o of others) {
        if (st.decisions.get(o.donor.facility.id)?.status !== "selected")
          st.decisions.set(o.donor.facility.id, {
            donor: o.donor.facility,
            status: "alternative",
            code: "not_needed",
            detail: `Feasible (up to ${o.e.quantity} ${st.recipient.medicine.unit}s) but ranked lower on arrival time or cost.`,
            feasibleUnits: o.e.quantity,
          });
      }
    };

    const byStrategy = (x: Useful, y: Useful) =>
      strategy === "fcfs"
        ? x.donor.facility.code.localeCompare(y.donor.facility.code)
        : strategy === "nearest"
          ? x.e.transfer.route.hours - y.e.transfer.route.hours ||
            x.donor.facility.code.localeCompare(y.donor.facility.code)
          : strategy === "largest_surplus"
            ? y.e.quantity - x.e.quantity ||
              x.donor.facility.code.localeCompare(y.donor.facility.code)
            : OUTCOME_RANK[y.outcome] - OUTCOME_RANK[x.outcome] ||
              x.e.transfer.totalHours - y.e.transfer.totalHours ||
              (x.e.transfer.route.cost ?? Infinity) - (y.e.transfer.route.cost ?? Infinity) ||
              x.donor.facility.code.localeCompare(y.donor.facility.code);
    const RANK_TEXT: Record<string, string> = {
      lastmile:
        "Selected after comparing {n} potential donors by outcome, arrival time, transport cost, then facility code.",
      fcfs: "Selected as the first useful donor in list order (first come, first served comparison strategy).",
      nearest: "Selected as the useful donor with the shortest transit.",
      largest_surplus: "Selected as the useful donor able to release the most units.",
      marginal_topup:
        "Added after every shortage in the network had been served, to rebuild safety stock from remaining surplus.",
    };

    /** One recipient at a time, each taking donors until its need is covered (baseline behaviour). */
    const sequential = (st: RState, label: string) => {
      for (let guard = 0; guard < st.donors.length && st.remaining > 0; guard++) {
        const useful = optionsFor(st, st.remaining);
        if (useful.length === 0) break;
        useful.sort(byStrategy);
        commit(st, useful[0]!, RANK_TEXT[label]!);
        markAlternatives(st, useful.slice(1));
      }
    };

    if (strategy === "marginal") {
      /*
       * Marginal benefit allocation. First, every candidate transfer anywhere in this medicine's
       * network is sized to the recipient's remaining pessimistic shortfall and scored by the
       * criticality-weighted unmet demand it removes, in days of that recipient's demand. The best
       * one is committed, the affected options are re-evaluated, and the loop repeats, so scarce
       * stock goes where it removes the most weighted shortage rather than to whichever recipient
       * is most urgent. Donors that fewer other shortages can reach are preferred on ties. Only
       * then is remaining surplus used to rebuild safety stock, in priority order.
       */
      const shortfall = (st: RState) =>
        summarize(project(ctx, st.recipient, { pessimistic: true, extraSupplies: st.extras }))
          .unmetUnits;
      const weightOf = (st: RState) =>
        policy.criticalityWeight[st.recipient.medicine.tier] /
        Math.max(1e-9, st.recipient.assessment.demand.dailyDemand ?? 1);
      const cache = new Map<string, Useful | null>();
      const optionKey = (st: RState, d: Party) => `${st.recipient.facility.id}>${d.facility.id}`;
      for (let iteration = 0; iteration < 200; iteration++) {
        const scored: { st: RState; o: Useful; benefit: number; reach: number }[] = [];
        const live = states.filter((st) => shortfall(st) > 0.5);
        for (const st of live) {
          const unmetNow = shortfall(st);
          for (const d of st.donors) {
            if (st.proposals.some((p) => p.donor.id === d.facility.id)) continue;
            const k = optionKey(st, d);
            if (!cache.has(k)) {
              const best = optionsFor(st, Math.ceil(unmetNow), [d])[0] ?? null;
              cache.set(k, best);
            }
            const o = cache.get(k);
            if (!o) continue;
            // Token shipments are not worth a vehicle: skip quantities under 5% of the shortfall.
            if (o.e.quantity < Math.max(2, Math.ceil(0.05 * st.initialShortfall))) continue;
            const benefit = weightOf(st) * (unmetNow - o.pessAfter.unmetUnits);
            if (benefit <= 1e-6) continue;
            scored.push({ st, o, benefit, reach: 0 });
          }
        }
        if (scored.length === 0) break;
        // How many other short recipients each donor could serve: contested donors are saved for them.
        const reach = new Map<string, number>();
        for (const s of scored)
          reach.set(s.o.donor.facility.id, (reach.get(s.o.donor.facility.id) ?? 0) + 1);
        for (const s of scored) s.reach = reach.get(s.o.donor.facility.id)!;
        scored.sort(
          (x, y) =>
            y.benefit - x.benefit ||
            x.reach - y.reach ||
            x.o.e.transfer.totalHours - y.o.e.transfer.totalHours ||
            (x.o.e.transfer.route.cost ?? Infinity) - (y.o.e.transfer.route.cost ?? Infinity) ||
            x.st.recipient.facility.code.localeCompare(y.st.recipient.facility.code) ||
            x.o.donor.facility.code.localeCompare(y.o.donor.facility.code),
        );
        const pick = scored[0]!;
        commit(
          pick.st,
          pick.o,
          `Selected because, among ${scored.length} feasible ${scored.length === 1 ? "transfer" : "transfers"} for this medicine across the network, it removes the most criticality-weighted unmet demand (${pick.benefit.toFixed(1)} weighted days); donors fewer shortages can reach are used first.`,
        );
        // The donor's stock and the recipient's supply changed: re-evaluate what depends on them.
        for (const k of [...cache.keys()]) {
          const [r, d] = k.split(">");
          if (r === pick.st.recipient.facility.id || d === pick.o.donor.facility.id)
            cache.delete(k);
        }
      }
      for (const st of [...states].sort((a, b) => b.priority.weight - a.priority.weight)) {
        st.remaining = Math.max(0, st.need - st.proposals.reduce((s, p) => s + p.quantity, 0));
        sequential(st, "marginal_topup");
      }
    } else {
      for (const st of states) sequential(st, strategy);
    }

    for (const st of states) {
      const { recipient, need, priority, extras, proposals, decisions, donors } = st;
      const remaining = st.remaining;
      if (strategy === "marginal") {
        const undecided = donors.filter((d) => !decisions.has(d.facility.id));
        if (undecided.length) markAlternatives(st, optionsFor(st, Math.max(1, need), undecided));
      }
      for (const d of donors) {
        if (!decisions.has(d.facility.id)) {
          decisions.set(d.facility.id, {
            donor: d.facility,
            status: "rejected",
            code: "no_benefit",
            detail: "No transfer from this donor improves the projected shortfall.",
          });
        }
      }
      // Same active substance but a different form or strength: never interchangeable.
      for (const other of bySubstance.get(recipient.medicine.substance) ?? []) {
        if (
          other.medicine.id === recipient.medicine.id ||
          other.facility.id === recipient.facility.id
        )
          continue;
        if (!other.batches.some((b) => usableUnits(b) > 0)) continue;
        decisions.set(`${other.facility.id}:${other.medicine.id}`, {
          donor: other.facility,
          status: "rejected",
          code: "incompatible_formulation",
          detail: `${other.medicine.name} ${other.medicine.strength} (${other.medicine.form}) is not interchangeable with ${recipient.medicine.name} ${recipient.medicine.strength} (${recipient.medicine.form}).`,
        });
      }

      const afterExp = summarize(
        project(ctx, recipient, { pessimistic: false, extraSupplies: extras }),
      );
      const afterPess = summarize(
        project(ctx, recipient, { pessimistic: true, extraSupplies: extras }),
      );
      let limitation: string | null = null;
      if (afterPess.stockoutDay !== null) {
        limitation =
          proposals.length === 0
            ? "No feasible transfer was found. The shortage remains and needs procurement or an emergency supply."
            : `Even with these transfers, the pessimistic projection shows a stockout about ${afterPess.stockoutDay.toFixed(1)} days from today. ${
                remaining > 0
                  ? `${remaining} ${recipient.medicine.unit}s of the required quantity could not be sourced.`
                  : proposals.some((p) => p.outcome === "reduces_shortfall")
                    ? "At least one transfer arrives after the projected stockout, so it cannot prevent it."
                    : "The transfers cover expected demand but not the pessimistic case; consider a larger quantity or procurement."
              }`;
      }

      recipientsOut.push({
        recipient: recipient.facility,
        medicine: recipient.medicine,
        priority,
        needUnits: need,
        proposals,
        decisions: [...decisions.values()],
        residual: { needUnits: Math.max(0, remaining), expected: afterExp, pessimistic: afterPess },
        limitation,
      });
    }
  }

  recipientsOut.sort(
    (x, y) =>
      y.priority.weight - x.priority.weight ||
      x.recipient.code.localeCompare(y.recipient.code) ||
      x.medicine.code.localeCompare(y.medicine.code),
  );
  return {
    policyVersion: policy.version,
    asOf,
    solver: {
      method:
        strategy === "marginal"
          ? "Marginal-benefit greedy allocation with constraint validation"
          : "Priority-ordered greedy heuristic with constraint validation",
      status: "heuristic",
      note: "Not an optimizer: results are feasible and explainable but not proven optimal.",
    },
    recipients: recipientsOut,
    strategy,
  };
}

export interface TransferValidation {
  ok: boolean;
  checks: Check[];
  /** First hard failure, in plain words. */
  reason: string | null;
}

/**
 * Re-checks an existing transfer (identified by donor, recipient, medicine, and batch quantities)
 * against current records. Used before approval so a recommendation that has gone stale (donor
 * stock used, route closed, shortage already covered) cannot be approved on old evidence.
 */
export function validateTransfer(
  input: PlanInput,
  spec: {
    donorFacilityId: string;
    recipientFacilityId: string;
    medicineId: string;
    lines: { batchId: number; quantity: number }[];
    outcome?: Outcome;
  },
): TransferValidation {
  const fail = (id: string, label: string, detail: string): TransferValidation => ({
    ok: false,
    checks: [{ id, label, passed: false, hard: true, detail }],
    reason: detail,
  });
  const donor = input.parties.find(
    (p) => p.facility.id === spec.donorFacilityId && p.medicine.id === spec.medicineId,
  );
  const recipient = input.parties.find(
    (p) => p.facility.id === spec.recipientFacilityId && p.medicine.id === spec.medicineId,
  );
  if (!donor || !recipient)
    return fail(
      "parties",
      "Donor and recipient hold this medicine",
      "Donor or recipient no longer holds records for this medicine.",
    );
  const route = findRoute(input.routes, donor.facility.id, recipient.facility.id);
  if (!route)
    return fail(
      "route_exists",
      "A route exists",
      "No transport route exists between these facilities.",
    );

  const { policy, asOf, now } = input;
  const ctx: Ctx = {
    asOf,
    now,
    policy,
    nowOffsetHours: (now.getTime() - Date.parse(`${asOf}T00:00:00Z`)) / 3_600_000,
  };
  const byId = new Map(donor.batches.map((b) => [b.id, b]));
  const lines: TransferLine[] = [];
  for (const l of spec.lines) {
    const b = byId.get(l.batchId);
    if (!b)
      return fail(
        "batch_belongs_to_donor",
        "Batches belong to the donor",
        `Batch ${l.batchId} is not held by the donor.`,
      );
    lines.push({
      batchId: b.id,
      batchNumber: b.batchNumber ?? null,
      expiryDate: b.expiryDate,
      quantity: l.quantity,
    });
  }
  const totalHours = policy.approvalHours + policy.dispatchPrepHours + route.hours;
  const arrivalHours = ctx.nowOffsetHours + totalHours;
  const result = assessTransfer(
    ctx,
    {
      donor,
      recipient,
      route,
      lines,
      arrivalDay: Math.ceil(arrivalHours / HOURS),
      arrivalDate: addDays(asOf, Math.floor(arrivalHours / HOURS)),
      totalHours,
    },
    new Map(),
    [],
  );
  const checks = [...result.checks];
  // A rescue transfer moves stock that would otherwise expire; it does not need a recipient shortage.
  const stillShort =
    spec.outcome === "rescues_expiring_stock" ||
    recipient.assessment.pessimisticStockoutInDays !== null;
  if (spec.outcome !== "rescues_expiring_stock")
    checks.push({
      id: "shortage_still_predicted",
      label: "The recipient shortage is still predicted",
      passed: stillShort,
      hard: true,
      detail: stillShort
        ? "A stockout is still projected for the recipient"
        : "No stockout is projected any more, for example because other supply is now confirmed",
    });
  const failed = checks.find((c) => c.hard && !c.passed);
  return { ok: !failed, checks, reason: failed ? `${failed.label}: ${failed.detail}` : null };
}

/*
 * Expiry rescue exchange. Finds batches that FEFO projection says will expire before the holding
 * facility can use them, and matches them with facilities that can use them in time. Each match
 * passes the same constraint checks as a shortage transfer, including the recipient's FEFO
 * consumption capacity before expiry, so a match never just moves the waste somewhere else.
 * Matches start from the stock already committed by shortage proposals, so the two never claim the
 * same units.
 */

export interface AtRiskBatch {
  facility: FacilityRef;
  medicine: MedicineRef;
  batchId: number;
  batchNumber: string | null;
  expiryDate: string;
  unitCost: number | null;
  /** Units the holder is projected to lose to expiry at its expected demand. */
  unitsAtRisk: number;
  valueAtRisk: number | null;
  /** Day offset on which the batch becomes unusable. */
  expiresInDays: number;
}

export interface RescueOpportunity {
  batch: AtRiskBatch;
  proposals: TransferProposal[];
  rescuedUnits: number;
  unmatchedUnits: number;
  note: string;
}

/** How far ahead expiry rescue looks for batches that will expire unused. */
export const RESCUE_LOOKAHEAD_DAYS = 120;

/** `committed` removes stock already claimed by other proposals, so the same units are not counted as at risk. */
export function findAtRiskBatches(
  input: PlanInput,
  committed?: Map<string, Removals>,
  lookaheadDays: number = RESCUE_LOOKAHEAD_DAYS,
): AtRiskBatch[] {
  const { policy, asOf, now } = input;
  const ctx: Ctx = {
    asOf,
    now,
    policy,
    nowOffsetHours: (now.getTime() - Date.parse(`${asOf}T00:00:00Z`)) / 3_600_000,
  };
  const out: AtRiskBatch[] = [];
  for (const party of input.parties) {
    if (party.assessment.demand.dailyDemand === null) continue;
    const latest = party.batches
      .filter((b) => b.status === "active" && usableUnits(b) > 0)
      .reduce((m, b) => (b.expiryDate > m ? b.expiryDate : m), asOf);
    const horizon = Math.min(
      lookaheadDays,
      Math.max(policy.horizonDays, diffDays(asOf, latest) + 2),
    );
    const r = project(ctx, party, {
      pessimistic: false,
      horizonDays: horizon,
      removals: committed?.get(party.facility.id),
    });
    for (const loss of r.expiryLosses) {
      const b = party.batches.find((x) => x.id === loss.batchId);
      if (!b || loss.units <= 0) continue;
      out.push({
        facility: party.facility,
        medicine: party.medicine,
        batchId: b.id,
        batchNumber: b.batchNumber ?? null,
        expiryDate: b.expiryDate,
        unitCost: b.unitCost ?? null,
        unitsAtRisk: Math.round(loss.units),
        valueAtRisk:
          b.unitCost === null || b.unitCost === undefined
            ? null
            : Math.round(loss.units) * b.unitCost,
        expiresInDays: loss.day,
      });
    }
  }
  return out.sort(
    (a, b) =>
      (b.valueAtRisk ?? 0) - (a.valueAtRisk ?? 0) ||
      a.expiresInDays - b.expiresInDays ||
      a.batchId - b.batchId,
  );
}

export function planExpiryRescue(
  input: PlanInput,
  committed: RedistributionPlan,
): RescueOpportunity[] {
  const { policy, asOf, now } = input;
  const ctx: Ctx = {
    asOf,
    now,
    policy,
    nowOffsetHours: (now.getTime() - Date.parse(`${asOf}T00:00:00Z`)) / 3_600_000,
  };
  const removals = new Map<string, Removals>();
  const removalsFor = (id: string) => removals.get(id) ?? removals.set(id, new Map()).get(id)!;
  const extras = new Map<string, ProjectionSupply[]>();
  const extrasFor = (key: string) => extras.get(key) ?? extras.set(key, []).get(key)!;
  for (const r of committed.recipients) {
    for (const p of r.proposals) {
      for (const l of p.lines)
        removalsFor(p.donor.id).set(
          l.batchId,
          (removalsFor(p.donor.id).get(l.batchId) ?? 0) + l.quantity,
        );
      extrasFor(`${p.recipient.id}|${p.medicine.id}`).push(
        ...p.lines.map((l) => ({
          id: `xfer-${l.batchId}`,
          quantity: l.quantity,
          arrivalDay: Math.ceil((ctx.nowOffsetHours + p.timing.totalHours) / HOURS),
          expiryDate: addDays(l.expiryDate, -policy.expiryBufferDays),
        })),
      );
    }
  }

  const out: RescueOpportunity[] = [];
  for (const batch of findAtRiskBatches(input, removals)) {
    const donor = input.parties.find(
      (p) => p.facility.id === batch.facility.id && p.medicine.id === batch.medicine.id,
    )!;
    const db = donor.batches.find((b) => b.id === batch.batchId)!;
    let remaining = Math.min(
      batch.unitsAtRisk,
      Math.max(0, usableUnits(db) - (removalsFor(donor.facility.id).get(db.id) ?? 0)),
    );
    const proposals: TransferProposal[] = [];
    const candidates = input.parties
      .filter(
        (p) =>
          p.medicine.id === donor.medicine.id &&
          p.facility.id !== donor.facility.id &&
          p.assessment.demand.dailyDemand,
      )
      .sort(
        (a, b) =>
          Number(b.assessment.pessimisticStockoutInDays !== null) -
            Number(a.assessment.pessimisticStockoutInDays !== null) ||
          (findRoute(input.routes, donor.facility.id, a.facility.id)?.hours ?? Infinity) -
            (findRoute(input.routes, donor.facility.id, b.facility.id)?.hours ?? Infinity) ||
          a.facility.code.localeCompare(b.facility.code),
      );
    for (const recipient of candidates) {
      if (remaining <= 0) break;
      const route = findRoute(input.routes, donor.facility.id, recipient.facility.id);
      if (
        !route ||
        !route.available ||
        (donor.medicine.storage === "cold_chain" && !route.coldChain)
      )
        continue;
      const totalHours = policy.approvalHours + policy.dispatchPrepHours + route.hours;
      const arrivalHours = ctx.nowOffsetHours + totalHours;
      const arrivalDay = Math.ceil(arrivalHours / HOURS);
      const arrivalDate = addDays(asOf, Math.floor(arrivalHours / HOURS));
      const recipExtras = extrasFor(`${recipient.facility.id}|${recipient.medicine.id}`);
      const build = (q: number): Transfer => ({
        donor,
        recipient,
        route,
        lines: [
          {
            batchId: db.id,
            batchNumber: db.batchNumber ?? null,
            expiryDate: db.expiryDate,
            quantity: q,
          },
        ],
        arrivalDay,
        arrivalDate,
        totalHours,
      });
      const ok = (q: number) =>
        assessTransfer(ctx, build(q), removalsFor(donor.facility.id), recipExtras).hardPass;
      let lo = 0;
      let hi = remaining;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (ok(mid)) lo = mid;
        else hi = mid - 1;
      }
      // Ignore token matches too small to be worth a shipment.
      if (lo < Math.max(1, Math.ceil(batch.unitsAtRisk * 0.05))) continue;
      const t = build(lo);
      const checked = assessTransfer(ctx, t, removalsFor(donor.facility.id), recipExtras);
      const supplies = transferSupplies(ctx, t);
      const before = {
        expected: summarize(
          project(ctx, recipient, { pessimistic: false, extraSupplies: recipExtras }),
        ),
        pessimistic: summarize(
          project(ctx, recipient, { pessimistic: true, extraSupplies: recipExtras }),
        ),
      };
      const after = {
        expected: summarize(
          project(ctx, recipient, {
            pessimistic: false,
            extraSupplies: [...recipExtras, ...supplies],
          }),
        ),
        pessimistic: summarize(
          project(ctx, recipient, {
            pessimistic: true,
            extraSupplies: [...recipExtras, ...supplies],
          }),
        ),
      };
      const donorSummary = (r: ProjectionResult) => ({
        ...summarize(r),
        safetyStock: donor.assessment.safetyStock ?? 0,
      });
      const unit = donor.medicine.unit;
      proposals.push({
        id: `${asOf}:rescue:${donor.facility.code}>${recipient.facility.code}:${donor.medicine.code}:${db.id}`,
        medicine: donor.medicine,
        donor: donor.facility,
        recipient: recipient.facility,
        lines: t.lines,
        quantity: lo,
        route: { hours: route.hours, cost: route.cost, note: route.note },
        timing: {
          approvalHours: policy.approvalHours,
          dispatchPrepHours: policy.dispatchPrepHours,
          transitHours: route.hours,
          totalHours,
          arrivalAt: new Date(now.getTime() + totalHours * 3_600_000),
          deadline: interventionDeadline(
            {
              hoursToPessimisticStockout: Math.max(
                0,
                (batch.expiresInDays - policy.minShelfLifeAtReceiptDays) * HOURS -
                  ctx.nowOffsetHours,
              ),
              approvalHours: policy.approvalHours,
              dispatchPrepHours: policy.dispatchPrepHours,
              deliveryHours: route.hours,
              bufferHours: 0,
            },
            policy,
          ),
        },
        outcome: "rescues_expiring_stock",
        preventsStockout:
          before.pessimistic.stockoutDay !== null && after.pessimistic.stockoutDay === null,
        recipientBefore: before,
        recipientAfter: after,
        donorBefore: donorSummary(checked.donorBefore),
        donorAfter: donorSummary(checked.donorAfter),
        checks: checked.checks,
        rationale: [
          `${donor.facility.name} is projected to lose ${batch.unitsAtRisk} ${unit}s of batch ${db.batchNumber ?? db.id} to expiry on ${db.expiryDate}.`,
          `${recipient.facility.name} can use ${lo} ${unit}s before expiry at its expected demand, after its existing stock (first-expiry-first-out) and a ${policy.expiryBufferDays}-day buffer.`,
          recipient.assessment.pessimisticStockoutInDays !== null
            ? "The recipient also has a predicted shortage, so these units cover real need."
            : "The recipient has no predicted shortage; these units replace future purchases rather than prevent a stockout.",
        ],
        estimatedCost: {
          transport: route.cost,
          stockValue: db.unitCost === null || db.unitCost === undefined ? null : db.unitCost * lo,
        },
      });
      for (const l of t.lines)
        removalsFor(donor.facility.id).set(
          l.batchId,
          (removalsFor(donor.facility.id).get(l.batchId) ?? 0) + l.quantity,
        );
      recipExtras.push(...supplies);
      remaining -= lo;
    }
    const rescued = proposals.reduce((s, p) => s + p.quantity, 0);
    out.push({
      batch,
      proposals,
      rescuedUnits: rescued,
      unmatchedUnits: Math.max(0, batch.unitsAtRisk - rescued),
      note:
        proposals.length === 0
          ? "No facility can use these units before expiry over an open route, so none is suggested."
          : rescued < batch.unitsAtRisk
            ? `${batch.unitsAtRisk - rescued} units cannot be placed where they would be used in time and are still expected to expire.`
            : "All units at risk can be placed where they will be used before expiry.",
    });
  }
  return out;
}
