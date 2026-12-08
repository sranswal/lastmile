import Link from "next/link";
import { notFound } from "next/navigation";
import { RecipientPlanView } from "@/components/lifeline/recipient-plan";
import { InterventionSummaryPanel } from "@/components/lifeline/intervention-summary";
import { HistoryChart } from "@/components/charts/history-chart";
import { ProjectionChart } from "@/components/charts/projection-chart";
import { MetricCard } from "@/components/ui/metric-card";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { RiskBadge } from "@/components/ui/risk-badges";
import { StatusBadge } from "@/components/ui/status-badge";
import { backtestDemand } from "@/domain/backtest";
import { benchmarkSeries, summarizeScores } from "@/domain/benchmark";
import { BenchmarkTable } from "@/components/charts/benchmark-table";
import { addDays } from "@/lib/dates";
import { FACILITY_TYPE_LABEL, fmtAge, fmtDate, fmtDays, fmtDec, fmtInt } from "@/lib/format";
import { getPool } from "@/server/db/pool";
import { loadPairDetail, pairDetailFromSnapshot } from "@/server/analytics/detail";
import {
  getInterventions,
  getPlan,
  getProcurement,
  getSettings,
  getSnapshot,
} from "@/server/analytics/load";
import { RecommendationCard } from "@/components/source/recommendation-row";
import { listTransfers } from "@/server/transfers/queries";

export const dynamic = "force-dynamic";

type Params = { facility: string; medicine: string };

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const p = await params;
  return { title: `${p.medicine} at ${p.facility}` };
}

export default async function PairPage({ params }: { params: Promise<Params> }) {
  const { facility, medicine } = await params;
  const snapshot = await getSnapshot();
  const settings = await getSettings();
  const pair = snapshot.pairs.find(
    (p) => p.facility.code === facility && p.medicine.code === medicine,
  );
  if (!pair) notFound();
  const a = pair.assessment;
  const key = `${pair.facility.id}|${pair.medicine.id}`;
  const [plan, procurement, interventions] = await Promise.all([
    getPlan(),
    getProcurement(),
    getInterventions(),
  ]);
  const recPlan = plan.recipients.find(
    (r) => r.recipient.id === pair.facility.id && r.medicine.id === pair.medicine.id,
  );
  const procurementItem = procurement.find(
    (i) => i.pair.facility.id === pair.facility.id && i.pair.medicine.id === pair.medicine.id,
  );
  const summary = interventions.get(key);
  const unit = pair.medicine.unit;
  const horizon = snapshot.policy.horizonDays;
  const simulated = snapshot.workspace !== "operational";
  const detailArgs = {
    facilityId: pair.facility.id,
    medicineId: pair.medicine.id,
    historyDays: 60,
  };
  const detail =
    snapshot.workspace === "guest"
      ? pairDetailFromSnapshot(snapshot, detailArgs)
      : await loadPairDetail(getPool(), { ...detailArgs, asOf: snapshot.asOf });
  const transferIds = new Set(
    a.incoming.counted.filter((c) => c.source === "transfer").map((c) => String(c.orderId)),
  );
  const incomingTransfers = transferIds.size
    ? (await listTransfers(getPool(), snapshot.workspace)).filter((t) => transferIds.has(t.id))
    : [];
  const days = Array.from({ length: 60 }, (_, i) => addDays(snapshot.asOf, i - 60));
  const backtest = backtestDemand(
    snapshot.records.observations.get(key) ?? [],
    snapshot.asOf,
    snapshot.policy,
  );
  const methods = benchmarkSeries(
    snapshot.records.observations.get(key) ?? [],
    snapshot.asOf,
    snapshot.policy,
  );
  const methodRows = summarizeScores(methods.scores).filter((m) => m.origins > 0);
  const cover =
    a.demand.dailyDemand && a.demand.dailyDemand > 0 ? a.stock.usable / a.demand.dailyDemand : null;

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 text-xs text-slate-600">
        <Link href="/foresight" className="underline">
          Foresight
        </Link>{" "}
        / {pair.facility.name}
      </nav>
      {/* 1. Medicine and facility context */}
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">
            {pair.medicine.name}{" "}
            <span className="text-lg font-semibold text-slate-600">{pair.medicine.strength}</span>
          </h1>
          <p className="text-sm text-slate-600">
            {pair.facility.name} · {FACILITY_TYPE_LABEL[pair.facility.type] ?? pair.facility.type} ·
            Tier {pair.medicine.tier} · counted in {unit}s
            {pair.medicine.storage === "cold_chain" ? " · Cold chain" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RiskBadge severity={a.severity} />
          {simulated ? <DataStateTag state="simulated" /> : null}
          {a.freshness.state === "stale" ? <DataStateTag state="stale" /> : null}
        </div>
      </header>

      {/* 2. Coverage and projected stockout */}
      <dl className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricCard
          size="md"
          label="Usable stock"
          value={`${fmtInt(a.stock.usable)} ${unit}s`}
          hint="Unexpired, unreserved, not on hold"
        />
        <MetricCard
          size="md"
          label="Days of cover"
          value={cover === null ? "n/a" : `${fmtDec(cover)} d`}
          hint="At expected demand"
        />
        <MetricCard
          size="md"
          label="Stockout (expected / pessimistic)"
          value={
            a.severity === "unknown"
              ? "Not assessed"
              : a.noStockoutWithinHorizon
                ? `None in ${horizon} d`
                : `${a.stockoutInDays === null ? "None" : `${fmtDec(a.stockoutInDays)} d`} / ${a.pessimisticStockoutInDays === null ? "None" : `${fmtDec(a.pessimisticStockoutInDays)} d`}`
          }
          hint="Counts confirmed supply only"
        />
        <MetricCard
          size="md"
          label="Daily demand"
          value={a.demand.dailyDemand === null ? "n/a" : `${fmtDec(a.demand.dailyDemand)} ${unit}s`}
          hint={a.demand.model ? a.demand.model.label : `Evidence: ${a.demand.evidence}`}
        />
      </dl>

      {a.severity === "unknown" ? (
        <section className="mb-6 rounded-panel border border-line bg-surface p-4 text-sm">
          <h2 className="font-display text-base font-semibold text-forest-900">
            No forecast available
          </h2>
          <p className="mt-1 text-slate-600">{a.demand.notes.join(" ")}</p>
          <p className="mt-1 text-slate-600">
            The risk here is unknown, not low. Record or import at least{" "}
            {snapshot.policy.minObservedDays} days of consumption to forecast it.{" "}
            <Link className="underline" href="/data#import">
              Import consumption history
            </Link>
          </p>
        </section>
      ) : null}

      {/* 3. Forecast and uncertainty, then observed history */}
      {a.projection.length > 0 ? (
        <section
          aria-labelledby="proj"
          className="mb-4 rounded-panel border border-line bg-surface p-4"
        >
          <h2
            id="proj"
            className="mb-1 flex items-center gap-2 font-display text-base font-semibold text-forest-900"
          >
            Projected inventory <DataStateTag state="forecast" />
          </h2>
          <p className="mb-2 text-xs text-slate-600">
            {a.noStockoutWithinHorizon
              ? `No stockout projected within ${horizon} days.`
              : `Expected stockout in ${fmtDays(a.stockoutInDays, horizon)}; pessimistic estimate ${fmtDays(a.pessimisticStockoutInDays, horizon)}.`}
          </p>
          <ProjectionChart points={a.projection} safetyStock={a.safetyStock} unit={unit} />
          <details className="mt-2 text-xs text-slate-600">
            <summary className="cursor-pointer font-semibold text-forest-800">
              About the pessimistic line
            </summary>
            <p className="mt-1">
              A normal approximation of high-demand outcomes (about the 10th percentile of stockout
              time). It is not a calibrated probability.
            </p>
          </details>
        </section>
      ) : null}

      {/* 4. Evidence and intervention deadlines */}
      {summary ? (
        <section aria-labelledby="deadline" className="mb-6">
          <h2 id="deadline" className="mb-2 font-display text-base font-semibold text-forest-900">
            Intervention timing
          </h2>
          <InterventionSummaryPanel s={summary} unit={unit} horizonDays={horizon} />
          {a.procurementDeadline ? (
            <p className="text-xs text-slate-600">
              Supplier order: {a.procurementDeadline.explanation} Lead time {a.leadTimeDays} days
              {a.leadTimeAssumed ? " (assumed, none on record)" : ""}.
            </p>
          ) : null}
        </section>
      ) : null}

      {/* 5. Recommended interventions */}
      {recPlan ? (
        <section aria-labelledby="action" className="mb-6">
          <h2 id="action" className="mb-2 font-display text-base font-semibold text-forest-900">
            Recommended action
          </h2>
          <RecipientPlanView
            plan={recPlan}
            showHeading={false}
            currency={settings.currency}
            horizonDays={horizon}
          />
        </section>
      ) : null}

      {procurementItem ? (
        <section aria-labelledby="procure" className="mb-6">
          <h2 id="procure" className="mb-2 font-display text-base font-semibold text-forest-900">
            Procurement
          </h2>
          <RecommendationCard
            item={procurementItem}
            canRequest={false}
            currency={settings.currency}
          />
          <p className="mt-1 text-xs text-slate-600">
            <Link className="underline" href="/source">
              Request orders in Source
            </Link>
          </p>
        </section>
      ) : null}

      <section
        aria-labelledby="hist"
        className="mb-6 rounded-panel border border-line bg-surface p-4"
      >
        <h2
          id="hist"
          className="mb-2 flex items-center gap-2 font-display text-base font-semibold text-forest-900"
        >
          Consumption history <DataStateTag state="confirmed" />
        </h2>
        <HistoryChart
          history={detail.history}
          days={days}
          dailyDemand={a.demand.dailyDemand}
          unit={unit}
        />
      </section>

      {/* 6. Supporting detail */}
      <h2 className="mb-2 font-display text-base font-semibold text-forest-900">
        Stock and supply detail
      </h2>
      <dl className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricCard
          size="md"
          label="Physical stock"
          value={`${fmtInt(a.stock.physical)} ${unit}s`}
          hint="Everything on the shelf"
        />
        <MetricCard
          size="md"
          label="Reserved / on hold"
          value={`${fmtInt(a.stock.reserved)} / ${fmtInt(a.stock.quarantined)}`}
          hint="Promised to transfers / quarantined units"
        />
        <MetricCard
          size="md"
          label="Expired or held batches"
          value={`${fmtInt(a.stock.expired)} / ${fmtInt(a.stock.held)}`}
          hint="Expired units / units in held batches"
        />
        <MetricCard
          size="md"
          label="Expiring unused"
          value={a.expiryLossUnits === null ? "n/a" : `${fmtInt(a.expiryLossUnits)} ${unit}s`}
          hint={`Within ${horizon} days at expected demand`}
        />
        <MetricCard
          size="md"
          label="Safety stock"
          value={a.safetyStock === null ? "n/a" : `${fmtInt(a.safetyStock)} ${unit}s`}
          hint="Buffer against demand variability"
        />
        <MetricCard
          size="md"
          label="Reorder point"
          value={a.reorderPoint === null ? "n/a" : `${fmtInt(a.reorderPoint)} ${unit}s`}
          hint="Lead-time demand plus safety stock"
        />
      </dl>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="batches"
          className="rounded-panel border border-line bg-surface p-4"
        >
          <h2 id="batches" className="mb-2 font-display text-base font-semibold text-forest-900">
            Batches on hand
          </h2>
          {detail.batches.length === 0 ? (
            <p className="text-sm text-slate-600">No stock on hand.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-slate-600">
                  <tr>
                    <th scope="col" className="py-1 pr-2">
                      Batch
                    </th>
                    <th scope="col" className="py-1 pr-2">
                      Expiry
                    </th>
                    <th scope="col" className="py-1 pr-2 text-right">
                      On hand
                    </th>
                    <th scope="col" className="py-1">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line tabular">
                  {detail.batches.map((b) => (
                    <tr key={b.id}>
                      <td className="py-1.5 pr-2 font-mono text-xs">{b.batchNumber}</td>
                      <td className="py-1.5 pr-2">
                        {fmtDate(b.expiryDate)}{" "}
                        <span className="text-xs text-slate-600">
                          {b.daysToExpiry < 0
                            ? `(${-b.daysToExpiry} d ago)`
                            : `(in ${b.daysToExpiry} d)`}
                        </span>
                      </td>
                      <td className="py-1.5 pr-2 text-right">{fmtInt(b.onHand)}</td>
                      <td className="py-1.5">
                        {b.daysToExpiry < 0 ? (
                          <StatusBadge severity="critical">Expired</StatusBadge>
                        ) : b.status !== "active" ? (
                          <StatusBadge severity="warning" className="capitalize">
                            {b.status}
                          </StatusBadge>
                        ) : (
                          <StatusBadge severity="healthy">Usable</StatusBadge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section
          aria-labelledby="orders"
          className="rounded-panel border border-line bg-surface p-4"
        >
          <h2 id="orders" className="mb-2 font-display text-base font-semibold text-forest-900">
            Incoming supply
          </h2>
          {incomingTransfers.length > 0 ? (
            <ul className="mb-2 space-y-2 text-sm">
              {incomingTransfers.map((t) => (
                <li key={t.id} className="rounded-control border border-line p-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      className="font-semibold text-forest-900 underline"
                      href={`/lifeline/transfers/${t.id}`}
                    >
                      Transfer {t.seq}
                    </Link>
                    <StatusBadge severity="healthy">Counted</StatusBadge>
                  </div>
                  <div className="tabular mt-1">
                    {fmtInt(a.incoming.counted.find((c) => c.orderId === t.id)?.quantity ?? 0)}{" "}
                    {unit}s outstanding from {t.donor.name}, approved
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          {detail.orders.length === 0 && incomingTransfers.length === 0 ? (
            <p className="text-sm text-slate-600">No open orders or approved transfers.</p>
          ) : detail.orders.length === 0 ? null : (
            <ul className="space-y-2 text-sm">
              {detail.orders.map((o) => {
                const excluded = a.incoming.excluded.find((e) => e.orderId === o.id);
                return (
                  <li key={o.id} className="rounded-control border border-line p-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs">{o.poNumber}</span>
                      {excluded ? (
                        <StatusBadge severity="warning">Not counted</StatusBadge>
                      ) : (
                        <StatusBadge severity="healthy">Counted</StatusBadge>
                      )}
                    </div>
                    <div className="tabular mt-1">
                      {fmtInt(o.quantity)} {unit}s from {o.supplier}, expected{" "}
                      {fmtDate(o.expectedOn)} ({o.status})
                    </div>
                    {excluded ? (
                      <div className="text-xs text-slate-600">{excluded.reason}</div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <section
        aria-labelledby="method"
        className="rounded-panel border border-line bg-surface p-4 text-sm"
      >
        <h2 id="method" className="mb-1 font-display text-base font-semibold text-forest-900">
          Method and data quality
        </h2>
        <p className="text-slate-600">
          {a.demand.model ? a.demand.model.label : a.demand.method}
          {backtest.origins > 0 && backtest.wape !== null
            ? ` · back-tested WAPE ${(backtest.wape * 100).toFixed(1)}% over the last 28 days`
            : ""}
          {` · ${a.demand.observedDays} observed days · report ${fmtAge(a.freshness.ageHours)}`}
          {a.freshness.state === "stale" ? " (stale)" : ""}
        </p>
        <details className="mt-2">
          <summary className="cursor-pointer font-semibold text-forest-800">
            Show the method, back-test, and data quality
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-600">
            <li>{a.demand.method}.</li>
            {a.demand.model ? (
              <li>
                Why this method: {a.demand.model.reason}
                {a.demand.baseDailyDemand != null && a.demand.dailyDemand !== null
                  ? ` The weighted estimate alone would be ${fmtDec(a.demand.baseDailyDemand)} ${unit}s per day.`
                  : ""}
                {a.demand.model.scores.length > 0 && a.demand.model.windows > 0 ? (
                  <span className="mt-1 block text-xs">
                    Past-window error (lower is better, under-forecasts weighted more):{" "}
                    {[...a.demand.model.scores]
                      .sort((x, y) => x.score - y.score)
                      .map((x) => `${x.method.replace("_", " ")} ${fmtDec(x.score)}`)
                      .join(" · ")}
                  </span>
                ) : null}
              </li>
            ) : null}
            <li>
              {backtest.origins === 0
                ? "Backtest: not enough fully observed history to test the estimate."
                : `Backtest over the last 28 days (${backtest.origins} forecast origins, ${backtest.windowDays}-day windows, ${backtest.skipped} skipped for stockout or missing days): mean absolute error ${fmtDec(backtest.mae!)} ${unit}s per window, ${backtest.wape === null ? "WAPE not defined (no demand)" : `WAPE ${(backtest.wape * 100).toFixed(1)}%`}, bias ${backtest.bias! >= 0 ? "+" : ""}${fmtDec(backtest.bias!)}. This describes past fit on this facility's history, not future accuracy.`}
            </li>
            <li>
              {a.demand.observedDays} observed days, {a.demand.censoredDays} stockout-censored,{" "}
              {a.demand.missingDays} with no record.
            </li>
            <li>
              Inventory report: {fmtAge(a.freshness.ageHours)}
              {a.freshness.state === "stale" ? " (stale)" : ""}.
            </li>
            {a.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
            <li>
              Policy {a.policyVersion}: configurable operational parameters, not clinical standards.
            </li>
          </ul>
          {methodRows.length > 0 ? (
            <div className="mt-3">
              <h3 className="mb-1 text-sm font-semibold text-forest-900">
                Method comparison on this history ({methodRows[0]!.origins} origins,{" "}
                {methods.windowDays}-day windows)
              </h3>
              <BenchmarkTable
                rows={methodRows}
                unit={`${unit}s`}
                caption="Forecast method errors for this facility and medicine"
              />
              <p className="mt-1 text-xs text-slate-600">
                Same origins and windows for every method. Past fit only.{" "}
                <Link className="underline" href="/foresight/benchmark">
                  Network-wide comparison
                </Link>
              </p>
            </div>
          ) : null}
        </details>
      </section>
    </>
  );
}
