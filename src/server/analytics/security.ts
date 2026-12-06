import { DEFAULT_POLICY, type Policy } from "../../domain/policy";
import { scoreFacility, type OrderInput, type SecurityScore } from "../../domain/score";
import type { FacilityInfo, NetworkSnapshot } from "./network";

export interface FacilityScore {
  facility: FacilityInfo;
  score: SecurityScore;
}

/** Scores every facility from the same snapshot used by forecasts and recommendations. */
export function scoresFromSnapshot(
  snapshot: NetworkSnapshot,
  policy: Policy = DEFAULT_POLICY,
): FacilityScore[] {
  const usableAt = new Map<string, number>();
  for (const p of snapshot.pairs)
    usableAt.set(
      `${p.facility.id}|${p.medicine.id}`,
      p.assessment.freshness.state === "fresh" ? p.assessment.stock.usable : 0,
    );

  return snapshot.facilities.map((facility) => {
    const own = snapshot.pairs.filter((p) => p.facility.id === facility.id);
    const pairs = own.map((p) => {
      const sources = snapshot.facilities.filter((f) => {
        if (f.id === facility.id || (usableAt.get(`${f.id}|${p.medicine.id}`) ?? 0) <= 0)
          return false;
        const r = snapshot.routes.find(
          (x) => x.fromFacilityId === f.id && x.toFacilityId === facility.id,
        );
        return !!r && r.available && (p.medicine.storage !== "cold_chain" || r.coldChain);
      }).length;
      return {
        medicineName: p.medicine.name,
        tier: p.medicine.tier,
        assessment: p.assessment,
        alternativeSources: sources,
      };
    });
    const orders: OrderInput[] = own.flatMap((p) => [
      ...p.assessment.incoming.counted
        .filter((c) => (c.source ?? "order") === "order")
        .map(() => ({ status: "confirmed" as const, overdue: false })),
      ...p.assessment.incoming.excluded
        .filter((e) => /Delayed|Overdue/.test(e.reason))
        .map((e) => ({
          status: /Delayed/.test(e.reason) ? ("delayed" as const) : ("confirmed" as const),
          overdue: /Overdue/.test(e.reason),
        })),
    ]);
    const freshness = own[0]?.assessment.freshness.state ?? "unknown";
    return { facility, score: scoreFacility({ pairs, orders, freshness, policy }) };
  });
}
