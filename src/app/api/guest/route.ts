import { cookies, headers } from "next/headers";
import { GUEST_COOKIE, guestSecret, issueGuestToken } from "@/server/auth/guest";
import { assertSameOrigin, SESSION_COOKIE } from "@/server/auth/session";
import { allow, GUEST_LIMITS } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

const back = (location: string) => new Response(null, { status: 303, headers: { location } });

/**
 * The caller's address, only from a header the operator has confirmed their platform sets and
 * overwrites (GUEST_CLIENT_IP_HEADER, for example a CDN's single-address client header). Other
 * forwarded headers can be supplied by the client, so without this setting no address is used and
 * only the instance-wide limit applies.
 */
function clientAddress(h: { get(name: string): string | null }): string | null {
  const name = process.env.GUEST_CLIENT_IP_HEADER?.trim().toLowerCase();
  if (!name) return null;
  const value = h.get(name)?.trim() ?? "";
  return /^[0-9A-Fa-f:.]{2,45}$/.test(value) ? value : null;
}

/** Starts a guest exploration session (form POST from the sign-in page). */
export async function POST() {
  try {
    await assertSameOrigin();
  } catch {
    return new Response("Forbidden", { status: 403 });
  }
  const secret = guestSecret();
  if (!secret) return back("/sign-in?guest=unavailable");
  const address = clientAddress(await headers());
  if (
    !allow("guest-session:all", GUEST_LIMITS.sessionsPerHourAllAddresses, 3_600_000) ||
    (address && !allow(`guest-session:${address}`, GUEST_LIMITS.sessionsPerHour, 3_600_000))
  )
    return back("/sign-in?guest=busy");
  const store = await cookies();
  // A guest session never coexists with a member session in the same browser.
  if (store.get(SESSION_COOKIE)) return back("/pulse");
  const { token, expires } = issueGuestToken(secret);
  store.set(GUEST_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.LASTMILE_SECURE_COOKIES !== "false",
    path: "/",
    expires,
  });
  return back("/pulse");
}

/** Ends a guest session. */
export async function DELETE() {
  (await cookies()).delete(GUEST_COOKIE);
  return new Response(null, { status: 204 });
}
