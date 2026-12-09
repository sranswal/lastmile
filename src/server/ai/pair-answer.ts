import type { AnswerContext } from "./answer-sections";
interface Proposal {
  donor: string;
  quantity: number;
  outcome: string;
  hoursToArrival: number;
  approvalDeadline: string;
  recipientPessimisticStockoutBefore: number | null;
  batches: { batch: string | null; expiry: string; quantity: number }[];
}

export function pairAnswer(
  state: AnswerContext,
  f: { code: string; name: string },
  m: { code: string; name: string },
) {
  const { intent, lines, consult } = state;
  const fc = consult("get_stockout_forecast", { facility: f.code, medicine: m.code });
  if (fc.error) {
    lines.push(String(fc.error));
    return;
  }
  const subject = `${m.name} at ${f.name}`;
  const r = consult("get_redistribution_options", { facility: f.code, medicine: m.code });
  const proposals = (r.proposals as Proposal[] | undefined) ?? [];
  const decisions =
    (r.donorDecisions as
      | {
          donor: string;
          status: string;
          reasonLabel: string;
          nature: string | null;
          howItCouldChange: string | null;
          detail: string;
          feasibleUnits: number | null;
        }[]
      | undefined) ?? [];
  const rejected = decisions.filter((d) => d.status === "rejected");
  const alternatives = decisions.filter((d) => d.status === "alternative");
  const forecastLine =
    fc.pessimisticStockoutInDays === null
      ? `${subject}: no stockout projected within 28 days.`
      : `${subject}: ${fc.usableStock} usable units, demand about ${fc.dailyDemand} per day. Expected stockout in ${fc.expectedStockoutInDays} days, pessimistic ${fc.pessimisticStockoutInDays} days (not a calibrated probability).`;
  const transfersLine = proposals.length
    ? `Proposed transfers (not yet approved): ${proposals
        .map(
          (p) =>
            `${p.quantity} from ${p.donor}, arriving in about ${p.hoursToArrival} h (${p.outcome.replace(/_/g, " ")})`,
        )
        .join("; ")}.`
    : r.recommendation === "none"
      ? String(r.reason)
      : "No feasible transfer was found.";
  const rejectedLine = rejected.length
    ? `Donors not used: ${rejected
        .map(
          (d) =>
            `${d.donor}: ${d.reasonLabel.toLowerCase()} (${d.detail.replace(/\.$/, "")}; ${d.nature === "temporary" ? "temporary" : d.nature === "structural" ? "structural" : "depends on current stock and demand"})`,
        )
        .join(". ")}.`
    : "No donor holding this medicine was rejected.";
  const procurementLine = () => {
    const p = consult("get_procurement_recommendation", { facility: f.code, medicine: m.code });
    if (!p.urgency) return `Procurement: ${p.reason ?? "no order recommended."}`;
    return `Procurement: ${String(p.urgency).replace(/_/g, " ")}. Order about ${p.quantityIfProposedTransfersApproved} units if the proposed transfers are approved (${p.quantityIfTransfersNotApproved} if not)${p.supplier ? ` from ${p.supplier}, lead time ${p.leadTimeDays} days, arriving in about ${p.arrivalInDays} days` : ""}. This is a recommendation, not an order.`;
  };

  switch (intent) {
    case "supply":
      lines.push(forecastLine, transfersLine);
      if (alternatives.length)
        lines.push(
          `Feasible alternatives ranked lower: ${alternatives.map((d) => `${d.donor}${d.feasibleUnits ? ` (up to ${d.feasibleUnits} units)` : ""}`).join(", ")}.`,
        );
      if (rejected.length)
        lines.push(`${rejected.length} other donor(s) were rejected; ask why for the reasons.`);
      if (r.limitation) lines.push(String(r.limitation));
      break;
    case "rejected":
      lines.push(`For ${subject}:`, rejectedLine);
      if (alternatives.length)
        lines.push(`Feasible but not needed: ${alternatives.map((d) => d.donor).join(", ")}.`);
      break;
    case "procurement":
      lines.push(forecastLine, procurementLine());
      if (r.unsourcedUnits)
        lines.push(`${r.unsourcedUnits} units of the need cannot be covered by transfer.`);
      break;
    case "expiry":
      expiryAnswer(state, m, proposals, forecastLine);
      break;
    case "delay":
      delayAnswer(state, fc, proposals, forecastLine, transfersLine);
      break;
    default: {
      lines.push(forecastLine);
      const dm = fc.demandModel as { chosen: string; reason: string } | null;
      if (dm) lines.push(`Demand method: ${dm.chosen}. ${dm.reason}`);
      const counted = (fc.incomingCounted as { quantity: number }[]) ?? [];
      if (counted.length)
        lines.push(
          `Confirmed incoming supply counted: ${counted.reduce((n, c) => n + c.quantity, 0)} units.`,
        );
      lines.push(transfersLine);
      if (r.limitation) lines.push(String(r.limitation));
      if (rejected.length)
        lines.push(
          `${rejected.length} other donor(s) were rejected; ask "why were other donors rejected" for the reasons.`,
        );
      lines.push(procurementLine());
      if (intent === "explain")
        lines.push(
          "Each figure links to its record below: the forecast, the Lifeline plan with its constraint checks, and the Source recommendation.",
        );
    }
  }
}

function expiryAnswer(
  state: AnswerContext,
  m: { name: string },
  proposals: Proposal[],
  forecastLine: string,
) {
  const { consult, lines } = state;
  const e = consult("get_expiry_exposure", {});
  const rescue = (
    (e.rescueOpportunities as {
      facility: string;
      medicine: string;
      rescuableUnits: number;
      expiry: string;
    }[]) ?? []
  ).filter((o) => o.medicine === m.name);
  lines.push(forecastLine);
  lines.push(
    rescue.length
      ? `Expiring ${m.name} elsewhere that a transfer can use in time: ${rescue.map((o) => `${o.rescuableUnits} units at ${o.facility} (expires ${o.expiry})`).join("; ")}.`
      : `No batch of ${m.name} elsewhere is projected to expire unused within ${e.rescueLookaheadDays} days, so expiring stock cannot reduce this shortage.`,
  );
  const batches = proposals.flatMap((p) =>
    p.batches.map((b) => `${b.quantity} expiring ${b.expiry} from ${p.donor}`),
  );
  if (batches.length)
    lines.push(
      `The proposed transfers send each donor's earliest-expiring usable batches first: ${batches.join("; ")}.`,
    );
}

function delayAnswer(
  state: AnswerContext,
  fc: Record<string, unknown>,
  proposals: Proposal[],
  forecastLine: string,
  transfersLine: string,
) {
  const { lines, links } = state;
  lines.push(forecastLine);
  const stockoutH =
    typeof fc.pessimisticStockoutInDays === "number" ? fc.pessimisticStockoutInDays * 24 : null;
  if (!proposals.length) lines.push(transfersLine);
  for (const p of proposals) {
    const margin = stockoutH === null ? null : Math.round(stockoutH - p.hoursToArrival);
    lines.push(
      margin === null
        ? `${p.donor}: arrives in about ${p.hoursToArrival} h; no stockout is projected, so a delay mainly postpones rebuilding safety stock.`
        : margin > 0
          ? `${p.donor}: arrives in about ${p.hoursToArrival} h, about ${margin} h before the pessimistic stockout. A delay longer than that means it arrives after the stockout and only reduces the shortfall. Approval deadline: ${p.approvalDeadline.replace(/_/g, " ")}.`
          : `${p.donor}: arrives in about ${p.hoursToArrival} h, already after the pessimistic stockout; it reduces the shortfall but cannot prevent it.`,
    );
  }
  lines.push("Sandbox shows modelled outcomes for supplier delays and closed routes.");
  links.set("/sandbox", { label: "Sandbox", href: "/sandbox" });
}
