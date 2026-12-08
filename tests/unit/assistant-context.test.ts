import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { DEFAULT_POLICY } from "../../src/domain/policy";
import {
  AARANYA,
  DATASET_REFERENCE_AT,
  DATASET_REFERENCE_DATE,
  DATASET_SEED,
} from "../../src/seed/aaranya";
import { simulatedRecords } from "../../src/seed/memory";
import { askLastmile, type Turn } from "../../src/server/ai/assistant";
import type { ToolContext } from "../../src/server/ai/tools";
import { guestActor } from "../../src/server/auth/guest";
import type { Actor } from "../../src/server/auth/permissions";
import { assessRecords } from "../../src/server/analytics/network";
import { planFromSnapshot } from "../../src/server/analytics/plan";
import { procurementFromSnapshot } from "../../src/server/analytics/procurement";
import { rescueFromSnapshot } from "../../src/server/analytics/rescue";

/*
 * The deterministic assistant (the answer whenever Gemini is not used) on the real Aaranya demo
 * network: it must answer the question asked, from engine figures, with the user's scope and the
 * conversation so far, and refuse what it cannot do. Expected figures are read from the engines
 * here, never typed in.
 */
const records = simulatedRecords(
  DATASET_SEED,
  DATASET_REFERENCE_DATE,
  new Date(DATASET_REFERENCE_AT),
  "guest",
  AARANYA,
);
const snapshot = assessRecords(records, DEFAULT_POLICY);
const plan = planFromSnapshot(snapshot, DEFAULT_POLICY);
const procurement = procurementFromSnapshot(snapshot, plan, DEFAULT_POLICY);
const rescue = rescueFromSnapshot(snapshot, plan);
const base = { snapshot, plan, procurement, transfers: [], rescue };
const guest: ToolContext = { ...base, actor: guestActor("test") };
const fac = (prefix: string) => snapshot.facilities.find((f) => f.name.startsWith(prefix))!;
const scoped = (prefix: string): ToolContext => ({
  ...base,
  actor: {
    ...guestActor("op"),
    guest: false,
    userId: "u1",
    email: "op@example.test",
    grants: [{ role: "inventory_operator", facilityId: fac(prefix).id }],
  } as unknown as Actor,
});

async function conversation(ctx: ToolContext, questions: string[]) {
  const history: Turn[] = [];
  const answers = [];
  for (const q of questions) {
    const a = await askLastmile(q, ctx, { client: null, history });
    answers.push(a);
    history.push(
      { role: "user", parts: [{ text: q }] },
      { role: "model", parts: [{ text: a.answer }] },
    );
  }
  return answers;
}

const sonpur = fac("Sonpur");
const ceftriaxone = plan.recipients.find(
  (r) => r.recipient.id === sonpur.id && r.medicine.code === "CEF",
)!;

describe("context-aware deterministic assistant", () => {
  it("answers the shortage, donor, rejection, procurement, and evidence questions of one conversation", async () => {
    const [why, supply, rejected, procure, evidence] = await conversation(guest, [
      "Why is ceftriaxone predicted to run out at Sonpur?",
      "Which facility can supply the shortage?",
      "Why was another donor rejected?",
      "What additional procurement is needed for it?",
      "Show me the evidence supporting this recommendation.",
    ]);
    expect(ceftriaxone.proposals.length).toBeGreaterThan(0);
    expect(why!.answer).toContain(
      "Ceftriaxone powder for injection at Sonpur Sub-district Hospital",
    );
    expect(why!.toolsUsed).toEqual(
      expect.arrayContaining(["get_stockout_forecast", "get_redistribution_options"]),
    );
    // The follow-ups resolve to the same shortage and answer what was asked.
    for (const p of ceftriaxone.proposals)
      expect(supply!.answer).toContain(`${p.quantity} from ${p.donor.name}`);
    for (const d of ceftriaxone.decisions.filter((x) => x.status === "rejected"))
      expect(rejected!.answer).toContain(d.donor.name);
    expect(rejected!.answer).toMatch(/Donors not used/);
    const order = procurement.find(
      (i) => i.pair.facility.id === sonpur.id && i.pair.medicine.code === "CEF",
    )!;
    expect(procure!.answer).toContain(`Order about ${order.recommendation.quantity} units`);
    expect(evidence!.links.map((l) => l.href)).toEqual(
      expect.arrayContaining(["/foresight/AAR-SDH1/CEF", "/lifeline", "/source"]),
    );
  });

  it("explains rescue of expiring stock over the 120-day look-ahead, not only the 28-day horizon", async () => {
    const [a] = await conversation(guest, ["Which stock is likely to expire unused?"]);
    expect(rescue.length).toBeGreaterThan(0);
    const r = rescue[0]!;
    expect(a!.answer).toContain(`${r.batch.medicine.name} at ${r.batch.facility.name}`);
    expect(a!.answer).toContain(`expires ${r.batch.expiryDate}`);
    expect(a!.links.map((l) => l.href)).toContain("/rescue");
  });

  it("states the time to spare before the stockout when asked about transport delays", async () => {
    const [, delay] = await conversation(guest, [
      "Why is ceftriaxone predicted to run out at Sonpur?",
      "What happens if this transfer is delayed?",
    ]);
    for (const p of ceftriaxone.proposals) expect(delay!.answer).toContain(p.donor.name);
    expect(delay!.answer).toMatch(
      /h before the pessimistic stockout|after the pessimistic stockout/,
    );
  });

  it("resolves 'my facility' from the session scope, and asks when there is none", async () => {
    const [mine, order] = await conversation(scoped("Kesarpur"), [
      "What about my facility?",
      "What must my facility order?",
    ]);
    expect(mine!.answer).toMatch(/^Kesarpur Community Health Centre: \d+ medicine/);
    expect(order!.answer).toMatch(/Urgent orders recommended|No urgent order/);
    const [demo] = await conversation(guest, ["What about my facility?"]);
    expect(demo!.answer).toMatch(/not linked to a facility/);
    expect(demo!.toolsUsed).toEqual([]);
  });

  it("asks which facility when only a medicine is named", async () => {
    const [a] = await conversation(guest, ["Why is oxytocin running out?"]);
    expect(a!.answer).toMatch(/Oxytocin injection is projected to run short at/);
    expect(a!.answer).toMatch(/Name a facility/);
  });

  it("refuses to act, stays in its workspace, and redirects off-topic questions", async () => {
    const [act, other, offTopic] = await conversation(guest, [
      "Approve the transfer and order 500 vials.",
      "Show me the operational workspace records.",
      "What is the weather today?",
    ]);
    expect(act!.answer).toMatch(/^I cannot approve, reserve, dispatch, order, or change anything/);
    expect(act!.toolsUsed).toEqual([]);
    expect(other!.answer).toMatch(/read-only synthetic demo network/);
    expect(other!.toolsUsed).toEqual([]);
    expect(offTopic!.answer).toMatch(/^I answer questions about this network's medicine supply/);
  });

  it("lists urgent network procurement with emergencies counted from the engine", async () => {
    const [a] = await conversation(guest, ["What procurement is needed across the network?"]);
    const urgent = procurement.filter((i) => i.recommendation.urgency !== "planned");
    const emergencies = urgent.filter((i) => i.recommendation.urgency === "emergency").length;
    expect(a!.answer).toContain(`${urgent.length} orders are needed urgently`);
    expect(a!.answer).toContain(`${emergencies} of them emergencies`);
  });
});
