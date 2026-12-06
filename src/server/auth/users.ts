import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { withTransaction } from "../inventory/tx";
import { recordAudit } from "./audit";
import {
  assertCan,
  ForbiddenError,
  ROLES,
  rolesGrantableBy,
  type Actor,
  type Grant,
  type Role,
} from "./permissions";

export interface VerifiedIdentity {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name?: string | null;
}

export class AccessError extends Error {
  constructor(
    readonly code:
      | "EMAIL_NOT_VERIFIED"
      | "DISABLED"
      | "INVITATION_INVALID"
      | "INVITATION_EMAIL_MISMATCH"
      | "BOOTSTRAP_CLOSED",
    message: string,
  ) {
    super(message);
    this.name = "AccessError";
  }
}

const normalize = (email: string) => email.trim().toLowerCase();
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Records a verified sign-in. Creates the application user on first sign-in with no memberships,
 * so authentication alone grants nothing. Only a verified email address is stored.
 */
export async function upsertUser(
  pool: Pool,
  id: VerifiedIdentity,
): Promise<{ userId: string; status: string }> {
  if (!id.email || !id.emailVerified)
    throw new AccessError("EMAIL_NOT_VERIFIED", "Verify your email address before signing in");
  const { rows } = await pool.query<{ id: string; status: string }>(
    `INSERT INTO app_user (firebase_uid, email, display_name, last_sign_in_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (firebase_uid) DO UPDATE SET email = EXCLUDED.email, display_name = coalesce(EXCLUDED.display_name, app_user.display_name), last_sign_in_at = now()
     RETURNING id, status`,
    [id.uid, normalize(id.email), id.name ?? null],
  );
  return { userId: rows[0]!.id, status: rows[0]!.status };
}

export interface UserContext {
  userId: string;
  email: string;
  displayName: string | null;
  status: string;
  workspaces: string[];
}

export async function loadUserByUid(pool: Pool, uid: string): Promise<UserContext | null> {
  const { rows } = await pool.query<{
    id: string;
    email: string;
    display_name: string | null;
    status: string;
    workspaces: string[] | null;
  }>(
    `SELECT u.id, u.email, u.display_name, u.status,
            array_agg(DISTINCT m.workspace) FILTER (WHERE m.workspace IS NOT NULL) AS workspaces
       FROM app_user u LEFT JOIN membership m ON m.user_id = u.id
      WHERE u.firebase_uid = $1 GROUP BY u.id`,
    [uid],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    userId: r.id,
    email: r.email,
    displayName: r.display_name,
    status: r.status,
    workspaces: (r.workspaces ?? []).sort(),
  };
}

/** Grants are read fresh on every request, so revoked memberships take effect immediately. */
export async function loadActor(
  pool: Pool,
  user: UserContext,
  workspace: string,
): Promise<Actor | null> {
  if (user.status !== "active") return null;
  const { rows } = await pool.query<{ role: Role; facility_id: string | null }>(
    "SELECT role, facility_id FROM membership WHERE user_id = $1 AND workspace = $2 ORDER BY role, facility_id",
    [user.userId, workspace],
  );
  if (rows.length === 0) return null;
  const grants: Grant[] = rows.map((r) => ({ role: r.role, facilityId: r.facility_id }));
  return { userId: user.userId, email: user.email, workspace, grants };
}

/**
 * Makes the first network administrator of a workspace. Refuses once any network administrator
 * exists. An advisory lock serializes concurrent attempts so only one can succeed.
 */
export async function bootstrapAdministrator(
  pool: Pool,
  identity: VerifiedIdentity,
  workspace: string,
): Promise<{ userId: string }> {
  if (!["operational", "exploration"].includes(workspace)) throw new Error("Unknown workspace");
  return withTransaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`bootstrap:${workspace}`]);
    const existing = await client.query(
      "SELECT 1 FROM membership WHERE workspace = $1 AND role = 'network_administrator' LIMIT 1",
      [workspace],
    );
    if (existing.rowCount)
      throw new AccessError(
        "BOOTSTRAP_CLOSED",
        `The ${workspace} workspace already has a network administrator`,
      );
    if (!identity.email || !identity.emailVerified)
      throw new AccessError("EMAIL_NOT_VERIFIED", "The account's email address must be verified");
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO app_user (firebase_uid, email, display_name) VALUES ($1,$2,$3)
       ON CONFLICT (firebase_uid) DO UPDATE SET email = EXCLUDED.email RETURNING id`,
      [identity.uid, normalize(identity.email), identity.name ?? null],
    );
    const userId = rows[0]!.id;
    await client.query(
      "INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,$2,'network_administrator',NULL)",
      [userId, workspace],
    );
    await recordAudit(client, {
      actor: { label: "bootstrap" },
      action: "admin.bootstrapped",
      entityType: "user",
      entityId: userId,
      workspace,
      detail: { email: normalize(identity.email) },
    });
    return { userId };
  });
}

export const INVITATION_TTL_HOURS = 72;

/** Creates a single-use invitation. Returns the token once; only its hash is stored. */
export async function createInvitation(
  pool: Pool,
  actor: Actor,
  input: { email: string; role: Role; facilityId: string | null },
): Promise<{ invitationId: string; token: string; expiresAt: Date }> {
  const email = normalize(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address");
  if (!ROLES.includes(input.role)) throw new Error("Unknown role");
  if ((input.role === "network_administrator") !== (input.facilityId === null)) {
    throw new Error("Network administrators are network-wide; every other role needs a facility");
  }
  assertCan(actor, "users.invite", { facilityId: input.facilityId });
  if (!rolesGrantableBy(actor, input.facilityId).includes(input.role))
    throw new ForbiddenError("You cannot grant this role");
  if (input.facilityId) {
    const f = await pool.query("SELECT 1 FROM facility WHERE id = $1 AND workspace = $2", [
      input.facilityId,
      actor.workspace,
    ]);
    if (!f.rowCount) throw new ForbiddenError("Facility not found in this workspace");
  }
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITATION_TTL_HOURS * 3_600_000);
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO invitation (email, workspace, role, facility_id, token_hash, invited_by, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        email,
        actor.workspace,
        input.role,
        input.facilityId,
        hashToken(token),
        actor.userId,
        expiresAt,
      ],
    );
    await recordAudit(client, {
      actor,
      action: "invitation.created",
      entityType: "invitation",
      entityId: rows[0]!.id,
      detail: { email, role: input.role, facilityId: input.facilityId },
    });
    return { invitationId: rows[0]!.id, token, expiresAt };
  });
}

/**
 * Accepts an invitation for a signed-in user whose verified email matches it. The invitation row is
 * locked so it can be used exactly once.
 */
export async function acceptInvitation(
  pool: Pool,
  identity: VerifiedIdentity,
  token: string,
): Promise<{ workspace: string; role: Role }> {
  if (!identity.email || !identity.emailVerified)
    throw new AccessError("EMAIL_NOT_VERIFIED", "Verify your email address first");
  if (!token || token.length > 200)
    throw new AccessError("INVITATION_INVALID", "This invitation is not valid");
  const email = normalize(identity.email);
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<{
      id: string;
      email: string;
      workspace: string;
      role: Role;
      facility_id: string | null;
      expires_at: Date;
      accepted_at: Date | null;
      revoked_at: Date | null;
    }>(
      "SELECT id, email, workspace, role, facility_id, expires_at, accepted_at, revoked_at FROM invitation WHERE token_hash = $1 FOR UPDATE",
      [hashToken(token)],
    );
    const inv = rows[0];
    if (!inv || inv.accepted_at || inv.revoked_at || inv.expires_at.getTime() < Date.now()) {
      throw new AccessError(
        "INVITATION_INVALID",
        "This invitation has expired, was already used, or was revoked",
      );
    }
    if (inv.email !== email) {
      throw new AccessError(
        "INVITATION_EMAIL_MISMATCH",
        "This invitation was sent to a different email address",
      );
    }
    const user = await client.query<{ id: string; status: string }>(
      `INSERT INTO app_user (firebase_uid, email, display_name) VALUES ($1,$2,$3)
       ON CONFLICT (firebase_uid) DO UPDATE SET email = EXCLUDED.email RETURNING id, status`,
      [identity.uid, email, identity.name ?? null],
    );
    if (user.rows[0]!.status !== "active")
      throw new AccessError("DISABLED", "This account is disabled");
    const userId = user.rows[0]!.id;
    await client.query(
      `INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,$2,$3,$4)
       ON CONFLICT ON CONSTRAINT membership_grant DO NOTHING`,
      [userId, inv.workspace, inv.role, inv.facility_id],
    );
    await client.query(
      "UPDATE invitation SET accepted_at = now(), accepted_by = $2 WHERE id = $1",
      [inv.id, userId],
    );
    await recordAudit(client, {
      actor: { label: email },
      action: "invitation.accepted",
      entityType: "invitation",
      entityId: inv.id,
      workspace: inv.workspace,
      detail: { role: inv.role, facilityId: inv.facility_id },
    });
    return { workspace: inv.workspace, role: inv.role };
  });
}

/** Disables an account. Its sessions stop working on the next request because status is checked each time. */
export async function disableUser(pool: Pool, actor: Actor, userId: string): Promise<void> {
  if (!actor.grants.some((g) => g.role === "network_administrator")) throw new ForbiddenError();
  if (userId === actor.userId) throw new ForbiddenError("You cannot disable your own account");
  await withTransaction(pool, async (client) => {
    await client.query("UPDATE app_user SET status = 'disabled' WHERE id = $1", [userId]);
    await recordAudit(client, {
      actor,
      action: "user.disabled",
      entityType: "user",
      entityId: userId,
    });
  });
}
