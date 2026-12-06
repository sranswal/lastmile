import Link from "next/link";
import { requestOrderAction } from "@/app/actions/orders";
import { ActionForm } from "@/components/lifeline/action-form";
import { fmtDec, fmtInt, fmtMoney } from "@/lib/format";
import type { ProcurementItem } from "@/server/analytics/procurement";
import { UrgencyBadge } from "./urgency-badge";

/** One procurement recommendation with its evidence and, for permitted users, the request form. */
export function RecommendationCard({
  item,
  canRequest,
  currency,
}: {
  item: ProcurementItem;
  canRequest: boolean;
  currency: string | null;
}) {
  const { pair, recommendation: r } = item;
  const unit = pair.medicine.unit;
  return (
    <article
      className="rounded-panel border border-line bg-surface p-4"
      aria-label={`${pair.medicine.name} for ${pair.facility.name}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-semibold text-forest-900">
            <Link
              className="underline underline-offset-2"
              href={`/foresight/${pair.facility.code}/${pair.medicine.code}`}
            >
              {pair.medicine.name} {pair.medicine.strength}
            </Link>
          </h3>
          <p className="text-xs text-slate-600">
            {pair.facility.name} · Tier {pair.medicine.tier}
          </p>
        </div>
        <UrgencyBadge urgency={r.urgency} />
      </header>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
        <Fact
          label="Suggested order"
          value={`${fmtInt(r.quantity)} ${unit}s`}
          hint={
            r.proposedTransferUnits > 0
              ? `${fmtInt(r.quantityWithoutTransfers)} if proposed transfers are not approved`
              : undefined
          }
        />
        <Fact
          label="Supplier"
          value={r.supplier?.supplierName ?? "None on record"}
          hint={r.supplier ? `${r.supplier.leadTimeDays} d lead time` : undefined}
        />
        <Fact
          label="Arrives in"
          value={`${fmtDec(r.arrivalInDays)} d`}
          hint="Approval plus supplier lead time"
        />
        <Fact
          label="Estimated cost"
          value={fmtMoney(r.estimatedCost, currency)}
          hint={r.estimatedCost === null ? "No price on record" : "Supplier unit price on record"}
        />
        <Fact
          label="Latest safe order"
          value={
            r.latestOrderInDays === null
              ? "No breach projected"
              : r.latestOrderInDays <= 0
                ? "Already passed"
                : `Within ${fmtDec(r.latestOrderInDays)} d`
          }
        />
      </dl>
      <ul className="mt-3 list-disc space-y-0.5 pl-5 text-sm text-slate-600">
        {r.reasons.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-forest-800 underline">
          How the quantity was set
        </summary>
        <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-3">
          <Fact
            label="Inventory position"
            value={`${fmtInt(r.inventoryPosition)} ${unit}s`}
            hint="Usable plus confirmed incoming, minus expected expiry"
          />
          <Fact label="Reorder point" value={`${fmtInt(r.reorderPoint)} ${unit}s`} />
          <Fact
            label="Order-up-to target"
            value={`${fmtInt(r.targetPosition)} ${unit}s`}
            hint="Lead time plus order cycle demand, plus safety stock"
          />
        </dl>
      </details>
      {canRequest && r.supplier ? (
        <ActionForm
          action={requestOrderAction}
          hidden={{ facilityId: pair.facility.id, medicineId: pair.medicine.id }}
          submitLabel="Request purchase order"
          className="mt-3 border-t border-line pt-3"
        >
          <label className="block text-sm">
            <span className="font-semibold">Quantity ({unit}s)</span>
            <input
              type="number"
              name="quantity"
              min={1}
              defaultValue={Math.max(1, r.quantity)}
              required
              className="tabular mt-1 w-40 rounded-control border border-line px-2 py-1"
            />
          </label>
        </ActionForm>
      ) : null}
    </article>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-600">{label}</dt>
      <dd className="tabular font-semibold text-forest-900">
        {value}
        {hint ? <span className="block text-xs font-normal text-slate-600">{hint}</span> : null}
      </dd>
    </div>
  );
}
