import Link from "next/link";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { MetricCard } from "@/components/ui/metric-card";
import { DeadlineBadge, RiskBadge } from "@/components/ui/risk-badges";
import { StatusBadge } from "@/components/ui/status-badge";
import { DEFAULT_POLICY } from "@/domain/policy";
import { FACILITY_TYPE_LABEL, fmtAge, fmtDec, fmtInt } from "@/lib/format";
import { getPlan, getProcurement, getScores, getSnapshot } from "@/server/analytics/load";
import { ScoreBadge } from "@/components/ui/score-badge";
import { summarizeNetwork } from "@/server/analytics/summary";

export const dynamic = "force-dynamic";

export const metadata = { title: "Pulse" };

export default async function PulsePage() {
  const snapshot = await getSnapshot();
  const plan = await getPlan();
  const summary = summarizeNetwork(snapshot);
  const proposed = plan.recipients.reduce((n, r) => n + r.proposals.length, 0);
  const unitsProposed = plan.recipients.reduce(
    (n, r) => n + r.proposals.reduce((m, p) => m + p.quantity, 0),
    0,
  );
  const procurement = await getProcurement();
  const scoreBy = new Map((await getScores()).map((s) => [s.facility.id, s.score]));
  const urgentOrders = procurement.filter((i) => i.recommendation.urgency !== "planned");
  const emergencies = procurement.filter((i) => i.recommendation.urgency === "emergency").length;
  const horizon = DEFAULT_POLICY.horizonDays;

  if (summary.pairsAssessed === 0) {
    return (
      <>
        <PageHeader asOf={snapshot.asOf} />
        <section
          aria-labelledby="no-data"
          className="rounded-panel border border-line bg-surface p-6"
        >
          <h2 id="no-data" className="font-display text-lg font-semibold text-forest-900">
            No inventory records in this workspace
          </h2>
          <p className="mt-2 max-w-prose text-sm text-slate-600">
            Pulse is calculated from inventory, consumption, and order records. None exist here yet.
            Load the simulated network with <code className="font-mono">pnpm db:seed</code> or
            import records.
          </p>
        </section>
      </>
    );
  }

  return (
    <>
      <PageHeader asOf={snapshot.asOf} />

      {summary.tier1Alerts.length > 0 ? (
        <section
          aria-labelledby="tier1"
          className="mb-6 rounded-panel border border-critical/40 bg-critical-bg p-4"
        >
          <h2 id="tier1" className="font-display text-base font-semibold text-critical">
            Life-saving medicines needing immediate attention
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Tier 1 medicines whose normal supply window is closing or missed. Shown regardless of
            any facility-level rating.
          </p>
          <ul className="mt-2 divide-y divide-critical/20">
            {summary.tier1Alerts.map((p) => (
              <li
                key={`${p.facility.id}-${p.medicine.id}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm"
              >
                <Link
                  className="font-semibold text-forest-900 underline underline-offset-2"
                  href={`/foresight/${p.facility.code}/${p.medicine.code}`}
                >
                  {p.medicine.name} at {p.facility.name}
                </Link>
                <span className="tabular text-slate-600">
                  {p.assessment.pessimisticStockoutInDays === null
                    ? ""
                    : `stockout in ${fmtDec(p.assessment.pessimisticStockoutInDays)} days (pessimistic)`}
                </span>
                {p.assessment.procurementDeadline ? (
                  <DeadlineBadge state={p.assessment.procurementDeadline.state} />
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <dl className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-8">
        <MetricCard
          label="Facilities monitored"
          value={summary.facilitiesMonitored}
          hint={`${summary.pairsAssessed} facility-medicine pairs assessed`}
        />
        <MetricCard
          label="Predicted stockouts"
          value={summary.predictedStockouts}
          hint={`Pairs projected to run out within ${horizon} days (pessimistic estimate)`}
        />
        <MetricCard
          label="Critical or high risk"
          value={summary.bySeverity.critical + summary.bySeverity.high}
          hint={`${summary.bySeverity.critical} critical, ${summary.bySeverity.high} high`}
        />
        <MetricCard
          label="Normal supply window missed"
          value={summary.normalWindowMissed}
          hint="Standard procurement cannot arrive before the modeled stockout"
        />
        <MetricCard
          label="Transfers proposed"
          value={proposed}
          hint={`${fmtInt(unitsProposed)} units across ${plan.recipients.length} shortages. Awaiting human approval; heuristic, not proven optimal`}
        />
        <MetricCard
          label="Urgent procurement"
          value={urgentOrders.length}
          hint={`${emergencies} need an emergency supply route; residual after proposed transfers`}
        />
        <MetricCard
          label="Expiry exposure"
          value={`${fmtInt(summary.expiryExposure.units)} units`}
          hint={`${summary.expiryExposure.pairs} pairs expected to expire unused within ${horizon} days`}
        />
        <MetricCard
          label="Data quality"
          value={
            summary.dataQuality.staleFacilities.length +
            summary.dataQuality.insufficientEvidencePairs
          }
          hint={`${summary.dataQuality.staleFacilities.length} stale facilities, ${summary.dataQuality.insufficientEvidencePairs} pairs with insufficient history`}
        />
      </dl>

      <section aria-labelledby="queue" className="mb-8">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 id="queue" className="font-display text-lg font-semibold text-forest-900">
            Intervention queue
          </h2>
          <p className="text-xs text-slate-600">
            Ordered by risk, medicine criticality, then time to stockout
          </p>
        </div>
        {summary.queue.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            No stockouts are projected within {horizon} days.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-panel border border-line bg-surface">
            <table className="w-full min-w-[56rem] text-left text-sm">
              <caption className="sr-only">Predicted shortages ordered by urgency</caption>
              <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Medicine
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Facility
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Risk
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Usable stock
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Stockout (expected / pessimistic)
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Supplier-order window
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {summary.queue.slice(0, 20).map((p) => {
                  const a = p.assessment;
                  return (
                    <tr key={`${p.facility.id}-${p.medicine.id}`}>
                      <td className="px-3 py-2">
                        <Link
                          className="font-semibold text-forest-900 underline underline-offset-2"
                          href={`/foresight/${p.facility.code}/${p.medicine.code}`}
                        >
                          {p.medicine.name}
                        </Link>
                        <div className="text-xs text-slate-600">
                          {p.medicine.strength} · Tier {p.medicine.tier}
                        </div>
                      </td>
                      <td className="px-3 py-2">{p.facility.name}</td>
                      <td className="px-3 py-2">
                        <RiskBadge severity={a.severity} />
                      </td>
                      <td className="tabular px-3 py-2 text-right">
                        {fmtInt(a.stock.usable)} {p.medicine.unit}s
                      </td>
                      <td className="tabular px-3 py-2 text-right">
                        {a.stockoutInDays === null ? "None" : `${fmtDec(a.stockoutInDays)} d`} /{" "}
                        {a.pessimisticStockoutInDays === null
                          ? "None"
                          : `${fmtDec(a.pessimisticStockoutInDays)} d`}
                      </td>
                      <td className="px-3 py-2">
                        {a.procurementDeadline ? (
                          <DeadlineBadge state={a.procurementDeadline.state} />
                        ) : (
                          <span className="text-slate-600">Not applicable</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {summary.queue.length > 20 ? (
          <p className="mt-2 text-xs text-slate-600">
            Showing 20 of {summary.queue.length}.{" "}
            <Link className="underline" href="/foresight">
              See all in Foresight
            </Link>
            .
          </p>
        ) : null}
      </section>

      <section aria-labelledby="facilities">
        <h2 id="facilities" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Facilities
        </h2>
        <div className="overflow-x-auto rounded-panel border border-line bg-surface">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Facility risk and data freshness</caption>
            <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Facility
                </th>
                <th scope="col" className="px-3 py-2">
                  Type
                </th>
                <th scope="col" className="px-3 py-2">
                  Security score
                </th>
                <th scope="col" className="px-3 py-2">
                  Highest risk
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Medicines at risk
                </th>
                <th scope="col" className="px-3 py-2">
                  Inventory report
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {summary.facilities.map((r) => (
                <tr key={r.facility.id}>
                  <td className="px-3 py-2">
                    <Link
                      className="font-semibold text-forest-900 underline"
                      href={`/facilities/${r.facility.code}`}
                    >
                      {r.facility.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    {FACILITY_TYPE_LABEL[r.facility.type] ?? r.facility.type}
                  </td>
                  <td className="px-3 py-2">
                    {scoreBy.get(r.facility.id) ? (
                      <ScoreBadge score={scoreBy.get(r.facility.id)!} />
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    <RiskBadge severity={r.worst} />
                  </td>
                  <td className="tabular px-3 py-2 text-right">
                    {r.atRiskPairs} of {r.assessedPairs}
                  </td>
                  <td className="px-3 py-2">
                    {r.freshness === "stale" ? (
                      <StatusBadge severity="warning">Stale · {fmtAge(r.ageHours)}</StatusBadge>
                    ) : (
                      <span className="text-slate-600">{fmtAge(r.ageHours)}</span>
                    )}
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

function PageHeader({ asOf }: { asOf: string }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h1 className="font-display text-2xl font-bold text-forest-900">Pulse</h1>
        <p className="text-sm text-slate-600">Network command center</p>
      </div>
      <p className="flex items-center gap-2 text-xs text-slate-600">
        <DataStateTag state="simulated" />
        <span>
          As of {asOf} (UTC) · policy {DEFAULT_POLICY.version}
        </span>
      </p>
    </header>
  );
}
