import Link from "next/link";
import { ProposalAction } from "@/components/lifeline/proposal-action";
import { RecipientPlanView } from "@/components/lifeline/recipient-plan";
import { TransferStatusBadge } from "@/components/lifeline/transfer-status";
import { DataStateTag } from "@/components/ui/data-state-tag";
import { fmtInt } from "@/lib/format";
import { getPlan, getSettings } from "@/server/analytics/load";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listTransfers } from "@/server/transfers/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Lifeline" };

const OPEN = ["pending_approval", "reserved", "dispatched", "in_transit", "delivered"];

export default async function LifelinePage() {
  const actor = await requireActor();
  const [plan, transfers, settings] = await Promise.all([
    getPlan(),
    listTransfers(getPool(), actor.workspace),
    getSettings(),
  ]);
  const open = transfers.filter((t) => OPEN.includes(t.status));
  const closed = transfers.filter((t) => !OPEN.includes(t.status)).slice(0, 20);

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
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            No transfers are in progress.
          </p>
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
              {plan.solver.method}. {plan.solver.note}
            </span>
          </p>
        </div>
        {plan.recipients.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            No stockouts are predicted that redistribution could address.
          </p>
        ) : (
          <div className="space-y-6">
            {plan.recipients.map((r) => (
              <RecipientPlanView
                key={`${r.recipient.id}-${r.medicine.id}`}
                plan={r}
                currency={settings.currency}
                renderAction={(p) => <ProposalAction proposal={p} actor={actor} active={open} />}
              />
            ))}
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
