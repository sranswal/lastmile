import { z } from "zod";
import { SCENARIO_LIMITS, type Scenario } from "./sandbox";
import { PRESETS } from "./sandbox-presets";

/* Scenario parsing shared by saved runs (members) and unsaved previews (guests). */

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

export const ScenarioInput = z.object({
  name: z.string().trim().min(1).max(120),
  events: z.array(Event).min(1).max(SCENARIO_LIMITS.maxEvents),
  horizonDays: z.number().int().min(7).max(SCENARIO_LIMITS.maxHorizonDays),
  paths: z.number().int().min(1).max(SCENARIO_LIMITS.maxPaths),
  seed: z.number().int().min(0).max(2_147_483_647),
  compareAllocation: z.boolean().default(false),
});

const EVENT_TYPES = [
  "demand_surge",
  "supplier_delay",
  "supplier_failure",
  "route_closure",
  "inventory_loss",
  "expiry_emergency",
  "transfer_capacity",
] as const;

type Get = (k: string) => string | null;

/**
 * Scenario size limits for this deployment. SANDBOX_MAX_PATHS and SANDBOX_MAX_HORIZON_DAYS can
 * lower the built-in limits on small servers (a run blocks the server while it computes); they
 * never raise them, and invalid values are ignored.
 */
export function deploymentScenarioLimits(env: Record<string, string | undefined> = process.env) {
  const lower = (raw: string | undefined, max: number, min: number) => {
    const n = Number(raw);
    return raw && Number.isInteger(n) && n >= min && n < max ? n : max;
  };
  const maxPaths = lower(env.SANDBOX_MAX_PATHS, SCENARIO_LIMITS.maxPaths, 1);
  const maxHorizonDays = lower(env.SANDBOX_MAX_HORIZON_DAYS, SCENARIO_LIMITS.maxHorizonDays, 7);
  return {
    maxPaths,
    maxHorizonDays,
    lowered: maxPaths < SCENARIO_LIMITS.maxPaths || maxHorizonDays < SCENARIO_LIMITS.maxHorizonDays,
  };
}

/**
 * Builds a scenario from form fields: a preset id, a saved scenario (JSON), or up to three custom
 * event rows. Returns null when the input is not a valid scenario.
 */
export function scenarioFromForm(get: Get): Scenario | null {
  const preset = PRESETS.find((p) => p.id === get("preset"));
  let base: Partial<Scenario>;
  if (preset) base = preset.scenario;
  else if (get("scenario")) {
    try {
      base = JSON.parse(get("scenario")!);
    } catch {
      return null;
    }
  } else {
    const events = [0, 1, 2].flatMap((i): Record<string, unknown>[] => {
      const type = get(`type${i}`) ?? "none";
      if (!(EVENT_TYPES as readonly string[]).includes(type)) return [];
      const facility = get(`facility${i}`) || "*";
      const medicine = get(`medicine${i}`) || "*";
      const value = Number(get(`value${i}`));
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
    base = { name: (get("name") ?? "").trim() || "Custom scenario", events: events as never };
  }
  const n = (k: string, fallback: number | undefined, d: number) => {
    const v = get(k);
    return v === null || v === "" ? (fallback ?? d) : Number(v);
  };
  const parsed = ScenarioInput.safeParse({
    ...base,
    horizonDays: n("horizonDays", base.horizonDays, 28),
    paths: n("paths", base.paths, 50),
    seed: n("seed", base.seed, 1),
    compareAllocation: get("compareAllocation") === "on" || base.compareAllocation === true,
  });
  if (!parsed.success) return null;
  const limits = deploymentScenarioLimits();
  const scenario = parsed.data as Scenario;
  scenario.paths = Math.min(scenario.paths, limits.maxPaths);
  scenario.horizonDays = Math.min(scenario.horizonDays, limits.maxHorizonDays);
  return scenario;
}
