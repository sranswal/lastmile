import { describe, expect, it } from "vitest";
import { askLastmile } from "../../src/server/ai/assistant";
import { assessRecords } from "../../src/server/analytics/network";
import { planFromSnapshot } from "../../src/server/analytics/plan";
import { procurementFromSnapshot } from "../../src/server/analytics/procurement";
import type { ToolContext } from "../../src/server/ai/tools";
import { records } from "./fixtures";

/* The deterministic answer (used whenever Gemini is not used) must name real rejected donors. */

const snapshot = assessRecords(records());
const plan = planFromSnapshot(snapshot);
const ctx: ToolContext = {
  actor: {
    userId: "u",
    email: "admin@example.test",
    workspace: "exploration",
    grants: [{ role: "network_administrator", facilityId: null }],
  },
  snapshot,
  plan,
  procurement: procurementFromSnapshot(snapshot, plan),
  transfers: [],
};

const lakeside = plan.recipients.find(
  (r) => r.recipient.code === "SIM-CHC3" && r.medicine.code === "OXY",
)!;

describe("Ask Lastmile fallback explanations", () => {
  it("lists the actual rejected donors with reasons and whether they are temporary", async () => {
    const rejected = lakeside.decisions.filter((d) => d.status === "rejected");
    expect(rejected.length).toBeGreaterThan(0);
    const a = await askLastmile("Why were other donors rejected for oxytocin at Lakeside?", ctx, {
      client: null,
    });
    expect(a.mode).toBe("deterministic");
    expect(a.answer).toContain("Donors not used");
    for (const d of rejected) expect(a.answer).toContain(d.donor.name);
    expect(a.answer).toMatch(/temporary|structural|current stock and demand/);
  });

  it("resolves a follow-up question from the earlier turn", async () => {
    const a = await askLastmile("Why were the others rejected?", ctx, {
      client: null,
      history: [{ role: "user", parts: [{ text: "Is oxytocin at Lakeside at risk?" }] }],
    });
    expect(a.answer).toContain("Donors not used");
    expect(a.answer).toContain(lakeside.recipient.name.split(" ")[0]!);
  });

  it("never names a facility that is not in the records", async () => {
    const a = await askLastmile("Why were other donors rejected for oxytocin at Lakeside?", ctx, {
      client: null,
    });
    const names = new Set(snapshot.facilities.map((f) => f.name));
    const mentioned = [
      ...a.answer.matchAll(/([A-Z][a-z]+ (?:[A-Z][a-z-]+ ?)+(?:Hospital|Centre|Hub))/g),
    ].map((m) => m[1]!.trim());
    for (const n of mentioned)
      expect([...names].some((x) => x.includes(n) || n.includes(x))).toBe(true);
  });
});
