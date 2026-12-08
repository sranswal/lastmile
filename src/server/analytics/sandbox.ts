import { createHash } from "node:crypto";
import type { BatchRecord } from "../../domain/assess";
import type { Observation } from "../../domain/demand";
import { DEFAULT_POLICY, type Policy } from "../../domain/policy";
import { projectInventory, type ProjectionSupply } from "../../domain/projection";
import type { AllocationStrategy, RedistributionPlan } from "../../domain/redistribution";
import { addDays } from "../../lib/dates";
import { gaussian, hashString, mulberry32 } from "../../seed/rng";
import { assessRecords, type NetworkRecords, type NetworkSnapshot } from "./network";
import { planFromSnapshot } from "./plan";
import { procurementFromSnapshot, type ProcurementItem } from "./procurement";

/*
 * Sandbox: Zero Stockout Mission. Scenarios change an in-memory copy of the network records; the
 * real forecasting, redistribution, and procurement engines then run on that copy, and each
 * strategy is played forward over seeded demand paths. Nothing is written to operational records,
 * and the same records, scenario, and seed always give the same result.
 */

export type ScenarioEvent =
  | { type: "demand_surge"; facility: string | "*"; medicine: string | "*"; multiplier: number }
  | { type: "supplier_delay"; medicine: string | "*"; delayDays: number }
  | { type: "supplier_failure"; medicine: string | "*" }
  | { type: "route_closure"; facility: string }
  | { type: "inventory_loss"; facility: string; medicine: string | "*"; fraction: number }
  | { type: "expiry_emergency"; facility: string | "*"; medicine: string; days: number }
  | { type: "transfer_capacity"; maxTransfers: number };

export interface Scenario {
  name: string;
  events: ScenarioEvent[];
  horizonDays: number;
  paths: number;
  seed: number;
  /** Also compare allocation strategies on redistribution alone. Several times slower. */
  compareAllocation?: boolean;
}

export type StrategyId = "baseline" | "redistribution" | "procurement" | "combined";

export interface StrategyOutcome {
  id: StrategyId;
  label: string;
  /** Mean over demand paths. */
  unmetUnits: number;
  /** Mean facility-medicine days with a stockout. */
  stockoutDays: number;
  /** Mean number of facility-medicine pairs that run out at least once. */
  pairsWithStockout: number;
  /** Tier 1 pairs that run out at least once, mean. */
  tier1PairsWithStockout: number;
  expiredUnits: number;
  /** Demand met as a share of demand, criticality-weighted not applied. */
  fillRate: number;
  transferCount: number;
  transferUnits: number;
  transportCost: number;
  procurementUnits: number;
  procurementCost: number;
  /** True when some transfers or orders had no known cost, so the cost totals are lower bounds. */
  costIncomplete?: boolean;
}

export interface PairOutcome {
  facility: string;
  facilityName: string;
  medicine: string;
  medicineName: string;
  tier: number;
  baselineUnmet: number;
  combinedUnmet: number;
  baselineStockoutDays: number;
  combinedStockoutDays: number;
}

export interface AllocationOutcome {
  id: AllocationStrategy;
  label: string;
  transferCount: number;
  transferUnits: number;
  /** Sum over pairs of criticality weight x unmet units / daily demand (days of unmet demand). */
  weightedUnmetDays: number;
  stockoutDays: number;
  expiredUnits: number;
  /** Procurement still recommended after this plan, in units and in days of each pair's demand. */
  residualProcurementUnits: number;
  residualProcurementDays: number;
  transportCost: number;
  costIncomplete: boolean;
  /** Donor pairs that run out more often than with no intervention. */
  donorsHarmed: number;
  /** Among pairs short without intervention: lowest and mean share of that shortfall removed. */
  worstServedShare: number | null;
  meanServedShare: number | null;
}

export interface SandboxResult {
  scenario: Scenario;
  /** Redistribution-only comparison of allocation strategies under the same checks and paths. */
  allocation?: AllocationOutcome[];
  allocationNotes?: string[];
  asOf: string;
  policyVersion: string;
  /** Fingerprint of the starting records, to confirm a rerun used identical starting conditions. */
  dataFingerprint: string;
  strategies: StrategyOutcome[];
  /** Pairs where the scenario leaves the most unmet demand without intervention. */
  worstPairs: PairOutcome[];
  remainingRisks: string[];
  notes: string[];
}

/** Scenario facility placeholder for the network's district store (its regional warehouse). */
export const WAREHOUSE_TOKEN = "@warehouse";

export const SCENARIO_LIMITS = {
  maxEvents: 8,
  maxPaths: 200,
  maxHorizonDays: 56,
  maxMultiplier: 5,
};

const clone = <T>(m: Map<string, T[]>): Map<string, T[]> =>
  new Map([...m].map(([k, v]) => [k, v.map((x) => ({ ...x }))]));

function matches(code: string, ref: string | "*") {
  return ref === "*" || ref === code;
}

/** Applies scenario events to a copy of the records. The input is never modified. */
export function applyScenario(
  src: NetworkRecords,
  events: ScenarioEvent[],
): { records: NetworkRecords; demandMultiplier: Map<string, number>; maxTransfers: number | null } {
  const r: NetworkRecords = {
    ...src,
    facilities: src.facilities.map((f) => ({ ...f })),
    batches: clone(src.batches),
    observations: src.observations,
    orders: clone(src.orders),
    incomingTransfers: clone(src.incomingTransfers),
    routes: src.routes.map((x) => ({ ...x })),
  };
  const fid = new Map(r.facilities.map((f) => [f.code, f.id]));
  // "@warehouse" names the network's district store, so presets work on any simulated network.
  const store = r.facilities.find((f) => f.type === "regional_warehouse");
  events = events.map((e) =>
    "facility" in e && e.facility === WAREHOUSE_TOKEN && store ? { ...e, facility: store.code } : e,
  );
  const demandMultiplier = new Map<string, number>();
  let maxTransfers: number | null = null;
  const pairKeys = () => [...new Set([...r.batches.keys(), ...r.observations.keys()])];
  const pairOf = (k: string) => {
    const [f, m] = k.split("|");
    return {
      facility: r.facilities.find((x) => x.id === f)!,
      medicine: r.medicines.find((x) => x.id === m)!,
    };
  };

  for (const e of events) {
    if (e.type === "demand_surge") {
      for (const k of pairKeys()) {
        const { facility, medicine } = pairOf(k);
        if (
          facility &&
          medicine &&
          matches(facility.code, e.facility) &&
          matches(medicine.code, e.medicine)
        ) {
          demandMultiplier.set(k, (demandMultiplier.get(k) ?? 1) * e.multiplier);
        }
      }
    } else if (e.type === "supplier_delay" || e.type === "supplier_failure") {
      for (const [k, orders] of r.orders) {
        const { medicine } = pairOf(k);
        if (!medicine || !matches(medicine.code, e.medicine)) continue;
        r.orders.set(
          k,
          e.type === "supplier_failure"
            ? orders.map((o) => ({ ...o, status: "cancelled" as const }))
            : orders.map((o) =>
                o.status === "confirmed"
                  ? { ...o, expectedOn: addDays(o.expectedOn, e.delayDays) }
                  : o,
              ),
        );
      }
    } else if (e.type === "route_closure") {
      const id = fid.get(e.facility);
      for (const route of r.routes)
        if (route.fromFacilityId === id || route.toFacilityId === id) route.available = false;
    } else if (e.type === "inventory_loss") {
      for (const [k, batches] of r.batches) {
        const { facility, medicine } = pairOf(k);
        if (
          !facility ||
          facility.code !== e.facility ||
          !medicine ||
          !matches(medicine.code, e.medicine)
        )
          continue;
        for (const b of batches) {
          const loss = Math.floor((b.onHand - b.reserved - b.quarantined) * e.fraction);
          b.onHand -= Math.max(0, loss);
        }
      }
    } else if (e.type === "expiry_emergency") {
      for (const [k, batches] of r.batches) {
        const { facility, medicine } = pairOf(k);
        if (
          !facility ||
          !medicine ||
          !matches(facility.code, e.facility) ||
          medicine.code !== e.medicine
        )
          continue;
        for (const b of batches) {
          const shortened = addDays(r.asOf, e.days);
          if (b.expiryDate > shortened) b.expiryDate = shortened;
        }
      }
    } else if (e.type === "transfer_capacity") {
      maxTransfers =
        maxTransfers === null ? e.maxTransfers : Math.min(maxTransfers, e.maxTransfers);
    }
  }

  // Demand surges also shape the recent history the forecast sees, so the engine responds to them.
  if (demandMultiplier.size > 0) {
    const obs = new Map<string, Observation[]>();
    const cutoff = addDays(r.asOf, -7);
    for (const [k, list] of src.observations) {
      const m = demandMultiplier.get(k);
      obs.set(
        k,
        m
          ? list.map((o) =>
              o.day >= cutoff && o.status === "observed"
                ? { ...o, quantity: Math.round(o.quantity * m) }
                : o,
            )
          : list,
      );
    }
    r.observations = obs;
  }
  return { records: r, demandMultiplier, maxTransfers };
}

export function fingerprint(r: NetworkRecords): string {
  const h = createHash("sha256");
  h.update(r.asOf);
  for (const [k, bs] of [...r.batches].sort(([a], [b]) => a.localeCompare(b))) {
    h.update(k);
    for (const b of bs)
      h.update(`${b.id}:${b.onHand}:${b.reserved}:${b.quarantined}:${b.expiryDate}:${b.status}`);
  }
  for (const [k, os] of [...r.orders].sort(([a], [b]) => a.localeCompare(b)))
    for (const o of os) h.update(`${k}:${o.id}:${o.quantity}:${o.expectedOn}:${o.status}`);
  for (const [k, ts] of [...r.incomingTransfers].sort(([a], [b]) => a.localeCompare(b)))
    for (const t of ts) h.update(`${k}:${t.id}:${t.quantity}`);
  for (const x of r.routes)
    h.update(`${x.fromFacilityId}>${x.toFacilityId}:${x.available}:${x.hours}`);
  return h.digest("hex").slice(0, 16);
}

interface StrategyInputs {
  transfers: {
    donorKey: string;
    recipientKey: string;
    lines: { batchId: number; quantity: number; expiryDate: string }[];
    arrivalDay: number;
    cost: number | null;
  }[];
  orders: { key: string; quantity: number; arrivalDay: number; cost: number | null }[];
}

function strategyInputs(
  id: StrategyId,
  plan: RedistributionPlan,
  procurement: ProcurementItem[],
  maxTransfers: number | null,
  policy: Policy,
  asOf: string,
  now: Date,
): StrategyInputs {
  const nowOffset = (now.getTime() - Date.parse(`${asOf}T00:00:00Z`)) / 3_600_000;
  const useTransfers = id === "redistribution" || id === "combined";
  const useOrders = id === "procurement" || id === "combined";
  let transfers = useTransfers
    ? plan.recipients.flatMap((r) =>
        r.proposals.map((p) => ({
          donorKey: `${p.donor.id}|${p.medicine.id}`,
          recipientKey: `${p.recipient.id}|${p.medicine.id}`,
          lines: p.lines.map((l) => ({
            batchId: l.batchId,
            quantity: l.quantity,
            expiryDate: l.expiryDate,
          })),
          arrivalDay: Math.ceil((nowOffset + p.timing.totalHours) / 24),
          cost: p.estimatedCost.transport,
          priority: r.priority.weight,
        })),
      )
    : [];
  if (maxTransfers !== null)
    transfers = [...transfers].sort((a, b) => b.priority - a.priority).slice(0, maxTransfers);
  const orders = useOrders
    ? procurement
        .map((i) => ({
          key: `${i.pair.facility.id}|${i.pair.medicine.id}`,
          quantity:
            id === "combined"
              ? i.recommendation.quantity
              : i.recommendation.quantityWithoutTransfers,
          arrivalDay: Math.ceil(i.recommendation.arrivalInDays),
          cost:
            i.recommendation.supplier?.unitCost == null
              ? null
              : (id === "combined"
                  ? i.recommendation.quantity
                  : i.recommendation.quantityWithoutTransfers) * i.recommendation.supplier.unitCost,
        }))
        .filter((o) => o.quantity > 0)
    : [];
  void policy;
  return { transfers, orders };
}

interface PairSim {
  unmet: number;
  days: number;
  out: number;
  expired: number;
  demand: number;
  lambda: number;
  tier: number;
}
interface Simulation {
  perPair: Map<string, PairSim>;
  totals: {
    unmet: number;
    demand: number;
    days: number;
    pairsOut: number;
    tier1Out: number;
    expired: number;
  };
}

/** Plays one set of interventions forward over seeded demand paths. Pure. Means over paths. */
function simulate(
  snapshot: NetworkSnapshot,
  inputs: StrategyInputs,
  demandMultiplier: Map<string, number>,
  horizon: number,
  paths: number,
  seed: number,
): Simulation {
  const removals = new Map<string, Map<number, number>>();
  const extras = new Map<string, ProjectionSupply[]>();
  for (const t of inputs.transfers) {
    const rm = removals.get(t.donorKey) ?? removals.set(t.donorKey, new Map()).get(t.donorKey)!;
    for (const l of t.lines) rm.set(l.batchId, (rm.get(l.batchId) ?? 0) + l.quantity);
    const ex = extras.get(t.recipientKey) ?? extras.set(t.recipientKey, []).get(t.recipientKey)!;
    for (const l of t.lines)
      ex.push({ quantity: l.quantity, arrivalDay: t.arrivalDay, expiryDate: l.expiryDate });
  }
  for (const o of inputs.orders) {
    const ex = extras.get(o.key) ?? extras.set(o.key, []).get(o.key)!;
    ex.push({ quantity: o.quantity, arrivalDay: o.arrivalDay });
  }
  const perPair = new Map<string, PairSim>();
  const totals = { unmet: 0, demand: 0, days: 0, pairsOut: 0, tier1Out: 0, expired: 0 };
  for (const p of snapshot.pairs) {
    const a = p.assessment;
    if (a.demand.dailyDemand === null) continue;
    const k = `${p.facility.id}|${p.medicine.id}`;
    const mult = demandMultiplier.get(k) ?? 1;
    const lambda = a.demand.dailyDemand;
    const sigma = a.demand.dailyStdDev ?? 0;
    const rm = removals.get(k);
    const batches = (snapshot.batches.get(k) ?? [])
      .filter((b: BatchRecord) => b.status === "active")
      .map((b) => ({
        id: b.id,
        expiryDate: b.expiryDate,
        units: Math.max(0, b.onHand - b.reserved - b.quarantined - (rm?.get(b.id) ?? 0)),
      }));
    const supplies = [
      ...a.incoming.counted.map((c) => ({ quantity: c.quantity, arrivalDay: c.arrivalDay })),
      ...(extras.get(k) ?? []),
    ];
    const r: PairSim = {
      unmet: 0,
      days: 0,
      out: 0,
      expired: 0,
      demand: 0,
      lambda: lambda * mult,
      tier: p.medicine.tier,
    };
    for (let path = 0; path < paths; path++) {
      const rng = mulberry32(hashString(`${seed}:${path}:${k}`));
      const daily = Array.from({ length: horizon }, () =>
        Math.max(0, lambda * mult + sigma * Math.sqrt(mult) * gaussian(rng)),
      );
      const cum = [0];
      for (const d of daily) cum.push(cum[cum.length - 1]! + d);
      const res = projectInventory({
        asOf: snapshot.asOf,
        batches,
        supplies,
        cumulativeDemand: (t) => cum[Math.min(t, horizon)]!,
        horizonDays: horizon,
        elapsedDays: a.freshness.rolledForwardDays,
      });
      r.unmet += res.unmetUnits / paths;
      r.days += res.endBalances.filter((b) => b <= 0).length / paths;
      if (res.stockoutDay !== null) r.out += 1 / paths;
      r.expired += res.expiryLosses.reduce((s, l) => s + l.units, 0) / paths;
      r.demand += cum[horizon]! / paths;
    }
    perPair.set(k, r);
    totals.unmet += r.unmet;
    totals.demand += r.demand;
    totals.days += r.days;
    totals.pairsOut += r.out;
    if (p.medicine.tier === 1) totals.tier1Out += r.out;
    totals.expired += r.expired;
  }
  return { perPair, totals };
}
const ALLOCATION_LABELS: Record<AllocationStrategy, string> = {
  portfolio: "LASTMILE (best of candidate plans, in use)",
  marginal: "Marginal benefit",
  lastmile: "Priority heuristic (v1 baseline)",
  fcfs: "First come, first served",
  nearest: "Nearest feasible donor",
  largest_surplus: "Largest eligible surplus",
};

/**
 * Compares allocation strategies on redistribution alone, over the same demand paths. Every
 * strategy passes the same hard checks; only queue order and donor choice differ. The notes state
 * which strategy did best on each measure, including when LASTMILE is not best.
 */
function compareAllocations(
  snapshot: NetworkSnapshot,
  baseline: Simulation,
  demandMultiplier: Map<string, number>,
  horizon: number,
  paths: number,
  seed: number,
  maxTransfers: number | null,
  policy: Policy,
): { outcomes: AllocationOutcome[]; notes: string[] } {
  const ids: AllocationStrategy[] = [
    "portfolio",
    "marginal",
    "lastmile",
    "fcfs",
    "nearest",
    "largest_surplus",
  ];
  const outcomes = ids.map((id): AllocationOutcome => {
    const plan = planFromSnapshot(snapshot, policy, id);
    const inputs = strategyInputs(
      "redistribution",
      plan,
      [],
      maxTransfers,
      policy,
      snapshot.asOf,
      snapshot.generatedAt,
    );
    const sim = simulate(snapshot, inputs, demandMultiplier, horizon, paths, seed);
    const residual = procurementFromSnapshot(snapshot, plan, policy);
    const lambdaOf = new Map(
      snapshot.pairs.map((p) => [
        `${p.facility.id}|${p.medicine.id}`,
        p.assessment.demand.dailyDemand,
      ]),
    );
    let weighted = 0;
    for (const [, r] of sim.perPair)
      if (r.lambda > 0)
        weighted += policy.criticalityWeight[r.tier as 1 | 2 | 3] * (r.unmet / r.lambda);
    const donors = new Set(inputs.transfers.map((t) => t.donorKey));
    let harmed = 0;
    for (const k of donors) {
      const after = sim.perPair.get(k);
      const before = baseline.perPair.get(k);
      if (after && before && after.days > before.days + 0.05) harmed++;
    }
    const shares: number[] = [];
    for (const [k, b] of baseline.perPair)
      if (b.unmet > 0.5) {
        const a = sim.perPair.get(k)!;
        shares.push(Math.max(0, Math.min(1, 1 - a.unmet / b.unmet)));
      }
    return {
      id,
      label: ALLOCATION_LABELS[id],
      transferCount: inputs.transfers.length,
      transferUnits: inputs.transfers.reduce(
        (s, t) => s + t.lines.reduce((m, l) => m + l.quantity, 0),
        0,
      ),
      weightedUnmetDays: Math.round(weighted * 10) / 10,
      stockoutDays: Math.round(sim.totals.days * 10) / 10,
      expiredUnits: Math.round(sim.totals.expired),
      residualProcurementUnits: residual.reduce((s, i) => s + i.recommendation.quantity, 0),
      residualProcurementDays:
        Math.round(
          residual.reduce((s, i) => {
            const l = lambdaOf.get(`${i.pair.facility.id}|${i.pair.medicine.id}`);
            return s + (l ? i.recommendation.quantity / l : 0);
          }, 0) * 10,
        ) / 10,
      transportCost: Math.round(inputs.transfers.reduce((s, t) => s + (t.cost ?? 0), 0)),
      costIncomplete: inputs.transfers.some((t) => t.cost === null),
      donorsHarmed: harmed,
      worstServedShare: shares.length ? Math.round(Math.min(...shares) * 1000) / 1000 : null,
      meanServedShare: shares.length
        ? Math.round((shares.reduce((s, x) => s + x, 0) / shares.length) * 1000) / 1000
        : null,
    };
  });

  const notes: string[] = [];
  const measures: { key: keyof AllocationOutcome; label: string; better: "low" | "high" }[] = [
    { key: "weightedUnmetDays", label: "criticality-weighted unmet demand", better: "low" },
    { key: "stockoutDays", label: "stockout facility-medicine days", better: "low" },
    { key: "expiredUnits", label: "expired units", better: "low" },
    {
      key: "residualProcurementDays",
      label: "residual procurement (days of demand)",
      better: "low",
    },
    { key: "transportCost", label: "transport cost", better: "low" },
    { key: "meanServedShare", label: "average share of each shortage removed", better: "high" },
  ];
  for (const m of measures) {
    const values = outcomes.map((o) => o[m.key] as number | null);
    if (values.some((v) => v === null)) continue;
    const best =
      m.better === "low" ? Math.min(...(values as number[])) : Math.max(...(values as number[]));
    const winners = outcomes.filter((o) => o[m.key] === best).map((o) => o.label);
    const lm = outcomes[0]![m.key] as number;
    notes.push(
      winners.length === outcomes.length
        ? `All strategies tie on ${m.label}.`
        : lm === best
          ? `LASTMILE is best${winners.length > 1 ? " (tied)" : ""} on ${m.label}.`
          : `${winners.join(" and ")} ${winners.length > 1 ? "do" : "does"} better than LASTMILE on ${m.label} (${best} vs ${lm}).`,
    );
  }
  if (outcomes.every((o) => o.donorsHarmed === 0))
    notes.push("No strategy made a donor run out more often than without intervention.");
  notes.push(
    "Unmet demand for unlike medicines is compared in days of each pair's own demand, weighted by criticality, not in raw units.",
  );
  return { outcomes, notes };
}
/** Runs a scenario across all strategies. Pure apart from reading `base`. */
export function runSandbox(
  base: NetworkRecords,
  scenario: Scenario,
  policy: Policy = DEFAULT_POLICY,
): SandboxResult {
  const horizon = Math.min(
    SCENARIO_LIMITS.maxHorizonDays,
    Math.max(7, Math.round(scenario.horizonDays)),
  );
  const paths = Math.min(SCENARIO_LIMITS.maxPaths, Math.max(1, Math.round(scenario.paths)));
  const { records, demandMultiplier, maxTransfers } = applyScenario(
    base,
    scenario.events.slice(0, SCENARIO_LIMITS.maxEvents),
  );
  const snapshot: NetworkSnapshot = assessRecords(records, policy);
  const plan = planFromSnapshot(snapshot, policy);
  const procurement = procurementFromSnapshot(snapshot, plan, policy);
  const ids: StrategyId[] = ["baseline", "redistribution", "procurement", "combined"];
  const labels: Record<StrategyId, string> = {
    baseline: "No intervention",
    redistribution: "Redistribution only",
    procurement: "Procurement only",
    combined: "Redistribution, then procurement for the remainder",
  };

  const perPair = new Map<
    string,
    { baseline: { unmet: number; days: number }; combined: { unmet: number; days: number } }
  >();
  let baselineSim: Simulation | null = null;
  const strategies = ids.map((id) => {
    const inputs = strategyInputs(
      id,
      plan,
      procurement,
      maxTransfers,
      policy,
      snapshot.asOf,
      snapshot.generatedAt,
    );
    const sim = simulate(snapshot, inputs, demandMultiplier, horizon, paths, scenario.seed);
    const { unmet, demand, days, pairsOut, tier1Out, expired } = sim.totals;
    if (id === "baseline" || id === "combined") {
      for (const [k, r] of sim.perPair) {
        const e = perPair.get(k) ?? {
          baseline: { unmet: 0, days: 0 },
          combined: { unmet: 0, days: 0 },
        };
        e[id] = { unmet: r.unmet, days: r.days };
        perPair.set(k, e);
      }
    }
    if (id === "baseline") baselineSim = sim;
    const outcome: StrategyOutcome = {
      id,
      label: labels[id],
      unmetUnits: Math.round(unmet),
      stockoutDays: Math.round(days * 10) / 10,
      pairsWithStockout: Math.round(pairsOut * 10) / 10,
      tier1PairsWithStockout: Math.round(tier1Out * 10) / 10,
      expiredUnits: Math.round(expired),
      fillRate: demand > 0 ? Math.round((1 - unmet / demand) * 1000) / 1000 : 1,
      transferCount: inputs.transfers.length,
      transferUnits: inputs.transfers.reduce(
        (s, t) => s + t.lines.reduce((m, l) => m + l.quantity, 0),
        0,
      ),
      transportCost: Math.round(inputs.transfers.reduce((s, t) => s + (t.cost ?? 0), 0)),
      procurementUnits: inputs.orders.reduce((s, o) => s + o.quantity, 0),
      procurementCost: Math.round(inputs.orders.reduce((s, o) => s + (o.cost ?? 0), 0)),
      costIncomplete:
        inputs.transfers.some((t) => t.cost === null) || inputs.orders.some((o) => o.cost === null),
    };
    return outcome;
  });

  const allocation = scenario.compareAllocation
    ? compareAllocations(
        snapshot,
        baselineSim!,
        demandMultiplier,
        horizon,
        paths,
        scenario.seed,
        maxTransfers,
        policy,
      )
    : null;

  const pairInfo = new Map(snapshot.pairs.map((p) => [`${p.facility.id}|${p.medicine.id}`, p]));
  const worstPairs: PairOutcome[] = [...perPair]
    .map(([k, v]) => {
      const p = pairInfo.get(k)!;
      return {
        facility: p.facility.code,
        facilityName: p.facility.name,
        medicine: p.medicine.code,
        medicineName: p.medicine.name,
        tier: p.medicine.tier,
        baselineUnmet: Math.round(v.baseline.unmet),
        combinedUnmet: Math.round(v.combined.unmet),
        baselineStockoutDays: Math.round(v.baseline.days * 10) / 10,
        combinedStockoutDays: Math.round(v.combined.days * 10) / 10,
      };
    })
    .filter((x) => x.baselineUnmet > 0)
    .sort((a, b) => b.baselineUnmet - a.baselineUnmet || a.facility.localeCompare(b.facility))
    .slice(0, 12);

  const combined = strategies.find((s) => s.id === "combined")!;
  const remainingRisks: string[] = [];
  for (const w of worstPairs.filter((x) => x.combinedUnmet > 0).slice(0, 6)) {
    remainingRisks.push(
      `${w.medicineName} at ${w.facilityName}: about ${w.combinedUnmet} units still unmet with the combined strategy, because supply cannot arrive in time.`,
    );
  }
  if (combined.tier1PairsWithStockout > 0)
    remainingRisks.unshift(
      `On average ${combined.tier1PairsWithStockout} life-saving medicine pairs still run out at least once.`,
    );

  return {
    scenario: { ...scenario, horizonDays: horizon, paths },
    asOf: snapshot.asOf,
    policyVersion: policy.version,
    dataFingerprint: fingerprint(base),
    strategies,
    ...(allocation ? { allocation: allocation.outcomes, allocationNotes: allocation.notes } : {}),
    worstPairs,
    remainingRisks,
    notes: [
      `Each strategy is played forward over ${paths} seeded demand paths for ${horizon} days, using the same forecasts, constraint checks, and procurement rules as live recommendations.`,
      "Transfers arrive after approval, preparation, and transit time; orders arrive after their supplier lead time. Proposed actions are assumed to be approved immediately.",
      "Results are simulated estimates, not predictions of patient outcomes. Units are medicine units, not patients.",
    ],
  };
}
