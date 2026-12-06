import Link from "next/link";
import {
  createFacilityAction,
  setFacilityActiveAction,
  updateFacilityAction,
} from "@/app/actions/admin";
import { Field, FieldRow, Panel, Select } from "@/components/admin/fields";
import { ActionForm } from "@/components/lifeline/action-form";
import { StatusBadge } from "@/components/ui/status-badge";
import { FACILITY_TYPE_LABEL, fmtInt } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { FACILITY_TYPES } from "@/server/network/master-data";
import { listFacilities, type FacilityRow } from "@/server/network/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Facilities" };

const TYPE_OPTIONS = FACILITY_TYPES.map((t) => ({ value: t, label: FACILITY_TYPE_LABEL[t] ?? t }));

function FacilityFields({ f, scope }: { f?: FacilityRow; scope: string }) {
  return (
    <FieldRow>
      {f ? null : (
        <Field
          scope={scope}
          label="Code"
          name="code"
          required
          maxLength={40}
          hint="Short, permanent identifier used in files"
        />
      )}
      <Field
        scope={scope}
        label="Name"
        name="name"
        required
        maxLength={120}
        defaultValue={f?.name}
      />
      <Select
        scope={scope}
        label="Type"
        name="type"
        options={TYPE_OPTIONS}
        defaultValue={f?.type ?? "primary_health_centre"}
      />
      <Field
        scope={scope}
        label="Time zone"
        name="timezone"
        defaultValue={f?.timezone ?? "UTC"}
        hint="IANA name, e.g. Asia/Kolkata"
      />
      <Field
        scope={scope}
        label="Map x (0-100)"
        name="x"
        type="number"
        min={0}
        max={100}
        step="any"
        defaultValue={f?.x ?? ""}
        hint="Schematic position, not geographic"
      />
      <Field
        scope={scope}
        label="Map y (0-100)"
        name="y"
        type="number"
        min={0}
        max={100}
        step="any"
        defaultValue={f?.y ?? ""}
      />
    </FieldRow>
  );
}

export default async function FacilitiesPage() {
  const actor = await requireMember({ page: true });
  const facilities = await listFacilities(getPool(), actor.workspace);
  const canManage = can(actor, "network.manage");
  return (
    <>
      {canManage ? (
        <Panel
          id="new-facility"
          title="Register a facility"
          description={
            <>
              Add facilities one at a time here, or many at once with the{" "}
              <Link className="underline" href="/data#import">
                facilities CSV import
              </Link>
              .
            </>
          }
        >
          <ActionForm action={createFacilityAction} hidden={{}} submitLabel="Register facility">
            <FacilityFields scope="new" />
          </ActionForm>
        </Panel>
      ) : (
        <p className="mb-4 text-sm text-slate-600">
          Facilities are maintained by network administrators. You can view them here.
        </p>
      )}

      <section aria-labelledby="facility-list">
        <h2 id="facility-list" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Facilities ({facilities.filter((f) => f.active).length} active)
        </h2>
        {facilities.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            No facilities are registered yet.
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-panel border border-line bg-surface">
            {facilities.map((f) => (
              <li key={f.id} className="p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-forest-900">
                      {f.name} <span className="font-mono text-xs text-slate-600">{f.code}</span>
                    </p>
                    <p className="text-xs text-slate-600">
                      {FACILITY_TYPE_LABEL[f.type] ?? f.type} · {f.timezone} · {fmtInt(f.onHand)}{" "}
                      units on hand · {f.routes} routes
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {f.isSimulated ? <StatusBadge severity="warning">Simulated</StatusBadge> : null}
                    <StatusBadge severity={f.active ? "healthy" : "inactive"}>
                      {f.active ? "Active" : "Inactive"}
                    </StatusBadge>
                  </div>
                </div>
                {canManage ? (
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer text-forest-800 underline">
                      Edit {f.name}
                    </summary>
                    <div className="mt-2 space-y-3">
                      <ActionForm
                        action={updateFacilityAction}
                        hidden={{ id: f.id }}
                        submitLabel="Save changes"
                        tone="secondary"
                      >
                        <FacilityFields f={f} scope={`e-${f.id}`} />
                      </ActionForm>
                      <ActionForm
                        action={setFacilityActiveAction}
                        hidden={{ id: f.id, active: String(!f.active) }}
                        submitLabel={f.active ? "Deactivate facility" : "Reactivate facility"}
                        tone={f.active ? "danger" : "secondary"}
                        confirm={
                          f.active
                            ? `Deactivate ${f.name}? Its history is kept, but it stops taking part in forecasts and plans.`
                            : undefined
                        }
                      />
                    </div>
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
