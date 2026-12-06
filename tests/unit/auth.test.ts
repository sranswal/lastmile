import { describe, expect, it } from "vitest";
import { FirebaseConfigError, resolvePublicConfig } from "../../src/lib/firebase-config";
import { can, rolesGrantableBy, type Actor } from "../../src/server/auth/permissions";

describe("Firebase configuration modes", () => {
  it("accepts the emulator only with a demo- project", () => {
    expect(
      resolvePublicConfig({ projectId: "demo-lastmile", emulatorHost: "127.0.0.1:9099" })
        .emulatorHost,
    ).toBe("127.0.0.1:9099");
    expect(() =>
      resolvePublicConfig({
        projectId: "real-project",
        apiKey: "k",
        emulatorHost: "127.0.0.1:9099",
      }),
    ).toThrow(FirebaseConfigError);
  });
  it("refuses a demo- project without the emulator", () => {
    expect(() => resolvePublicConfig({ projectId: "demo-lastmile" })).toThrow(FirebaseConfigError);
  });
  it("requires an API key for a real project", () => {
    expect(() => resolvePublicConfig({ projectId: "real-project" })).toThrow(/API_KEY/);
    expect(resolvePublicConfig({ projectId: "real-project", apiKey: "k" }).emulatorHost).toBeNull();
  });
});

const actor = (grants: Actor["grants"]): Actor => ({
  userId: "u",
  email: "e",
  workspace: "exploration",
  grants,
});

describe("permissions", () => {
  const A = "facility-a";
  const B = "facility-b";

  it("scopes facility roles to their facility", () => {
    const op = actor([{ role: "inventory_operator", facilityId: A }]);
    expect(can(op, "transfer.dispatch", { facilityId: A })).toBe(true);
    expect(can(op, "transfer.dispatch", { facilityId: B })).toBe(false);
    expect(can(op, "transfer.dispatch")).toBe(false);
    expect(can(op, "view")).toBe(true);
  });

  it("does not let operators approve or analysts act", () => {
    expect(
      can(actor([{ role: "inventory_operator", facilityId: A }]), "transfer.approve", {
        facilityId: A,
      }),
    ).toBe(false);
    const analyst = actor([{ role: "read_only_analyst", facilityId: A }]);
    for (const a of [
      "transfer.propose",
      "transfer.approve",
      "transfer.dispatch",
      "transfer.receive",
      "inventory.adjust",
      "procurement.manage",
      "users.invite",
    ] as const) {
      expect(can(analyst, a, { facilityId: A })).toBe(false);
    }
  });

  it("gives network administrators every action everywhere", () => {
    const admin = actor([{ role: "network_administrator", facilityId: null }]);
    expect(can(admin, "transfer.approve", { facilityId: B })).toBe(true);
    expect(can(admin, "policy.edit")).toBe(true);
  });

  it("limits which roles each administrator can grant", () => {
    const fa = actor([{ role: "facility_administrator", facilityId: A }]);
    expect(rolesGrantableBy(fa, A)).not.toContain("network_administrator");
    expect(rolesGrantableBy(fa, A)).not.toContain("facility_administrator");
    expect(rolesGrantableBy(fa, B)).toEqual([]);
    expect(rolesGrantableBy(actor([{ role: "read_only_analyst", facilityId: A }]), A)).toEqual([]);
  });
});
