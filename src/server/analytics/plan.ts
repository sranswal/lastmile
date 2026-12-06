import { DEFAULT_POLICY, type Policy } from "../../domain/policy";
import {
  planRedistribution,
  type AllocationStrategy,
  type Party,
  type RedistributionPlan,
} from "../../domain/redistribution";
import type { NetworkSnapshot } from "./network";

export function partiesFromSnapshot(snapshot: NetworkSnapshot): Party[] {
  return snapshot.pairs.map((p) => ({
    facility: { id: p.facility.id, code: p.facility.code, name: p.facility.name },
    medicine: p.medicine,
    assessment: p.assessment,
    batches: snapshot.batches.get(`${p.facility.id}|${p.medicine.id}`) ?? [],
  }));
}

/** Builds the redistribution plan from a snapshot. Pure: nothing is written or reserved. */
export function planFromSnapshot(
  snapshot: NetworkSnapshot,
  policy: Policy = DEFAULT_POLICY,
  allocation: AllocationStrategy = "lastmile",
): RedistributionPlan {
  return planRedistribution({
    allocation,
    asOf: snapshot.asOf,
    now: snapshot.generatedAt,
    policy,
    parties: partiesFromSnapshot(snapshot),
    routes: snapshot.routes,
  });
}
