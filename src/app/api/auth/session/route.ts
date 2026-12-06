import { cookies } from "next/headers";
import { z } from "zod";
import { getPool } from "@/server/db/pool";
import { adminAuth } from "@/server/auth/firebase-admin";
import {
  assertSameOrigin,
  SESSION_COOKIE,
  SESSION_HOURS,
  sessionCookieOptions,
  WORKSPACE_COOKIE,
} from "@/server/auth/session";
import { acceptInvitation, AccessError, upsertUser } from "@/server/auth/users";
import { GUEST_COOKIE } from "@/server/auth/guest";

export const dynamic = "force-dynamic";

const Body = z.object({
  idToken: z.string().min(1).max(4096),
  invitation: z.string().max(200).optional(),
});

/** Exchanges a fresh Firebase ID token for an HTTP-only session cookie. */
export async function POST(request: Request) {
  try {
    await assertSameOrigin();
  } catch {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });

  const auth = adminAuth();
  let decoded;
  try {
    decoded = await auth.verifyIdToken(parsed.data.idToken, true);
  } catch {
    return Response.json({ error: "Sign-in could not be verified" }, { status: 401 });
  }
  // Only a recent sign-in may mint a session, which limits replay of an old token.
  if (Date.now() / 1000 - decoded.auth_time > 5 * 60) {
    return Response.json({ error: "Please sign in again" }, { status: 401 });
  }
  const identity = {
    uid: decoded.uid,
    email: decoded.email ?? null,
    emailVerified: decoded.email_verified === true,
    name: (decoded.name as string | undefined) ?? null,
  };
  const pool = getPool();
  try {
    if (parsed.data.invitation) await acceptInvitation(pool, identity, parsed.data.invitation);
    const user = await upsertUser(pool, identity);
    if (user.status !== "active")
      return Response.json({ error: "This account is disabled" }, { status: 403 });
  } catch (e) {
    if (e instanceof AccessError)
      return Response.json({ error: e.message, code: e.code }, { status: 403 });
    throw e;
  }
  const cookie = await auth.createSessionCookie(parsed.data.idToken, {
    expiresIn: SESSION_HOURS * 3_600_000,
  });
  const store = await cookies();
  store.set(SESSION_COOKIE, cookie, sessionCookieOptions());
  store.delete(GUEST_COOKIE);
  return Response.json({ ok: true });
}

/** Signs out: clears the cookie and revokes the user's refresh tokens so other sessions end too. */
export async function DELETE() {
  try {
    await assertSameOrigin();
  } catch {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  store.delete(SESSION_COOKIE);
  store.delete(WORKSPACE_COOKIE);
  store.delete(GUEST_COOKIE);
  if (raw) {
    try {
      const decoded = await adminAuth().verifySessionCookie(raw);
      await adminAuth().revokeRefreshTokens(decoded.sub);
    } catch {
      // An invalid or expired cookie needs no revocation.
    }
  }
  return Response.json({ ok: true });
}
