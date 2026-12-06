import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getPool } from "../db/pool";
import { adminAuth } from "./firebase-admin";
import type { Actor } from "./permissions";
import { loadActor, loadUserByUid, type UserContext } from "./users";

export const SESSION_COOKIE = "__session";
export const WORKSPACE_COOKIE = "lm_workspace";
export const SESSION_HOURS = 8;

/** Rejects cross-site requests to auth endpoints. SameSite cookies are the first line; this is the second. */
export async function assertSameOrigin(): Promise<void> {
  const h = await headers();
  const origin = h.get("origin");
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!origin || !host || new URL(origin).host !== host)
    throw new Error("Cross-origin request rejected");
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    // Browsers drop Secure cookies on plain-http localhost, so Secure follows the deployment protocol.
    secure: process.env.LASTMILE_SECURE_COOKIES !== "false",
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  };
}

export interface SessionState {
  user: UserContext | null;
  actor: Actor | null;
}

/**
 * Resolves the signed-in user for this request. The session cookie is verified with the Admin SDK,
 * including a revocation check, and the account status and memberships are read from PostgreSQL
 * every time, so revoked sessions, disabled accounts, and removed roles take effect immediately.
 */
export const getSession = cache(async (): Promise<SessionState> => {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (!raw) return { user: null, actor: null };
  let uid: string;
  try {
    uid = (await adminAuth().verifySessionCookie(raw, true)).uid;
  } catch {
    return { user: null, actor: null };
  }
  const pool = getPool();
  const user = await loadUserByUid(pool, uid);
  if (!user || user.status !== "active") return { user, actor: null };
  const preferred = store.get(WORKSPACE_COOKIE)?.value;
  const workspace =
    preferred && user.workspaces.includes(preferred) ? preferred : user.workspaces[0];
  const actor = workspace ? await loadActor(pool, user, workspace) : null;
  return { user, actor };
});

/** For pages: redirects to sign-in or to the no-access page instead of rendering anything. */
export async function requireActor(): Promise<Actor> {
  const { user, actor } = await getSession();
  if (!user) redirect("/sign-in");
  if (!actor) redirect("/no-access");
  return actor;
}
