import type { Policy, Tier } from "./policy";

export interface PriorityInput {
  tier: Tier;
  /** Days to the pessimistic stockout, or null when none is projected within the horizon. */
  pessimisticStockoutInDays: number | null;
  /** Donors that could physically supply this recipient (a feasible route and stock to give). */
  feasibleSources: number;
  /** Shortest transit time among those sources, in hours, or null when there is none. */
  bestTransitHours: number | null;
}

export interface Priority {
  weight: number;
  criticality: number;
  urgency: number;
  access: number;
  formula: string;
  factors: string[];
}

/**
 * Allocation priority for a recipient's shortage.
 *
 *   weight = criticality x urgency x (1 + access)
 *
 *   criticality  policy weight of the medicine's tier (Tier 1 = 3, Tier 2 = 2, Tier 3 = 1)
 *   urgency      1 + (1 - d / H), where d is days to pessimistic stockout capped to [0, H] and H is
 *                the horizon. A shortage due today scores 2, one beyond the horizon scores 1.
 *   access       bounded uplift in [0, accessUpliftMax]: half the maximum when the recipient has
 *                at most `limitedSourceCount` feasible source, and half when even its fastest
 *                source takes longer than `slowRouteHours`. No feasible source earns the maximum.
 *
 * Facility size and distance are deliberately not factors. Ties are broken by the caller
 * deterministically (earlier stockout, then facility code).
 */
export function priorityWeight(input: PriorityInput, policy: Policy): Priority {
  const h = policy.horizonDays;
  const criticality = policy.criticalityWeight[input.tier];
  const d =
    input.pessimisticStockoutInDays === null
      ? h
      : Math.min(Math.max(input.pessimisticStockoutInDays, 0), h);
  const urgency = 1 + (1 - d / h);

  const half = policy.accessUpliftMax / 2;
  let access = 0;
  if (input.feasibleSources === 0) {
    access = policy.accessUpliftMax;
  } else {
    if (input.feasibleSources <= policy.limitedSourceCount) access += half;
    if (input.bestTransitHours !== null && input.bestTransitHours > policy.slowRouteHours)
      access += half;
  }
  access = Math.min(access, policy.accessUpliftMax);

  const factors = [
    `Tier ${input.tier} medicine: criticality weight ${criticality}`,
    input.pessimisticStockoutInDays === null
      ? "No stockout projected: urgency 1.00"
      : `Pessimistic stockout in ${input.pessimisticStockoutInDays.toFixed(1)} days: urgency ${urgency.toFixed(2)}`,
    access === 0
      ? "Multiple reachable sources: no access uplift"
      : `Limited access (${input.feasibleSources} feasible source${input.feasibleSources === 1 ? "" : "s"}${
          input.bestTransitHours === null ? "" : `, fastest ${input.bestTransitHours.toFixed(1)} h`
        }): uplift ${access.toFixed(2)}`,
  ];
  return {
    weight: criticality * urgency * (1 + access),
    criticality,
    urgency,
    access,
    formula: "criticality x urgency x (1 + access)",
    factors,
  };
}
