import { DEFAULT_POLICY, type Policy } from "../../domain/policy";
import {
  planExpiryRescue,
  type RedistributionPlan,
  type RescueOpportunity,
} from "../../domain/redistribution";
import type { NetworkSnapshot } from "./network";
import { partiesFromSnapshot } from "./plan";

export function rescueFromSnapshot(
  snapshot: NetworkSnapshot,
  plan: RedistributionPlan,
  policy: Policy = DEFAULT_POLICY,
): RescueOpportunity[] {
  return planExpiryRescue(
    {
      asOf: snapshot.asOf,
      now: snapshot.generatedAt,
      policy,
      parties: partiesFromSnapshot(snapshot),
      routes: snapshot.routes,
    },
    plan,
  );
}
