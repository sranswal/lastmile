import { DEFAULT_POLICY, type Policy } from "../../domain/policy";
import {
  findAtRiskBatches,
  RESCUE_LOOKAHEAD_DAYS,
  type AtRiskBatch,
  type RescueOpportunity,
} from "../../domain/redistribution";
import type { NetworkSnapshot } from "./network";
import { partiesFromSnapshot } from "./plan";

/*
 * Shared expiry metrics. Every page that reports expiry uses these definitions:
 *
 *   expired          units already past expiry and still on hand (never usable)
 *   nearTerm         units projected to expire unused within the forecast horizon (28 days),
 *                    first-expiry-first-out at expected demand
 *   planning         the same projection over the rescue look-ahead (up to 120 days)
 *   afterProposals   planning-horizon units still at risk once proposed shortage transfers have
 *                    taken their stock; this is what Rescue tries to match
 *   rescuable        units in rescue matches that pass every transfer check
 *
 * The projections differ only in horizon, so the same horizon always gives the same number.
 */

export interface ExpiryBucket {
  horizonDays: number;
  units: number;
  batches: number;
  /** Sum of known values; `valueComplete` is false when some batches have no unit value. */
  value: number;
  valueComplete: boolean;
}

export interface ExpiryExposure {
  expired: { units: number; batches: number; value: number; valueComplete: boolean };
  nearTerm: ExpiryBucket;
  planning: ExpiryBucket;
  afterProposals: ExpiryBucket;
  rescuable: { units: number; value: number; valueComplete: boolean; batches: number };
}

function bucket(list: AtRiskBatch[], horizonDays: number): ExpiryBucket {
  return {
    horizonDays,
    units: list.reduce((s, b) => s + b.unitsAtRisk, 0),
    batches: list.length,
    value: list.reduce((s, b) => s + (b.valueAtRisk ?? 0), 0),
    valueComplete: list.every((b) => b.valueAtRisk !== null),
  };
}

export function expiryExposure(
  snapshot: NetworkSnapshot,
  rescue: RescueOpportunity[],
  policy: Policy = DEFAULT_POLICY,
): ExpiryExposure {
  const input = {
    asOf: snapshot.asOf,
    now: snapshot.generatedAt,
    policy,
    parties: partiesFromSnapshot(snapshot),
    routes: snapshot.routes,
  };
  let expiredUnits = 0;
  let expiredBatches = 0;
  let expiredValue = 0;
  let expiredComplete = true;
  for (const list of snapshot.batches.values())
    for (const b of list)
      if (b.status === "active" && b.expiryDate < snapshot.asOf && b.onHand > 0) {
        expiredUnits += b.onHand;
        expiredBatches++;
        if (b.unitCost === null || b.unitCost === undefined) expiredComplete = false;
        else expiredValue += b.unitCost * b.onHand;
      }
  const rescued = rescue.flatMap((r) => r.proposals.map((p) => ({ r, p })));
  return {
    expired: {
      units: expiredUnits,
      batches: expiredBatches,
      value: expiredValue,
      valueComplete: expiredComplete,
    },
    nearTerm: bucket(findAtRiskBatches(input, undefined, policy.horizonDays), policy.horizonDays),
    planning: bucket(
      findAtRiskBatches(input, undefined, RESCUE_LOOKAHEAD_DAYS),
      RESCUE_LOOKAHEAD_DAYS,
    ),
    afterProposals: bucket(
      rescue.map((r) => r.batch),
      RESCUE_LOOKAHEAD_DAYS,
    ),
    rescuable: {
      units: rescue.reduce((s, r) => s + r.rescuedUnits, 0),
      value: rescued.reduce((s, { r, p }) => s + p.quantity * (r.batch.unitCost ?? 0), 0),
      valueComplete: rescue.every((r) => r.batch.unitCost !== null),
      batches: rescue.filter((r) => r.rescuedUnits > 0).length,
    },
  };
}
