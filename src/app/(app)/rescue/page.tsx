import { RescueIllustration } from "@/components/brand/illustrations";
import Link from "next/link";
import { ProposalAction } from "@/components/lifeline/proposal-action";
import { ProposalCard } from "@/components/lifeline/proposal-card";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { MetricCard } from "@/components/ui/metric-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { fmtDate, fmtInt, fmtMoney } from "@/lib/format";
import { getExpiry, getRescue, getSettings, getSnapshot } from "@/server/analytics/load";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listTransfers } from "@/server/transfers/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rescue" };

export default async function RescuePage() {
  const actor = await requireActor();
  const [snapshot, rescue, transfers, settings, expiry] = await Promise.all([
    getSnapshot(),
    getRescue(),
    listTransfers(getPool(), actor.workspace),
    getSettings(),
    getExpiry(),
  ]);
  const open = transfers.filter((t) => ["pending_approval", "reserved"].includes(t.status));

  const held = snapshot.pairs.reduce((s, p) => s + p.assessment.stock.held, 0);
  const cur = settings.currency;
  const value = (v: number, complete: boolean) =>
    `${fmtMoney(v, cur)}${complete ? "" : " (some values unknown)"}`;

  return (
    <>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">Rescue</h1>
          <p className="text-sm text-slate-600">
            Batches projected to expire unused, and facilities that can use them in time
          </p>
        </div>
        <p className="flex items-center gap-2 text-xs text-slate-600">
          <DataStateTag state="forecast" />
          First-expiry-first-out projection at expected demand, up to {
            expiry.planning.horizonDays
          }{" "}
          days ahead.
        </p>
      </header>

      <dl className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <MetricCard
          label={`Expiring unused, next ${expiry.nearTerm.horizonDays} d`}
          value={fmtInt(expiry.nearTerm.units)}
          hint={`Same figure as Pulse. ${expiry.nearTerm.batches} batches`}
        />
        <MetricCard
          label={`Expiring unused, next ${expiry.planning.horizonDays} d`}
          value={fmtInt(expiry.planning.units)}
          hint={`${expiry.planning.batches} batches, value ${value(expiry.planning.value, expiry.planning.valueComplete)}`}
        />
        <MetricCard
          label="Still at risk after shortage transfers"
          value={fmtInt(expiry.afterProposals.units)}
          hint="Units not already claimed by proposed shortage transfers; listed below"
        />
        <MetricCard
          label="Rescuable by transfer"
          value={fmtInt(expiry.rescuable.units)}
          hint={`Value ${value(expiry.rescuable.value, expiry.rescuable.valueComplete)}, all checks passed`}
        />
        <MetricCard
          label="Expired on hand"
          value={fmtInt(expiry.expired.units)}
          hint={`Never transferable; awaiting disposal. ${fmtInt(held)} more units are in held batches`}
        />
      </dl>

      <details className="mb-4 rounded-control border border-line bg-surface p-3 text-xs text-slate-600">
        <summary className="cursor-pointer font-semibold text-forest-800">
          Which batches can be rescued
        </summary>
        <p className="mt-1">
          Policy {snapshot.policy.version} (configurable operational defaults): batch active and not
          on hold, at least {snapshot.policy.minShelfLifeAtReceiptDays} days of shelf life left on
          arrival, and the recipient can use the units at least {snapshot.policy.expiryBufferDays}{" "}
          days before expiry after its own stock is used first-expiry-first-out. A batch is usable
          through its expiry date.
        </p>
      </details>

      {rescue.length === 0 ? (
        <div className="flex items-center gap-4 rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
          <RescueIllustration className="w-28 shrink-0" />
          <p>
            No stock is projected to expire unused. Rescue checks every batch each time the records
            change.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {rescue.map((r) => (
            <section
              key={r.batch.batchId}
              aria-labelledby={`batch-${r.batch.batchId}`}
              className="rounded-panel border border-line bg-ivory p-4"
            >
              <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2
                    id={`batch-${r.batch.batchId}`}
                    className="font-display text-lg font-semibold text-forest-900"
                  >
                    <Link
                      className="underline underline-offset-2"
                      href={`/foresight/${r.batch.facility.code}/${r.batch.medicine.code}`}
                    >
                      {r.batch.medicine.name} {r.batch.medicine.strength}
                    </Link>{" "}
                    <span className="text-base font-medium text-slate-600">
                      at {r.batch.facility.name}
                    </span>
                  </h2>
                  <p className="text-sm text-slate-600">
                    Batch <span className="font-mono text-xs">{r.batch.batchNumber}</span> expires{" "}
                    {fmtDate(r.batch.expiryDate)} ·{" "}
                    <strong className="tabular">
                      {fmtInt(r.batch.unitsAtRisk)} {r.batch.medicine.unit}s
                    </strong>{" "}
                    projected to expire unused
                    {r.batch.valueAtRisk !== null
                      ? ` (value ${fmtMoney(r.batch.valueAtRisk, cur)})`
                      : ""}
                  </p>
                </div>
                {r.proposals.length > 0 ? (
                  <StatusBadge severity={r.unmatchedUnits === 0 ? "healthy" : "warning"}>
                    {r.unmatchedUnits === 0
                      ? "Fully rescuable"
                      : `${fmtInt(r.rescuedUnits)} rescuable`}
                  </StatusBadge>
                ) : (
                  <StatusBadge severity="inactive">No eligible recipient</StatusBadge>
                )}
              </header>
              <p className="mb-3 text-sm">{r.note}</p>
              <div className="space-y-3">
                {r.proposals.map((p) => (
                  <ProposalCard
                    key={p.id}
                    proposal={p}
                    horizonDays={snapshot.policy.horizonDays}
                    currency={settings.currency}
                    action={<ProposalAction proposal={p} actor={actor} active={open} />}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
