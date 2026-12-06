import type { Assessment } from "./assess";
import type { Deadline, DeadlineState } from "./deadline";
import type { Policy } from "./policy";
import type { ProcurementRecommendation } from "./procurement";
import type { Outcome, RecipientPlan } from "./redistribution";

/*
 * One coordinated view of a shortage: the risk now, the proposed transfers in the order the
 * planner chose them, what they achieve together, what procurement must still cover, and which
 * approvals are needed.
 *
 * The planner sizes each transfer after the earlier ones are already counted (and removes their
 * units from the donors), so a step's "after" projection is cumulative: it shows steps 1..k
 * together. That is why no unit is counted twice and why a partial step can matter: it may only
 * delay the stockout on its own, yet make the next step sufficient.
 *
 * Proposed transfers are conditional until approved. Confirmed supply (confirmed orders, approved
 * transfers in transit) is already inside the baseline projection.
 */

export type InterventionStatus =
  "transfer_prevents" | "transfer_partial" | "order_in_time" | "emergency" | "monitor";

export interface InterventionStep {
  index: number;
  proposalId: string;
  donor: { id: string; code: string; name: string };
  quantity: number;
  totalHours: number;
  deadline: Deadline;
  /** Outcome of steps 1..index together, compared with doing nothing. */
  cumulativeOutcome: Outcome;
  /** Pessimistic projection with steps 1..index. */
  cumulative: { stockoutDay: number | null; unmetUnits: number };
  /** Pessimistic unmet units this step removes, beyond the steps before it. */
  contributionUnits: number;
  /** Plain-language role of this step in the plan. */
  role: string;
}

export interface InterventionSummary {
  status: InterventionStatus;
  label: string;
  detail: string;
  baseline: { stockoutDay: number | null; unmetUnits: number };
  confirmedUnits: number;
  steps: InterventionStep[];
  /** Pessimistic projection if every proposed transfer is approved and arrives as planned. */
  combined: { stockoutDay: number | null; unmetUnits: number } | null;
  procurement: {
    quantity: number;
    quantityWithoutTransfers: number;
    urgency: ProcurementRecommendation["urgency"];
    arrivalInDays: number;
    supplierName: string | null;
  } | null;
  /** Procurement-only deadline from the assessment. */
  procurementDeadline: Deadline | null;
  /** Latest start of the first transfer step, or null when no transfer is proposed. */
  transferDeadline: Deadline | null;
  /** Earliest intervention that can still arrive before the pessimistic stockout. */
  earliestFeasible: "transfer" | "order" | null;
  approvals: string[];
  /** Pessimistic unmet demand left after everything proposed. */
  residualUnmetUnits: number;
}

const inTime = (s: DeadlineState | undefined) =>
  s === "sufficient_window" || s === "action_soon" || s === "immediate";

const round = (n: number) => Math.round(n);

export function summarizeIntervention(input: {
  assessment: Assessment;
  plan: RecipientPlan | undefined;
  procurement: ProcurementRecommendation | undefined;
  policy: Policy;
}): InterventionSummary {
  const { assessment: a, plan, procurement: proc } = input;
  // The planner's baseline is the same pessimistic projection the assessment uses.
  const first = plan?.proposals[0]?.recipientBefore.pessimistic;
  const baseline = first
    ? { stockoutDay: first.stockoutDay, unmetUnits: round(first.unmetUnits) }
    : {
        stockoutDay: a.pessimisticStockoutInDays,
        unmetUnits: round(a.pessimisticUnmetUnits ?? 0),
      };
  let prevUnmet = baseline.unmetUnits;
  let prevStockout = baseline.stockoutDay;
  const steps: InterventionStep[] = (plan?.proposals ?? []).map((p, i) => {
    const cum = {
      stockoutDay: p.recipientAfter.pessimistic.stockoutDay,
      unmetUnits: round(p.recipientAfter.pessimistic.unmetUnits),
    };
    const contribution = Math.max(0, prevUnmet - cum.unmetUnits);
    const role =
      cum.stockoutDay === null && prevStockout === null && i > 0
        ? "Rebuilds safety stock toward the target; the stockout is already prevented by the earlier steps."
        : cum.stockoutDay === null
          ? i === 0
            ? "Prevents the stockout on its own."
            : `Completes the plan: with step${i > 1 ? "s" : ""} 1${i > 1 ? `-${i}` : ""} it prevents the stockout.`
          : p.outcome === "reduces_shortfall"
            ? "Arrives after the projected stockout; it shortens the gap but cannot prevent it."
            : prevStockout === null || cum.stockoutDay > prevStockout
              ? `Delays the stockout${prevStockout === null ? "" : ` from day ${prevStockout.toFixed(1)}`} to day ${cum.stockoutDay.toFixed(1)}, buying time for later steps or an order.`
              : "Reduces unmet demand without moving the stockout date.";
    prevUnmet = cum.unmetUnits;
    prevStockout = cum.stockoutDay;
    return {
      index: i + 1,
      proposalId: p.id,
      donor: p.donor,
      quantity: p.quantity,
      totalHours: p.timing.totalHours,
      deadline: p.timing.deadline,
      cumulativeOutcome: p.outcome,
      cumulative: cum,
      contributionUnits: contribution,
      role,
    };
  });
  const combined = plan
    ? {
        stockoutDay: plan.residual.pessimistic.stockoutDay,
        unmetUnits: round(plan.residual.pessimistic.unmetUnits),
      }
    : null;
  const transferDeadline = steps[0]?.deadline ?? null;
  const transferInTime = steps.some((s) => inTime(s.deadline.state));
  const orderInTime = inTime(a.procurementDeadline?.state);
  const earliestFeasible =
    transferInTime && steps.length ? "transfer" : orderInTime ? "order" : null;

  const approvals: string[] = steps.map(
    (s) =>
      `Transfer ${s.index} from ${s.donor.name}: approval by a transfer approver for ${s.donor.name}`,
  );
  if (proc && proc.quantity > 0)
    approvals.push(
      "Purchase order: requested by a procurement officer, confirmed by a second person",
    );

  let status: InterventionStatus;
  let label: string;
  let detail: string;
  const horizon = input.policy.horizonDays;
  if (baseline.stockoutDay === null) {
    status = "monitor";
    label = "Monitor";
    detail = "No stockout is projected; stock may dip below safety stock.";
  } else if (combined && combined.stockoutDay === null && steps.length) {
    status = "transfer_prevents";
    const needed = steps.findIndex((s) => s.cumulative.stockoutDay === null) + 1;
    const range = needed === 1 ? "transfer 1" : `transfers 1-${needed}`;
    label = needed === 1 ? "Transfer prevents it" : `${needed} transfers prevent it`;
    detail = `If ${range} ${needed === 1 ? "is" : "are"} approved and arrive${needed === 1 ? "s" : ""} as planned, no stockout is projected within ${horizon} days (pessimistic).${steps.length > needed ? ` The remaining ${steps.length - needed === 1 ? "transfer rebuilds" : "transfers rebuild"} safety stock.` : ""} Conditional on approval.`;
  } else if (steps.length) {
    status = "transfer_partial";
    label = "Transfers reduce it";
    detail = `Proposed transfers ${combined!.stockoutDay !== null && combined!.stockoutDay > (baseline.stockoutDay ?? 0) ? `delay the stockout to day ${combined!.stockoutDay.toFixed(1)}` : "reduce the shortfall"}; about ${combined!.unmetUnits} units of pessimistic demand remain unmet${proc ? " and procurement must cover the rest" : ""}.`;
  } else if (orderInTime) {
    status = "order_in_time";
    label = "Order in time";
    detail =
      "No transfer is feasible, but a normal supplier order can still arrive before the stockout.";
  } else {
    status = "emergency";
    label = "Emergency supply";
    detail =
      "Neither a feasible transfer nor a normal order arrives before the projected stockout.";
  }

  return {
    status,
    label,
    detail,
    baseline,
    confirmedUnits: a.incoming.countedUnits,
    steps,
    combined,
    procurement: proc
      ? {
          quantity: proc.quantity,
          quantityWithoutTransfers: proc.quantityWithoutTransfers,
          urgency: proc.urgency,
          arrivalInDays: proc.arrivalInDays,
          supplierName: proc.supplier?.supplierName ?? null,
        }
      : null,
    procurementDeadline: a.procurementDeadline,
    transferDeadline,
    earliestFeasible,
    approvals,
    residualUnmetUnits: combined ? combined.unmetUnits : baseline.unmetUnits,
  };
}
