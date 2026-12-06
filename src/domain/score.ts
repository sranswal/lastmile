import type { Assessment } from "./assess";
import type { Policy, Tier } from "./policy";

/*
 * Medicine Security Score: a transparent operational indicator for one facility, from 0 to 100.
 * It is a simulated operational measure, not a clinically validated or official standard.
 *
 *   score = 100 x sum(weight_i x value_i) / sum(weight_i over assessed dimensions)
 *
 * Dimensions without evidence are excluded rather than scored as good, and the share of weight
 * that was assessed is reported as assessment coverage. Low coverage makes the score provisional
 * or unavailable. Tier 1 medicines needing immediate action raise a separate critical alert and
 * cap the displayed band, whatever the number.
 */

export type DimensionId =
  | "coverage"
  | "critical_availability"
  | "expiry_exposure"
  | "replenishment_reliability"
  | "alternative_supply"
  | "data_quality";

export const SCORE_WEIGHTS: Record<DimensionId, number> = {
  coverage: 30,
  critical_availability: 25,
  expiry_exposure: 10,
  replenishment_reliability: 15,
  alternative_supply: 10,
  data_quality: 10,
};

export const SCORE_POLICY = {
  version: "sim-score-v1",
  /** At least this share of weight must be assessed for a definitive score. */
  provisionalBelowCoverage: 0.7,
  /** Below this share no score is shown. */
  unavailableBelowCoverage: 0.5,
  /** Days of pessimistic cover that count as fully covered. */
  fullCoverDays: 28,
  /** Tier 1 pairs with less pessimistic cover than this count as unavailable for critical availability. */
  criticalCoverDays: 7,
  /** Reachable alternative sources that count as fully resilient. */
  fullAlternativeSources: 2,
};

export type Band = "secure" | "watch" | "at_risk" | "critical";
export type ScoreStatus = "definitive" | "provisional" | "unavailable";

export interface PairInput {
  medicineName: string;
  tier: Tier;
  assessment: Assessment;
  /** Other facilities with usable stock of this medicine reachable over an open, suitable route. */
  alternativeSources: number;
}

export interface OrderInput {
  status: "confirmed" | "delayed";
  overdue: boolean;
}

export interface Dimension {
  id: DimensionId;
  weight: number;
  /** 0..1, or null when not assessed. */
  value: number | null;
  detail: string;
}

export interface SecurityScore {
  version: string;
  score: number | null;
  status: ScoreStatus;
  /** Share of total weight that had evidence, 0..1. */
  coverage: number;
  /** Band from the number alone. */
  numericBand: Band | null;
  /** Band shown to users after critical overrides. */
  displayedBand: Band | null;
  criticalAlerts: { medicine: string; reason: string }[];
  dimensions: Dimension[];
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

export const SCORE_BANDS = { secure: 80, watch: 60, atRisk: 40 };

export function bandFor(score: number, bands = SCORE_BANDS): Band {
  return score >= bands.secure
    ? "secure"
    : score >= bands.watch
      ? "watch"
      : score >= bands.atRisk
        ? "at_risk"
        : "critical";
}

export function scoreFacility(input: {
  pairs: PairInput[];
  orders: OrderInput[];
  freshness: "fresh" | "stale" | "unknown";
  policy: Policy;
}): SecurityScore {
  const { pairs, policy } = input;
  const P = policy.score;
  const W = policy.score.weights;
  const withDemand = pairs.filter((p) => p.assessment.demand.dailyDemand !== null);
  const dims: Dimension[] = [];

  // 1. Forecast stock coverage, weighted by medicine criticality.
  if (withDemand.length > 0) {
    let num = 0;
    let den = 0;
    for (const p of withDemand) {
      const days = p.assessment.pessimisticStockoutInDays ?? P.fullCoverDays;
      const w = policy.criticalityWeight[p.tier];
      num += w * clamp(days / P.fullCoverDays);
      den += w;
    }
    dims.push({
      id: "coverage",
      weight: W.coverage,
      value: num / den,
      detail: `Criticality-weighted pessimistic cover across ${withDemand.length} medicines, ${P.fullCoverDays} days counting as full`,
    });
  } else {
    dims.push({
      id: "coverage",
      weight: W.coverage,
      value: null,
      detail: "No medicine has enough history to forecast",
    });
  }

  // 2. Critical (Tier 1) medicine availability.
  const tier1 = withDemand.filter((p) => p.tier === 1);
  if (tier1.length > 0) {
    const ok = tier1.filter(
      (p) =>
        p.assessment.pessimisticStockoutInDays === null ||
        p.assessment.pessimisticStockoutInDays > P.criticalCoverDays,
    ).length;
    dims.push({
      id: "critical_availability",
      weight: W.critical_availability,
      value: ok / tier1.length,
      detail: `${ok} of ${tier1.length} life-saving medicines have more than ${P.criticalCoverDays} days of pessimistic cover`,
    });
  } else {
    dims.push({
      id: "critical_availability",
      weight: W.critical_availability,
      value: null,
      detail: "No life-saving medicine with enough history is stocked here",
    });
  }

  // 3. Expiry exposure: share of usable stock projected to expire unused.
  const usable = pairs.reduce((s, p) => s + p.assessment.stock.usable, 0);
  const loss = pairs.reduce((s, p) => s + (p.assessment.expiryLossUnits ?? 0), 0);
  dims.push(
    usable > 0
      ? {
          id: "expiry_exposure",
          weight: W.expiry_exposure,
          value: 1 - clamp(loss / usable),
          detail: `${Math.round(loss)} of ${Math.round(usable)} usable units projected to expire unused within ${policy.horizonDays} days`,
        }
      : {
          id: "expiry_exposure",
          weight: W.expiry_exposure,
          value: null,
          detail: "No usable stock on record",
        },
  );

  // 4. Replenishment reliability: open orders that are on schedule. No order history means not assessed.
  if (input.orders.length > 0) {
    const onTrack = input.orders.filter((o) => o.status === "confirmed" && !o.overdue).length;
    dims.push({
      id: "replenishment_reliability",
      weight: W.replenishment_reliability,
      value: onTrack / input.orders.length,
      detail: `${onTrack} of ${input.orders.length} open orders are on schedule (delayed and overdue orders count against)`,
    });
  } else {
    dims.push({
      id: "replenishment_reliability",
      weight: W.replenishment_reliability,
      value: null,
      detail: "No open orders to assess; delivery history is not yet recorded",
    });
  }

  // 5. Alternative supply: reachable sources per medicine.
  if (pairs.length > 0) {
    const v =
      pairs.reduce((s, p) => s + clamp(p.alternativeSources / P.fullAlternativeSources), 0) /
      pairs.length;
    const isolated = pairs.filter((p) => p.alternativeSources === 0).length;
    dims.push({
      id: "alternative_supply",
      weight: W.alternative_supply,
      value: v,
      detail: `${isolated} of ${pairs.length} medicines have no other reachable source over an open route`,
    });
  } else {
    dims.push({
      id: "alternative_supply",
      weight: W.alternative_supply,
      value: null,
      detail: "No medicines on record",
    });
  }

  // 6. Data quality: report freshness and history sufficiency.
  if (pairs.length > 0 && input.freshness !== "unknown") {
    const insufficient = pairs.filter(
      (p) => p.assessment.demand.evidence === "insufficient",
    ).length;
    const v = 0.5 * (input.freshness === "fresh" ? 1 : 0) + 0.5 * (1 - insufficient / pairs.length);
    dims.push({
      id: "data_quality",
      weight: W.data_quality,
      value: v,
      detail: `Inventory report ${input.freshness}; ${insufficient} of ${pairs.length} medicines lack enough history`,
    });
  } else {
    dims.push({
      id: "data_quality",
      weight: W.data_quality,
      value: null,
      detail: "Report time unknown",
    });
  }

  const total = Object.values(W).reduce((s, w) => s + w, 0);
  const assessed = dims.filter((d) => d.value !== null);
  const coverage = assessed.reduce((s, d) => s + d.weight, 0) / total;
  const raw = assessed.length
    ? (100 * assessed.reduce((s, d) => s + d.weight * d.value!, 0)) /
      assessed.reduce((s, d) => s + d.weight, 0)
    : null;
  const status: ScoreStatus =
    coverage < P.unavailableBelowCoverage || raw === null
      ? "unavailable"
      : coverage < P.provisionalBelowCoverage
        ? "provisional"
        : "definitive";
  const score = status === "unavailable" || raw === null ? null : Math.round(raw);

  const criticalAlerts = pairs
    .filter(
      (p) =>
        p.tier === 1 &&
        (p.assessment.procurementDeadline?.state === "immediate" ||
          p.assessment.procurementDeadline?.state === "window_missed"),
    )
    .map((p) => ({
      medicine: p.medicineName,
      reason:
        p.assessment.procurementDeadline!.state === "window_missed"
          ? "Normal supply window missed"
          : "Immediate action required",
    }));

  const numericBand = score === null ? null : bandFor(score, P.bands);
  let displayedBand = numericBand;
  if (
    displayedBand &&
    criticalAlerts.length > 0 &&
    (displayedBand === "secure" || displayedBand === "watch")
  )
    displayedBand = "at_risk";

  return {
    version: P.version,
    score,
    status,
    coverage,
    numericBand,
    displayedBand,
    criticalAlerts,
    dimensions: dims,
  };
}
