import { FacilityTypeLabel } from "@/components/icons/facility-type";
import Link from "next/link";
import { INTERVENTION_TONE } from "@/components/lifeline/intervention-summary";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { DismissibleTip } from "@/components/ui/dismissible-tip";
import { MetricCard } from "@/components/ui/metric-card";
import { DeadlineBadge, RiskBadge } from "@/components/ui/risk-badges";
import { StatusBadge } from "@/components/ui/status-badge";
import { fmtAge, fmtDate, fmtDec, fmtInt } from "@/lib/format";
import {
  getExpiry,
  getInterventions,
  getPlan,
  getProcurement,
  getReadiness,
  getScores,
  getSnapshot,
} from "@/server/analytics/load";
import { ScoreBadge } from "@/components/ui/score-badge";
import { summarizeNetwork } from "@/server/analytics/summary";
import { can } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";

export const dynamic = "force-dynamic";

export const metadata = { title: "Pulse" };

export default async function PulsePage() {
  const actor = await requireActor();
  const snapshot = await getSnapshot();
  const readiness = await getReadiness();
  const summary = summarizeNetwork(snapshot);
  const simulated = snapshot.workspace !== "operational";
  const canSetUp = can(actor, "network.manage");

  if (summary.pairsAssessed === 0) {
    return (
      <>
        <PageHeader
          asOf={snapshot.asOf}
          simulated={simulated}
          policyVersion={snapshot.policyVersion}
        />
        <section
          aria-labelledby="no-data"
          className="rounded-panel border border-line bg-surface p-6"
        >
          <h2 id="no-data" className="font-display text-lg font-semibold text-forest-900">
            {readiness.isEmpty
              ? "This network is not set up yet"
              : "No stock or history recorded yet"}
          </h2>
          <p className="mt-2 max-w-prose text-sm text-slate-600">
            Pulse is calculated from facilities, inventory, and consumption records. Until they
            exist, LASTMILE cannot assess risk, so nothing here should be read as &quot;no
            risk&quot;.
          </p>
          <p className="mt-2 text-sm">
            Setup progress:{" "}
            {readiness.steps.filter((s) => s.id !== "review" && s.status === "done").length} of 6
            tasks complete.
          </p>
          {canSetUp ? (
            <Link
              href="/admin"
              className="mt-4 inline-block rounded-control bg-forest-900 px-4 py-2 text-sm font-semibold text-white hover:bg-forest-800"
            >
              Open network setup
            </Link>
          ) : (
            <p className="mt-3 text-sm text-slate-600">
              A network administrator needs to register facilities and medicines first.{" "}
              <Link className="underline" href="/admin">
                See setup progress
              </Link>
            </p>
          )}
        </section>
      </>
    );
  }

  const [plan, procurement, scores, interventions, expiry] = await Promise.all([
    getPlan(),
    getProcurement(),
    getScores(),
    getInterventions(),
    getExpiry(),
  ]);
  const proposed = plan.recipients.reduce((n, r) => n + r.proposals.length, 0);
  const unitsProposed = plan.recipients.reduce(
    (n, r) => n + r.proposals.reduce((m, p) => m + p.quantity, 0),
    0,
  );
  const scoreBy = new Map(scores.map((s) => [s.facility.id, s.score]));
  const urgentOrders = procurement.filter((i) => i.recommendation.urgency !== "planned");
  const emergencies = procurement.filter((i) => i.recommendation.urgency === "emergency").length;
  const horizon = snapshot.policy.horizonDays;
  const statusCounts = new Map<string, number>();
  for (const s of interventions.values())
    statusCounts.set(s.status, (statusCounts.get(s.status) ?? 0) + 1);
  const unassessed = summary.dataQuality.insufficientEvidencePairs;

  return (
    <>
      <PageHeader
        asOf={snapshot.asOf}
        simulated={simulated}
        policyVersion={snapshot.policyVersion}
      />

      {!readiness.complete && !simulated ? (
        <p
          role="note"
          className="mb-4 rounded-control border border-warning/40 bg-warning-bg p-3 text-sm text-warning"
        >
          Setup is incomplete, so some risks cannot be assessed yet.{" "}
          <Link href="/admin" className="font-semibold underline">
            Review data readiness
          </Link>
        </p>
      ) : null}

      {simulated ? (
        <DismissibleTip id="exploration-intro" title="Exploring the synthetic network">
          <p>
            {snapshot.facilities.length} facilities and {snapshot.medicines.length} essential
            medicines, all synthetic.{" "}
            <Link className="font-semibold underline" href="/tour">
              Take the guided tour
            </Link>{" "}
            to follow one shortage from detection to an approved plan.
          </p>
        </DismissibleTip>
      ) : null}

      {summary.queue.length > 0 ? (
        <section aria-labelledby="act-now" className="mb-6">
          <h2 id="act-now" className="mb-2 font-display text-lg font-semibold text-forest-900">
            Start here
          </h2>
          <ol className="grid gap-3 lg:grid-cols-3">
            {summary.queue.slice(0, 3).map((p, i) => {
              const a = p.assessment;
              const s = interventions.get(`${p.facility.id}|${p.medicine.id}`);
              return (
                <li
                  key={`${p.facility.id}-${p.medicine.id}`}
                  className="flex flex-col rounded-panel border border-line bg-surface p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-forest-900 text-sm font-bold text-white">
                      {i + 1}
                    </span>
                    <RiskBadge severity={a.severity} />
                  </div>
                  <p className="mt-3 font-display text-base font-semibold text-forest-900">
                    {p.medicine.name}
                  </p>
                  <p className="text-sm text-slate-600">{p.facility.name}</p>
                  <p className="mt-3 font-display text-2xl font-bold tabular text-forest-900">
                    {a.pessimisticStockoutInDays === null
                      ? "No stockout"
                      : `${fmtDec(a.pessimisticStockoutInDays)} days`}
                  </p>
                  <p className="text-xs text-slate-600">to stockout (pessimistic)</p>
                  <div className="mt-3 flex-1">
                    {s ? (
                      <StatusBadge severity={INTERVENTION_TONE[s.status]}>{s.label}</StatusBadge>
                    ) : null}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
                    <Link
                      className="text-forest-800 underline underline-offset-2"
                      href={`/lifeline?q=${encodeURIComponent(p.facility.name)}`}
                    >
                      Open the plan
                    </Link>
                    <Link
                      className="text-forest-800 underline underline-offset-2"
                      href={`/foresight/${p.facility.code}/${p.medicine.code}`}
                      aria-label={`Forecast for ${p.medicine.name} at ${p.facility.name}`}
                    >
                      Forecast
                    </Link>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      {summary.tier1Alerts.length > 0 ? (
        <section
          aria-labelledby="tier1"
          className="mb-6 rounded-panel border border-critical/40 bg-critical-bg p-4"
        >
          <h2 id="tier1" className="font-display text-base font-semibold text-critical">
            Life-saving medicines needing immediate attention
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Tier 1 medicines whose supplier-order window is closing or missed.
          </p>
          <ul className="mt-2 divide-y divide-critical/20">
            {summary.tier1Alerts.slice(0, 5).map((p) => {
              const s = interventions.get(`${p.facility.id}|${p.medicine.id}`);
              return (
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
                  {s ? (
                    <StatusBadge severity={INTERVENTION_TONE[s.status]}>{s.label}</StatusBadge>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {summary.tier1Alerts.length > 5 ? (
            <p className="mt-2 text-xs">
              <Link
                className="font-semibold text-critical underline"
                href="/foresight?tier=1&risk=at-risk"
              >
                {summary.tier1Alerts.length - 5} more life-saving alerts
              </Link>
            </p>
          ) : null}
        </section>
      ) : null}

      <dl className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        <MetricCard
          label="Facilities monitored"
          value={summary.facilitiesMonitored}
          hint={`${summary.pairsAssessed} medicine pairs · ${unassessed} too little history`}
        />
        <MetricCard
          label="Predicted stockouts"
          value={summary.predictedStockouts}
          hint={`Next ${horizon} d · ${summary.bySeverity.critical} critical, ${summary.bySeverity.high} high`}
        />
        <MetricCard
          label="Preventable by transfer"
          value={statusCounts.get("transfer_prevents") ?? 0}
          hint={`${proposed} transfers proposed, ${fmtInt(unitsProposed)} units · if approved`}
        />
        <MetricCard
          label="Need procurement or emergency supply"
          value={
            (statusCounts.get("order_in_time") ?? 0) +
            (statusCounts.get("emergency") ?? 0) +
            (statusCounts.get("transfer_partial") ?? 0)
          }
          hint={`${urgentOrders.length} urgent orders · ${emergencies} emergency`}
        />
        <MetricCard
          label={`Expiring unused, next ${expiry.nearTerm.horizonDays} d`}
          value={`${fmtInt(expiry.nearTerm.units)} units`}
          hint={`${fmtInt(expiry.planning.units)} units within ${expiry.planning.horizonDays} d`}
        />
        <MetricCard
          label="Expired on hand"
          value={`${fmtInt(expiry.expired.units)} units`}
          hint="Never counted as usable"
        />
        <MetricCard
          label="Normal supplier window missed"
          value={summary.normalWindowMissed}
          hint="Order arrives after the stockout"
        />
        <MetricCard
          label="Data quality issues"
          value={summary.dataQuality.staleFacilities.length + unassessed}
          hint={`${summary.dataQuality.staleFacilities.length} stale reports · ${unassessed} unknown-risk pairs`}
        />
      </dl>

      <section aria-labelledby="queue" className="mb-8">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="queue" className="font-display text-lg font-semibold text-forest-900">
            Intervention queue
          </h2>
          <p className="text-xs text-slate-600">
            Ordered by risk, medicine criticality, then time to stockout
          </p>
        </div>
        {summary.queue.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            No stockouts are projected within {horizon} days for the{" "}
            {summary.pairsAssessed - unassessed} pairs that could be assessed.
            {unassessed > 0 ? ` ${unassessed} pairs have too little history to assess.` : ""}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-panel border border-line bg-surface">
            <table className="w-full min-w-[60rem] text-left text-sm">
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
                    Best intervention
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Deadlines (transfer · supplier order)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {summary.queue.slice(0, 10).map((p) => {
                  const a = p.assessment;
                  const s = interventions.get(`${p.facility.id}|${p.medicine.id}`);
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
                        {s ? (
                          <StatusBadge severity={INTERVENTION_TONE[s.status]}>
                            {s.label}
                          </StatusBadge>
                        ) : (
                          <span className="text-slate-600">Safety stock dip only</span>
                        )}
                        {a.incoming.countedUnits > 0 ? (
                          <div className="mt-0.5 text-xs text-slate-600">
                            {fmtInt(a.incoming.countedUnits)} units confirmed incoming
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1">
                          {s?.transferDeadline ? (
                            <DeadlineBadge state={s.transferDeadline.state} />
                          ) : (
                            <span className="text-xs text-slate-600">No transfer</span>
                          )}
                          <span aria-hidden className="text-slate-400">
                            ·
                          </span>
                          {a.procurementDeadline ? (
                            <DeadlineBadge state={a.procurementDeadline.state} />
                          ) : (
                            <span className="text-xs text-slate-600">n/a</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {summary.queue.length > 10 ? (
          <p className="mt-2 text-xs text-slate-600">
            Showing 10 of {summary.queue.length}.{" "}
            <Link className="underline" href="/foresight?risk=at-risk">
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
                    <FacilityTypeLabel type={r.facility.type} />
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
                    {r.assessedPairs === 0
                      ? "No stock recorded"
                      : `${r.atRiskPairs} of ${r.assessedPairs}`}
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

function PageHeader({
  asOf,
  simulated,
  policyVersion,
}: {
  asOf: string;
  simulated: boolean;
  policyVersion: string;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h1 className="font-display text-2xl font-bold text-forest-900">Pulse</h1>
        <p className="text-sm text-slate-600">Network command center</p>
      </div>
      <p className="flex items-center gap-2 text-xs text-slate-600">
        {simulated ? <DataStateTag state="simulated" /> : null}
        <span>
          As of {fmtDate(asOf)} (UTC) · policy {policyVersion}
        </span>
      </p>
    </header>
  );
}
