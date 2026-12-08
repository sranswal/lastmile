import "server-only";
import type { RedistributionPlan, RescueOpportunity } from "../../domain/redistribution";
import { fmtInt } from "../../lib/format";
import type { NetworkSnapshot } from "./network";
import type { ProcurementItem } from "./procurement";

/*
 * The guided tour follows one real shortage through every module. Nothing is scripted: the focal
 * shortage, and each step's finding, come from the same engine outputs the pages show.
 */
export interface TourStep {
  module: string;
  title: string;
  href: string;
  finding: string;
}

export interface Tour {
  focus: { facility: string; facilityCode: string; medicine: string; medicineCode: string } | null;
  steps: TourStep[];
}

const days = (n: number | null) =>
  n === null ? "beyond the forecast horizon" : `${n.toFixed(1)} days`;

/**
 * The most instructive shortage: the highest-priority tier-1 recipient with at least one feasible
 * transfer and at least one rejected donor, so the tour can show both a plan and its limits.
 */
function focalRecipient(plan: RedistributionPlan) {
  const ranked = [...plan.recipients].sort((a, b) => b.priority.weight - a.priority.weight);
  return (
    ranked.find(
      (r) =>
        r.medicine.tier === 1 &&
        r.proposals.length > 0 &&
        r.decisions.some((d) => d.status === "rejected"),
    ) ??
    ranked.find((r) => r.proposals.length > 0) ??
    ranked[0] ??
    null
  );
}

export function buildTour(
  snapshot: NetworkSnapshot,
  plan: RedistributionPlan,
  procurement: ProcurementItem[],
  rescue: RescueOpportunity[],
  options: { precomputedScenarioId?: string | null } = {},
): Tour {
  const r = focalRecipient(plan);
  const atRisk = snapshot.pairs.filter((p) => p.assessment.pessimisticStockoutInDays !== null);
  const tier1 = atRisk.filter((p) => p.medicine.tier === 1);
  if (!r) {
    return {
      focus: null,
      steps: [
        {
          module: "Pulse",
          title: "See the network at a glance",
          href: "/pulse",
          finding: `${atRisk.length} facility-medicine pairs are projected to run out within the forecast horizon.`,
        },
      ],
    };
  }
  const pair = snapshot.pairs.find(
    (p) => p.facility.id === r.recipient.id && p.medicine.id === r.medicine.id,
  );
  const a = pair?.assessment;
  const med = r.medicine.name;
  const fac = r.recipient.name;
  const rejected = r.decisions.filter((d) => d.status === "rejected");
  const reasons = [...new Set(rejected.map((d) => ("code" in d ? d.code : "")).filter(Boolean))]
    .map((c) => c.replace(/_/g, " "))
    .slice(0, 3);
  const units = r.proposals.reduce((s, p) => s + p.quantity, 0);
  const order = procurement.find(
    (p) => p.pair.facility.id === r.recipient.id && p.pair.medicine.id === r.medicine.id,
  );
  const rescuedUnits = rescue.reduce((s, x) => s + x.rescuedUnits, 0);
  const atRiskUnits = rescue.reduce((s, x) => s + x.batch.unitsAtRisk, 0);
  const emergencies = procurement.filter((p) => p.recommendation.urgency === "emergency").length;
  const after = r.residual.pessimistic.stockoutDay;

  const steps: TourStep[] = [
    {
      module: "Pulse",
      title: "Detect the shortage",
      href: "/pulse",
      finding: `${atRisk.length} facility-medicine pairs are projected to run out within the horizon, ${tier1.length} of them life-saving (tier 1). The most instructive: ${med} at ${fac}, pessimistic stockout in ${days(a?.pessimisticStockoutInDays ?? null)}.`,
    },
    {
      module: "Foresight",
      title: "Understand the prediction",
      href: `/foresight/${r.recipient.code}/${r.medicine.code}`,
      finding: a
        ? `${fac} uses about ${a.demand.dailyDemand === null ? "an unknown amount" : `${fmtInt(Math.round(a.demand.dailyDemand))} ${r.medicine.unit}s`} a day. Method: ${a.demand.method}. Expected stockout in ${days(a.stockoutInDays)}, pessimistic in ${days(a.pessimisticStockoutInDays)}.${a.procurementDeadline ? ` ${a.procurementDeadline.explanation}` : ""}`
        : `The forecast for ${med} at ${fac}.`,
    },
    {
      module: "Lifeline",
      title: "Find safe stock elsewhere",
      href: `/lifeline?q=${encodeURIComponent(fac.split(" ")[0]!)}`,
      finding: `${r.proposals.length} feasible transfer${r.proposals.length === 1 ? "" : "s"} (${fmtInt(units)} units from ${r.proposals.map((p) => p.donor.name).join(" and ")}). ${rejected.length} other donor${rejected.length === 1 ? " was" : "s were"} rejected${reasons.length ? `, for example: ${reasons.join("; ")}` : ""}. With the transfers, the pessimistic projection ${after === null ? "shows no stockout" : `still runs out in ${after.toFixed(1)} days`}.`,
    },
    {
      module: "Rescue",
      title: "Use stock before it expires",
      href: "/rescue",
      finding:
        rescue.length > 0
          ? `${fmtInt(Math.round(atRiskUnits))} units in ${rescue.length} batch${rescue.length === 1 ? "" : "es"} will expire unused at their current facility; transfers can rescue ${fmtInt(Math.round(rescuedUnits))} of them.`
          : "No batch is projected to expire unused within the rescue look-ahead.",
    },
    {
      module: "Source",
      title: "Order what transfers cannot cover",
      href: "/source",
      finding: `${procurement.length} procurement recommendations, ${emergencies} flagged as emergencies because normal supply would arrive after the stockout.${order ? ` For ${med} at ${fac}: order ${fmtInt(order.recommendation.quantity)} units if the transfers are approved, ${fmtInt(order.recommendation.quantityWithoutTransfers)} if they are not.` : ""}`,
    },
    {
      module: "Sandbox",
      title: "Test the plan against a crisis",
      href: options.precomputedScenarioId
        ? `/sandbox/showcase/${options.precomputedScenarioId}`
        : "/sandbox",
      finding:
        "Compare no intervention, redistribution, procurement, and both over simulated demand paths, and see which shortages remain.",
    },
    {
      module: "Ask Lastmile",
      title: "Ask why",
      href: `/ask?q=${encodeURIComponent(`Why is ${r.medicine.name.split(" ")[0]!.toLowerCase()} expected to run out at ${fac.split(" ")[0]}, and which donors were rejected?`)}`,
      finding:
        "Ask in plain language; answers cite the same forecasts, transfers, and orders, and say which source produced them.",
    },
  ];
  return {
    focus: {
      facility: fac,
      facilityCode: r.recipient.code,
      medicine: med,
      medicineCode: r.medicine.code,
    },
    steps,
  };
}
