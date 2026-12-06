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
  compareAllocation: z.boolean().default(false),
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
      compareAllocation: form.get("compareAllocation") === "on" || base.compareAllocation === true,
    }) as Scenario;
  } catch {
    redirect("/sandbox?error=invalid");
  }
  await execute(actor, scenario);
}

const EVENT_TYPES = [
  "demand_surge",
  "supplier_delay",
  "supplier_failure",
  "route_closure",
  "inventory_loss",
  "expiry_emergency",
  "transfer_capacity",
] as const;

/**
 * Builds a scenario from up to three event rows of the custom form. Each row has a type, a
 * facility, a medicine, and one number whose meaning depends on the type. Rows set to "none" are
 * ignored. The result is validated by the same schema as presets.
 */
export async function runCustomScenarioAction(form: FormData): Promise<void> {
  const actor = await requireActor();
  let scenario: Scenario;
  try {
    const events = [0, 1, 2].flatMap((i): Record<string, unknown>[] => {
      const type = String(form.get(`type${i}`) ?? "none");
      if (!(EVENT_TYPES as readonly string[]).includes(type)) return [];
      const facility = String(form.get(`facility${i}`) || "*");
      const medicine = String(form.get(`medicine${i}`) || "*");
      const value = Number(form.get(`value${i}`));
      switch (type) {
        case "demand_surge":
          return [{ type, facility, medicine, multiplier: value }];
        case "supplier_delay":
          return [{ type, medicine, delayDays: Math.round(value) }];
        case "supplier_failure":
          return [{ type, medicine }];
        case "route_closure":
          return [{ type, facility }];
        case "inventory_loss":
          return [{ type, facility, medicine, fraction: value / 100 }];
        case "expiry_emergency":
          return [{ type, facility, medicine, days: Math.round(value) }];
        default:
          return [{ type, maxTransfers: Math.round(value) }];
      }
    });
    scenario = ScenarioInput.parse({
      name: String(form.get("name") ?? "").trim() || "Custom scenario",
      events,
      horizonDays: Number(form.get("horizonDays") ?? 28),
      paths: Number(form.get("paths") ?? 50),
      seed: Number(form.get("seed") ?? 1),
      compareAllocation: form.get("compareAllocation") === "on",
    }) as Scenario;
  } catch {
    redirect("/sandbox?error=invalid#custom");
  }
  await execute(actor, scenario);
}

async function execute(
  actor: Awaited<ReturnType<typeof requireActor>>,
  scenario: Scenario,
): Promise<never> {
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
