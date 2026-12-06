import {
  createSupplierAction,
  createSupplierItemAction,
  updateSupplierAction,
  updateSupplierItemAction,
} from "@/app/actions/admin";
import { Check, Field, Panel, Select } from "@/components/admin/fields";
import { ActionForm } from "@/components/lifeline/action-form";
import { StatusBadge } from "@/components/ui/status-badge";
import { fmtMoney } from "@/lib/format";
import { getSettings } from "@/server/analytics/load";
import { can } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listMedicines, listSuppliers } from "@/server/network/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Suppliers" };

export default async function SuppliersPage() {
  const actor = await requireMember({ page: true });
  const pool = getPool();
  const [suppliers, medicines, settings] = await Promise.all([
    listSuppliers(pool, actor.workspace),
    listMedicines(pool, actor.workspace),
    getSettings(),
  ]);
  const canManage = can(actor, "network.manage");
  const activeMedicines = medicines.filter((m) => m.active);
  const unsupplied = activeMedicines.filter((m) => m.suppliers === 0);
  return (
    <>
      {canManage ? (
        <div className="grid gap-x-6 lg:grid-cols-2">
          <Panel id="new-supplier" title="Register a supplier">
            <ActionForm action={createSupplierAction} hidden={{}} submitLabel="Register supplier">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field scope="ns" label="Code" name="code" required maxLength={40} />
                <Field scope="ns" label="Name" name="name" required maxLength={120} />
              </div>
            </ActionForm>
          </Panel>
          <Panel
            id="new-item"
            title="Add what a supplier provides"
            description="Lead time drives order deadlines. Leave the price blank if it is not known; costs then show as unavailable rather than zero."
          >
            {suppliers.length === 0 || activeMedicines.length === 0 ? (
              <p className="text-sm text-slate-600">Register a supplier and a medicine first.</p>
            ) : (
              <ActionForm
                action={createSupplierItemAction}
                hidden={{}}
                submitLabel="Add supplier item"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    scope="ni"
                    label="Supplier"
                    name="supplierId"
                    options={suppliers
                      .filter((s) => s.active)
                      .map((s) => ({ value: s.id, label: s.name }))}
                  />
                  <Select
                    scope="ni"
                    label="Medicine"
                    name="medicineId"
                    options={activeMedicines.map((m) => ({
                      value: m.id,
                      label: `${m.name} ${m.strength} ${m.form}`,
                    }))}
                  />
                  <Field
                    scope="ni"
                    label="Lead time (days)"
                    name="leadTimeDays"
                    type="number"
                    min={1}
                    max={365}
                    required
                  />
                  <Field
                    scope="ni"
                    label={`Unit price${settings.currency ? ` (${settings.currency})` : ""}`}
                    name="unitCost"
                    type="number"
                    min={0}
                    step="any"
                  />
                </div>
              </ActionForm>
            )}
          </Panel>
        </div>
      ) : null}

      {unsupplied.length > 0 ? (
        <p
          role="note"
          className="mb-4 rounded-control border border-warning/40 bg-warning-bg p-2 text-sm text-warning"
        >
          No supplier on record for {unsupplied.map((m) => `${m.name} ${m.strength}`).join(", ")}.
          Order deadlines for these use an assumed lead time.
        </p>
      ) : null}

      <section aria-labelledby="supplier-list">
        <h2 id="supplier-list" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Suppliers ({suppliers.filter((s) => s.active).length} active)
        </h2>
        {suppliers.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            No suppliers are registered yet.
          </p>
        ) : (
          <ul className="space-y-3">
            {suppliers.map((s) => (
              <li key={s.id} className="rounded-panel border border-line bg-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-forest-900">
                    {s.name} <span className="font-mono text-xs text-slate-600">{s.code}</span>
                  </p>
                  <StatusBadge severity={s.active ? "healthy" : "inactive"}>
                    {s.active ? "Available" : "Unavailable"}
                  </StatusBadge>
                </div>
                {s.items.length === 0 ? (
                  <p className="mt-1 text-sm text-slate-600">
                    No medicines recorded for this supplier.
                  </p>
                ) : (
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <caption className="sr-only">Medicines supplied by {s.name}</caption>
                      <thead className="text-xs uppercase tracking-wide text-slate-600">
                        <tr>
                          <th scope="col" className="py-1 pr-3">
                            Medicine
                          </th>
                          <th scope="col" className="py-1 pr-3 text-right">
                            Lead time
                          </th>
                          <th scope="col" className="py-1 pr-3 text-right">
                            Unit price
                          </th>
                          <th scope="col" className="py-1">
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody className="tabular divide-y divide-line">
                        {s.items.map((i) => (
                          <tr key={i.id}>
                            <td className="py-1.5 pr-3">
                              {i.medicine}
                              {canManage ? (
                                <details className="mt-1">
                                  <summary className="cursor-pointer text-xs text-forest-800 underline">
                                    Edit
                                  </summary>
                                  <ActionForm
                                    action={updateSupplierItemAction}
                                    hidden={{ id: String(i.id) }}
                                    submitLabel="Save"
                                    tone="secondary"
                                    className="mt-2 max-w-md"
                                  >
                                    <div className="grid gap-2 sm:grid-cols-2">
                                      <Field
                                        scope={`si-${i.id}`}
                                        label="Lead time (days)"
                                        name="leadTimeDays"
                                        type="number"
                                        min={1}
                                        max={365}
                                        required
                                        defaultValue={i.leadTimeDays}
                                      />
                                      <Field
                                        scope={`si-${i.id}`}
                                        label="Unit price"
                                        name="unitCost"
                                        type="number"
                                        min={0}
                                        step="any"
                                        defaultValue={i.unitCost ?? ""}
                                      />
                                    </div>
                                    <Check
                                      label="Currently available from this supplier"
                                      name="active"
                                      defaultChecked={i.active}
                                    />
                                  </ActionForm>
                                </details>
                              ) : null}
                            </td>
                            <td className="py-1.5 pr-3 text-right">{i.leadTimeDays} d</td>
                            <td className="py-1.5 pr-3 text-right">
                              {fmtMoney(i.unitCost, settings.currency, "unit")}
                            </td>
                            <td className="py-1.5">
                              <StatusBadge severity={i.active ? "healthy" : "inactive"}>
                                {i.active ? "Available" : "Unavailable"}
                              </StatusBadge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {canManage ? (
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer text-forest-800 underline">
                      Edit supplier
                    </summary>
                    <ActionForm
                      action={updateSupplierAction}
                      hidden={{ id: s.id }}
                      submitLabel="Save"
                      tone="secondary"
                      className="mt-2 max-w-md"
                    >
                      <Field
                        scope={`s-${s.id}`}
                        label="Name"
                        name="name"
                        required
                        defaultValue={s.name}
                      />
                      <Check
                        label="Supplier is available for new orders"
                        name="active"
                        defaultChecked={s.active}
                      />
                    </ActionForm>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
