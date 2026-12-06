import Link from "next/link";
import { notFound } from "next/navigation";
import { RecipientPlanView } from "@/components/lifeline/recipient-plan";
import { HistoryChart } from "@/components/charts/history-chart";
import { ProjectionChart } from "@/components/charts/projection-chart";
import { MetricCard } from "@/components/ui/metric-card";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { DeadlineBadge, RiskBadge } from "@/components/ui/risk-badges";
import { StatusBadge } from "@/components/ui/status-badge";
import { backtestDemand } from "@/domain/backtest";
import { DEFAULT_POLICY } from "@/domain/policy";
import { addDays } from "@/lib/dates";
import { FACILITY_TYPE_LABEL, fmtAge, fmtDays, fmtDec, fmtInt } from "@/lib/format";
import { getPool } from "@/server/db/pool";
import { loadPairDetail } from "@/server/analytics/detail";
import { getPlan, getProcurement, getSettings, getSnapshot } from "@/server/analytics/load";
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
  const pair = snapshot.pairs.find(
    (p) => p.facility.code === facility && p.medicine.code === medicine,
  );
  if (!pair) notFound();
  const a = pair.assessment;
  const plan = await getPlan();
  const recPlan = plan.recipients.find(
    (r) => r.recipient.id === pair.facility.id && r.medicine.id === pair.medicine.id,
  );
  const procurementItem = (await getProcurement()).find(
    (i) => i.pair.facility.id === pair.facility.id && i.pair.medicine.id === pair.medicine.id,
  );
  const unit = pair.medicine.unit;
  const horizon = DEFAULT_POLICY.horizonDays;
  const detail = await loadPairDetail(getPool(), {
    facilityId: pair.facility.id,
    medicineId: pair.medicine.id,
    asOf: snapshot.asOf,
    historyDays: 60,
  });
  const transferIds = new Set(
    a.incoming.counted.filter((c) => c.source === "transfer").map((c) => String(c.orderId)),
  );
  const incomingTransfers = transferIds.size
    ? (await listTransfers(getPool(), snapshot.workspace)).filter((t) => transferIds.has(t.id))
    : [];
  const days = Array.from({ length: 60 }, (_, i) => addDays(snapshot.asOf, i - 60));
  const backtest = backtestDemand(
    snapshot.records.observations.get(`${pair.facility.id}|${pair.medicine.id}`) ?? [],
    snapshot.asOf,
    DEFAULT_POLICY,
  );

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 text-xs text-slate-600">
        <Link href="/foresight" className="underline">
          Foresight
        </Link>{" "}
        / {pair.facility.name}
      </nav>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">
            {pair.medicine.name}{" "}
            <span className="text-lg font-semibold text-slate-600">{pair.medicine.strength}</span>
          </h1>
          <p className="text-sm text-slate-600">
            {pair.facility.name} · {FACILITY_TYPE_LABEL[pair.facility.type] ?? pair.facility.type} ·
            Tier {pair.medicine.tier}
            {pair.medicine.storage === "cold_chain" ? " · Cold chain" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RiskBadge severity={a.severity} />
          {a.procurementDeadline ? <DeadlineBadge state={a.procurementDeadline.state} /> : null}
          <DataStateTag state="simulated" />
        </div>
      </header>

      {a.severity === "unknown" ? (
        <section className="mb-6 rounded-panel border border-line bg-surface p-4 text-sm">
          <h2 className="font-display text-base font-semibold text-forest-900">
            No forecast available
          </h2>
          <p className="mt-1 text-slate-600">{a.demand.notes.join(" ")}</p>
        </section>
      ) : (
        <section
          aria-labelledby="outlook"
          className="mb-6 rounded-panel border border-line bg-surface p-4"
        >
          <h2 id="outlook" className="font-display text-base font-semibold text-forest-900">
            Outlook
          </h2>
          <p className="mt-1 text-sm">
            {a.noStockoutWithinHorizon
              ? `No stockout projected within ${horizon} days.`
              : `Expected stockout in ${fmtDays(a.stockoutInDays, horizon)}; pessimistic estimate ${fmtDays(a.pessimisticStockoutInDays, horizon)}.`}
          </p>
          {a.procurementDeadline ? (
            <p className="mt-1 text-sm text-slate-600">
              Supplier order: {a.procurementDeadline.explanation} Supplier lead time{" "}
              {a.leadTimeDays} days
              {a.leadTimeAssumed ? " (assumed, none on record)" : ""}.
            </p>
          ) : null}
          <p className="mt-2 text-xs text-slate-600">
            The pessimistic estimate is a normal approximation of high-demand outcomes, not a
            calibrated probability.
          </p>
        </section>
      )}

      {procurementItem ? (
        <section aria-labelledby="procure" className="mb-6">
          <h2 id="procure" className="mb-2 font-display text-base font-semibold text-forest-900">
            Procurement
          </h2>
          <RecommendationCard item={procurementItem} canRequest={false} />
          <p className="mt-1 text-xs text-slate-600">
            <Link className="underline" href="/source">
              Request orders in Source
            </Link>
          </p>
        </section>
      ) : null}

      {recPlan ? (
        <section aria-labelledby="action" className="mb-6">
          <h2 id="action" className="mb-2 font-display text-base font-semibold text-forest-900">
            Recommended action
          </h2>
          <RecipientPlanView
            plan={recPlan}
            showHeading={false}
            currency={(await getSettings()).currency}
          />
        </section>
      ) : null}

      <dl className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricCard
          size="md"
          label="Physical stock"
          value={`${fmtInt(a.stock.physical)} ${unit}s`}
          hint="Everything on the shelf"
        />
        <MetricCard
          size="md"
          label="Usable stock"
          value={`${fmtInt(a.stock.usable)} ${unit}s`}
          hint="Unexpired, active, unreserved, not on hold"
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
          label="Daily demand"
          value={a.demand.dailyDemand === null ? "n/a" : `${fmtDec(a.demand.dailyDemand)} ${unit}s`}
          hint={`Evidence: ${a.demand.evidence}`}
        />
        <MetricCard
          size="md"
          label="Safety stock"
          value={a.safetyStock === null ? "n/a" : fmtInt(a.safetyStock)}
          hint="Buffer against demand variability"
        />
        <MetricCard
          size="md"
          label="Reorder point"
          value={a.reorderPoint === null ? "n/a" : fmtInt(a.reorderPoint)}
          hint="Lead-time demand plus safety stock"
        />
        <MetricCard
          size="md"
          label="Expiring unused"
          value={a.expiryLossUnits === null ? "n/a" : `${fmtInt(a.expiryLossUnits)} ${unit}s`}
          hint={`Within ${horizon} days at expected demand`}
        />
      </dl>

      {a.projection.length > 0 ? (
        <section
          aria-labelledby="proj"
          className="mb-6 rounded-panel border border-line bg-surface p-4"
        >
          <h2
            id="proj"
            className="mb-2 flex items-center gap-2 font-display text-base font-semibold text-forest-900"
          >
            Projected inventory <DataStateTag state="forecast" />
          </h2>
          <ProjectionChart points={a.projection} safetyStock={a.safetyStock} unit={unit} />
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
                        {b.expiryDate}{" "}
                        <span className="text-xs text-slate-600">
                          (
                          {b.daysToExpiry < 0
                            ? `${-b.daysToExpiry} d ago`
                            : `in ${b.daysToExpiry} d`}
                          )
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
                      {fmtInt(o.quantity)} {unit}s from {o.supplier}, expected {o.expectedOn} (
                      {o.status})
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
        <h2 id="method" className="mb-2 font-display text-base font-semibold text-forest-900">
          Method and data quality
        </h2>
        <ul className="list-disc space-y-1 pl-5 text-slate-600">
          <li>{a.demand.method}.</li>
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
            Policy {a.policyVersion}: simulated operational parameters, not clinical standards.
          </li>
        </ul>
      </section>
    </>
  );
}
