/**
 * Operational policy defaults. These are simulated, configurable operational parameters, not
 * clinical or regulatory standards, and need validation before any real-world use.
 * Every analytical result records the policy version it was computed with.
 */

export type Tier = 1 | 2 | 3;

export interface TierPolicy {
  /** Service-level factor for the safety-stock formula. */
  z: number;
  /** Minimum days of expected demand to hold as safety stock. */
  minCoverDays: number;
  /** Extra hours of margin added when computing intervention deadlines. */
  bufferHours: number;
}

export interface Policy {
  version: string;
  horizonDays: number;
  /** Observation window used to estimate demand. */
  historyWindowDays: number;
  ewmaHalfLifeDays: number;
  /** Fewer observed days than this: no demand estimate is produced. */
  minObservedDays: number;
  /** Fewer observed days than this: the estimate is labelled limited. */
  adequateObservedDays: number;
  /** Share of window days that are stockout-censored above which evidence is downgraded. */
  maxCensoredShare: number;
  /** Ratio of recent to prior demand above which demand is treated as rising. */
  risingRatio: number;
  /** Normal quantile used for the pessimistic (roughly 10th percentile stockout time) estimate. */
  pessimisticZ: number;
  tiers: Record<Tier, TierPolicy>;
  approvalHours: number;
  dispatchPrepHours: number;
  /** Lead time assumed when the supplier's is unknown. Deliberately conservative. */
  defaultLeadTimeDays: number;
  /** Inventory older than this is treated as stale. */
  staleAfterHours: number;
  /** Deadline state boundaries, in hours of remaining decision time. */
  sufficientWindowHours: number;
  soonWindowHours: number;
  /** Severity bands by days to pessimistic stockout (inclusive upper bounds). */
  severityDays: { critical: number; high: number; moderate: number };
}

export const DEFAULT_POLICY: Policy = {
  version: "sim-policy-v1",
  horizonDays: 28,
  historyWindowDays: 90,
  ewmaHalfLifeDays: 10,
  minObservedDays: 7,
  adequateObservedDays: 14,
  maxCensoredShare: 0.25,
  risingRatio: 1.25,
  pessimisticZ: 1.2816,
  tiers: {
    1: { z: 1.65, minCoverDays: 7, bufferHours: 12 },
    2: { z: 1.28, minCoverDays: 5, bufferHours: 6 },
    3: { z: 1.0, minCoverDays: 3, bufferHours: 6 },
  },
  approvalHours: 4,
  dispatchPrepHours: 4,
  defaultLeadTimeDays: 14,
  staleAfterHours: 72,
  sufficientWindowHours: 72,
  soonWindowHours: 24,
  severityDays: { critical: 3, high: 7, moderate: 14 },
};
