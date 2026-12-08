import { RedistributionIllustration } from "@/components/brand/illustrations";
import Link from "next/link";
import { ProposalAction } from "@/components/lifeline/proposal-action";
import { RecipientPlanView } from "@/components/lifeline/recipient-plan";
import { TransferStatusBadge } from "@/components/lifeline/transfer-status";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { fmtInt } from "@/lib/format";
import { ListControls, Pager, paginate } from "@/components/ui/list-controls";
import { INTERVENTION_TONE } from "@/components/lifeline/intervention-summary";
import { StatusBadge } from "@/components/ui/status-badge";
import { getInterventions, getPlan, getSettings, getSnapshot } from "@/server/analytics/load";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listTransfers } from "@/server/transfers/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Lifeline" };

const OPEN = ["pending_approval", "reserved", "dispatched", "in_transit", "delivered"];

const STATUS_FILTER = [
  { value: "", label: "All outcomes" },
  { value: "transfer_prevents", label: "Transfers prevent the stockout" },
  { value: "transfer_partial", label: "Transfers reduce it" },
];

export default async function LifelinePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tier?: string; outcome?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const actor = await requireActor();
  const [plan, transfers, settings, interventions] = await Promise.all([
    getPlan(),
    listTransfers(getPool(), actor.workspace),
    getSettings(),
    getInterventions(),
  ]);
  const open = transfers.filter((t) => OPEN.includes(t.status));
  const closed = transfers.filter((t) => !OPEN.includes(t.status)).slice(0, 20);
  const horizonDays = (await getSnapshot()).policy.horizonDays;
  const q = (sp.q ?? "").trim().toLowerCase();
  const summaryOf = (r: (typeof plan.recipients)[number]) =>
    interventions.get(`${r.recipient.id}|${r.medicine.id}`);
  const filtered = plan.recipients.filter(
    (r) =>
      (!q ||
        `${r.medicine.name} ${r.medicine.strength} ${r.recipient.name} ${r.recipient.code}`
          .toLowerCase()
          .includes(q)) &&
      (!sp.tier || String(r.medicine.tier) === sp.tier) &&
      (!sp.outcome || summaryOf(r)?.status === sp.outcome),
  );
  const { items, page, pages } = paginate(filtered, sp.page, 6);
  const counts = new Map<string, number>();
  for (const r of plan.recipients) {
    const st = summaryOf(r)?.status ?? "monitor";
    counts.set(st, (counts.get(st) ?? 0) + 1);
  }

  return (
    <>
      <header className="mb-4">
        <h1 className="font-display text-2xl font-bold text-forest-900">Lifeline</h1>
        <p className="text-sm text-slate-600">
          Redistribution: open transfers and recommendations for predicted shortages
        </p>
      </header>

      <section aria-labelledby="open-transfers" className="mb-8">
        <h2 id="open-transfers" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Open transfers
        </h2>
        {open.length === 0 ? (
          <div className="flex items-center gap-4 rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            <RedistributionIllustration className="w-28 shrink-0" />
            <p>
              No transfers are in progress. Approved transfers appear here until they are
              reconciled.
            </p>
          </div>
        ) : (
          <TransferTable rows={open} caption="Transfers in progress" />
        )}
        {closed.length > 0 ? (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-semibold text-forest-800 underline">
              Closed transfers ({closed.length})
            </summary>
            <div className="mt-2">
              <TransferTable rows={closed} caption="Closed transfers" />
            </div>
          </details>
        ) : null}
      </section>

      <section aria-labelledby="recommendations">
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <h2 id="recommendations" className="font-display text-lg font-semibold text-forest-900">
            Recommendations
          </h2>
          <p className="flex items-center gap-2 text-xs text-slate-600">
            <DataStateTag state="forecast" />
            <span>
              {plan.solver.method}
              {plan.selection && plan.selection.length > 1 ? "" : `. ${plan.solver.note}`}
            </span>
          </p>
        </div>
        {plan.selection && plan.selection.length > 1 ? (
          <details className="mb-3 rounded-control border border-line bg-surface p-3 text-sm">
            <summary className="cursor-pointer font-semibold text-forest-800">
              How this plan was chosen
            </summary>
            <p className="mt-2 text-slate-600">{plan.solver.note}</p>
            <p className="mt-2 text-slate-600">
              LASTMILE built {plan.selection.length} complete plans from the same records and
              checks, and kept the one that leaves the least criticality-weighted unmet demand
              (pessimistic projection, in days of each facility&apos;s own demand). Ties go to fewer
              stockout days, then lower transport cost.
            </p>
            <table className="mt-2 w-full max-w-xl text-left text-sm">
              <caption className="sr-only">Candidate plans compared</caption>
              <thead className="text-xs text-slate-600">
                <tr>
                  <th scope="col" className="py-1 pr-3 font-normal">
                    Plan
                  </th>
                  <th scope="col" className="py-1 pr-3 text-right font-normal">
                    Weighted unmet (days)
                  </th>
                  <th scope="col" className="py-1 pr-3 text-right font-normal">
                    Stockout days
                  </th>
                  <th scope="col" className="py-1 text-right font-normal">
                    Transfers
                  </th>
                </tr>
              </thead>
              <tbody className="tabular divide-y divide-line">
                {plan.selection.map((c) => (
                  <tr
                    key={c.strategy}
                    className={c.strategy === plan.strategy ? "font-semibold" : undefined}
                  >
                    <th scope="row" className="py-1 pr-3 font-normal">
                      {c.strategy === "marginal" ? "Marginal benefit" : "Priority order (baseline)"}
                      {c.strategy === plan.strategy ? " (kept)" : ""}
                    </th>
                    <td className="py-1 pr-3 text-right">
                      {c.objective.weightedUnmetDays.toFixed(1)}
                    </td>
                    <td className="py-1 pr-3 text-right">{c.objective.stockoutDays}</td>
                    <td className="py-1 text-right">{c.objective.transfers}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-slate-600">
              Marginal benefit gives scarce stock to the transfer that removes the most weighted
              shortage anywhere in the network, sized to the shortfall, and only then rebuilds
              safety stock. It usually makes more, smaller transfers, so transport cost is higher.
            </p>
          </details>
        ) : null}
        {plan.recipients.length > 0 ? (
          <>
            <p className="mb-2 flex flex-wrap items-center gap-2 text-sm">
              {plan.recipients.length} shortages with a redistribution plan:
              <StatusBadge severity={INTERVENTION_TONE.transfer_prevents}>
                {counts.get("transfer_prevents") ?? 0} prevented if approved
              </StatusBadge>
              <StatusBadge severity={INTERVENTION_TONE.transfer_partial}>
                {counts.get("transfer_partial") ?? 0} reduced only
              </StatusBadge>
              <StatusBadge severity="inactive">
                {plan.recipients.length -
                  (counts.get("transfer_prevents") ?? 0) -
                  (counts.get("transfer_partial") ?? 0)}{" "}
                without a useful transfer
              </StatusBadge>
            </p>
            <ListControls
              action="/lifeline"
              q={sp.q}
              placeholder="Medicine or facility"
              selects={[
                {
                  name: "tier",
                  label: "Criticality",
                  value: sp.tier,
                  options: [
                    { value: "", label: "All tiers" },
                    { value: "1", label: "Tier 1" },
                    { value: "2", label: "Tier 2" },
                    { value: "3", label: "Tier 3" },
                  ],
                },
                { name: "outcome", label: "Outcome", value: sp.outcome, options: STATUS_FILTER },
              ]}
              shown={filtered.length}
              total={plan.recipients.length}
            />
          </>
        ) : null}
        {plan.recipients.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            No stockouts are predicted that redistribution could address.
          </p>
        ) : filtered.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            No shortages match these filters.
          </p>
        ) : (
          <div className="space-y-6">
            {items.map((r) => (
              <RecipientPlanView
                key={`${r.recipient.id}-${r.medicine.id}`}
                plan={r}
                summary={summaryOf(r)}
                horizonDays={horizonDays}
                currency={settings.currency}
                renderAction={(p) => <ProposalAction proposal={p} actor={actor} active={open} />}
              />
            ))}
            <Pager
              action="/lifeline"
              params={{ q: sp.q, tier: sp.tier, outcome: sp.outcome }}
              page={page}
              pages={pages}
            />
          </div>
        )}
      </section>
    </>
  );
}

function TransferTable({
  rows,
  caption,
}: {
  rows: Awaited<ReturnType<typeof listTransfers>>;
  caption: string;
}) {
  return (
    <div className="overflow-x-auto rounded-panel border border-line bg-surface">
      <table className="w-full min-w-[48rem] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
          <tr>
            <th scope="col" className="px-3 py-2">
              Transfer
            </th>
            <th scope="col" className="px-3 py-2">
              Medicine
            </th>
            <th scope="col" className="px-3 py-2">
              From
            </th>
            <th scope="col" className="px-3 py-2">
              To
            </th>
            <th scope="col" className="px-3 py-2 text-right">
              Quantity
            </th>
            <th scope="col" className="px-3 py-2">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((t) => (
            <tr key={t.id}>
              <td className="px-3 py-2">
                <Link
                  className="font-semibold text-forest-900 underline"
                  href={`/lifeline/transfers/${t.id}`}
                >
                  Transfer {t.seq}
                </Link>
              </td>
              <td className="px-3 py-2">{t.medicine.name}</td>
              <td className="px-3 py-2">{t.donor.name}</td>
              <td className="px-3 py-2">{t.recipient.name}</td>
              <td className="tabular px-3 py-2 text-right">
                {fmtInt(t.quantity)} {t.medicine.unit}s
              </td>
              <td className="px-3 py-2">
                <TransferStatusBadge status={t.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
