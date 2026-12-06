"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { DEFAULT_POLICY } from "@/domain/policy";
import { recordAuditPool } from "@/server/auth/audit";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { loadNetworkSnapshot } from "@/server/analytics/network";
import { runSandbox, SCENARIO_LIMITS, type Scenario } from "@/server/analytics/sandbox";
import { PRESETS } from "@/server/analytics/sandbox-presets";

const code = z.string().max(40);
const Event = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("demand_surge"),
    facility: code,
    medicine: code,
    multiplier: z.number().min(0.1).max(SCENARIO_LIMITS.maxMultiplier),
  }),
  z.object({
    type: z.literal("supplier_delay"),
    medicine: code,
    delayDays: z.number().int().min(1).max(60),
  }),
  z.object({ type: z.literal("supplier_failure"), medicine: code }),
  z.object({ type: z.literal("route_closure"), facility: code }),
  z.object({
    type: z.literal("inventory_loss"),
    facility: code,
    medicine: code,
    fraction: z.number().min(0.01).max(1),
  }),
  z.object({
    type: z.literal("expiry_emergency"),
    facility: code,
    medicine: code,
    days: z.number().int().min(0).max(365),
  }),
  z.object({
    type: z.literal("transfer_capacity"),
    maxTransfers: z.number().int().min(0).max(100),
  }),
]);
const ScenarioInput = z.object({
  name: z.string().trim().min(1).max(120),
  events: z.array(Event).min(1).max(SCENARIO_LIMITS.maxEvents),
  horizonDays: z.number().int().min(7).max(SCENARIO_LIMITS.maxHorizonDays),
  paths: z.number().int().min(1).max(SCENARIO_LIMITS.maxPaths),
  seed: z.number().int().min(0).max(2_147_483_647),
});

/** Runs a scenario on a copy of current records and saves the result. Operational records are only read. */
export async function runScenarioAction(form: FormData): Promise<void> {
  const actor = await requireActor();
  const preset = PRESETS.find((p) => p.id === form.get("preset"));
  let scenario: Scenario;
  try {
    const base = preset?.scenario ?? JSON.parse(String(form.get("scenario") ?? "{}"));
    scenario = ScenarioInput.parse({
      ...base,
      horizonDays: Number(form.get("horizonDays") ?? base.horizonDays ?? 28),
      paths: Number(form.get("paths") ?? base.paths ?? 50),
      seed: Number(form.get("seed") ?? base.seed ?? 1),
    }) as Scenario;
  } catch {
    redirect("/sandbox?error=invalid");
  }
  const pool = getPool();
  const snapshot = await loadNetworkSnapshot(pool, { workspace: actor.workspace });
  const result = runSandbox(snapshot.records, scenario, DEFAULT_POLICY);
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
    detail: { name: scenario.name, seed: scenario.seed },
  });
  redirect(`/sandbox/runs/${rows[0]!.id}`);
}
