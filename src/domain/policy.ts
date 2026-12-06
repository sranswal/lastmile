/**
 * Operational policy defaults. These are simulated, configurable operational parameters, not
 * clinical or regulatory standards, and need validation before any real-world use.
 * Every analytical result records the policy version it was computed with.
 */

import { SCORE_BANDS, SCORE_POLICY, SCORE_WEIGHTS, type DimensionId } from "./score";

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
  /**
   * "adaptive" chooses the demand method per facility and medicine from past-window accuracy;
   * "weighted" always uses the exponentially weighted estimate.
   */
  demandModel: "adaptive" | "weighted";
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
  /** Minimum remaining shelf life, in days, a transferred batch must have on arrival. */
  minShelfLifeAtReceiptDays: number;
  /** Days before expiry by which a recipient must have consumed a transferred batch. */
  expiryBufferDays: number;
  /** Weight of a medicine's criticality tier in allocation priority. */
  criticalityWeight: Record<Tier, number>;
  /** Upper bound of the accessibility uplift applied to allocation priority. */
  accessUpliftMax: number;
  /** Recipients with at most this many feasible supply routes get an accessibility uplift. */
  limitedSourceCount: number;
  /** Order cycle used for target stock coverage: orders aim to cover lead time plus this many days. */
  reviewPeriodDays: number;
  /** Transit time above which a recipient's supply route counts as hard to reach. */
  slowRouteHours: number;
  /** Medicine Security Score parameters. */
  score: {
    version: string;
    weights: Record<DimensionId, number>;
    provisionalBelowCoverage: number;
    unavailableBelowCoverage: number;
    fullCoverDays: number;
    criticalCoverDays: number;
    fullAlternativeSources: number;
    bands: { secure: number; watch: number; atRisk: number };
  };
}

export const DEFAULT_POLICY: Policy = {
  version: "sim-policy-v2",
  demandModel: "adaptive",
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
  minShelfLifeAtReceiptDays: 14,
  expiryBufferDays: 3,
  criticalityWeight: { 1: 3, 2: 2, 3: 1 },
  accessUpliftMax: 0.5,
  limitedSourceCount: 1,
  slowRouteHours: 6,
  reviewPeriodDays: 30,
  score: { ...SCORE_POLICY, weights: { ...SCORE_WEIGHTS }, bands: { ...SCORE_BANDS } },
};
