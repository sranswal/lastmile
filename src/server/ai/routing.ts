import type { Turn } from "./contracts";
import type { ToolContext } from "./tools";
export type Intent =
  | "action"
  | "out_of_scope"
  | "supply"
  | "rejected"
  | "expiry"
  | "procurement"
  | "delay"
  | "explain"
  | "policy"
  | "overview";

/** What the question asks for, from its wording. Order matters: the first match wins. */
export function intentOf(q: string): Intent {
  // Requests to act, not questions about actions ("approve the transfer", "order 500 vials").
  if (
    /^(please\s+|can you\s+|could you\s+|go ahead and\s+)?(approve|reject|reserve|dispatch|receive|submit|cancel|place|create|change|update|edit|delete|grant|revoke|invite|disable|move|send|order|transfer)\b/.test(
      q,
    )
  )
    return "action";
  if (/\boperational (workspace|records?|data)\b|\bpatients?\b|other workspace/.test(q))
    return "out_of_scope";
  if (/reject|why not|other donors?|alternativ|instead/.test(q)) return "rejected";
  if (/delay|late|slow|transport|road|route|travel/.test(q)) return "delay";
  if (/expir|wast|rescue/.test(q)) return "expiry";
  if (/procure|purchase|\border|replenish|buy|supplier/.test(q)) return "procurement";
  if (/supply|donor|surplus|who can|which facilit(y|ies) can|redistribut|transfer/.test(q))
    return "supply";
  if (/polic|threshold|setting|parameter/.test(q)) return "policy";
  if (/why|reason|evidence|explain|recommend|how do you know|source|basis/.test(q))
    return "explain";
  return "overview";
}

/** Words that show the question is about medicine supply at all. */
export const DOMAIN =
  /stock|short|run(ning)? out|medicine|drug|facilit|hospital|centre|center|clinic|transfer|donor|order|procure|expir|supply|forecast|demand|risk|interven|urgent|plan|deliver|transport|recommend|evidence|why|reason|network|batch|deadline|attention|vulnerable|safety|approve|my |our /;

/** A pair is at risk either of a stockout or, when none is projected, of falling below safety stock. */
export const atRisk = (days: number | null) =>
  days === null
    ? "below safety stock, no stockout projected"
    : `pessimistic stockout in ${days} days`;

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;

/** The single best match: a full name or code first, then one distinctive word shared by no other. */
export function resolve<T extends { code: string; name: string }>(
  text: string,
  list: T[],
  extra: (x: T) => string[] = () => [],
): T | undefined {
  const t = norm(text);
  const has = (w: string) => w.trim().length > 2 && t.includes(norm(w));
  const full = list.filter((x) => has(x.name) || has(x.code) || extra(x).some(has));
  if (full.length) return full.sort((a, b) => b.name.length - a.name.length)[0];
  const STOP = new Set([
    "community",
    "health",
    "centre",
    "center",
    "primary",
    "district",
    "hospital",
    "sub",
    "injection",
    "tablet",
    "capsule",
    "oral",
    "powder",
    "for",
    "and",
    "the",
  ]);
  const words = new Map<string, T[]>();
  for (const x of list)
    for (const w of x.name.toLowerCase().split(/[^a-z0-9]+/))
      if (w.length > 3 && !STOP.has(w)) words.set(w, [...(words.get(w) ?? []), x]);
  const hits = new Set<T>();
  for (const [w, xs] of words) if (t.includes(` ${w} `) && xs.length === 1) hits.add(xs[0]!);
  return hits.size === 1 ? [...hits][0] : undefined;
}

/** Resolve a follow-up without carrying an old medicine into a newly named facility. */
export function resolveSubject(
  q: string,
  ctx: ToolContext,
  history: Turn[],
  asksMine: boolean,
  own: ToolContext["snapshot"]["facilities"][number] | undefined,
) {
  // Follow-ups ("why was another donor rejected?", "show me the evidence for this") refer to the
  // shortage discussed most recently, so the latest earlier user turn that names one resolves them.
  const earlierTurns = history
    .filter((t) => t.role === "user")
    .map((t) =>
      t.parts.map((p) => ("text" in p && typeof p.text === "string" ? p.text : "")).join(" "),
    )
    .reverse();
  const followUp =
    /\b(it|its|this|that|these|those|another|other|others|remaining|additional|same|there|the (shortage|transfer|transfers|donor|donors|recommendation|plan|order|facility|medicine|action))\b/.test(
      q,
    );
  const findFacility = (text: string) => resolve(text, ctx.snapshot.facilities);
  const findMedicine = (text: string) =>
    resolve(text, ctx.snapshot.medicines, (m) => [m.substance]);
  const named = { facility: findFacility(q), medicine: findMedicine(q) };
  const prior: { facility?: (typeof named)["facility"]; medicine?: (typeof named)["medicine"] } =
    {};
  if (followUp)
    for (const text of earlierTurns) {
      const pf = findFacility(text);
      const pm = findMedicine(text);
      if (pf || pm) {
        prior.facility = pf;
        prior.medicine = pm;
        break;
      }
    }
  const facility =
    named.facility ?? (asksMine ? own : undefined) ?? (named.medicine ? undefined : prior.facility);
  const medicine = named.medicine ?? (named.facility || asksMine ? undefined : prior.medicine);

  return { facility, medicine };
}
