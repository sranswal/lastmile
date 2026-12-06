"use server";
import { redirect } from "next/navigation";
import { recordAuditPool } from "@/server/auth/audit";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { loadNetworkSnapshot } from "@/server/analytics/network";
import { runSandbox, type Scenario } from "@/server/analytics/sandbox";
import { scenarioFromForm } from "@/server/analytics/scenario-input";
import { loadPolicyVersion } from "@/server/policy/service";

const get = (form: FormData) => (k: string) => {
  const v = form.get(k);
  return v === null ? null : String(v);
};

/** Runs a preset or saved scenario on a copy of current records and saves the result. Records are only read. */
export async function runScenarioAction(form: FormData): Promise<void> {
  const actor = await requireMember();
  const scenario = scenarioFromForm(get(form));
  if (!scenario) redirect("/sandbox?error=invalid");
  await execute(actor, scenario, String(form.get("policyVersion") ?? "") || null);
}

/** Runs a scenario built from up to three custom event rows. */
export async function runCustomScenarioAction(form: FormData): Promise<void> {
  const actor = await requireMember();
  const scenario = scenarioFromForm(get(form));
  if (!scenario) redirect("/sandbox?error=invalid#custom");
  await execute(actor, scenario, null);
}

async function execute(
  actor: Awaited<ReturnType<typeof requireMember>>,
  scenario: Scenario,
  policyVersion: string | null,
): Promise<never> {
  const pool = getPool();
  // A rerun uses the policy version of the original run, so it reproduces the same rules.
  const policy = policyVersion
    ? ((await loadPolicyVersion(pool, actor.workspace, policyVersion)) ?? undefined)
    : undefined;
  const snapshot = await loadNetworkSnapshot(pool, { workspace: actor.workspace, policy });
  const result = runSandbox(snapshot.records, scenario, snapshot.policy);
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO simulation_run (workspace, name, scenario, as_of, policy_version, data_fingerprint, result, created_by)
     VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7::jsonb,$8) RETURNING id`,
    [
      actor.workspace,
      scenario.name,
      JSON.stringify(result.scenario),
      result.asOf,
      result.policyVersion,
      result.dataFingerprint,
      JSON.stringify(result),
      actor.userId,
    ],
  );
  await recordAuditPool(pool, {
    actor,
    action: "simulation.run",
    entityType: "simulation_run",
    entityId: rows[0]!.id,
    detail: { name: scenario.name, seed: scenario.seed, policyVersion: result.policyVersion },
  });
  redirect(`/sandbox/runs/${rows[0]!.id}`);
}
