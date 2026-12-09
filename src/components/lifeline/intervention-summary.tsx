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
  d === null ? `none within ${horizon} d` : `day ${d.toFixed(1)}`;

/**
 * Where the pessimistic stockout falls on the forecast horizon now, and with every proposed
 * transfer approved. The text alternative states both.
 */
function StockoutTimeline({
  now,
  withPlan,
  horizonDays,
}: {
  now: number | null;
  withPlan: number | null | undefined;
  horizonDays: number;
}) {
  const pos = (d: number | null) => (d === null ? 100 : Math.min(100, (d / horizonDays) * 100));
  const label = `Pessimistic stockout now: ${day(now, horizonDays)}. ${
    withPlan === undefined
      ? "No transfer proposed."
      : `If every proposed transfer is approved: ${day(withPlan, horizonDays)}.`
  }`;
  return (
    <div role="img" aria-label={label} className="mt-3">
      <div className="relative h-8">
        <div className="absolute inset-x-0 top-3.5 h-1.5 rounded-full bg-line" />
        {now !== null ? (
          <div
            className="absolute top-3.5 h-1.5 rounded-l-full bg-critical/70"
            style={{ left: `${pos(now)}%`, right: 0 }}
          />
        ) : null}
        {withPlan !== undefined ? (
          <div
            className="absolute left-0 top-3.5 h-1.5 rounded-full bg-healthy"
            style={{ width: `${pos(withPlan)}%` }}
          />
        ) : null}
        {now !== null ? (
          <span
            className="absolute top-1 size-4 -translate-x-1/2 rounded-full border-2 border-surface bg-critical"
            style={{ left: `${pos(now)}%` }}
          />
        ) : null}
        {withPlan !== undefined && withPlan !== null ? (
          <span
            className="absolute top-1 size-4 -translate-x-1/2 rounded-full border-2 border-surface bg-healthy"
            style={{ left: `${pos(withPlan)}%` }}
          />
        ) : null}
      </div>
      <div className="flex justify-between text-[0.7rem] text-slate-600" aria-hidden>
        <span>Today</span>
        <span className="flex gap-3">
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-full bg-critical" /> Now: {day(now, horizonDays)}
          </span>
          {withPlan !== undefined ? (
            <span className="flex items-center gap-1">
              <span className="size-2 rounded-full bg-healthy" /> With plan:{" "}
              {day(withPlan, horizonDays)}
            </span>
          ) : null}
        </span>
        <span>{horizonDays} d</span>
      </div>
    </div>
  );
}

/**
 * The consolidated plan for one shortage: risk now and with the plan, the ordered steps and what
 * each adds, what procurement must still cover, and the approvals needed.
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
  const total = s.steps.reduce((n, st) => n + st.quantity, 0);
  return (
    <section
      aria-label="Intervention plan"
      className="mb-3 rounded-control border border-line bg-surface p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge severity={INTERVENTION_TONE[s.status]}>{s.label}</StatusBadge>
        <span className="text-sm">{s.detail}</span>
      </div>

      <StockoutTimeline
        now={s.baseline.stockoutDay}
        withPlan={s.combined ? s.combined.stockoutDay : undefined}
        horizonDays={horizonDays}
      />

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm lg:grid-cols-4">
        <Fact label="Unmet now (pessimistic)">
          {fmtInt(s.baseline.unmetUnits)} {unit}s
        </Fact>
        <Fact label="Unmet with plan">
          {s.combined ? `${fmtInt(s.combined.unmetUnits)} ${unit}s` : "No transfer proposed"}
        </Fact>
        <Fact label="Confirmed supply counted">
          {fmtInt(s.confirmedUnits)} {unit}s
        </Fact>
        <Fact label="Order still needed">
          {s.procurement ? `${fmtInt(s.procurement.quantity)} ${unit}s` : "None"}
        </Fact>
      </dl>

      {s.steps.length > 0 ? (
        <div
          className="mt-4 overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label="Intervention outcomes"
        >
          <table className="w-full min-w-[34rem] text-left text-sm">
            <caption className="sr-only">Proposed steps in planning order</caption>
            <thead className="text-xs text-slate-600">
              <tr>
                <th scope="col" className="py-1 pr-2 font-normal">
                  Step
                </th>
                <th scope="col" className="py-1 pr-2 font-normal">
                  From
                </th>
                <th scope="col" className="py-1 pr-2 font-normal">
                  Quantity
                </th>
                <th scope="col" className="py-1 pr-2 text-right font-normal">
                  Arrives in
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  With steps so far
                </th>
              </tr>
            </thead>
            <tbody className="tabular divide-y divide-line">
              {s.steps.map((st) => (
                <tr key={st.proposalId}>
                  <td className="py-2 pr-2">
                    <span className="inline-flex size-6 items-center justify-center rounded-full bg-forest-900 text-xs font-semibold text-white">
                      {st.index}
                    </span>
                  </td>
                  <td className="py-2 pr-2">
                    <span className="font-semibold">{st.donor.name}</span>
                    <span className="block text-xs text-slate-600">{st.role}</span>
                  </td>
                  <td className="py-2 pr-2">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="h-2 rounded-full bg-mint-700"
                        style={{
                          width: `${Math.max(6, (st.quantity / Math.max(1, total)) * 96)}px`,
                        }}
                      />
                      {fmtInt(st.quantity)} {unit}s
                    </span>
                  </td>
                  <td className="py-2 pr-2 text-right">{fmtDuration(st.totalHours)}</td>
                  <td className="py-2 text-right">
                    {st.cumulative.stockoutDay === null
                      ? "No stockout"
                      : `Stockout day ${st.cumulative.stockoutDay.toFixed(1)}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          Transfer deadline:{" "}
          {s.transferDeadline ? <DeadlineBadge state={s.transferDeadline.state} /> : "no transfer"}
        </span>
        <span className="flex items-center gap-1.5">
          Supplier order:{" "}
          {s.procurementDeadline ? <DeadlineBadge state={s.procurementDeadline.state} /> : "n/a"}
        </span>
        {s.steps.length > 0 ? <span>Approvals needed: {s.approvals.length}</span> : null}
      </div>

      <details className="mt-2 text-xs text-slate-600">
        <summary className="cursor-pointer font-semibold text-forest-800">
          How this plan adds up
        </summary>
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          <li>
            Each step is sized after the earlier ones, from stock they have not claimed, so no unit
            is counted twice.
          </li>
          <li>
            Confirmed orders and approved transfers already count as supply; proposed transfers do
            not until they are approved.
          </li>
          {s.procurement ? (
            <li>
              Without the transfers the order would be{" "}
              {fmtInt(s.procurement.quantityWithoutTransfers)} {unit}s. A normal order arrives in
              about {s.procurement.arrivalInDays.toFixed(1)} days.
            </li>
          ) : null}
          <li>
            Earliest feasible action:{" "}
            {s.earliestFeasible === "transfer"
              ? "a transfer"
              : s.earliestFeasible === "order"
                ? "a normal supplier order"
                : "none in time (emergency supply)"}
            .
          </li>
        </ul>
      </details>
    </section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-600">{label}</dt>
      <dd className="tabular font-semibold text-forest-900">{children}</dd>
    </div>
  );
}
