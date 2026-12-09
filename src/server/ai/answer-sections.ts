import type { ToolContext } from "./tools";
import { atRisk, type Intent } from "./routing";

export interface AnswerContext {
  ctx: ToolContext;
  intent: Intent;
  lines: string[];
  links: Map<string, { label: string; href: string }>;
  consult: (name: string, args?: unknown) => Record<string, unknown>;
}
export function facilityAnswer(state: AnswerContext, f: { code: string; name: string }) {
  const { ctx, intent, lines, links, consult } = state;
  if (intent === "expiry") {
    expiryLines(state, f.code, f.name);
    return;
  }
  const s = consult("find_shortages", { facility: f.code });
  const items =
    (s.items as {
      medicineName: string;
      severity: string;
      pessimisticStockoutInDays: number | null;
    }[]) ?? [];
  lines.push(
    items.length
      ? `${f.name}: ${s.total} medicine(s) projected to run short within 28 days. Most urgent: ${items
          .slice(0, 5)
          .map((i) => `${i.medicineName} (${i.severity}, ${atRisk(i.pessimisticStockoutInDays)})`)
          .join("; ")}.`
      : `${f.name}: no medicine is projected to run short within 28 days.`,
  );
  if (intent === "procurement") {
    const orders = ctx.procurement.filter(
      (i) => i.pair.facility.code === f.code && i.recommendation.urgency !== "planned",
    );
    lines.push(
      orders.length
        ? `Urgent orders recommended: ${orders
            .slice(0, 5)
            .map(
              (i) =>
                `${i.recommendation.quantity} ${i.pair.medicine.unit}s of ${i.pair.medicine.name} (${i.recommendation.urgency.replace(/_/g, " ")})`,
            )
            .join("; ")}.`
        : "No urgent order is recommended for this facility.",
    );
    links.set("/source", { label: "Source", href: "/source" });
  } else if (items.length) {
    lines.push(
      `Ask about one of them, for example "Why is ${items[0]!.medicineName.toLowerCase()} running out at ${f.name}?"`,
    );
  }
}

export function expiryLines(state: AnswerContext, facilityCode?: string, facilityName?: string) {
  const { lines, consult } = state;
  const e = consult("get_expiry_exposure", facilityCode ? { facility: facilityCode } : {});
  const items =
    (e.items as { facility: string; medicine: string; unitsExpectedToExpireUnused: number }[]) ??
    [];
  const rescue =
    (e.rescueOpportunities as {
      facility: string;
      medicine: string;
      unitsAtRisk: number;
      rescuableUnits: number;
      expiry: string;
      to: { facility: string; quantity: number }[];
    }[]) ?? [];
  const where = facilityName ? ` at ${facilityName}` : "";
  lines.push(
    items.length
      ? `Projected to expire unused within 28 days${where}: ${items
          .slice(0, 5)
          .map((i) => `${i.unitsExpectedToExpireUnused} ${i.medicine} at ${i.facility}`)
          .join("; ")}.`
      : `No stock${where} is projected to expire unused within 28 days.`,
  );
  lines.push(
    rescue.length
      ? `Within ${e.rescueLookaheadDays} days: ${rescue
          .slice(0, 5)
          .map(
            (o) =>
              `${o.unitsAtRisk} ${o.medicine} at ${o.facility} (expires ${o.expiry})${o.rescuableUnits > 0 ? `, of which ${o.rescuableUnits} can be transferred to ${o.to.map((t) => t.facility).join(" and ")} and used in time` : ", with no facility able to use it in time"}`,
          )
          .join("; ")}. These transfers are proposals until approved.`
      : `Nothing${where} is projected to expire unused within ${e.rescueLookaheadDays} days.`,
  );
}

export function networkAnswer(state: AnswerContext) {
  const { ctx, intent, lines, links, consult } = state;
  if (intent === "expiry") {
    expiryLines(state);
    return;
  }
  if (intent === "procurement") {
    const urgent = ctx.procurement
      .filter((i) => i.recommendation.urgency !== "planned")
      .sort(
        (a, b) =>
          (a.recommendation.urgency === "emergency" ? -1 : 0) -
          (b.recommendation.urgency === "emergency" ? -1 : 0),
      );
    const emergencies = urgent.filter((i) => i.recommendation.urgency === "emergency").length;
    lines.push(
      urgent.length
        ? `${urgent.length} orders are needed urgently after proposed transfers, ${emergencies} of them emergencies (normal supply arrives after the stockout): ${urgent
            .slice(0, 5)
            .map(
              (i) =>
                `${i.recommendation.quantity} ${i.pair.medicine.unit}s of ${i.pair.medicine.name} for ${i.pair.facility.name} (${i.recommendation.urgency.replace(/_/g, " ")})`,
            )
            .join("; ")}.`
        : "No urgent order is needed after the proposed transfers.",
      "Quantities assume the proposed transfers are approved; they are recommendations, not orders.",
    );
    links.set("/source", { label: "Source", href: "/source" });
    return;
  }
  if (intent === "delay") {
    // The proposals with the least time to spare between arrival and the pessimistic stockout.
    const tight = ctx.plan.recipients
      .flatMap((r) =>
        r.proposals.map((p) => ({
          p,
          margin:
            p.recipientBefore.pessimistic.stockoutDay === null
              ? null
              : p.recipientBefore.pessimistic.stockoutDay * 24 - p.timing.totalHours,
        })),
      )
      .filter((x): x is { p: (typeof x)["p"]; margin: number } => x.margin !== null && x.margin > 0)
      .sort((a, b) => a.margin - b.margin)
      .slice(0, 3);
    lines.push(
      tight.length
        ? `The transfers most sensitive to delay: ${tight
            .map(
              (x) =>
                `${x.p.medicine.name} from ${x.p.donor.name} to ${x.p.recipient.name}, about ${Math.round(x.margin)} h to spare before the pessimistic stockout`,
            )
            .join(
              "; ",
            )}. A delay beyond that margin turns a prevented stockout into a reduced shortfall.`
        : "No proposed transfer arrives before a projected stockout, so delays do not change which stockouts are prevented.",
      "Name a shortage for its full timing, or open Sandbox for modelled supplier delays and closed routes.",
    );
    links.set("/sandbox", { label: "Sandbox", href: "/sandbox" });
    return;
  }
  if (intent === "supply" || intent === "rejected" || intent === "explain") {
    lines.push(
      'Which shortage do you mean? Name a medicine and a facility, for example: "Which facility can supply ceftriaxone to Sonpur?"',
    );
  }
  const o = consult("get_network_overview");
  const urgent =
    (o.mostUrgent as {
      facilityName: string;
      medicineName: string;
      severity: string;
      pessimisticStockoutInDays: number | null;
    }[]) ?? [];
  lines.push(
    `${o.predictedStockouts28d} facility-medicine pairs are projected to run out within 28 days (pessimistic estimate) across ${o.facilitiesMonitored} facilities.`,
  );
  if (urgent.length)
    lines.push(
      `Most urgent: ${urgent
        .slice(0, 5)
        .map(
          (u) =>
            `${u.medicineName} at ${u.facilityName} (${u.severity}, ${u.pessimisticStockoutInDays ?? "n/a"} days)`,
        )
        .join("; ")}.`,
    );
}
