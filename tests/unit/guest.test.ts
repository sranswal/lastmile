import { describe, expect, it } from "vitest";
import {
  GUEST_WORKSPACE,
  guestActor,
  issueGuestToken,
  verifyGuestToken,
} from "../../src/server/auth/guest";
import { ACTIONS, can } from "../../src/server/auth/permissions";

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
