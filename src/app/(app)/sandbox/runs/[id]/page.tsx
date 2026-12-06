import { notFound } from "next/navigation";
import { runScenarioAction } from "@/app/actions/sandbox";
import { SandboxResultView } from "@/components/sandbox/result-view";
import type { SandboxResult } from "@/server/analytics/sandbox";
import { getSettings } from "@/server/analytics/load";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sandbox run" };

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireMember({ page: true });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { rows } = await getPool().query<{ seq: number; result: SandboxResult; created_at: Date }>(
    "SELECT seq, result, created_at FROM simulation_run WHERE id = $1 AND workspace = $2",
    [id, actor.workspace],
  );
  if (!rows[0]) notFound();
  const { seq, result: r } = rows[0];
  const { currency } = await getSettings();
  return (
    <SandboxResultView
      r={r}
      currency={currency}
      crumb={`Run ${seq}`}
      rerun={
        <form action={runScenarioAction} className="mt-3">
          <input type="hidden" name="scenario" value={JSON.stringify(r.scenario)} />
          <input type="hidden" name="policyVersion" value={r.policyVersion} />
          <button
            type="submit"
            className="rounded-control border border-forest-900 bg-white px-4 py-2 font-semibold text-forest-900 hover:bg-forest-100"
          >
            Run again with the same inputs
          </button>
        </form>
      }
    />
  );
}
