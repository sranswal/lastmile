import { facilityAnswer, networkAnswer } from "./answer-sections";
import { pairAnswer } from "./pair-answer";
import type { AssistantAnswer, Turn } from "./contracts";
import { ownFacilityId } from "./context";
import { runTool, type ToolContext } from "./tools";
import { DOMAIN, atRisk, intentOf, resolveSubject } from "./routing";

/**
 * Labelled answer built from the same verified tools, used whenever Gemini is not used. It reads
 * what the question asks for (shortage, donors, rejections, expiry, procurement, delay, evidence),
 * resolves the facility and medicine from the question, the user's own scope, or earlier turns, and
 * says so when it cannot answer instead of answering a different question.
 */
export function deterministicAnswer(
  question: string,
  ctx: ToolContext,
  history: Turn[],
  reason: string,
): AssistantAnswer {
  const q = question.toLowerCase();
  const toolsUsed: string[] = [];
  const links = new Map<string, { label: string; href: string }>();
  const consult = (name: string, args: unknown = {}) => {
    const r = runTool(ctx, name, args);
    toolsUsed.push(name);
    for (const l of r.links) if (!links.has(l.href)) links.set(l.href, l);
    return r.data as Record<string, unknown>;
  };
  const done = (lines: string[]): AssistantAnswer => {
    if (ctx.snapshot.workspace !== "operational")
      lines.push("All figures come from simulated data.");
    return {
      mode: "deterministic",
      model: null,
      answer: lines.join("\n\n"),
      notice: `Deterministic summary. ${reason}`,
      toolsUsed,
      links: [...links.values()],
    };
  };

  const intent = intentOf(q);
  if (intent === "action")
    return done([
      "I cannot approve, reserve, dispatch, order, or change anything, and I cannot grant access. An authorized person does that in the application: transfers in Lifeline, purchase orders in Source, access under Members.",
    ]);
  if (intent === "out_of_scope")
    return done([
      `I can only use the records of the workspace you are in (${ctx.actor.guest ? "the read-only synthetic demo network" : ctx.snapshot.workspace}), and LASTMILE holds no patient information.`,
    ]);

  const asksMine = /\b(my|our) (own )?(facility|clinic|hospital|centre|center|store|site)\b/.test(
    q,
  );
  const own = ctx.snapshot.facilities.find((f) => f.id === ownFacilityId(ctx));
  if (asksMine && !own)
    return done([
      ctx.actor.guest
        ? 'The demo is not linked to a facility. Name one, for example: "What about Kesarpur Community Health Centre?"'
        : "You are not scoped to a single facility. Name the facility you mean.",
    ]);

  const { facility, medicine } = resolveSubject(q, ctx, history, asksMine, own);

  if (!facility && !medicine && !DOMAIN.test(q))
    return done([
      'I answer questions about this network\'s medicine supply: which shortages need action, why a medicine is predicted to run out, which facilities can supply it and why others were rejected, expiring stock, and what to order. Try: "Which facilities need immediate intervention?"',
    ]);

  const lines: string[] = [];
  if (intent === "policy") {
    const p = consult("get_policy");
    lines.push(
      `Policy ${p.version}: ${p.horizonDays}-day horizon, ${p.demandModel} demand method, at least ${p.minObservedDays} observed days to forecast, ${p.approvalHours} h approval plus ${p.dispatchPrepHours} h preparation, ${p.minShelfLifeAtReceiptDays} days minimum shelf life on arrival. ${p.note}`,
    );
    return done(lines);
  }

  const state = { ctx, intent, lines, links, consult };
  if (facility && medicine) {
    pairAnswer(state, facility, medicine);
  } else if (medicine && !["expiry", "procurement", "delay"].includes(intent)) {
    // A medicine without a facility: where it is short, and which one the user means.
    const s = consult("find_shortages", { medicine: medicine.code });
    const items =
      (s.items as {
        facilityName: string;
        severity: string;
        pessimisticStockoutInDays: number | null;
      }[]) ?? [];
    lines.push(
      items.length
        ? `${medicine.name} is projected to run short at ${items.length === 1 ? "1 facility" : `${s.total} facilities`}: ${items
            .slice(0, 5)
            .map((i) => `${i.facilityName} (${i.severity}, ${atRisk(i.pessimisticStockoutInDays)})`)
            .join("; ")}. Name a facility for the forecast, donors, and order behind it.`
        : `No facility is projected to run short of ${medicine.name} within 28 days.`,
    );
  } else if (facility) {
    facilityAnswer(state, facility);
  } else {
    networkAnswer(state);
  }
  return done(lines);
}
