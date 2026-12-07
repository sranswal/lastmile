import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Actor } from "./permissions";

/*
 * Guest exploration. A guest is not a user: there is no account, membership, or database row. A
 * guest session is an HMAC-signed cookie holding a random id and an expiry. Guests see only the
 * in-memory simulated network (workspace "guest"), which no one can change, with read-only
 * permissions. Every server action requires a member session, so a guest cannot write anything.
 *
 * Guest access is off unless GUEST_ACCESS_ENABLED=true and GUEST_SESSION_SECRET (32+ characters)
 * are both set.
 */

export const GUEST_COOKIE = "lm_guest";
export const GUEST_WORKSPACE = "guest";
export const GUEST_SESSION_MINUTES = 120;

export function guestSecret(): string | null {
  const s = process.env.GUEST_SESSION_SECRET ?? "";
  return process.env.GUEST_ACCESS_ENABLED === "true" && s.length >= 32 ? s : null;
}

export const guestAccessEnabled = () => guestSecret() !== null;

/**
 * Whether guests may run unsaved Sandbox scenarios. GUEST_SANDBOX_ENABLED=false turns them off on
 * deployments where guest limits cannot be enforced globally (for example serverless functions,
 * whose in-memory limits are per instance). Guests still see every other part of LASTMILE.
 */
export const guestScenariosEnabled = () => process.env.GUEST_SANDBOX_ENABLED !== "false";

const sign = (payload: string, secret: string) =>
  createHmac("sha256", secret).update(payload).digest("base64url");

/** Issues a token for a new guest session. */
export function issueGuestToken(
  secret: string,
  now = Date.now(),
): { token: string; expires: Date } {
  const id = randomBytes(12).toString("base64url");
  const exp = now + GUEST_SESSION_MINUTES * 60_000;
  const payload = `${id}.${exp}`;
  return { token: `${payload}.${sign(payload, secret)}`, expires: new Date(exp) };
}

/** Verifies a token's signature and expiry. Returns the guest id, or null. */
export function verifyGuestToken(
  token: string | undefined,
  secret: string,
  now = Date.now(),
): { id: string; expires: Date } | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [id, exp, mac] = parts as [string, string, string];
  if (!/^[A-Za-z0-9_-]{16}$/.test(id) || !/^\d{13}$/.test(exp)) return null;
  const expected = Buffer.from(sign(`${id}.${exp}`, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (Number(exp) <= now) return null;
  return { id, expires: new Date(Number(exp)) };
}

/** The read-only actor for a guest. It has no grant beyond viewing and no operational workspace. */
export function guestActor(id: string): Actor {
  return {
    userId: `guest:${id}`,
    email: "Guest",
    workspace: GUEST_WORKSPACE,
    grants: [{ role: "read_only_analyst", facilityId: null }],
    guest: true,
  };
}
