import type { Severity } from "../../domain/assess";
import type { FacilityInfo, NetworkSnapshot, PairAssessment } from "./network";

const RANK: Record<Severity, number> = {
  critical: 4,
  high: 3,
  moderate: 2,
  low: 1,
  none: 0,
  unknown: -1,
};

export interface FacilityRollup {
  facility: FacilityInfo;
  worst: Severity;
  atRiskPairs: number;
  assessedPairs: number;
  freshness: "fresh" | "stale" | "unknown";
  ageHours: number | null;
}

export interface NetworkSummary {
  facilitiesMonitored: number;
  pairsAssessed: number;
  predictedStockouts: number;
  bySeverity: Record<Severity, number>;
  /** Tier-1 medicines whose normal intervention window is closing or missed. Shown regardless of any aggregate score. */
  tier1Alerts: PairAssessment[];
  normalWindowMissed: number;
  expiryExposure: { pairs: number; units: number };
  dataQuality: {
    staleFacilities: FacilityInfo[];
    insufficientEvidencePairs: number;
    expiredUnitsOnHand: number;
    heldUnits: number;
  };
  queue: PairAssessment[];
  facilities: FacilityRollup[];
}

export function severityRank(s: Severity): number {
  return RANK[s];
}

/** Orders pairs by urgency: severity, then criticality tier, then pessimistic time to stockout. */
export function byUrgency(a: PairAssessment, b: PairAssessment): number {
  return (
    RANK[b.assessment.severity] - RANK[a.assessment.severity] ||
    a.medicine.tier - b.medicine.tier ||
    (a.assessment.pessimisticStockoutInDays ?? Infinity) -
      (b.assessment.pessimisticStockoutInDays ?? Infinity) ||
    a.facility.code.localeCompare(b.facility.code) ||
    a.medicine.code.localeCompare(b.medicine.code)
  );
}

export function summarizeNetwork(snapshot: NetworkSnapshot): NetworkSummary {
  const { pairs, facilities } = snapshot;
  const bySeverity: Record<Severity, number> = {
    critical: 0,
    high: 0,
    moderate: 0,
    low: 0,
    none: 0,
    unknown: 0,
  };
  let predictedStockouts = 0;
  let normalWindowMissed = 0;
  let expiryPairs = 0;
  let expiryUnits = 0;
  let insufficient = 0;
  let expired = 0;
  let held = 0;
  const tier1Alerts: PairAssessment[] = [];

  for (const p of pairs) {
    const a = p.assessment;
    bySeverity[a.severity]++;
    if (a.pessimisticStockoutInDays !== null) predictedStockouts++;
    const dl = a.procurementDeadline?.state;
    if (dl === "window_missed") normalWindowMissed++;
    if (p.medicine.tier === 1 && (dl === "window_missed" || dl === "immediate"))
      tier1Alerts.push(p);
    if (a.expiryLossUnits !== null && a.expiryLossUnits > 0) {
      expiryPairs++;
      expiryUnits += a.expiryLossUnits;
    }
    if (a.severity === "unknown") insufficient++;
    expired += a.stock.expired;
    held += a.stock.held;
  }

  const queue = pairs.filter((p) => RANK[p.assessment.severity] > 0).sort(byUrgency);

  const rollups: FacilityRollup[] = facilities.map((facility) => {
    const own = pairs.filter((p) => p.facility.id === facility.id);
    const worst = own.reduce<Severity>(
      (w, p) => (RANK[p.assessment.severity] > RANK[w] ? p.assessment.severity : w),
      "none",
    );
    const first = own[0]?.assessment.freshness;
    return {
      facility,
      worst: own.length === 0 ? "unknown" : worst,
      atRiskPairs: own.filter((p) => RANK[p.assessment.severity] > 0).length,
      assessedPairs: own.length,
      freshness: first?.state ?? "unknown",
      ageHours: first?.ageHours ?? null,
    };
  });

  return {
    facilitiesMonitored: facilities.length,
    pairsAssessed: pairs.length,
    predictedStockouts,
    bySeverity,
    tier1Alerts: tier1Alerts.sort(byUrgency),
    normalWindowMissed,
    expiryExposure: { pairs: expiryPairs, units: expiryUnits },
    dataQuality: {
      staleFacilities: rollups.filter((r) => r.freshness === "stale").map((r) => r.facility),
      insufficientEvidencePairs: insufficient,
      expiredUnitsOnHand: expired,
      heldUnits: held,
    },
    queue,
    facilities: rollups.sort(
      (a, b) => RANK[b.worst] - RANK[a.worst] || a.facility.code.localeCompare(b.facility.code),
    ),
  };
}
