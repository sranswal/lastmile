import Link from "next/link";
import { ProposalAction } from "@/components/lifeline/proposal-action";
import { ProposalCard } from "@/components/lifeline/proposal-card";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { MetricCard } from "@/components/ui/metric-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { DEFAULT_POLICY } from "@/domain/policy";
import { fmtInt } from "@/lib/format";
import { getRescue, getSettings, getSnapshot } from "@/server/analytics/load";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listTransfers } from "@/server/transfers/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rescue" };

export default async function RescuePage() {
  const actor = await requireActor();
  const [snapshot, rescue, transfers, settings] = await Promise.all([
    getSnapshot(),
    getRescue(),
    listTransfers(getPool(), actor.workspace),
    getSettings(),
  ]);
  const open = transfers.filter((t) => ["pending_approval", "reserved"].includes(t.status));

  const atRiskUnits = rescue.reduce((s, r) => s + r.batch.unitsAtRisk, 0);
  const atRiskValue = rescue.reduce((s, r) => s + (r.batch.valueAtRisk ?? 0), 0);
  const rescuable = rescue.reduce((s, r) => s + r.rescuedUnits, 0);
  const rescuableValue = rescue.reduce((s, r) => s + r.rescuedUnits * (r.batch.unitCost ?? 0), 0);
  const expiredOnHand = snapshot.pairs.reduce((s, p) => s + p.assessment.stock.expired, 0);
  const held = snapshot.pairs.reduce((s, p) => s + p.assessment.stock.held, 0);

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
          First-expiry-first-out projection at expected demand. Simulated prices.
        </p>
      </header>

      <dl className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricCard
          label="Units at risk of expiry"
          value={fmtInt(atRiskUnits)}
          hint={`${rescue.length} batches, value ${fmtInt(atRiskValue)}`}
        />
        <MetricCard
          label="Rescuable by transfer"
          value={fmtInt(rescuable)}
          hint={`Value ${fmtInt(rescuableValue)}, all checks passed`}
        />
        <MetricCard
          label="Expired units on hand"
          value={fmtInt(expiredOnHand)}
          hint="Never transferable; awaiting disposal"
        />
        <MetricCard
          label="Units on hold"
          value={fmtInt(held)}
          hint="Quarantined, recalled, or damaged batches; never transferable"
        />
      </dl>

      <p className="mb-4 rounded-control border border-line bg-surface p-3 text-xs text-slate-600">
        Eligibility (simulated policy {DEFAULT_POLICY.version}, to be validated before real use):
        batch active and not on hold, at least {DEFAULT_POLICY.minShelfLifeAtReceiptDays} days of
        shelf life left on arrival, and the recipient can use the units at least{" "}
        {DEFAULT_POLICY.expiryBufferDays} days before expiry after its own stock is used
        first-expiry-first-out. A batch is usable through its expiry date.
      </p>

      {rescue.length === 0 ? (
        <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
          No stock is projected to expire unused.
        </p>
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
                    {r.batch.expiryDate} ·{" "}
                    <strong className="tabular">
                      {fmtInt(r.batch.unitsAtRisk)} {r.batch.medicine.unit}s
                    </strong>{" "}
                    projected to expire unused
                    {r.batch.valueAtRisk !== null ? ` (value ${fmtInt(r.batch.valueAtRisk)})` : ""}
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
                    horizonDays={DEFAULT_POLICY.horizonDays}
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
