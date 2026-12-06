import { DEFAULT_POLICY, type Policy } from "../../domain/policy";
import { recommendProcurement, type ProcurementRecommendation } from "../../domain/procurement";
import type { RedistributionPlan } from "../../domain/redistribution";
import type { NetworkSnapshot, PairAssessment } from "./network";

export interface ProcurementItem {
  pair: PairAssessment;
  recommendation: ProcurementRecommendation;
  priority: number;
}

const URGENCY_RANK = { emergency: 3, order_now: 2, order_soon: 1, planned: 0 } as const;

/** Procurement recommendations for every pair, after accounting for proposed redistribution. */
export function procurementFromSnapshot(
  snapshot: NetworkSnapshot,
  plan: RedistributionPlan,
  policy: Policy = DEFAULT_POLICY,
): ProcurementItem[] {
  const planByPair = new Map(plan.recipients.map((r) => [`${r.recipient.id}|${r.medicine.id}`, r]));
  const items: ProcurementItem[] = [];
  for (const pair of snapshot.pairs) {
    const key = `${pair.facility.id}|${pair.medicine.id}`;
    const rec = recommendProcurement({
      assessment: pair.assessment,
      plan: planByPair.get(key),
      suppliers: snapshot.suppliers.get(pair.medicine.id) ?? [],
      policy,
      requestedUnits: snapshot.requestedUnits.get(key) ?? 0,
    });
    if (!rec) continue;
    items.push({
      pair,
      recommendation: rec,
      priority:
        planByPair.get(key)?.priority.weight ?? policy.criticalityWeight[pair.medicine.tier],
    });
  }
  return items.sort(
    (a, b) =>
      URGENCY_RANK[b.recommendation.urgency] - URGENCY_RANK[a.recommendation.urgency] ||
      a.pair.medicine.tier - b.pair.medicine.tier ||
      b.priority - a.priority ||
      a.pair.facility.code.localeCompare(b.pair.facility.code) ||
      a.pair.medicine.code.localeCompare(b.pair.medicine.code),
  );
}
