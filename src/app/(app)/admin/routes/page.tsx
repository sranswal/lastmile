import { createRouteAction, updateRouteAction } from "@/app/actions/admin";
import { Check, Field, Panel, Select } from "@/components/admin/fields";
import { ActionForm } from "@/components/lifeline/action-form";
import { StatusBadge } from "@/components/ui/status-badge";
import { fmtDuration, fmtMoney } from "@/lib/format";
import { getSettings } from "@/server/analytics/load";
import { can } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listFacilities, listRoutes } from "@/server/network/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Routes" };

export default async function RoutesPage({
  searchParams,
}: {
  searchParams: Promise<{ facility?: string }>;
}) {
  const { facility } = await searchParams;
  const actor = await requireMember({ page: true });
  const pool = getPool();
  const [routes, facilities, settings] = await Promise.all([
    listRoutes(pool, actor.workspace),
    listFacilities(pool, actor.workspace),
    getSettings(),
  ]);
  const active = facilities.filter((f) => f.active);
  const canManage = can(actor, "network.manage");
  const shown = facility
    ? routes.filter((r) => r.from.code === facility || r.to.code === facility)
    : routes;
  const options = active.map((f) => ({ value: f.id, label: `${f.name} (${f.code})` }));
  return (
    <>
      {canManage ? (
        <Panel
          id="new-route"
          title="Add a transport route"
          description="Routes are the links redistribution may use. Travel time sets arrival estimates; cold-chain medicines only move on cold-chain routes."
        >
          {active.length < 2 ? (
            <p className="text-sm text-slate-600">Register at least two facilities first.</p>
          ) : (
            <ActionForm action={createRouteAction} hidden={{}} submitLabel="Add route">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Select scope="nr" label="From" name="fromFacilityId" options={options} />
                <Select
                  scope="nr"
                  label="To"
                  name="toFacilityId"
                  options={options}
                  defaultValue={options[1]?.value}
                />
                <Field
                  scope="nr"
                  label="Travel time (hours)"
                  name="travelHours"
                  type="number"
                  min={0.1}
                  max={720}
                  step="any"
                  required
                />
                <Field
                  scope="nr"
                  label={`Cost per trip${settings.currency ? ` (${settings.currency})` : ""}`}
                  name="transportCost"
                  type="number"
                  min={0}
                  step="any"
                />
              </div>
              <Field
                scope="nr"
                label="Access note"
                name="note"
                maxLength={300}
                placeholder="e.g. Road closes in heavy rain"
              />
              <div className="flex flex-wrap gap-4">
                <Check label="Cold-chain capable" name="coldChain" />
                <Check label="Available now" name="available" defaultChecked />
                <Check label="Also add the return route" name="bothDirections" defaultChecked />
              </div>
            </ActionForm>
          )}
        </Panel>
      ) : null}

      <section aria-labelledby="route-list">
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <h2 id="route-list" className="font-display text-lg font-semibold text-forest-900">
            Routes ({routes.filter((r) => r.available).length} available of {routes.length})
          </h2>
          <form className="flex items-end gap-2 text-sm" action="/admin/routes">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-600">Facility</span>
              <select
                name="facility"
                defaultValue={facility ?? ""}
                className="rounded-control border border-line bg-white px-2 py-1.5"
              >
                <option value="">All facilities</option>
                {facilities.map((f) => (
                  <option key={f.id} value={f.code}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="rounded-control border border-forest-900 px-3 py-1.5 font-semibold text-forest-900">
              Filter
            </button>
          </form>
        </div>
        {shown.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            {routes.length === 0 ? "No routes are recorded yet." : "No routes match this filter."}
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-panel border border-line bg-surface">
            {shown.map((r) => (
              <li key={r.id} className="p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-forest-900">
                      {r.from.name} → {r.to.name}
                    </p>
                    <p className="text-xs text-slate-600">
                      {fmtDuration(r.travelHours)} · {fmtMoney(r.transportCost, settings.currency)}{" "}
                      per trip · {r.coldChain ? "cold chain" : "ambient only"}
                      {r.note ? ` · ${r.note}` : ""}
                    </p>
                  </div>
                  <StatusBadge severity={r.available ? "healthy" : "warning"}>
                    {r.available ? "Available" : "Unavailable"}
                  </StatusBadge>
                </div>
                {canManage ? (
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer text-forest-800 underline">
                      Edit route {r.from.code} to {r.to.code}
                    </summary>
                    <ActionForm
                      action={updateRouteAction}
                      hidden={{ id: String(r.id) }}
                      submitLabel="Save"
                      tone="secondary"
                      className="mt-2"
                    >
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field
                          scope={`r-${r.id}`}
                          label="Travel time (hours)"
                          name="travelHours"
                          type="number"
                          min={0.1}
                          max={720}
                          step="any"
                          required
                          defaultValue={r.travelHours}
                        />
                        <Field
                          scope={`r-${r.id}`}
                          label="Cost per trip"
                          name="transportCost"
                          type="number"
                          min={0}
                          step="any"
                          defaultValue={r.transportCost ?? ""}
                        />
                        <Field
                          scope={`r-${r.id}`}
                          label="Access note"
                          name="note"
                          maxLength={300}
                          defaultValue={r.note ?? ""}
                        />
                      </div>
                      <div className="flex flex-wrap gap-4">
                        <Check
                          label="Cold-chain capable"
                          name="coldChain"
                          defaultChecked={r.coldChain}
                        />
                        <Check
                          label="Available now"
                          name="available"
                          defaultChecked={r.available}
                        />
                      </div>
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
