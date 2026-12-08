import Link from "next/link";
import { StatusBadge } from "@/components/ui/status-badge";
import type { DonorDecision, RecipientPlan, TransferProposal } from "@/domain/redistribution";
import { fmtInt } from "@/lib/format";
import type { InterventionSummary } from "@/domain/intervention";
import { InterventionSummaryPanel } from "./intervention-summary";
import { ProposalCard } from "./proposal-card";

const REASON: Record<string, string> = {
  donor_demand_unknown: "Donor demand unknown",
  donor_inventory_stale: "Donor inventory stale",
  donor_no_stock: "No usable stock",
  donor_safety_stock: "Would breach donor safety stock",
  no_route: "No route",
  route_unavailable: "Route closed",
  cold_chain_unsupported: "Cold chain not supported",
  arrives_beyond_horizon: "Arrives beyond horizon",
  no_eligible_batch: "No batch with enough shelf life",
  recipient_cannot_consume_before_expiry: "Recipient could not use it before expiry",
  no_benefit: "No benefit",
  incompatible_formulation: "Incompatible formulation",
  not_needed: "Feasible alternative",
  selected: "Selected",
};

function DecisionRow({ d }: { d: DonorDecision }) {
  const tone =
    d.status === "selected" ? "healthy" : d.status === "alternative" ? "info" : "inactive";
  return (
    <li className="flex flex-wrap items-start gap-x-2 gap-y-1 py-1.5 text-sm">
      <span className="min-w-40 font-semibold">{d.donor.name}</span>
      <StatusBadge severity={tone}>{REASON[d.code] ?? d.code}</StatusBadge>
      <span className="text-slate-600">{d.detail}</span>
    </li>
  );
}

export function RecipientPlanView({
  plan,
  showHeading = true,
  renderAction,
  currency,
  summary,
  horizonDays,
}: {
  horizonDays: number;
  plan: RecipientPlan;
  currency: string | null;
  /** The consolidated plan; when given it replaces the plain quantity summary. */
  summary?: InterventionSummary;
  showHeading?: boolean;
  /** Renders the workflow control for a proposal (for example, submit for approval). */
  renderAction?: (p: TransferProposal) => React.ReactNode;
}) {
  const horizon = horizonDays;
  const unit = plan.medicine.unit;
  const order = { selected: 0, alternative: 1, rejected: 2 } as const;
  const decisions = [...plan.decisions].sort(
    (a, b) => order[a.status] - order[b.status] || a.donor.name.localeCompare(b.donor.name),
  );
  const cards = plan.proposals.map((p, i) => (
    <ProposalCard
      key={p.id}
      step={
        plan.proposals.length > 1
          ? { index: i + 1, role: summary?.steps[i]?.role ?? null }
          : undefined
      }
      proposal={p}
      horizonDays={horizon}
      currency={currency}
      action={renderAction?.(p)}
    />
  ));
  return (
    <section
      className="rounded-panel border border-line bg-ivory p-4"
      aria-labelledby={`plan-${plan.recipient.code}-${plan.medicine.code}`}
    >
      {showHeading ? (
        <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3
            id={`plan-${plan.recipient.code}-${plan.medicine.code}`}
            className="font-display text-lg font-semibold text-forest-900"
          >
            <Link
              className="underline underline-offset-2"
              href={`/foresight/${plan.recipient.code}/${plan.medicine.code}`}
            >
              {plan.medicine.name} {plan.medicine.strength}
            </Link>{" "}
            <span className="text-base font-medium text-slate-600">for {plan.recipient.name}</span>
          </h3>
          <p className="text-xs text-slate-600">Priority {plan.priority.weight.toFixed(2)}</p>
        </header>
      ) : null}

      {summary ? <InterventionSummaryPanel s={summary} unit={unit} horizonDays={horizon} /> : null}
      <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span>
          Need{" "}
          <strong className="tabular">
            {fmtInt(plan.needUnits)} {unit}s
          </strong>{" "}
          ({horizon} d plus safety stock)
        </span>
        {plan.residual.needUnits > 0 ? (
          <StatusBadge severity="warning">
            {fmtInt(plan.residual.needUnits)} {unit}s not coverable by transfer
          </StatusBadge>
        ) : plan.proposals.length > 0 ? (
          <StatusBadge severity="healthy">Fully covered by the proposed transfers</StatusBadge>
        ) : null}
      </p>
      {plan.limitation ? (
        <p
          role="note"
          className="mb-3 rounded-control border border-warning/40 bg-warning-bg p-2 text-sm text-warning"
        >
          {plan.limitation}
        </p>
      ) : null}

      {plan.proposals.length === 0 ? (
        <p className="mb-3 text-sm text-slate-600">
          No feasible transfer was found for this shortage.
        </p>
      ) : summary ? (
        // In the network-wide list the plan panel carries the decision; the transfers to review and
        // act on open on request.
        <details className="rounded-control border border-line bg-surface">
          <summary className="cursor-pointer px-3 py-2 text-sm font-semibold text-forest-900 hover:bg-forest-100/40">
            Review and act on the proposed transfers ({plan.proposals.length})
          </summary>
          <div className="space-y-3 border-t border-line p-3">{cards}</div>
        </details>
      ) : (
        <div className="space-y-3">{cards}</div>
      )}

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-forest-800 underline">
          How this shortage was prioritized
        </summary>
        <p className="mt-1 text-xs text-slate-600">
          Priority {plan.priority.weight.toFixed(2)} = {plan.priority.formula}
        </p>
        <ul className="mt-1 list-disc pl-5 text-slate-600">
          {plan.priority.factors.map((f) => (
            <li key={f}>{f}</li>
          ))}
          <li>Facility size and distance are not factors.</li>
        </ul>
      </details>

      <details className="mt-2 text-sm">
        <summary className="cursor-pointer font-semibold text-forest-800 underline">
          Donors considered ({decisions.length}): selected, alternatives, and rejections
        </summary>
        <ul className="mt-2 divide-y divide-line">
          {decisions.map((d) => (
            <DecisionRow key={`${d.donor.id}-${d.code}-${d.detail}`} d={d} />
          ))}
        </ul>
      </details>
    </section>
  );
}
