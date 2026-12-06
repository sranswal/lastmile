import { summarizeIntervention, type InterventionSummary } from "../../domain/intervention";
import { DEFAULT_POLICY, type Policy } from "../../domain/policy";
import type { RedistributionPlan } from "../../domain/redistribution";
import type { NetworkSnapshot } from "./network";
import type { ProcurementItem } from "./procurement";

/** One intervention summary per pair with a projected stockout, from the same plan and procurement results every page uses. */
export function interventionsFromSnapshot(
  snapshot: NetworkSnapshot,
  plan: RedistributionPlan,
  procurement: ProcurementItem[],
  policy: Policy = DEFAULT_POLICY,
): Map<string, InterventionSummary> {
  const plans = new Map(plan.recipients.map((r) => [`${r.recipient.id}|${r.medicine.id}`, r]));
  const orders = new Map(
    procurement.map((i) => [`${i.pair.facility.id}|${i.pair.medicine.id}`, i.recommendation]),
  );
  const out = new Map<string, InterventionSummary>();
  for (const pair of snapshot.pairs) {
    if (pair.assessment.pessimisticStockoutInDays === null) continue;
    const key = `${pair.facility.id}|${pair.medicine.id}`;
    out.set(
      key,
      summarizeIntervention({
        assessment: pair.assessment,
        plan: plans.get(key),
        procurement: orders.get(key),
        policy,
      }),
    );
  }
  return out;
}
