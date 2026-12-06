import Link from "next/link";
import {
  createMedicineAction,
  setMedicineActiveAction,
  updateMedicineAction,
} from "@/app/actions/admin";
import { Field, FieldRow, Panel, Select } from "@/components/admin/fields";
import { ActionForm } from "@/components/lifeline/action-form";
import { StatusBadge } from "@/components/ui/status-badge";
import { can } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listMedicines, type MedicineRow } from "@/server/network/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Medicines" };

const TIERS = [
  { value: "1", label: "Tier 1: life-saving" },
  { value: "2", label: "Tier 2: essential" },
  { value: "3", label: "Tier 3: routine" },
];
const STORAGE = [
  { value: "ambient", label: "Ambient" },
  { value: "cold_chain", label: "Cold chain (2-8 °C)" },
];

function MedicineFields({ m, scope }: { m?: MedicineRow; scope: string }) {
  const locked = m?.inUse ?? false;
  return (
    <>
      <FieldRow>
        {m ? null : (
          <Field
            scope={scope}
            label="Code"
            name="code"
            required
            maxLength={40}
            hint="Short, permanent identifier"
          />
        )}
        <Field
          scope={scope}
          label="Name"
          name="name"
          required
          maxLength={120}
          defaultValue={m?.name}
        />
        <Field
          scope={scope}
          label="Active substance"
          name="substance"
          required
          maxLength={120}
          defaultValue={m?.substance}
          readOnly={locked}
        />
        <Field
          scope={scope}
          label="Strength"
          name="strength"
          required
          maxLength={60}
          defaultValue={m?.strength}
          readOnly={locked}
          placeholder="e.g. 500 mg"
        />
        <Field
          scope={scope}
          label="Dosage form"
          name="form"
          required
          maxLength={60}
          defaultValue={m?.form}
          readOnly={locked}
          placeholder="e.g. tablet"
        />
        <Field
          scope={scope}
          label="Base unit"
          name="unit"
          required
          maxLength={40}
          defaultValue={m?.unit}
          readOnly={locked}
          hint="Every quantity is counted in this unit"
        />
        <Select
          scope={scope}
          label="Criticality"
          name="tier"
          options={TIERS}
          defaultValue={String(m?.tier ?? 2)}
        />
        <Select
          scope={scope}
          label="Storage requirement"
          name="storage"
          options={STORAGE}
          defaultValue={m?.storage ?? "ambient"}
        />
      </FieldRow>
      {locked ? (
        <p className="text-xs text-slate-600">
          Substance, strength, form and unit are locked because stock or history uses this medicine.
          Register a new medicine for a different formulation.
        </p>
      ) : null}
    </>
  );
}

export default async function MedicinesPage() {
  const actor = await requireMember({ page: true });
  const medicines = await listMedicines(getPool(), actor.workspace);
  const canManage = can(actor, "network.manage");
  return (
    <>
      {canManage ? (
        <Panel
          id="new-medicine"
          title="Add a medicine"
          description={
            <>
              Each entry is one substance in one strength and form. Different strengths or forms are
              separate medicines and are never substituted for each other. Import a whole catalogue
              from the{" "}
              <Link className="underline" href="/data#import">
                Data page
              </Link>
              .
            </>
          }
        >
          <ActionForm action={createMedicineAction} hidden={{}} submitLabel="Add medicine">
            <MedicineFields scope="new" />
          </ActionForm>
        </Panel>
      ) : null}
      <section aria-labelledby="medicine-list">
        <h2 id="medicine-list" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Catalogue ({medicines.filter((m) => m.active).length} active)
        </h2>
        {medicines.length === 0 ? (
          <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
            The catalogue is empty.
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-panel border border-line bg-surface">
            {medicines.map((m) => (
              <li key={m.id} className="p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-forest-900">
                      {m.name} {m.strength} {m.form}{" "}
                      <span className="font-mono text-xs text-slate-600">{m.code}</span>
                    </p>
                    <p className="text-xs text-slate-600">
                      Counted in {m.unit}s · Tier {m.tier} ·{" "}
                      {m.storage === "cold_chain" ? "Cold chain" : "Ambient"} ·{" "}
                      {m.suppliers === 0 ? "no supplier on record" : `${m.suppliers} supplier(s)`}
                    </p>
                  </div>
                  <StatusBadge severity={m.active ? "healthy" : "inactive"}>
                    {m.active ? "Active" : "Inactive"}
                  </StatusBadge>
                </div>
                {canManage ? (
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer text-forest-800 underline">
                      Edit {m.name} {m.strength}
                    </summary>
                    <div className="mt-2 space-y-3">
                      <ActionForm
                        action={updateMedicineAction}
                        hidden={{ id: m.id }}
                        submitLabel="Save changes"
                        tone="secondary"
                      >
                        <MedicineFields m={m} scope={`e-${m.id}`} />
                      </ActionForm>
                      <ActionForm
                        action={setMedicineActiveAction}
                        hidden={{ id: m.id, active: String(!m.active) }}
                        submitLabel={m.active ? "Deactivate medicine" : "Reactivate medicine"}
                        tone={m.active ? "danger" : "secondary"}
                        confirm={
                          m.active
                            ? `Deactivate ${m.name} ${m.strength}? History is kept; it stops appearing in forecasts and plans.`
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
