import type { Severity } from "../../domain/assess";
import type { RedistributionPlan, RescueOpportunity } from "../../domain/redistribution";
import type { OrderView } from "../procurement/queries";
import type { TransferSummary } from "../transfers/queries";
import type { NetworkSnapshot } from "./network";
import type { ProcurementItem } from "./procurement";
import { byUrgency, severityRank, summarizeNetwork } from "./summary";

/*
 * Operational briefing: one prioritized list of what needs attention, built from the same records
 * as every other view. Each item links to the page where the action is taken.
 */

export type BriefingKind =
  | "critical_alert"
  | "risk_change"
  | "deadline"
  | "pending_approval"
  | "delay"
  | "procurement"
  | "expiry"
  | "data_quality"
  | "unresolved";

export interface BriefingItem {
  kind: BriefingKind;
  /** Lower is more urgent. */
  rank: number;
  title: string;
  detail: string;
  href: string;
  tone: "critical" | "warning" | "info" | "healthy";
}

export interface Briefing {
  asOf: string;
  items: BriefingItem[];
  /** Null when no review has been recorded yet, so changes cannot be stated. */
  sinceReview: { reviewedAt: Date; reviewedBy: string } | null;
  currentSeverities: Record<string, Severity>;
}

export function buildBriefing(input: {
  snapshot: NetworkSnapshot;
  plan: RedistributionPlan;
  procurement: ProcurementItem[];
  rescue: RescueOpportunity[];
  transfers: TransferSummary[];
  orders: OrderView[];
  lastReview: { reviewedAt: Date; reviewedBy: string; severities: Record<string, Severity> } | null;
  now: Date;
}): Briefing {
  const { snapshot, plan } = input;
  const items: BriefingItem[] = [];
  const summary = summarizeNetwork(snapshot);
  const pairHref = (f: string, m: string) => `/foresight/${f}/${m}`;

  for (const p of summary.tier1Alerts) {
    items.push({
      kind: "critical_alert",
      rank: 0,
      tone: "critical",
      title: `${p.medicine.name} at ${p.facility.name}`,
      detail: `Life-saving medicine. ${p.assessment.procurementDeadline?.state === "window_missed" ? "Normal supply window missed" : "Immediate action required"}; pessimistic stockout in ${p.assessment.pessimisticStockoutInDays?.toFixed(1) ?? "n/a"} days.`,
      href: pairHref(p.facility.code, p.medicine.code),
    });
  }

  const current: Record<string, Severity> = {};
  for (const p of snapshot.pairs)
    current[`${p.facility.id}|${p.medicine.id}`] = p.assessment.severity;
  if (input.lastReview) {
    for (const p of [...snapshot.pairs].sort(byUrgency)) {
      const k = `${p.facility.id}|${p.medicine.id}`;
      const before = input.lastReview.severities[k] ?? "none";
      const now = p.assessment.severity;
      if (before === now || now === "unknown" || before === "unknown") continue;
      const worse = severityRank(now) > severityRank(before);
      items.push({
        kind: "risk_change",
        rank: worse ? 1 : 8,
        tone: worse ? (severityRank(now) >= 3 ? "critical" : "warning") : "healthy",
        title: `${p.medicine.name} at ${p.facility.name}: ${before.replace("_", " ")} to ${now.replace("_", " ")}`,
        detail: worse
          ? before === "none"
            ? "Newly predicted shortage since the last review."
            : "Risk has increased since the last review."
          : "Risk has decreased since the last review.",
        href: pairHref(p.facility.code, p.medicine.code),
      });
    }
  }

  for (const r of plan.recipients) {
    for (const p of r.proposals) {
      const state = p.timing.deadline.state;
      const already = input.transfers.some(
        (t) =>
          t.donor.id === p.donor.id &&
          t.recipient.id === p.recipient.id &&
          t.medicine.id === p.medicine.id &&
          ["pending_approval", "reserved", "dispatched", "in_transit"].includes(t.status),
      );
      if (already || !(state === "immediate" || state === "action_soon")) continue;
      items.push({
        kind: "deadline",
        rank: state === "immediate" ? 1 : 3,
        tone: state === "immediate" ? "critical" : "warning",
        title: `Transfer decision due: ${p.medicine.name} to ${p.recipient.name}`,
        detail: `${p.quantity} ${p.medicine.unit}s from ${p.donor.name}. Start within ${p.timing.deadline.hoursRemaining?.toFixed(1)} h. Not yet submitted.`,
        href: "/lifeline",
      });
    }
    if (r.limitation) {
      items.push({
        kind: "unresolved",
        rank: 4,
        tone: "warning",
        title: `Unresolved: ${r.medicine.name} at ${r.recipient.name}`,
        detail: r.limitation,
        href: pairHref(r.recipient.code, r.medicine.code),
      });
    }
  }

  for (const t of input.transfers.filter((t) => t.status === "pending_approval")) {
    items.push({
      kind: "pending_approval",
      rank: 2,
      tone: "warning",
      title: `Transfer ${t.seq} awaiting approval`,
      detail: `${t.quantity} ${t.medicine.unit}s of ${t.medicine.name}, ${t.donor.name} to ${t.recipient.name}.`,
      href: `/lifeline/transfers/${t.id}`,
    });
  }
  for (const o of input.orders.filter((o) => o.status === "requested")) {
    items.push({
      kind: "pending_approval",
      rank: 3,
      tone: "info",
      title: `${o.poNumber} awaiting confirmation`,
      detail: `${o.quantity} ${o.medicine.unit}s of ${o.medicine.name} for ${o.facility.name}. Not counted as supply until confirmed.`,
      href: `/source/orders/${o.id}`,
    });
  }
  for (const t of input.transfers.filter(
    (t) =>
      ["dispatched", "in_transit"].includes(t.status) &&
      t.expectedArrival.getTime() < input.now.getTime(),
  )) {
    items.push({
      kind: "delay",
      rank: 2,
      tone: "warning",
      title: `Transfer ${t.seq} overdue`,
      detail: `Expected ${t.expectedArrival.toISOString().slice(0, 16).replace("T", " ")} UTC; ${t.dispatched - t.received - t.lost} units not yet received.`,
      href: `/lifeline/transfers/${t.id}`,
    });
  }
  for (const o of input.orders.filter(
    (o) => o.status === "delayed" || (o.status === "confirmed" && o.expectedOn < snapshot.asOf),
  )) {
    items.push({
      kind: "delay",
      rank: 3,
      tone: "warning",
      title: `${o.poNumber} ${o.status === "delayed" ? "delayed" : "overdue"}`,
      detail: `${o.quantity - o.received} ${o.medicine.unit}s of ${o.medicine.name} for ${o.facility.name} are not counted as supply.`,
      href: `/source/orders/${o.id}`,
    });
  }
  for (const i of input.procurement.filter(
    (i) => i.recommendation.urgency === "emergency" || i.recommendation.urgency === "order_now",
  )) {
    items.push({
      kind: "procurement",
      rank: i.recommendation.urgency === "emergency" ? 1 : 3,
      tone: i.recommendation.urgency === "emergency" ? "critical" : "warning",
      title: `${i.recommendation.urgency === "emergency" ? "Emergency supply" : "Order now"}: ${i.pair.medicine.name} at ${i.pair.facility.name}`,
      detail: i.recommendation.reasons[0] ?? "",
      href: "/source",
    });
  }
  for (const o of input.rescue.filter((o) => o.rescuedUnits > 0)) {
    items.push({
      kind: "expiry",
      rank: 5,
      tone: "info",
      title: `Rescue ${o.rescuedUnits} ${o.batch.medicine.unit}s of ${o.batch.medicine.name}`,
      detail: `Batch ${o.batch.batchNumber} at ${o.batch.facility.name} expires ${o.batch.expiryDate}; facilities that can use it in time are identified.`,
      href: "/rescue",
    });
  }
  for (const f of summary.dataQuality.staleFacilities) {
    items.push({
      kind: "data_quality",
      rank: 4,
      tone: "warning",
      title: `${f.name} inventory report is stale`,
      detail:
        "Forecasts deduct expected use since the last report and assume no receipts. The facility is not used as a donor.",
      href: `/facilities/${f.code}`,
    });
  }
  if (summary.dataQuality.insufficientEvidencePairs > 0) {
    items.push({
      kind: "data_quality",
      rank: 6,
      tone: "info",
      title: `${summary.dataQuality.insufficientEvidencePairs} medicines lack enough history to forecast`,
      detail: "These are shown as not assessed rather than safe.",
      href: "/foresight?risk=unknown",
    });
  }

  items.sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title));
  return {
    asOf: snapshot.asOf,
    items,
    sinceReview: input.lastReview
      ? { reviewedAt: input.lastReview.reviewedAt, reviewedBy: input.lastReview.reviewedBy }
      : null,
    currentSeverities: current,
  };
}
