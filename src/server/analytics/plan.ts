import { DEFAULT_POLICY, type Policy } from "../../domain/policy";
import {
  planRedistribution,
  type Party,
  type RedistributionPlan,
} from "../../domain/redistribution";
import type { NetworkSnapshot } from "./network";

/** Builds the redistribution plan from a snapshot. Pure: nothing is written or reserved. */
export function planFromSnapshot(
  snapshot: NetworkSnapshot,
  policy: Policy = DEFAULT_POLICY,
): RedistributionPlan {
  const parties: Party[] = snapshot.pairs.map((p) => ({
    facility: { id: p.facility.id, code: p.facility.code, name: p.facility.name },
    medicine: p.medicine,
    assessment: p.assessment,
    batches: snapshot.batches.get(`${p.facility.id}|${p.medicine.id}`) ?? [],
  }));
  return planRedistribution({
    asOf: snapshot.asOf,
    now: snapshot.generatedAt,
    policy,
    parties,
    routes: snapshot.routes,
  });
}
