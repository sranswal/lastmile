import type { Pool } from "pg";
import { z } from "zod";
import { recordAudit } from "./audit";
import { withTransaction } from "../inventory/tx";
import { ForbiddenError, rolesGrantableBy, type Actor, type Role } from "./permissions";
import type { UserContext } from "./users";

/*
 * Access requests. A verified user without access to a workspace may ask for it. The request
 * carries only what a reviewer needs (name, organization, intended use); the email comes from the
 * verified sign-in, never from the form. A request grants nothing. A network administrator of
 * that workspace chooses the role and facility, and approval creates the membership in the same
 * transaction as the decision. Requests can never produce a network administrator.
 */

export const WORKSPACES = ["operational", "exploration"] as const;
export type Workspace = (typeof WORKSPACES)[number];

export const REQUESTABLE_ROLES = [
  "facility_administrator",
  "inventory_operator",
  "procurement_officer",
  "transfer_approver",
  "read_only_analyst",
] as const satisfies readonly Role[];

/** At most this many requests per person in a rolling day, across all workspaces and server instances. */
export const REQUESTS_PER_DAY = 3;

export class AccessRequestError extends Error {
  constructor(
    public code: "ALREADY_MEMBER" | "ALREADY_PENDING" | "TOO_MANY" | "NOT_PENDING" | "INVALID",
    message: string,
  ) {
    super(message);
    this.name = "AccessRequestError";
  }
}

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), "Use plain text");

export const AccessRequestInput = z.object({
  workspace: z.enum(WORKSPACES),
  displayName: line(120),
  organization: line(160),
  facilityNote: z.string().trim().max(160).optional().default(""),
  requestedRole: z.enum([...REQUESTABLE_ROLES, "unsure"]),
  reason: z.string().trim().min(10).max(1000),
});
export type AccessRequestInput = z.input<typeof AccessRequestInput>;

export interface AccessRequestRow {
  id: string;
  userId: string;
  email: string;
  workspace: Workspace;
  displayName: string;
  organization: string;
  facilityNote: string | null;
  requestedRole: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  createdAt: Date;
  decidedAt: Date | null;
  decisionNote: string | null;
  grantedRole: string | null;
  grantedFacilityName: string | null;
}

const SELECT = `SELECT r.id, r.user_id, u.email, r.workspace, r.display_name, r.organization, r.facility_note,
        r.requested_role, r.reason, r.status, r.created_at, r.decided_at, r.decision_note, r.granted_role,
        f.name AS granted_facility_name
   FROM access_request r JOIN app_user u ON u.id = r.user_id
   LEFT JOIN facility f ON f.id = r.granted_facility_id`;

/** The requester as an audit actor: identified, with no grants. */
const self = (user: UserContext, workspace: string): Actor => ({
  userId: user.userId,
  email: user.email,
  workspace,
  grants: [],
});

const toRow = (r: Record<string, unknown>): AccessRequestRow => ({
  id: r.id as string,
  userId: r.user_id as string,
  email: r.email as string,
  workspace: r.workspace as Workspace,
  displayName: r.display_name as string,
  organization: r.organization as string,
  facilityNote: (r.facility_note as string | null) || null,
  requestedRole: r.requested_role as string,
  reason: r.reason as string,
  status: r.status as AccessRequestRow["status"],
  createdAt: r.created_at as Date,
  decidedAt: (r.decided_at as Date | null) ?? null,
  decisionNote: (r.decision_note as string | null) ?? null,
  grantedRole: (r.granted_role as string | null) ?? null,
  grantedFacilityName: (r.granted_facility_name as string | null) ?? null,
});

/** Submits a request for the signed-in user. Identity comes from the session, never the form. */
export async function submitAccessRequest(
  pool: Pool,
  user: UserContext,
  raw: AccessRequestInput,
): Promise<{ id: string }> {
  if (user.status !== "active") throw new ForbiddenError("This account is disabled");
  const parsed = AccessRequestInput.safeParse(raw);
  if (!parsed.success)
    throw new AccessRequestError("INVALID", "Check the request details and try again.");
  const input = parsed.data;
  return withTransaction(pool, async (client) => {
    // Serializes one person's submissions so the daily limit and duplicate check are exact.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`access:${user.userId}`]);
    const member = await client.query(
      "SELECT 1 FROM membership WHERE user_id = $1 AND workspace = $2 LIMIT 1",
      [user.userId, input.workspace],
    );
    if (member.rowCount)
      throw new AccessRequestError("ALREADY_MEMBER", "You already have access to this workspace.");
    const pending = await client.query(
      "SELECT 1 FROM access_request WHERE user_id = $1 AND workspace = $2 AND status = 'pending'",
      [user.userId, input.workspace],
    );
    if (pending.rowCount)
      throw new AccessRequestError(
        "ALREADY_PENDING",
        "You already have a pending request for this workspace.",
      );
    const recent = await client.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM access_request WHERE user_id = $1 AND created_at > now() - interval '1 day'",
      [user.userId],
    );
    if (recent.rows[0]!.n >= REQUESTS_PER_DAY)
      throw new AccessRequestError(
        "TOO_MANY",
        "You have sent several requests today. Try again tomorrow.",
      );
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO access_request (user_id, workspace, display_name, organization, facility_note, requested_role, reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        user.userId,
        input.workspace,
        input.displayName,
        input.organization,
        input.facilityNote || null,
        input.requestedRole,
        input.reason,
      ],
    );
    await recordAudit(client, {
      actor: self(user, input.workspace),
      action: "access_request.submitted",
      entityType: "access_request",
      entityId: rows[0]!.id,
      workspace: input.workspace,
      detail: { requestedRole: input.requestedRole },
    });
    return { id: rows[0]!.id };
  });
}

/** The signed-in user's own requests, newest first. */
export async function listOwnRequests(pool: Pool, userId: string): Promise<AccessRequestRow[]> {
  const { rows } = await pool.query(`${SELECT} WHERE r.user_id = $1 ORDER BY r.created_at DESC`, [
    userId,
  ]);
  return rows.map(toRow);
}

/** Withdraws the user's own pending request. */
export async function withdrawAccessRequest(
  pool: Pool,
  user: UserContext,
  requestId: string,
): Promise<void> {
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query<{ workspace: string; status: string }>(
      "SELECT workspace, status FROM access_request WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [requestId, user.userId],
    );
    if (!rows[0] || rows[0].status !== "pending")
      throw new AccessRequestError("NOT_PENDING", "This request is no longer pending.");
    await client.query(
      "UPDATE access_request SET status = 'withdrawn', decided_at = now(), decided_by = $2 WHERE id = $1",
      [requestId, user.userId],
    );
    await recordAudit(client, {
      actor: self(user, rows[0].workspace),
      action: "access_request.withdrawn",
      entityType: "access_request",
      entityId: requestId,
      workspace: rows[0].workspace,
    });
  });
}

const isNetworkAdmin = (actor: Actor) =>
  !actor.guest && actor.grants.some((g) => g.role === "network_administrator");

/** The review queue for the actor's workspace. Network administrators only. */
export async function listWorkspaceRequests(pool: Pool, actor: Actor): Promise<AccessRequestRow[]> {
  if (!isNetworkAdmin(actor)) throw new ForbiddenError();
  const { rows } = await pool.query(
    `${SELECT} WHERE r.workspace = $1
      ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 100`,
    [actor.workspace],
  );
  return rows.map(toRow);
}

export const DecisionInput = z.discriminatedUnion("decision", [
  z.object({
    decision: z.literal("approve"),
    requestId: z.string().uuid(),
    role: z.enum(REQUESTABLE_ROLES),
    facilityId: z.string().uuid(),
    note: z.string().trim().max(500).optional().default(""),
  }),
  z.object({
    decision: z.literal("reject"),
    requestId: z.string().uuid(),
    note: z.string().trim().max(500).optional().default(""),
  }),
]);
export type DecisionInput = z.input<typeof DecisionInput>;

/**
 * Approves or rejects a pending request in the actor's workspace. Approval checks the reviewer may
 * grant that role at that facility (the same rule as invitations), then records the decision and
 * creates the membership in one transaction.
 */
export async function decideAccessRequest(
  pool: Pool,
  actor: Actor,
  raw: DecisionInput,
): Promise<void> {
  if (!isNetworkAdmin(actor)) throw new ForbiddenError();
  const parsed = DecisionInput.safeParse(raw);
  if (!parsed.success)
    throw new AccessRequestError("INVALID", "Choose a role and a facility for this person.");
  const input = parsed.data;
  if (
    input.decision === "approve" &&
    !rolesGrantableBy(actor, input.facilityId).includes(input.role)
  )
    throw new ForbiddenError("You cannot grant this role");
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query<{
      user_id: string;
      workspace: string;
      status: string;
      user_status: string;
    }>(
      `SELECT r.user_id, r.workspace, r.status, u.status AS user_status
         FROM access_request r JOIN app_user u ON u.id = r.user_id
        WHERE r.id = $1 FOR UPDATE OF r`,
      [input.requestId],
    );
    const req = rows[0];
    // A request from another workspace is treated as not found, so nothing about it is revealed.
    if (!req || req.workspace !== actor.workspace)
      throw new AccessRequestError("NOT_PENDING", "This request was not found.");
    if (req.status !== "pending")
      throw new AccessRequestError("NOT_PENDING", "This request has already been decided.");
    if (req.user_id === actor.userId)
      throw new ForbiddenError("You cannot decide your own access request");
    if (input.decision === "reject") {
      await client.query(
        "UPDATE access_request SET status = 'rejected', decided_at = now(), decided_by = $2, decision_note = $3 WHERE id = $1",
        [input.requestId, actor.userId, input.note || null],
      );
      await recordAudit(client, {
        actor,
        action: "access_request.rejected",
        entityType: "access_request",
        entityId: input.requestId,
        detail: { userId: req.user_id },
      });
      return;
    }
    if (req.user_status !== "active")
      throw new AccessRequestError("INVALID", "This account is disabled and cannot be approved.");
    const facility = await client.query(
      "SELECT 1 FROM facility WHERE id = $1 AND workspace = $2 AND active",
      [input.facilityId, actor.workspace],
    );
    if (!facility.rowCount) throw new ForbiddenError("Facility not found in this workspace");
    await client.query(
      `UPDATE access_request SET status = 'approved', decided_at = now(), decided_by = $2, decision_note = $3,
              granted_role = $4, granted_facility_id = $5 WHERE id = $1`,
      [input.requestId, actor.userId, input.note || null, input.role, input.facilityId],
    );
    await client.query(
      `INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,$2,$3,$4)
       ON CONFLICT ON CONSTRAINT membership_grant DO NOTHING`,
      [req.user_id, actor.workspace, input.role, input.facilityId],
    );
    await recordAudit(client, {
      actor,
      action: "access_request.approved",
      entityType: "access_request",
      entityId: input.requestId,
      detail: { userId: req.user_id, role: input.role, facilityId: input.facilityId },
    });
  });
}
