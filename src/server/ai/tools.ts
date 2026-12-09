import { z } from "zod";
import type { Assessment } from "../../domain/assess";
import {
  REJECTION_NATURE,
  RESCUE_LOOKAHEAD_DAYS,
  type RedistributionPlan,
  type RescueOpportunity,
} from "../../domain/redistribution";
import { can, type Actor } from "../auth/permissions";
import type { NetworkSnapshot, PairAssessment } from "../analytics/network";
import type { ProcurementItem } from "../analytics/procurement";
import { byUrgency, summarizeNetwork } from "../analytics/summary";
import type { TransferSummary } from "../transfers/queries";

/*
 * Read-only analytical tools exposed to the assistant. Every value they return is computed by the
 * deterministic services; the model only reads them. No tool changes data, and there is no tool
 * for approving, reserving, ordering, or any other consequential action.
 *
 * Outputs are bounded in size and carry links to the application records they summarize.
 */

export interface ToolContext {
  actor: Actor;
  snapshot: NetworkSnapshot;
  plan: RedistributionPlan;
  procurement: ProcurementItem[];
  transfers: TransferSummary[];
  /** Expiry rescue matches over the rescue look-ahead (the Rescue page). Optional for callers without it. */
  rescue?: RescueOpportunity[];
}

export interface ToolResult {
  data: unknown;
  /** Application pages that support the data. */
  links: { label: string; href: string }[];
}

export interface ToolDefinition<A> {
  name: string;
  description: string;
  args: z.ZodType<A>;
  /** JSON schema sent to the model. Kept in sync with `args`. */
  parameters: Record<string, unknown>;
  run: (ctx: ToolContext, args: A) => ToolResult;
}

/** Validate unknown model input inside the generic boundary, before invoking a typed handler. */
function defineTool<A>(definition: ToolDefinition<A>) {
  return {
    ...definition,
    execute(ctx: ToolContext, rawArgs: unknown): ToolResult {
      const parsed = definition.args.safeParse(rawArgs ?? {});
      if (!parsed.success)
        return {
          data: {
            error: `Invalid arguments for ${definition.name}: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
          },
          links: [],
        };
      return definition.run(ctx, parsed.data);
    },
  };
}

const MAX_ITEMS = 12;
const r1 = (n: number | null | undefined) =>
  n === null || n === undefined ? null : Math.round(n * 10) / 10;
const pairHref = (p: PairAssessment) => `/foresight/${p.facility.code}/${p.medicine.code}`;

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Resolves a facility by code or by (partial) name. Returns null when ambiguous or unknown. */
function findFacility(ctx: ToolContext, ref: string) {
  const q = norm(ref);
  const list = ctx.snapshot.facilities;
  const exact = list.find((f) => norm(f.code) === q || norm(f.name) === q);
  if (exact) return exact;
  const partial = list.filter(
    (f) => norm(f.name).includes(q) || q.includes(norm(f.name).split(" ")[0]!),
  );
  return partial.length === 1 ? partial[0]! : null;
}

function findMedicine(ctx: ToolContext, ref: string) {
  const q = norm(ref);
  const list = ctx.snapshot.medicines;
  const exact = list.find(
    (m) => norm(m.code) === q || norm(m.name) === q || norm(m.substance) === q,
  );
  if (exact) return exact;
  const partial = list.filter((m) => norm(m.name).includes(q) || norm(m.substance).includes(q));
  return partial.length === 1 ? partial[0]! : null;
}

function resolvePair(
  ctx: ToolContext,
  facility: string,
  medicine: string,
): PairAssessment | { error: string } {
  const f = findFacility(ctx, facility);
  if (!f)
    return {
      error: `No single facility matches "${facility}". Use list_facilities to get exact codes.`,
    };
  const m = findMedicine(ctx, medicine);
  if (!m)
    return {
      error: `No single medicine matches "${medicine}". Medicines with the same substance but a different form are distinct; use list_medicines.`,
    };
  const p = ctx.snapshot.pairs.find((x) => x.facility.id === f.id && x.medicine.id === m.id);
  return p ?? { error: `${f.name} holds no records for ${m.name} ${m.strength}.` };
}

function forecastFacts(a: Assessment) {
  return {
    severity: a.severity,
    dailyDemand: r1(a.demand.dailyDemand),
    demandEvidence: a.demand.evidence,
    demandTrend: a.demand.trend.direction,
    observedDays: a.demand.observedDays,
    stockoutCensoredDays: a.demand.censoredDays,
    missingDays: a.demand.missingDays,
    usableStock: a.stock.usable,
    physicalStock: a.stock.physical,
    reservedUnits: a.stock.reserved,
    expiredUnits: a.stock.expired,
    heldUnits: a.stock.held,
    safetyStock: r1(a.safetyStock),
    reorderPoint: r1(a.reorderPoint),
    expectedStockoutInDays: r1(a.stockoutInDays),
    pessimisticStockoutInDays: r1(a.pessimisticStockoutInDays),
    noStockoutWithinHorizonDays: a.noStockoutWithinHorizon ? 28 : null,
    expectedUnmetUnits28d: r1(a.expectedUnmetUnits),
    unitsExpectedToExpireUnused: r1(a.expiryLossUnits),
    incomingCounted: a.incoming.counted.map((c) => ({
      source: c.source ?? "order",
      quantity: c.quantity,
      arrivesInDays: c.arrivalDay,
    })),
    incomingNotCounted: a.incoming.excluded.map((e) => ({
      quantity: e.quantity,
      reason: e.reason,
    })),
    supplierOrderDeadline: a.procurementDeadline
      ? { state: a.procurementDeadline.state, explanation: a.procurementDeadline.explanation }
      : null,
    inventoryReport: a.freshness.state,
    notes: a.notes.slice(0, 6),
    method: a.demand.method,
    demandModel: a.demand.model
      ? {
          chosen: a.demand.model.label,
          reason: a.demand.model.reason,
          pastWindows: a.demand.model.windows,
        }
      : null,
    uncertaintyNote:
      "The pessimistic estimate is a normal approximation of high-demand outcomes, not a calibrated probability.",
    policyVersion: a.policyVersion,
  };
}

const facilityMedicine = z.object({
  facility: z.string().min(1).max(120),
  medicine: z.string().min(1).max(120),
});
const fmSchema = {
  type: "object",
  properties: {
    facility: { type: "string", description: "Facility code (for example AAR-CHC1) or name" },
    medicine: { type: "string", description: "Medicine code (e.g. OXY) or name" },
  },
  required: ["facility", "medicine"],
};

export const TOOLS = [
  defineTool({
    name: "get_policy",
    description:
      "The operational policy version in force: forecast horizon, demand method, safety-stock settings, deadlines, expiry eligibility, allocation weights, and security score settings. Configurable defaults, not clinical standards.",
    args: z.object({}).strict(),
    parameters: { type: "object", properties: {} },
    run: (ctx: ToolContext) => {
      const p = ctx.snapshot.policy;
      return {
        data: {
          version: p.version,
          demandModel: p.demandModel,
          horizonDays: p.horizonDays,
          minObservedDays: p.minObservedDays,
          tiers: p.tiers,
          approvalHours: p.approvalHours,
          dispatchPrepHours: p.dispatchPrepHours,
          minShelfLifeAtReceiptDays: p.minShelfLifeAtReceiptDays,
          expiryBufferDays: p.expiryBufferDays,
          criticalityWeight: p.criticalityWeight,
          scoreWeights: p.score.weights,
          scoreBands: p.score.bands,
          note: "Configurable operational parameters, not clinically validated standards.",
        },
        links: [],
      };
    },
  }),
  defineTool({
    name: "get_network_overview",
    description:
      "Network-wide medicine availability: predicted stockouts, critical alerts, and the most urgent shortages.",
    args: z.object({}).strict(),
    parameters: { type: "object", properties: {} },
    run: (ctx: ToolContext) => {
      const s = summarizeNetwork(ctx.snapshot);
      return {
        data: {
          asOf: ctx.snapshot.asOf,
          workspace: ctx.snapshot.workspace,
          simulatedData: ctx.snapshot.workspace === "exploration",
          facilitiesMonitored: s.facilitiesMonitored,
          pairsAssessed: s.pairsAssessed,
          predictedStockouts28d: s.predictedStockouts,
          bySeverity: s.bySeverity,
          normalSupplyWindowMissed: s.normalWindowMissed,
          lifeSavingAlerts: s.tier1Alerts.slice(0, MAX_ITEMS).map((p) => ({
            facility: p.facility.code,
            facilityName: p.facility.name,
            medicine: p.medicine.name,
            pessimisticStockoutInDays: r1(p.assessment.pessimisticStockoutInDays),
          })),
          mostUrgent: s.queue.slice(0, MAX_ITEMS).map((p) => ({
            facility: p.facility.code,
            facilityName: p.facility.name,
            medicine: p.medicine.code,
            medicineName: p.medicine.name,
            tier: p.medicine.tier,
            severity: p.assessment.severity,
            pessimisticStockoutInDays: r1(p.assessment.pessimisticStockoutInDays),
          })),
          staleFacilities: s.dataQuality.staleFacilities.map((f) => f.name),
          transfersProposed: ctx.plan.recipients.reduce((n, r) => n + r.proposals.length, 0),
          urgentProcurement: ctx.procurement.filter((i) => i.recommendation.urgency !== "planned")
            .length,
        },
        links: [{ label: "Pulse", href: "/pulse" }],
      };
    },
  }),
  defineTool({
    name: "list_facilities",
    description: "Facilities in the workspace with their codes and types.",
    args: z.object({}).strict(),
    parameters: { type: "object", properties: {} },
    run: (ctx: ToolContext) => ({
      data: ctx.snapshot.facilities.map((f) => ({ code: f.code, name: f.name, type: f.type })),
      links: [],
    }),
  }),
  defineTool({
    name: "list_medicines",
    description:
      "Medicines in the catalogue with codes, strength, form, unit, and criticality tier (1 = life-saving).",
    args: z.object({}).strict(),
    parameters: { type: "object", properties: {} },
    run: (ctx: ToolContext) => ({
      data: ctx.snapshot.medicines.map((m) => ({
        code: m.code,
        name: m.name,
        strength: m.strength,
        form: m.form,
        unit: m.unit,
        tier: m.tier,
      })),
      links: [],
    }),
  }),
  defineTool({
    name: "get_stockout_forecast",
    description:
      "Forecast for one medicine at one facility: demand, usable stock, stockout timing, supply counted, deadline, and data quality.",
    args: facilityMedicine,
    parameters: fmSchema,
    run: (ctx: ToolContext, args: z.infer<typeof facilityMedicine>) => {
      const p = resolvePair(ctx, args.facility, args.medicine);
      if ("error" in p) return { data: p, links: [] };
      return {
        data: {
          facility: p.facility.name,
          medicine: `${p.medicine.name} ${p.medicine.strength}`,
          unit: p.medicine.unit,
          tier: p.medicine.tier,
          ...forecastFacts(p.assessment),
        },
        links: [{ label: `${p.medicine.name} at ${p.facility.name}`, href: pairHref(p) }],
      };
    },
  }),
  defineTool({
    name: "get_redistribution_options",
    description:
      "Recommended transfers for one shortage, with donors selected, feasible alternatives, rejected donors and their reasons, before/after projections, and any remaining limitation.",
    args: facilityMedicine,
    parameters: fmSchema,
    run: (ctx: ToolContext, args: z.infer<typeof facilityMedicine>) => {
      const p = resolvePair(ctx, args.facility, args.medicine);
      if ("error" in p) return { data: p, links: [] };
      const r = ctx.plan.recipients.find(
        (x) => x.recipient.id === p.facility.id && x.medicine.id === p.medicine.id,
      );
      if (!r) {
        return {
          data: {
            facility: p.facility.name,
            medicine: p.medicine.name,
            recommendation: "none",
            reason:
              p.assessment.pessimisticStockoutInDays === null
                ? "No stockout is predicted within 28 days."
                : "No redistribution need was identified.",
          },
          links: [{ label: "Forecast", href: pairHref(p) }],
        };
      }
      return {
        data: {
          facility: p.facility.name,
          medicine: `${p.medicine.name} ${p.medicine.strength}`,
          unit: p.medicine.unit,
          method: ctx.plan.solver.method,
          methodStatus: "heuristic, not proven optimal",
          candidatePlansCompared: (ctx.plan.selection ?? []).map((c) => ({
            strategy: c.strategy,
            weightedUnmetDays: c.objective.weightedUnmetDays,
            stockoutDays: c.objective.stockoutDays,
            kept: c.strategy === ctx.plan.strategy,
          })),
          priority: { weight: r1(r.priority.weight), factors: r.priority.factors },
          needUnits: r.needUnits,
          unsourcedUnits: r.residual.needUnits,
          pessimisticStockoutAfterTransfersInDays: r1(r.residual.pessimistic.stockoutDay),
          limitation: r.limitation,
          proposals: r.proposals.map((t) => ({
            donor: t.donor.name,
            quantity: t.quantity,
            outcome: t.outcome,
            preventsStockout: t.preventsStockout,
            hoursToArrival: r1(t.timing.totalHours),
            approvalDeadline: t.timing.deadline.state,
            recipientPessimisticStockoutBefore: r1(t.recipientBefore.pessimistic.stockoutDay),
            recipientPessimisticStockoutAfter: r1(t.recipientAfter.pessimistic.stockoutDay),
            donorLowestBalanceAfter: r1(t.donorAfter.minBalance),
            donorSafetyStock: r1(t.donorAfter.safetyStock),
            batches: t.lines.map((l) => ({
              batch: l.batchNumber,
              expiry: l.expiryDate,
              quantity: l.quantity,
            })),
            rationale: t.rationale,
            status: "proposed, not approved, not counted as supply",
          })),
          donorDecisions: r.decisions.slice(0, 20).map((d) => ({
            donor: d.donor.name,
            donorCode: d.donor.code,
            status: d.status,
            reason: d.code,
            reasonLabel:
              d.code in REJECTION_NATURE
                ? REJECTION_NATURE[d.code as keyof typeof REJECTION_NATURE].label
                : d.code === "not_needed"
                  ? "Feasible alternative"
                  : "Selected",
            nature:
              d.code in REJECTION_NATURE
                ? REJECTION_NATURE[d.code as keyof typeof REJECTION_NATURE].nature
                : null,
            howItCouldChange:
              d.code in REJECTION_NATURE
                ? REJECTION_NATURE[d.code as keyof typeof REJECTION_NATURE].resolve
                : null,
            detail: d.detail,
            feasibleUnits: d.feasibleUnits ?? null,
          })),
        },
        links: [
          { label: "Lifeline recommendations", href: "/lifeline" },
          { label: "Forecast", href: pairHref(p) },
        ],
      };
    },
  }),
  defineTool({
    name: "get_procurement_recommendation",
    description:
      "Procurement recommendation for one medicine at one facility after proposed transfers: quantity, supplier, arrival, latest safe order date, and emergency need.",
    args: facilityMedicine,
    parameters: fmSchema,
    run: (ctx: ToolContext, args: z.infer<typeof facilityMedicine>) => {
      const p = resolvePair(ctx, args.facility, args.medicine);
      if ("error" in p) return { data: p, links: [] };
      const item = ctx.procurement.find(
        (i) => i.pair.facility.id === p.facility.id && i.pair.medicine.id === p.medicine.id,
      );
      if (!item)
        return {
          data: {
            facility: p.facility.name,
            medicine: p.medicine.name,
            recommendation: "none",
            reason: "Stock and confirmed supply cover the order-up-to target.",
          },
          links: [{ label: "Source", href: "/source" }],
        };
      const r = item.recommendation;
      return {
        data: {
          facility: p.facility.name,
          medicine: `${p.medicine.name} ${p.medicine.strength}`,
          urgency: r.urgency,
          quantityIfProposedTransfersApproved: r.quantity,
          quantityIfTransfersNotApproved: r.quantityWithoutTransfers,
          supplier: r.supplier?.supplierName ?? null,
          leadTimeDays: r.supplier?.leadTimeDays ?? null,
          arrivalInDays: r1(r.arrivalInDays),
          latestSafeOrderInDays: r1(r.latestOrderInDays),
          shortfallBeforeArrivalUnits: r1(r.shortfallBeforeArrival),
          estimatedCost: r1(r.estimatedCost),
          reasons: r.reasons,
          status: "recommendation only, not an order",
        },
        links: [{ label: "Source", href: "/source" }],
      };
    },
  }),
  defineTool({
    name: "find_shortages",
    description:
      "Facility-medicine pairs at risk, optionally filtered by medicine or facility, ordered by urgency.",
    args: z
      .object({
        medicine: z.string().max(120).optional(),
        facility: z.string().max(120).optional(),
      })
      .strict(),
    parameters: {
      type: "object",
      properties: { medicine: { type: "string" }, facility: { type: "string" } },
    },
    run: (ctx: ToolContext, args: { medicine?: string; facility?: string }) => {
      const m = args.medicine ? findMedicine(ctx, args.medicine) : null;
      const f = args.facility ? findFacility(ctx, args.facility) : null;
      if (args.medicine && !m)
        return { data: { error: `No single medicine matches "${args.medicine}".` }, links: [] };
      if (args.facility && !f)
        return { data: { error: `No single facility matches "${args.facility}".` }, links: [] };
      const rows = ctx.snapshot.pairs
        .filter((p) => ["critical", "high", "moderate", "low"].includes(p.assessment.severity))
        .filter((p) => (!m || p.medicine.id === m.id) && (!f || p.facility.id === f.id))
        .sort(byUrgency);
      return {
        data: {
          total: rows.length,
          items: rows.slice(0, MAX_ITEMS).map((p) => ({
            facility: p.facility.code,
            facilityName: p.facility.name,
            medicine: p.medicine.code,
            medicineName: p.medicine.name,
            severity: p.assessment.severity,
            pessimisticStockoutInDays: r1(p.assessment.pessimisticStockoutInDays),
            usableStock: p.assessment.stock.usable,
          })),
        },
        links: rows
          .slice(0, 5)
          .map((p) => ({ label: `${p.medicine.name} at ${p.facility.name}`, href: pairHref(p) })),
      };
    },
  }),
  defineTool({
    name: "get_expiry_exposure",
    description:
      "Stock projected to expire before it can be used: within the 28-day forecast horizon, and batches at risk over the rescue look-ahead with any transfer that would use them in time. Optionally for one facility.",
    args: z.object({ facility: z.string().max(120).optional() }).strict(),
    parameters: { type: "object", properties: { facility: { type: "string" } } },
    run: (ctx: ToolContext, args: { facility?: string }) => {
      const f = args.facility ? findFacility(ctx, args.facility) : null;
      if (args.facility && !f)
        return { data: { error: `No single facility matches "${args.facility}".` }, links: [] };
      const rows = ctx.snapshot.pairs
        .filter((p) => (p.assessment.expiryLossUnits ?? 0) > 0 && (!f || p.facility.id === f.id))
        .sort((a, b) => (b.assessment.expiryLossUnits ?? 0) - (a.assessment.expiryLossUnits ?? 0));
      return {
        data: {
          total: rows.length,
          items: rows.slice(0, MAX_ITEMS).map((p) => ({
            facility: p.facility.name,
            medicine: p.medicine.name,
            unitsExpectedToExpireUnused: r1(p.assessment.expiryLossUnits),
            expiredUnitsOnHand: p.assessment.stock.expired,
          })),
          rescueLookaheadDays: RESCUE_LOOKAHEAD_DAYS,
          rescueOpportunities: (ctx.rescue ?? [])
            .filter((o) => !f || o.batch.facility.id === f.id)
            .slice(0, MAX_ITEMS)
            .map((o) => ({
              facility: o.batch.facility.name,
              medicine: o.batch.medicine.name,
              batch: o.batch.batchNumber,
              expiry: o.batch.expiryDate,
              unitsAtRisk: r1(o.batch.unitsAtRisk),
              rescuableUnits: r1(o.rescuedUnits),
              stillAtRiskUnits: r1(o.unmatchedUnits),
              to: o.proposals.map((t) => ({ facility: t.recipient.name, quantity: t.quantity })),
              status: "proposed, not approved",
            })),
        },
        links: [
          ...rows
            .slice(0, 5)
            .map((p) => ({ label: `${p.medicine.name} at ${p.facility.name}`, href: pairHref(p) })),
          { label: "Rescue", href: "/rescue" },
        ],
      };
    },
  }),
  defineTool({
    name: "get_transfer",
    description: "Status and quantities of a transfer by its number.",
    args: z.object({ number: z.number().int().positive() }).strict(),
    parameters: {
      type: "object",
      properties: { number: { type: "integer" } },
      required: ["number"],
    },
    run: (ctx: ToolContext, args: { number: number }) => {
      const t = ctx.transfers.find((x) => x.seq === args.number);
      if (!t)
        return {
          data: { error: `Transfer ${args.number} was not found in this workspace.` },
          links: [],
        };
      return {
        data: {
          number: t.seq,
          status: t.status,
          medicine: t.medicine.name,
          from: t.donor.name,
          to: t.recipient.name,
          planned: t.quantity,
          dispatched: t.dispatched,
          received: t.received,
          lost: t.lost,
          submittedBy: t.proposedBy.email,
          decidedBy: t.decidedBy?.email ?? null,
        },
        links: [{ label: `Transfer ${t.seq}`, href: `/lifeline/transfers/${t.id}` }],
      };
    },
  }),
];

export function runTool(ctx: ToolContext, name: string, rawArgs: unknown): ToolResult {
  if (!can(ctx.actor, "view")) return { data: { error: "Not permitted" }, links: [] };
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool)
    return {
      data: { error: `Unknown tool ${name}. Only the listed read-only tools exist.` },
      links: [],
    };
  return tool.execute(ctx, rawArgs);
}
