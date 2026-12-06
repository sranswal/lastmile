/** The editable policy parameters, grouped for the editor. Paths address the Policy object. */
export interface PolicyField {
  path: string;
  label: string;
  unit: string;
  step?: number;
  hint?: string;
}

export const POLICY_GROUPS: { title: string; description: string; fields: PolicyField[] }[] = [
  {
    title: "Forecasting",
    description: "How demand is estimated and how far ahead risk is projected.",
    fields: [
      { path: "horizonDays", label: "Forecast horizon", unit: "days" },
      { path: "historyWindowDays", label: "History window", unit: "days" },
      { path: "minObservedDays", label: "Minimum history to forecast", unit: "observed days" },
      { path: "adequateObservedDays", label: "Adequate history", unit: "observed days" },
      { path: "ewmaHalfLifeDays", label: "Weighted estimate half-life", unit: "days", step: 0.5 },
      { path: "risingRatio", label: "Rising-demand ratio", unit: "x earlier level", step: 0.05 },
      {
        path: "maxCensoredShare",
        label: "Stockout-day share that limits evidence",
        unit: "share (0-1)",
        step: 0.05,
      },
      {
        path: "pessimisticZ",
        label: "Pessimistic estimate",
        unit: "standard deviations",
        step: 0.01,
        hint: "1.28 is about the 10th percentile of stockout time",
      },
      { path: "staleAfterHours", label: "Inventory treated as stale after", unit: "hours" },
    ],
  },
  {
    title: "Safety stock and risk bands",
    description: "Buffers by criticality tier and the days-to-stockout limits for each risk level.",
    fields: [
      {
        path: "tiers.1.z",
        label: "Tier 1 service factor",
        unit: "standard deviations",
        step: 0.01,
      },
      { path: "tiers.1.minCoverDays", label: "Tier 1 minimum cover", unit: "days" },
      {
        path: "tiers.2.z",
        label: "Tier 2 service factor",
        unit: "standard deviations",
        step: 0.01,
      },
      { path: "tiers.2.minCoverDays", label: "Tier 2 minimum cover", unit: "days" },
      {
        path: "tiers.3.z",
        label: "Tier 3 service factor",
        unit: "standard deviations",
        step: 0.01,
      },
      { path: "tiers.3.minCoverDays", label: "Tier 3 minimum cover", unit: "days" },
      { path: "severityDays.critical", label: "Critical within", unit: "days", step: 0.5 },
      { path: "severityDays.high", label: "High within", unit: "days", step: 0.5 },
      { path: "severityDays.moderate", label: "Moderate within", unit: "days", step: 0.5 },
    ],
  },
  {
    title: "Interventions and timing",
    description: "Durations assumed for approval, preparation, and supply, and deadline margins.",
    fields: [
      { path: "approvalHours", label: "Approval time", unit: "hours", step: 0.5 },
      { path: "dispatchPrepHours", label: "Dispatch preparation", unit: "hours", step: 0.5 },
      { path: "defaultLeadTimeDays", label: "Lead time when unknown", unit: "days" },
      { path: "reviewPeriodDays", label: "Order cycle", unit: "days" },
      { path: "tiers.1.bufferHours", label: "Tier 1 deadline buffer", unit: "hours", step: 0.5 },
      { path: "tiers.2.bufferHours", label: "Tier 2 deadline buffer", unit: "hours", step: 0.5 },
      { path: "tiers.3.bufferHours", label: "Tier 3 deadline buffer", unit: "hours", step: 0.5 },
      { path: "sufficientWindowHours", label: "Sufficient window from", unit: "hours" },
      { path: "soonWindowHours", label: "Immediate action below", unit: "hours" },
    ],
  },
  {
    title: "Expiry eligibility",
    description: "Shelf life a transferred batch must keep, and the margin before expiry.",
    fields: [
      { path: "minShelfLifeAtReceiptDays", label: "Minimum shelf life on arrival", unit: "days" },
      { path: "expiryBufferDays", label: "Use before expiry by", unit: "days" },
    ],
  },
  {
    title: "Allocation priority and equity",
    description: "Weights used to compare shortages of different medicines and facilities.",
    fields: [
      { path: "criticalityWeight.1", label: "Tier 1 weight", unit: "weight", step: 0.1 },
      { path: "criticalityWeight.2", label: "Tier 2 weight", unit: "weight", step: 0.1 },
      { path: "criticalityWeight.3", label: "Tier 3 weight", unit: "weight", step: 0.1 },
      { path: "accessUpliftMax", label: "Maximum access uplift", unit: "share", step: 0.05 },
      { path: "limitedSourceCount", label: "Limited-access threshold", unit: "feasible sources" },
      { path: "slowRouteHours", label: "Hard-to-reach transit above", unit: "hours", step: 0.5 },
    ],
  },
  {
    title: "Medicine Security Score",
    description: "Dimension weights (must total 100), coverage thresholds, and bands.",
    fields: [
      { path: "score.weights.coverage", label: "Coverage weight", unit: "points" },
      {
        path: "score.weights.critical_availability",
        label: "Life-saving availability weight",
        unit: "points",
      },
      {
        path: "score.weights.replenishment_reliability",
        label: "Replenishment reliability weight",
        unit: "points",
      },
      { path: "score.weights.expiry_exposure", label: "Expiry exposure weight", unit: "points" },
      {
        path: "score.weights.alternative_supply",
        label: "Alternative supply weight",
        unit: "points",
      },
      { path: "score.weights.data_quality", label: "Data quality weight", unit: "points" },
      {
        path: "score.provisionalBelowCoverage",
        label: "Provisional below coverage",
        unit: "share (0-1)",
        step: 0.05,
      },
      {
        path: "score.unavailableBelowCoverage",
        label: "No score below coverage",
        unit: "share (0-1)",
        step: 0.05,
      },
      { path: "score.fullCoverDays", label: "Full cover at", unit: "days" },
      {
        path: "score.criticalCoverDays",
        label: "Life-saving cover counted unavailable below",
        unit: "days",
      },
      {
        path: "score.fullAlternativeSources",
        label: "Fully resilient at",
        unit: "alternative sources",
      },
      { path: "score.bands.secure", label: "Secure from", unit: "points" },
      { path: "score.bands.watch", label: "Watch from", unit: "points" },
      { path: "score.bands.atRisk", label: "At risk from", unit: "points" },
    ],
  },
];

export function getPath(obj: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);
}

/** Returns a deep copy of `obj` with `path` set to `value`. */
export function setPath<T>(obj: T, path: string, value: unknown): T {
  const copy = structuredClone(obj) as Record<string, unknown>;
  const keys = path.split(".");
  let o = copy;
  for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[keys.at(-1)!] = value;
  return copy as T;
}
