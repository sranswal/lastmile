import { StatusBadge, type Severity } from "@/components/ui/status-badge";
import { DeadlineBadge } from "@/components/ui/risk-badges";
import type { InterventionStatus, InterventionSummary } from "@/domain/intervention";
import { fmtDuration, fmtInt } from "@/lib/format";

export const INTERVENTION_TONE: Record<InterventionStatus, Severity> = {
  transfer_prevents: "healthy",
  transfer_partial: "warning",
  order_in_time: "info",
  emergency: "critical",
  monitor: "inactive",
};

const day = (d: number | null, horizon: number) =>
  d === null ? `None within ${horizon} d` : `Day ${d.toFixed(1)}`;

/**
 * The consolidated plan for one shortage: risk now, the ordered steps and what each adds, the
 * combined conditional outcome, what procurement must still cover, and the approvals needed.
 */
export function InterventionSummaryPanel({
  s,
  unit,
  horizonDays,
}: {
  s: InterventionSummary;
  unit: string;
  horizonDays: number;
}) {
  return (
    <section
      aria-label="Intervention plan"
      className="mb-3 rounded-control border border-line bg-surface p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge severity={INTERVENTION_TONE[s.status]}>{s.label}</StatusBadge>
        <span className="text-sm">{s.detail}</span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm lg:grid-cols-4">
        <div>
          <dt className="text-xs text-slate-600">Now (pessimistic)</dt>
          <dd className="tabular font-semibold text-forest-900">
            Stockout {day(s.baseline.stockoutDay, horizonDays).toLowerCase()}
            <span className="block text-xs font-normal text-slate-600">
              {fmtInt(s.baseline.unmetUnits)} {unit}s unmet in {horizonDays} d
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-600">Confirmed supply already counted</dt>
          <dd className="tabular font-semibold text-forest-900">
            {fmtInt(s.confirmedUnits)} {unit}s
            <span className="block text-xs font-normal text-slate-600">
              Confirmed orders and approved transfers
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-600">If every proposed transfer is approved</dt>
          <dd className="tabular font-semibold text-forest-900">
            {s.combined
              ? `Stockout ${day(s.combined.stockoutDay, horizonDays).toLowerCase()}`
              : "No transfer proposed"}
            {s.combined ? (
              <span className="block text-xs font-normal text-slate-600">
                {fmtInt(s.combined.unmetUnits)} {unit}s still unmet; conditional, not confirmed
              </span>
            ) : null}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-600">Order still needed</dt>
          <dd className="tabular font-semibold text-forest-900">
            {s.procurement ? `${fmtInt(s.procurement.quantity)} ${unit}s` : "None recommended"}
            {s.procurement ? (
              <span className="block text-xs font-normal text-slate-600">
                {fmtInt(s.procurement.quantityWithoutTransfers)} if transfers are not approved ·
                arrives in about {s.procurement.arrivalInDays.toFixed(1)} d
              </span>
            ) : null}
          </dd>
        </div>
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          Redistribution deadline:{" "}
          {s.transferDeadline ? <DeadlineBadge state={s.transferDeadline.state} /> : "no transfer"}
        </span>
        <span className="flex items-center gap-1.5">
          Supplier-order deadline:{" "}
          {s.procurementDeadline ? <DeadlineBadge state={s.procurementDeadline.state} /> : "n/a"}
        </span>
        <span>
          Earliest feasible:{" "}
          {s.earliestFeasible === "transfer"
            ? "a transfer"
            : s.earliestFeasible === "order"
              ? "a normal supplier order"
              : "none in time (emergency supply)"}
        </span>
      </div>
      {s.steps.length > 0 ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <caption className="sr-only">Proposed steps in planning order</caption>
            <thead className="text-xs text-slate-600">
              <tr>
                <th scope="col" className="py-1 pr-2 font-normal">
                  Step
                </th>
                <th scope="col" className="py-1 pr-2 font-normal">
                  From
                </th>
                <th scope="col" className="py-1 pr-2 text-right font-normal">
                  Quantity
                </th>
                <th scope="col" className="py-1 pr-2 text-right font-normal">
                  Arrives in
                </th>
                <th scope="col" className="py-1 pr-2 text-right font-normal">
                  With steps so far
                </th>
                <th scope="col" className="py-1 font-normal">
                  Role
                </th>
              </tr>
            </thead>
            <tbody className="tabular divide-y divide-line">
              {s.steps.map((st) => (
                <tr key={st.proposalId}>
                  <td className="py-1.5 pr-2">{st.index}</td>
                  <td className="py-1.5 pr-2">{st.donor.name}</td>
                  <td className="py-1.5 pr-2 text-right">
                    {fmtInt(st.quantity)} {unit}s
                  </td>
                  <td className="py-1.5 pr-2 text-right">{fmtDuration(st.totalHours)}</td>
                  <td className="py-1.5 pr-2 text-right">
                    {st.cumulative.stockoutDay === null
                      ? "No stockout"
                      : `Stockout day ${st.cumulative.stockoutDay.toFixed(1)}`}
                  </td>
                  <td className="py-1.5 text-slate-600">{st.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-slate-600">
            Each step is sized after the earlier ones, from stock they have not claimed, so no unit
            is counted twice. Approvals needed: {s.approvals.length}.
          </p>
        </div>
      ) : null}
    </section>
  );
}
