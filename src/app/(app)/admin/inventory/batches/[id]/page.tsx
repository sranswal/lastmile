import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { fmtDate, fmtDateTime, fmtInt } from "@/lib/format";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { loadBatchHistory } from "@/server/network/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Batch history" };

const KIND: Record<string, string> = {
  opening: "Opening balance",
  receipt: "Receipt",
  dispatch: "Dispatched",
  adjustment: "Count adjustment",
  write_off: "Write-off",
  consumption: "Dispensed",
};

export default async function BatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireMember({ page: true });
  if (!/^\d{1,15}$/.test(id)) notFound();
  const h = await loadBatchHistory(getPool(), actor.workspace, Number(id));
  if (!h) notFound();
  const b = h.batch;
  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-2 text-xs text-slate-600">
        <Link
          href={`/admin/inventory?facility=${encodeURIComponent(b.facility.code)}`}
          className="underline"
        >
          Inventory at {b.facility.name}
        </Link>{" "}
        / Batch {b.batchNumber}
      </nav>
      <section className="mb-6 rounded-panel border border-line bg-surface p-4">
        <h2 className="font-display text-lg font-semibold text-forest-900">
          {b.medicine} · batch <span className="font-mono">{b.batchNumber}</span>
        </h2>
        <p className="text-sm text-slate-600">
          Expires {fmtDate(b.expiryDate)} · {fmtInt(b.onHand)} {b.unit}s on hand ·{" "}
          {fmtInt(b.reserved)} reserved · <span className="capitalize">{b.status}</span>
        </p>
      </section>
      <section aria-labelledby="ledger" className="mb-6">
        <h2 id="ledger" className="mb-2 font-display text-base font-semibold text-forest-900">
          Ledger
        </h2>
        <div className="overflow-x-auto rounded-panel border border-line bg-surface">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Ledger entries for this batch, newest first</caption>
            <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2">
                  When
                </th>
                <th scope="col" className="px-3 py-2">
                  Entry
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Change
                </th>
                <th scope="col" className="px-3 py-2">
                  Reason
                </th>
                <th scope="col" className="px-3 py-2">
                  By
                </th>
              </tr>
            </thead>
            <tbody className="tabular divide-y divide-line">
              {h.movements.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-1.5 text-xs">{fmtDateTime(m.at)}</td>
                  <td className="px-3 py-1.5">{KIND[m.kind] ?? m.kind}</td>
                  <td className="px-3 py-1.5 text-right">
                    {m.delta > 0 ? "+" : ""}
                    {fmtInt(m.delta)}
                  </td>
                  <td className="px-3 py-1.5 text-slate-600">{m.reason}</td>
                  <td className="px-3 py-1.5 text-xs">{m.actor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section aria-labelledby="audit">
        <h2 id="audit" className="mb-2 font-display text-base font-semibold text-forest-900">
          Audit trail
        </h2>
        {h.audit.length === 0 ? (
          <p className="text-sm text-slate-600">No audited actions recorded for this batch.</p>
        ) : (
          <ul className="divide-y divide-line rounded-panel border border-line bg-surface text-sm">
            {h.audit.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                <span>
                  <StatusBadge severity="info">{a.action}</StatusBadge>{" "}
                  <span className="text-slate-600">by {a.actor}</span>
                </span>
                <span className="text-xs text-slate-600">{fmtDateTime(a.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
