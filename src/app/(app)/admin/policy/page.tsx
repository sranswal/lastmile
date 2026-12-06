import { activatePolicyAction } from "@/app/actions/policy";
import { Check, Field, Panel } from "@/components/admin/fields";
import { ActionForm } from "@/components/lifeline/action-form";
import { StatusBadge } from "@/components/ui/status-badge";
import { DEFAULT_POLICY } from "@/domain/policy";
import { getPath, POLICY_GROUPS } from "@/domain/policy-fields";
import { policyDiff } from "@/domain/policy-schema";
import { fmtDateTime } from "@/lib/format";
import { can } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listPolicyVersions, loadActivePolicy } from "@/server/policy/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Operational policy" };

const strip = <T extends { version: string }>(p: T) => {
  const { version: _v, ...rest } = p;
  void _v;
  return rest;
};

export default async function PolicyPage() {
  const actor = await requireMember({ page: true });
  const pool = getPool();
  const [active, versions] = await Promise.all([
    loadActivePolicy(pool, actor.workspace),
    listPolicyVersions(pool, actor.workspace),
  ]);
  const canEdit = can(actor, "policy.edit");
  const history = [
    ...versions,
    {
      id: 0,
      version: DEFAULT_POLICY.version,
      note: "Built-in defaults",
      createdBy: null,
      createdAt: null,
      retiredAt: versions.length ? versions.at(-1)!.createdAt : null,
      policy: DEFAULT_POLICY,
    },
  ];
  return (
    <>
      <section className="mb-6 rounded-panel border border-line bg-surface p-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-base font-semibold text-forest-900">
            Active policy {active.version}
          </h2>
          <StatusBadge severity="healthy">In use</StatusBadge>
        </div>
        <p className="mt-1 text-slate-600">
          Every forecast, recommendation, plan, score, and scenario records the policy version it
          used. Activating a new version changes all of them from that moment; past transfers,
          orders, and saved scenario runs keep their original version, and pending proposals are
          checked again under the new policy before approval. These are configurable operational
          parameters, not clinically validated standards.
        </p>
      </section>

      {canEdit ? (
        <ActionForm
          action={activatePolicyAction}
          hidden={{}}
          submitLabel="Activate new policy version"
          confirm="Activate this policy? All forecasts and recommendations in this workspace will be recalculated with it."
        >
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs font-semibold text-slate-600">Demand method</span>
            <select
              name="demandModel"
              defaultValue={active.demandModel}
              className="max-w-md rounded-control border border-line bg-white px-2 py-1.5"
            >
              <option value="adaptive">Adaptive: choose per series from past accuracy</option>
              <option value="weighted">Weighted estimate with surge detection, always</option>
            </select>
          </label>
          {POLICY_GROUPS.map((g) => (
            <Panel key={g.title} id={`grp-${g.title}`} title={g.title} description={g.description}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {g.fields.map((f) => (
                  <Field
                    key={f.path}
                    scope="pol"
                    label={`${f.label} (${f.unit})`}
                    name={f.path}
                    type="number"
                    step={f.step ?? 1}
                    required
                    defaultValue={String(getPath(active, f.path))}
                    hint={f.hint}
                  />
                ))}
              </div>
            </Panel>
          ))}
          <Field
            scope="pol"
            label="Reason for this change"
            name="note"
            required
            maxLength={500}
            placeholder="e.g. Longer approval times observed in the rainy season"
          />
          <Check
            label="I understand this changes every forecast and recommendation in this workspace"
            name="confirm"
          />
        </ActionForm>
      ) : (
        <p className="mb-6 text-sm text-slate-600">
          Only network administrators can change policy.
        </p>
      )}

      <section aria-labelledby="history" className="mt-8">
        <h2 id="history" className="mb-2 font-display text-lg font-semibold text-forest-900">
          Version history
        </h2>
        <ol className="space-y-2">
          {history.map((v, i) => {
            const older = history[i + 1];
            const changes = older ? policyDiff(strip(older.policy), strip(v.policy)) : [];
            return (
              <li
                key={v.version}
                className="rounded-panel border border-line bg-surface p-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-forest-900">{v.version}</span>
                  <StatusBadge severity={v.retiredAt ? "inactive" : "healthy"}>
                    {v.retiredAt ? "Retired" : "Active"}
                  </StatusBadge>
                </div>
                <p className="text-xs text-slate-600">
                  {v.createdAt
                    ? `${fmtDateTime(v.createdAt)} by ${v.createdBy ?? "unknown"}: `
                    : ""}
                  {v.note}
                </p>
                {changes.length ? (
                  <ul className="mt-1 list-disc pl-5 text-xs">
                    {changes.slice(0, 20).map((c) => (
                      <li key={c.path}>
                        <span className="font-mono">{c.path}</span>: {String(c.before)} →{" "}
                        {String(c.after)}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
