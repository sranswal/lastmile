import { ArrowRight, CheckCircle2, Info, XCircle } from "lucide-react";
import { DeadlineBadge } from "@/components/ui/risk-badges";
import { StatusBadge } from "@/components/ui/status-badge";
import type { Outcome, TransferProposal } from "@/domain/redistribution";
import { fmtDays, fmtDuration, fmtInt, fmtMoney } from "@/lib/format";

const OUTCOME: Record<Outcome, { tone: "healthy" | "warning" | "info"; label: string }> = {
  prevents_stockout: { tone: "healthy", label: "Prevents stockout" },
  delays_stockout: { tone: "warning", label: "Delays stockout only" },
  reduces_shortfall: { tone: "warning", label: "Reduces shortfall, arrives late" },
  restores_safety_stock: { tone: "info", label: "Restores safety stock" },
  rescues_expiring_stock: { tone: "healthy", label: "Rescues expiring stock" },
};

/**
 * One proposed transfer. The decision-relevant facts (route, quantity, outcome, timing, action) are
 * always visible; the evidence behind them (before and after, batches, reasons, and every
 * constraint check) is one click away.
 */
export function ProposalCard({
  proposal: p,
  horizonDays,
  action,
  currency,
  step,
}: {
  /** Position in a multi-step plan; outcomes are then cumulative over steps 1..index. */
  step?: { index: number; role: string | null };
  proposal: TransferProposal;
  horizonDays: number;
  currency: string | null;
  /** Workflow control rendered under the recommendation. */
  action?: React.ReactNode;
}) {
  const unit = p.medicine.unit;
  const o = OUTCOME[p.outcome];
  const passed = p.checks.filter((c) => c.passed).length;
  return (
    <article
      className="rounded-panel border border-line bg-surface p-4"
      aria-label={`Transfer from ${p.donor.name} to ${p.recipient.name}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="font-display text-base font-semibold text-forest-900">
            {step ? `Step ${step.index}: ` : ""}
            {fmtInt(p.quantity)} {unit}s from {p.donor.name}
          </h4>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
            {p.donor.name}
            <ArrowRight aria-hidden className="size-3.5" />
            <span className="sr-only">to</span>
            {p.recipient.name}
            <span aria-hidden>·</span>
            <span>Proposed, not yet approved</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge severity={o.tone}>
            {step && step.index > 1 ? `With steps 1-${step.index}: ` : ""}
            {o.label}
          </StatusBadge>
          <DeadlineBadge state={p.timing.deadline.state} />
        </div>
      </header>

      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
        <Fact label="Arrives in" value={fmtDuration(p.timing.totalHours)} />
        <Fact
          label="Approve within"
          value={
            p.timing.deadline.hoursRemaining === null
              ? "n/a"
              : p.timing.deadline.hoursRemaining < 0
                ? "Already passed"
                : fmtDuration(p.timing.deadline.hoursRemaining)
          }
        />
        <Fact
          label="Recipient stockout"
          value={`${fmtDays(p.recipientBefore.pessimistic.stockoutDay, horizonDays)} → ${fmtDays(p.recipientAfter.pessimistic.stockoutDay, horizonDays)}`}
        />
        <Fact label="Transport cost" value={fmtMoney(p.estimatedCost.transport, currency)} />
      </dl>
      {step?.role ? <p className="mt-2 text-sm text-forest-800">{step.role}</p> : null}

      {action ? <div className="mt-3 border-t border-line pt-3">{action}</div> : null}

      <details className="group mt-3 text-sm">
        <summary className="cursor-pointer font-semibold text-forest-800 underline-offset-2 hover:underline">
          Evidence: before and after, batches, reasons, and constraint checks ({passed} of{" "}
          {p.checks.length} passed)
        </summary>
        <p className="mt-2 text-xs text-slate-600">
          Nothing is reserved and none of this counts as incoming supply until it is approved.
          Arrival = {p.timing.approvalHours} h approval + {p.timing.dispatchPrepHours} h preparation
          + {fmtDuration(p.timing.transitHours)} transit.
        </p>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <section aria-label="Recipient before and after">
            <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              {p.recipient.name}
            </h5>
            <table className="mt-1 w-full text-sm">
              <thead className="text-xs text-slate-600">
                <tr>
                  <th scope="col" className="py-0.5 text-left font-normal">
                    <span className="sr-only">Measure</span>
                  </th>
                  <th scope="col" className="py-0.5 text-right font-normal">
                    Before
                  </th>
                  <th scope="col" className="py-0.5 text-right font-normal">
                    After
                  </th>
                </tr>
              </thead>
              <tbody className="tabular">
                <tr>
                  <th scope="row" className="py-0.5 text-left font-normal">
                    Pessimistic stockout
                  </th>
                  <td className="py-0.5 text-right">
                    {fmtDays(p.recipientBefore.pessimistic.stockoutDay, horizonDays)}
                  </td>
                  <td className="py-0.5 text-right">
                    {fmtDays(p.recipientAfter.pessimistic.stockoutDay, horizonDays)}
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="py-0.5 text-left font-normal">
                    Unmet demand ({horizonDays} d)
                  </th>
                  <td className="py-0.5 text-right">
                    {fmtInt(p.recipientBefore.pessimistic.unmetUnits)} {unit}s
                  </td>
                  <td className="py-0.5 text-right">
                    {fmtInt(p.recipientAfter.pessimistic.unmetUnits)} {unit}s
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
          <section aria-label="Donor before and after">
            <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              {p.donor.name}
            </h5>
            <table className="mt-1 w-full text-sm">
              <thead className="text-xs text-slate-600">
                <tr>
                  <th scope="col" className="py-0.5 text-left font-normal">
                    <span className="sr-only">Measure</span>
                  </th>
                  <th scope="col" className="py-0.5 text-right font-normal">
                    Before
                  </th>
                  <th scope="col" className="py-0.5 text-right font-normal">
                    After
                  </th>
                </tr>
              </thead>
              <tbody className="tabular">
                <tr>
                  <th scope="row" className="py-0.5 text-left font-normal">
                    Lowest balance (pessimistic)
                  </th>
                  <td className="py-0.5 text-right">{fmtInt(p.donorBefore.minBalance)}</td>
                  <td className="py-0.5 text-right">{fmtInt(p.donorAfter.minBalance)}</td>
                </tr>
                <tr>
                  <th scope="row" className="py-0.5 text-left font-normal">
                    Safety stock
                  </th>
                  <td className="py-0.5 text-right" colSpan={2}>
                    {fmtInt(p.donorAfter.safetyStock)}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
        </div>

        <section aria-label="Batches" className="mt-3">
          <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Batches (earliest expiry first)
          </h5>
          <ul className="mt-1 text-sm tabular">
            {p.lines.map((l) => (
              <li key={l.batchId}>
                <span className="font-mono text-xs">{l.batchNumber ?? `#${l.batchId}`}</span>:{" "}
                {fmtInt(l.quantity)} {unit}s, expires {l.expiryDate}
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Why this transfer" className="mt-3">
          <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Why</h5>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-600">
            {p.rationale.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </section>

        <section aria-label="Constraint checks" className="mt-3">
          <h5 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Constraint checks ({passed} of {p.checks.length} passed)
          </h5>
          <ul className="mt-1 space-y-1">
            {p.checks.map((c) => (
              <li key={c.id} className="flex items-start gap-2">
                {c.passed ? (
                  <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-healthy" />
                ) : c.hard ? (
                  <XCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-critical" />
                ) : (
                  <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
                )}
                <span>
                  <span className="font-semibold">
                    {c.passed ? "Passed" : c.hard ? "Failed" : "Advisory"}:
                  </span>{" "}
                  {c.label}. <span className="text-slate-600">{c.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </details>
    </article>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-600">{label}</dt>
      <dd className="tabular font-semibold text-forest-900">{value}</dd>
    </div>
  );
}
