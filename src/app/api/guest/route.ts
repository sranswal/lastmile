import { cookies, headers } from "next/headers";
import { GUEST_COOKIE, guestSecret, issueGuestToken } from "@/server/auth/guest";
import { assertSameOrigin, SESSION_COOKIE } from "@/server/auth/session";
import { allow, GUEST_LIMITS } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

const back = (location: string) => new Response(null, { status: 303, headers: { location } });

/** Starts a guest exploration session (form POST from the sign-in page). */
export async function POST() {
  try {
    await assertSameOrigin();
  } catch {
    return new Response("Forbidden", { status: 403 });
  }
  const secret = guestSecret();
  if (!secret) return back("/sign-in?guest=unavailable");
  const h = await headers();
  // Earlier X-Forwarded-For entries are client-supplied; Cloud Run appends the caller's address last.
  const address = (h.get("x-forwarded-for") ?? "").split(",").at(-1)!.trim() || "local";
  if (!allow(`guest-session:${address}`, GUEST_LIMITS.sessionsPerHour, 3_600_000))
    return back("/sign-in?guest=busy");
  const store = await cookies();
  // A guest session never coexists with a member session in the same browser.
  if (store.get(SESSION_COOKIE)) return back("/");
  const { token, expires } = issueGuestToken(secret);
  store.set(GUEST_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.LASTMILE_SECURE_COOKIES !== "false",
    path: "/",
    expires,
  });
  return back("/");
}

/** Ends a guest session. */
export async function DELETE() {
  (await cookies()).delete(GUEST_COOKIE);
  return new Response(null, { status: 204 });
}
