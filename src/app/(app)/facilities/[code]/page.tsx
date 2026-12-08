import { FacilityTypeLabel } from "@/components/icons/facility-type";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { RiskBadge } from "@/components/ui/risk-badges";
import { BAND_LABEL, ScoreBadge } from "@/components/ui/score-badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { SCORE_POLICY, type DimensionId } from "@/domain/score";
import { fmtAge, fmtDec, fmtInt } from "@/lib/format";
import { getScores, getSnapshot } from "@/server/analytics/load";
import { byUrgency } from "@/server/analytics/summary";

export const dynamic = "force-dynamic";

const DIMENSION_LABEL: Record<DimensionId, string> = {
  coverage: "Forecast stock coverage",
  critical_availability: "Life-saving medicine availability",
  expiry_exposure: "Expiry exposure",
  replenishment_reliability: "Replenishment reliability",
  alternative_supply: "Alternative supply",
  data_quality: "Data quality",
};

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  return { title: (await params).code };
}

export default async function FacilityPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [snapshot, scores] = await Promise.all([getSnapshot(), getScores()]);
  const entry = scores.find((s) => s.facility.code === code);
  if (!entry) notFound();
  const { facility, score } = entry;
  const pairs = snapshot.pairs.filter((p) => p.facility.id === facility.id).sort(byUrgency);
  const freshness = pairs[0]?.assessment.freshness;

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 text-xs text-slate-600">
        <Link href="/pulse" className="underline">
          Pulse
        </Link>{" "}
        / {facility.name}
      </nav>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">{facility.name}</h1>
          <p className="text-sm text-slate-600">
            <FacilityTypeLabel type={facility.type} /> · inventory reported{" "}
            {fmtAge(freshness?.ageHours ?? null)}
            {freshness?.state === "stale" ? " (stale)" : ""}
          </p>
        </div>
        {snapshot.workspace !== "operational" ? <DataStateTag state="simulated" /> : null}
      </header>

      {score.criticalAlerts.length > 0 ? (
        <section
          aria-labelledby="alerts"
          className="mb-6 rounded-panel border border-critical/40 bg-critical-bg p-4"
        >
          <h2 id="alerts" className="font-display text-base font-semibold text-critical">
            Critical intervention alerts
          </h2>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {score.criticalAlerts.map((a) => (
              <li key={a.medicine}>
                {a.medicine}: {a.reason}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-slate-600">
            These alerts stand on their own and cap the displayed band, whatever the numeric score.
          </p>
        </section>
      ) : null}

      <section
        aria-labelledby="score"
        className="mb-6 rounded-panel border border-line bg-surface p-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="score" className="font-display text-base font-semibold text-forest-900">
            Medicine Security Score
          </h2>
          <ScoreBadge score={score} />
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Assessment coverage {Math.round(score.coverage * 100)}% of the scoring weight
          {score.status === "provisional"
            ? `: provisional, below the ${Math.round(SCORE_POLICY.provisionalBelowCoverage * 100)}% needed for a definitive score`
            : ""}
          {score.status === "unavailable"
            ? `: below ${Math.round(SCORE_POLICY.unavailableBelowCoverage * 100)}%, so no score is shown`
            : ""}
          .
          {score.numericBand && score.displayedBand !== score.numericBand
            ? ` The composite score ${score.score} alone would be ${BAND_LABEL[score.numericBand]}. The operational band is capped at ${BAND_LABEL[score.displayedBand!]} because ${score.criticalAlerts.length === 1 ? "a life-saving medicine needs" : `${score.criticalAlerts.length} life-saving medicines need`} immediate action (listed above). The number is not changed.`
            : ""}
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Score dimensions</caption>
            <thead className="text-xs uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="py-1 pr-3">
                  Dimension
                </th>
                <th scope="col" className="py-1 pr-3 text-right">
                  Weight
                </th>
                <th scope="col" className="py-1 pr-3 text-right">
                  Value
                </th>
                <th scope="col" className="py-1">
                  Evidence
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {score.dimensions.map((d) => (
                <tr key={d.id}>
                  <th scope="row" className="py-1.5 pr-3 font-semibold">
                    {DIMENSION_LABEL[d.id]}
                  </th>
                  <td className="tabular py-1.5 pr-3 text-right">{d.weight}</td>
                  <td className="tabular py-1.5 pr-3 text-right">
                    {d.value === null ? (
                      <StatusBadge severity="inactive">Not assessed</StatusBadge>
                    ) : (
                      `${Math.round(d.value * 100)}%`
                    )}
                  </td>
                  <td className="py-1.5 text-slate-600">{d.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-600">
          Score {SCORE_POLICY.version}: an operational indicator, not a clinical or official
          standard. Missing evidence is excluded and disclosed, never scored as good. Score history
          is not stored, so changes over time are not shown.
        </p>
      </section>

      <section aria-labelledby="meds">
        <h2 id="meds" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Medicines
        </h2>
        <div className="overflow-x-auto rounded-panel border border-line bg-surface">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <caption className="sr-only">Medicines at this facility</caption>
            <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Medicine
                </th>
                <th scope="col" className="px-3 py-2">
                  Risk
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Usable
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Daily demand
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Stockout (pessimistic)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {pairs.map((p) => (
                <tr key={p.medicine.id}>
                  <td className="px-3 py-2">
                    <Link
                      className="font-semibold text-forest-900 underline"
                      href={`/foresight/${facility.code}/${p.medicine.code}`}
                    >
                      {p.medicine.name}
                    </Link>
                    <div className="text-xs text-slate-600">
                      {p.medicine.strength} · Tier {p.medicine.tier}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <RiskBadge severity={p.assessment.severity} />
                  </td>
                  <td className="tabular px-3 py-2 text-right">
                    {fmtInt(p.assessment.stock.usable)}
                  </td>
                  <td className="tabular px-3 py-2 text-right">
                    {p.assessment.demand.dailyDemand === null
                      ? "n/a"
                      : fmtDec(p.assessment.demand.dailyDemand)}
                  </td>
                  <td className="tabular px-3 py-2 text-right">
                    {p.assessment.demand.dailyDemand === null
                      ? "n/a"
                      : p.assessment.pessimisticStockoutInDays === null
                        ? "None in 28 d"
                        : `${fmtDec(p.assessment.pessimisticStockoutInDays)} d`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
