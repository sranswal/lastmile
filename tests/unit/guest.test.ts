import { describe, expect, it } from "vitest";
import {
  GUEST_WORKSPACE,
  guestActor,
  guestScenariosEnabled,
  issueGuestToken,
  verifyGuestToken,
} from "../../src/server/auth/guest";
import { ACTIONS, can } from "../../src/server/auth/permissions";
import { allow, spent, withinBudget } from "../../src/server/rate-limit";

const SECRET = "x".repeat(40);

describe("guest sessions", () => {
  it("accepts its own token until it expires", () => {
    const { token, expires } = issueGuestToken(SECRET, 1_000_000_000_000);
    expect(verifyGuestToken(token, SECRET, 1_000_000_000_001)?.expires).toEqual(expires);
    expect(verifyGuestToken(token, SECRET, expires.getTime())).toBeNull();
  });

  it("rejects tampered, forged, and malformed tokens", () => {
    const { token } = issueGuestToken(SECRET);
    const [id, exp, mac] = token.split(".");
    expect(verifyGuestToken(`${id}.${Number(exp) + 999999}.${mac}`, SECRET)).toBeNull();
    expect(verifyGuestToken(token, "y".repeat(40))).toBeNull();
    expect(verifyGuestToken("garbage", SECRET)).toBeNull();
    expect(verifyGuestToken(undefined, SECRET)).toBeNull();
  });

  it("gives a guest nothing but viewing, and no operational workspace", () => {
    const g = guestActor("abcdefghijklmnop");
    expect(g.guest).toBe(true);
    expect(g.workspace).toBe(GUEST_WORKSPACE);
    expect(g.workspace).not.toBe("operational");
    for (const a of ACTIONS.filter((a) => a !== "view")) {
      expect(can(g, a)).toBe(false);
      expect(can(g, a, { facilityId: "00000000-0000-0000-0000-000000000000" })).toBe(false);
    }
    expect(can(g, "view")).toBe(true);
  });
});

describe("guest workload limits", () => {
  it("counts attempts in a sliding window", () => {
    const t = 1_000_000;
    expect(allow("t:count", 2, 1000, t)).toBe(true);
    expect(allow("t:count", 2, 1000, t + 10)).toBe(true);
    expect(allow("t:count", 2, 1000, t + 20)).toBe(false);
    expect(allow("t:count", 2, 1000, t + 1005)).toBe(true);
  });

  it("refuses runs while measured run time exceeds its share of the window", () => {
    const t = 2_000_000;
    const window = 600_000;
    // 20% of 10 minutes is 120 s. Slow runs exhaust it quickly; fast runs barely touch it.
    expect(withinBudget("t:time", 0.2, window, t)).toBe(true);
    spent("t:time", 50_000, t);
    spent("t:time", 50_000, t + 60_000);
    expect(withinBudget("t:time", 0.2, window, t + 120_000)).toBe(true);
    spent("t:time", 50_000, t + 120_000);
    expect(withinBudget("t:time", 0.2, window, t + 180_000)).toBe(false);
    // Runs older than the window stop counting.
    expect(withinBudget("t:time", 0.2, window, t + 600_001)).toBe(true);
  });
});

describe("guest scenario switch", () => {
  it("is on unless GUEST_SANDBOX_ENABLED is false", () => {
    const saved = process.env.GUEST_SANDBOX_ENABLED;
    try {
      delete process.env.GUEST_SANDBOX_ENABLED;
      expect(guestScenariosEnabled()).toBe(true);
      process.env.GUEST_SANDBOX_ENABLED = "true";
      expect(guestScenariosEnabled()).toBe(true);
      process.env.GUEST_SANDBOX_ENABLED = "false";
      expect(guestScenariosEnabled()).toBe(false);
    } finally {
      if (saved === undefined) delete process.env.GUEST_SANDBOX_ENABLED;
      else process.env.GUEST_SANDBOX_ENABLED = saved;
    }
  });
});
