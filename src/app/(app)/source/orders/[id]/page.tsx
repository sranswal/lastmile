import Link from "next/link";
import { notFound } from "next/navigation";
import {
  cancelOrderAction,
  confirmOrderAction,
  delayOrderAction,
  receiveOrderAction,
} from "@/app/actions/orders";
import { ActionForm } from "@/components/lifeline/action-form";
import { OrderStatusBadge, UrgencyBadge } from "@/components/source/urgency-badge";
import { PrintButton } from "@/components/ui/print-button";
import type { ProcurementRecommendation } from "@/domain/procurement";
import { addDays, todayUtc } from "@/lib/dates";
import { fmtDate, fmtInt, fmtMoney } from "@/lib/format";
import { getSettings } from "@/server/analytics/load";
import { can } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { getOrder } from "@/server/procurement/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Purchase order" };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireMember({ page: true });
  const o = await getOrder(getPool(), actor.workspace, Number(id));
  if (!o) notFound();
  const { currency } = await getSettings();
  const rec = o.recommendation as ProcurementRecommendation | null;
  const scope = { facilityId: o.facility.id };
  const manage = can(actor, "procurement.manage", scope);
  const outstanding = o.quantity - o.received;
  const hidden = { orderId: String(o.id) };
  const canConfirm =
    manage &&
    (o.status === "delayed" || (o.status === "requested" && o.requestedById !== actor.userId));
  const canReceive =
    can(actor, "order.receive", scope) &&
    (o.status === "confirmed" || o.status === "delayed") &&
    outstanding > 0;
  const canCancel =
    manage && ["requested", "confirmed", "delayed"].includes(o.status) && o.received === 0;

  return (
    <>
      <nav aria-label="Breadcrumb" className="no-print mb-2 text-xs text-slate-600">
        <Link href="/source" className="underline">
          Source
        </Link>{" "}
        / {o.poNumber}
      </nav>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">
            Purchase order <span className="font-mono">{o.poNumber}</span>
          </h1>
          <p className="text-sm text-slate-600">
            {fmtInt(o.quantity)} {o.medicine.unit}s of {o.medicine.name} {o.medicine.strength} for{" "}
            {o.facility.name}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <OrderStatusBadge status={o.status} />
          <PrintButton label="Print procurement record" />
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <section
            aria-labelledby="details"
            className="rounded-panel border border-line bg-surface p-4"
          >
            <h2 id="details" className="mb-2 font-display text-base font-semibold text-forest-900">
              Details
            </h2>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-3">
              <Fact label="Supplier" value={o.supplier.name} />
              <Fact label="Unit cost" value={fmtMoney(o.unitCost, currency, "unit")} />
              <Fact
                label="Estimated total"
                value={fmtMoney(o.unitCost === null ? null : o.unitCost * o.quantity, currency)}
              />
              <Fact label="Ordered" value={fmtDate(o.orderedOn)} />
              <Fact label="Expected" value={fmtDate(o.expectedOn)} />
              <Fact label="Received" value={`${fmtInt(o.received)} of ${fmtInt(o.quantity)}`} />
              <Fact label="Requested by" value={o.requestedBy ?? "Recorded outside LASTMILE"} />
              <Fact label="Confirmed by" value={o.confirmedBy ?? "Not yet"} />
              <Fact
                label="Counted as supply"
                value={o.status === "confirmed" ? `Yes, ${fmtInt(outstanding)} units` : "No"}
              />
            </dl>
            {o.note ? (
              <p className="mt-2 text-sm">
                <span className="font-semibold">Note:</span> {o.note}
              </p>
            ) : null}
          </section>
          {rec ? (
            <section
              aria-labelledby="basis"
              className="rounded-panel border border-line bg-surface p-4"
            >
              <h2
                id="basis"
                className="mb-2 flex items-center gap-2 font-display text-base font-semibold text-forest-900"
              >
                Basis for this order <UrgencyBadge urgency={rec.urgency} />
              </h2>
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-slate-600">
                {rec.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <aside aria-label="Actions" className="no-print space-y-4">
          {canConfirm ? (
            <section className="rounded-panel border border-line bg-surface p-4">
              <h2 className="mb-1 font-display text-base font-semibold text-forest-900">
                Confirm with supplier
              </h2>
              <ActionForm action={confirmOrderAction} hidden={hidden} submitLabel="Confirm order">
                <label className="block text-sm">
                  <span className="font-semibold">Supplier&apos;s expected delivery date</span>
                  <input
                    type="date"
                    name="expectedOn"
                    required
                    min={todayUtc()}
                    defaultValue={o.expectedOn < todayUtc() ? addDays(todayUtc(), 1) : o.expectedOn}
                    className="mt-1 w-full rounded-control border border-line px-2 py-1"
                  />
                </label>
              </ActionForm>
            </section>
          ) : o.status === "requested" && manage ? (
            <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
              You requested this order, so another procurement user must confirm it.
            </p>
          ) : null}
          {canReceive ? (
            <section className="rounded-panel border border-line bg-surface p-4">
              <h2 className="mb-1 font-display text-base font-semibold text-forest-900">
                Record delivery
              </h2>
              <ActionForm action={receiveOrderAction} hidden={hidden} submitLabel="Record delivery">
                <label className="block text-sm">
                  Quantity
                  <input
                    type="number"
                    name="quantity"
                    min={1}
                    max={outstanding}
                    defaultValue={outstanding}
                    required
                    className="tabular mt-1 w-full rounded-control border border-line px-2 py-1"
                  />
                </label>
                <label className="block text-sm">
                  Batch number
                  <input
                    type="text"
                    name="batchNumber"
                    required
                    maxLength={100}
                    className="mt-1 w-full rounded-control border border-line px-2 py-1"
                  />
                </label>
                <label className="block text-sm">
                  Expiry date
                  <input
                    type="date"
                    name="expiryDate"
                    required
                    min={todayUtc()}
                    className="mt-1 w-full rounded-control border border-line px-2 py-1"
                  />
                </label>
              </ActionForm>
            </section>
          ) : null}
          {manage && o.status === "confirmed" ? (
            <section className="rounded-panel border border-line bg-surface p-4">
              <h2 className="mb-1 font-display text-base font-semibold text-forest-900">
                Supplier delay
              </h2>
              <ActionForm
                action={delayOrderAction}
                hidden={hidden}
                submitLabel="Mark delayed"
                tone="secondary"
              >
                <label className="block text-sm">
                  What happened
                  <input
                    type="text"
                    name="note"
                    required
                    maxLength={500}
                    className="mt-1 w-full rounded-control border border-line px-2 py-1"
                  />
                </label>
              </ActionForm>
            </section>
          ) : null}
          {canCancel ? (
            <section className="rounded-panel border border-line bg-surface p-4">
              <ActionForm
                action={cancelOrderAction}
                hidden={hidden}
                submitLabel="Cancel order"
                tone="danger"
                confirm="Cancel this purchase order?"
              >
                <label className="block text-sm">
                  Reason
                  <input
                    type="text"
                    name="note"
                    required
                    maxLength={500}
                    className="mt-1 w-full rounded-control border border-line px-2 py-1"
                  />
                </label>
              </ActionForm>
            </section>
          ) : null}
        </aside>
      </div>
    </>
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
