import Link from "next/link";
import {
  batchStatusAction,
  countAction,
  dispensingAction,
  openingStockAction,
  receiptAction,
  writeOffAction,
} from "@/app/actions/admin";
import { Check, Field, Panel, Select } from "@/components/admin/fields";
import { ActionForm } from "@/components/lifeline/action-form";
import { StatusBadge } from "@/components/ui/status-badge";
import { addDays, diffDays, todayUtc } from "@/lib/dates";
import { fmtAge, fmtDate, fmtInt, fmtMoney } from "@/lib/format";
import { getSettings } from "@/server/analytics/load";
import { can } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listBatches, listFacilities, listMedicines } from "@/server/network/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Inventory records" };

const STATUS_OPTIONS = [
  { value: "active", label: "Active (usable)" },
  { value: "quarantined", label: "Quarantined" },
  { value: "recalled", label: "Recalled" },
  { value: "damaged", label: "Damaged" },
];

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ facility?: string; all?: string }>;
}) {
  const sp = await searchParams;
  const actor = await requireMember({ page: true });
  const pool = getPool();
  const [facilities, medicines, settings] = await Promise.all([
    listFacilities(pool, actor.workspace),
    listMedicines(pool, actor.workspace),
    getSettings(),
  ]);
  const active = facilities.filter((f) => f.active);
  const selected = active.find((f) => f.code === sp.facility) ?? active[0];
  const today = todayUtc();
  if (!selected)
    return (
      <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
        Register a facility before recording inventory.{" "}
        <Link className="underline" href="/admin/facilities">
          Go to facilities
        </Link>
      </p>
    );
  const batches = await listBatches(pool, actor.workspace, selected.id, {
    includeEmpty: sp.all === "1",
  });
  const canAdjust = can(actor, "inventory.adjust", { facilityId: selected.id });
  const meds = medicines
    .filter((m) => m.active)
    .map((m) => ({ value: m.id, label: `${m.name} ${m.strength} ${m.form} (${m.unit})` }));
  const hidden = { facilityId: selected.id };

  return (
    <>
      <form action="/admin/inventory" className="mb-4 flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-600">Facility</span>
          <select
            name="facility"
            defaultValue={selected.code}
            className="rounded-control border border-line bg-white px-2 py-1.5"
          >
            {active.map((f) => (
              <option key={f.id} value={f.code}>
                {f.name} ({f.code})
              </option>
            ))}
          </select>
        </label>
        <button className="rounded-control border border-forest-900 px-3 py-1.5 font-semibold text-forest-900">
          Show
        </button>
        <span className="text-xs text-slate-600">
          Last inventory report: {fmtAge(selected.inventoryAgeHours)}
        </span>
      </form>

      {canAdjust && meds.length > 0 ? (
        <div className="grid gap-x-6 xl:grid-cols-3">
          <Panel
            id="opening"
            title="Opening balance"
            description="Batches held when this facility starts using LASTMILE. Recorded as the batch's first ledger entry."
          >
            <ActionForm
              action={openingStockAction}
              hidden={hidden}
              submitLabel="Record opening balance"
            >
              <Select scope="ob" label="Medicine" name="medicineId" options={meds} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  scope="ob"
                  label="Batch number"
                  name="batchNumber"
                  required
                  maxLength={100}
                />
                <Field scope="ob" label="Expiry date" name="expiryDate" type="date" required />
                <Field
                  scope="ob"
                  label="Quantity (base units)"
                  name="quantity"
                  type="number"
                  min={1}
                  required
                />
                <Field
                  scope="ob"
                  label="Unit value"
                  name="unitCost"
                  type="number"
                  min={0}
                  step="any"
                />
              </div>
              <Select scope="ob" label="Status" name="status" options={STATUS_OPTIONS} />
              <p className="text-xs text-slate-600">
                Expired stock may be recorded with its true expiry date. It is shown as expired and
                never counted as usable or offered for transfer.
              </p>
            </ActionForm>
          </Panel>
          <Panel
            id="receipt"
            title="Record a delivery"
            description="For stock that did not arrive through a LASTMILE order or transfer, such as a central allocation."
          >
            <ActionForm action={receiptAction} hidden={hidden} submitLabel="Record delivery">
              <Select scope="rc" label="Medicine" name="medicineId" options={meds} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  scope="rc"
                  label="Batch number"
                  name="batchNumber"
                  required
                  maxLength={100}
                />
                <Field
                  scope="rc"
                  label="Expiry date"
                  name="expiryDate"
                  type="date"
                  required
                  min={today}
                />
                <Field
                  scope="rc"
                  label="Quantity (base units)"
                  name="quantity"
                  type="number"
                  min={1}
                  required
                />
                <Field
                  scope="rc"
                  label="Unit value"
                  name="unitCost"
                  type="number"
                  min={0}
                  step="any"
                />
              </div>
              <Field
                scope="rc"
                label="Source"
                name="source"
                required
                maxLength={200}
                placeholder="e.g. District store allocation, delivery note 4471"
              />
            </ActionForm>
          </Panel>
          <Panel
            id="dispensing"
            title="Record dispensing"
            description="Total units dispensed in a day (no patient details). Stock is reduced earliest expiry first and the day is added to demand history."
          >
            <ActionForm action={dispensingAction} hidden={hidden} submitLabel="Record dispensing">
              <Select scope="ds" label="Medicine" name="medicineId" options={meds} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  scope="ds"
                  label="Day"
                  name="day"
                  type="date"
                  required
                  defaultValue={today}
                  min={addDays(today, -7)}
                  max={today}
                />
                <Field
                  scope="ds"
                  label="Units dispensed"
                  name="quantity"
                  type="number"
                  min={0}
                  required
                />
              </div>
              <Check label="Stock ran out during the day" name="stockRanOut" />
            </ActionForm>
          </Panel>
        </div>
      ) : canAdjust ? (
        <p className="mb-4 text-sm text-slate-600">
          Add medicines to the catalogue before recording stock.{" "}
          <Link className="underline" href="/admin/medicines">
            Go to medicines
          </Link>
        </p>
      ) : (
        <p className="mb-4 text-sm text-slate-600">
          Recording stock at {selected.name} needs an inventory operator role for this facility.
        </p>
      )}

      <section aria-labelledby="batches">
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <h2 id="batches" className="font-display text-lg font-semibold text-forest-900">
            Batches at {selected.name}
          </h2>
          <Link
            className="text-sm text-forest-800 underline"
            href={`/admin/inventory?facility=${encodeURIComponent(selected.code)}${sp.all === "1" ? "" : "&all=1"}`}
          >
            {sp.all === "1" ? "Hide empty batches" : "Include empty batches"}
          </Link>
        </div>
        {batches.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            No stock is on record at this facility. Its risk cannot be assessed until stock is
            recorded.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-panel border border-line bg-surface">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <caption className="sr-only">Batches at {selected.name}</caption>
              <thead className="border-b border-line text-xs uppercase tracking-wide text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Medicine
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Batch
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Expiry
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    On hand
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Reserved
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Unit value
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="tabular divide-y divide-line">
                {batches.map((b) => {
                  const days = diffDays(today, b.expiryDate);
                  return (
                    <tr key={b.id} className="align-top">
                      <td className="px-3 py-2">
                        {b.medicine}
                        {canAdjust ? (
                          <details className="mt-1">
                            <summary className="cursor-pointer text-xs text-forest-800 underline">
                              Correct or hold
                            </summary>
                            <div className="mt-2 grid w-[min(36rem,80vw)] gap-3 rounded-control border border-line bg-ivory p-3 sm:grid-cols-3">
                              <ActionForm
                                action={countAction}
                                hidden={{ batchId: String(b.id) }}
                                submitLabel="Save count"
                                tone="secondary"
                              >
                                <Field
                                  scope={`c-${b.id}`}
                                  label="Counted units"
                                  name="counted"
                                  type="number"
                                  min={0}
                                  required
                                  defaultValue={b.onHand}
                                />
                                <Field
                                  scope={`c-${b.id}`}
                                  label="Reason"
                                  name="reason"
                                  maxLength={300}
                                  placeholder="Monthly count"
                                />
                              </ActionForm>
                              <ActionForm
                                action={writeOffAction}
                                hidden={{ batchId: String(b.id) }}
                                submitLabel="Write off"
                                tone="danger"
                                confirm="Remove these units from stock permanently?"
                              >
                                <Field
                                  scope={`w-${b.id}`}
                                  label="Units"
                                  name="quantity"
                                  type="number"
                                  min={1}
                                  max={b.onHand - b.reserved}
                                  required
                                />
                                <Field
                                  scope={`w-${b.id}`}
                                  label="Reason"
                                  name="reason"
                                  required
                                  maxLength={300}
                                  placeholder="Expired, damaged, lost"
                                />
                              </ActionForm>
                              <ActionForm
                                action={batchStatusAction}
                                hidden={{ batchId: String(b.id) }}
                                submitLabel="Change status"
                                tone="secondary"
                              >
                                <Select
                                  scope={`s-${b.id}`}
                                  label="Status"
                                  name="status"
                                  options={STATUS_OPTIONS}
                                  defaultValue={b.status}
                                />
                                <Field
                                  scope={`s-${b.id}`}
                                  label="Reason"
                                  name="reason"
                                  required
                                  maxLength={300}
                                />
                              </ActionForm>
                            </div>
                          </details>
                        ) : null}
                      </td>
                      <td className="px-3 py-2">
                        <Link
                          className="font-mono text-xs underline"
                          href={`/admin/inventory/batches/${b.id}`}
                        >
                          {b.batchNumber}
                        </Link>
                      </td>
                      <td className="px-3 py-2">
                        {fmtDate(b.expiryDate)}
                        <span className="block text-xs text-slate-600">
                          {days < 0 ? `${-days} d ago` : `in ${days} d`}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {fmtInt(b.onHand)} {b.unit}s
                      </td>
                      <td className="px-3 py-2 text-right">{fmtInt(b.reserved)}</td>
                      <td className="px-3 py-2 text-right">
                        {fmtMoney(b.unitCost, settings.currency, "unit")}
                      </td>
                      <td className="px-3 py-2">
                        {days < 0 ? (
                          <StatusBadge severity="critical">Expired</StatusBadge>
                        ) : b.status !== "active" ? (
                          <StatusBadge severity="warning" className="capitalize">
                            {b.status}
                          </StatusBadge>
                        ) : (
                          <StatusBadge severity="healthy">Usable</StatusBadge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-slate-600">
          Every change is written to the append-only inventory ledger and the audit trail. Select a
          batch number to see its history. Counts and holds for many batches can be imported from
          the{" "}
          <Link className="underline" href="/data#import">
            Data page
          </Link>
          .
        </p>
      </section>
    </>
  );
}
