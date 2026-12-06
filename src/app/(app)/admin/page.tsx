import Link from "next/link";
import { updateCurrencyAction } from "@/app/actions/admin";
import { Field, Panel } from "@/components/admin/fields";
import { CapabilityList, GapList, SetupChecklist } from "@/components/admin/readiness-view";
import { ActionForm } from "@/components/lifeline/action-form";

import { fmtDateTime } from "@/lib/format";
import { getReadiness, getSettings, getSnapshot } from "@/server/analytics/load";
import { can } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { recentAdminAudit } from "@/server/network/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

export default async function AdminOverview() {
  const actor = await requireMember({ page: true });
  const [readiness, settings, audit] = await Promise.all([
    getReadiness(),
    getSettings(),
    recentAdminAudit(getPool(), actor.workspace),
  ]);
  const canManage = can(actor, "network.manage");
  const p = (await getSnapshot()).policy;
  return (
    <>
      {readiness.isEmpty ? (
        <section className="mb-6 rounded-panel border border-forest-700 bg-forest-100/40 p-4">
          <h2 className="font-display text-lg font-semibold text-forest-900">
            Set up your supply network
          </h2>
          <p className="mt-1 text-sm">
            This workspace has no records yet. Work through the tasks below in order, using the
            forms on each tab or the CSV templates on the{" "}
            <Link href="/data#import" className="underline">
              Data
            </Link>{" "}
            page. Progress is saved as you go, and each module starts working as soon as it has the
            data it needs.
          </p>
          {!canManage ? (
            <p className="mt-2 text-sm text-slate-600">
              Registering facilities, medicines, suppliers and routes needs a network administrator.
            </p>
          ) : null}
        </section>
      ) : null}
      <SetupChecklist readiness={readiness} />
      <CapabilityList readiness={readiness} />
      <GapList readiness={readiness} />

      <Panel
        id="settings"
        title="Workspace settings"
        description="The currency is a label for all costs in this workspace. LASTMILE does not convert currencies."
      >
        <p className="mb-2 text-sm">
          Currency:{" "}
          <strong>{settings.currency ?? "Not set (amounts are shown without a currency)"}</strong>
        </p>
        {can(actor, "policy.edit") ? (
          <ActionForm
            action={updateCurrencyAction}
            hidden={{}}
            submitLabel="Save currency"
            tone="secondary"
            className="max-w-sm"
          >
            <Field
              label="ISO 4217 code"
              name="currency"
              defaultValue={settings.currency ?? ""}
              maxLength={3}
              placeholder="e.g. INR, KES, USD"
              hint="Leave blank to clear."
            />
          </ActionForm>
        ) : null}
      </Panel>

      <Panel
        id="policy"
        title={`Operational policy ${p.version}`}
        description="Parameters every forecast and recommendation is computed with. They are configurable operational defaults, not clinical standards, and every result records the version it used."
      >
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["Forecast horizon", `${p.horizonDays} days`],
            ["History window", `${p.historyWindowDays} days`],
            ["Minimum history to forecast", `${p.minObservedDays} observed days`],
            ["Adequate history", `${p.adequateObservedDays} observed days`],
            ["Inventory treated as stale after", `${p.staleAfterHours} hours`],
            ["Assumed lead time when unknown", `${p.defaultLeadTimeDays} days`],
            ["Minimum shelf life on arrival", `${p.minShelfLifeAtReceiptDays} days`],
            ["Approval plus preparation time", `${p.approvalHours + p.dispatchPrepHours} hours`],
            [
              "Safety stock floor by tier",
              `${p.tiers[1].minCoverDays} / ${p.tiers[2].minCoverDays} / ${p.tiers[3].minCoverDays} days`,
            ],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-b border-line py-1">
              <dt className="text-slate-600">{k}</dt>
              <dd className="tabular font-semibold text-forest-900">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-slate-600">
          <Link className="underline" href="/admin/policy">
            Review or change the policy and its version history
          </Link>
        </p>
      </Panel>

      <Panel id="activity" title="Recent administrative activity">
        {audit.length === 0 ? (
          <p className="text-sm text-slate-600">No changes recorded yet.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {audit.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  <span className="font-mono text-xs">{a.action}</span>{" "}
                  <span className="text-slate-600">by {a.actor}</span>
                </span>
                <span className="text-xs text-slate-600">{fmtDateTime(a.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
