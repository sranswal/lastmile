import type { Pool, PoolClient } from "pg";
import { DEFAULT_POLICY, type Policy } from "../../domain/policy";
import { policyDiff, validatePolicy, type PolicyParameters } from "../../domain/policy-schema";
import { recordAudit } from "../auth/audit";
import { assertCan, type Actor } from "../auth/permissions";
import { withTransaction } from "../inventory/tx";

/*
 * Workspace policy versions. Each activation writes a new immutable row and retires the previous
 * one in the same transaction, with an audit event listing every changed parameter. Analytics
 * read the active version on every request, and every result records the version it used, so
 * history keeps its original policy context.
 */

export class PolicyError extends Error {
  constructor(
    message: string,
    readonly problems: string[] = [],
  ) {
    super(message);
    this.name = "PolicyError";
  }
}

export interface PolicyVersionRow {
  id: number;
  version: string;
  note: string;
  createdBy: string | null;
  createdAt: Date;
  retiredAt: Date | null;
  policy: Policy;
}

const parametersOf = (p: Policy): PolicyParameters => {
  const { version: _version, ...rest } = p;
  void _version;
  return rest;
};

/** The active policy for a workspace, or the built-in defaults when none has been activated. */
export async function loadActivePolicy(db: Pool | PoolClient, workspace: string): Promise<Policy> {
  const { rows } = await db.query<{ version: string; parameters: PolicyParameters }>(
    "SELECT version, parameters FROM policy_version WHERE workspace = $1 AND retired_at IS NULL",
    [workspace],
  );
  const r = rows[0];
  return r ? { ...r.parameters, version: r.version } : DEFAULT_POLICY;
}

/** A specific version, for reproducing a past result. The built-in version is always available. */
export async function loadPolicyVersion(
  db: Pool | PoolClient,
  workspace: string,
  version: string,
): Promise<Policy | null> {
  if (version === DEFAULT_POLICY.version) return DEFAULT_POLICY;
  const { rows } = await db.query<{ parameters: PolicyParameters }>(
    "SELECT parameters FROM policy_version WHERE workspace = $1 AND version = $2",
    [workspace, version],
  );
  return rows[0] ? { ...rows[0].parameters, version } : null;
}

export async function listPolicyVersions(db: Pool, workspace: string): Promise<PolicyVersionRow[]> {
  const { rows } = await db.query(
    `SELECT p.id, p.version, p.note, u.email AS created_by, p.created_at, p.retired_at, p.parameters
       FROM policy_version p LEFT JOIN app_user u ON u.id = p.created_by
      WHERE p.workspace = $1 ORDER BY p.id DESC`,
    [workspace],
  );
  return rows.map((r) => ({
    id: r.id,
    version: r.version,
    note: r.note,
    createdBy: r.created_by,
    createdAt: r.created_at,
    retiredAt: r.retired_at,
    policy: { ...r.parameters, version: r.version },
  }));
}

/**
 * Validates and activates a new policy version. Requires `policy.edit`, an explicit confirmation,
 * and a reason. Refuses a version identical to the active one.
 */
export async function activatePolicy(
  pool: Pool,
  actor: Actor,
  input: { parameters: unknown; note: string; confirmed: boolean },
): Promise<{ version: string; changes: number }> {
  assertCan(actor, "policy.edit");
  if (!input.confirmed)
    throw new PolicyError("Confirm that this changes every forecast and recommendation.");
  const note = input.note.trim();
  if (note.length < 3 || note.length > 500)
    throw new PolicyError("Give a reason for the change (3 to 500 characters).");
  const v = validatePolicy(input.parameters);
  if (!v.ok) throw new PolicyError("Some values are not valid.", v.problems);
  return withTransaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`policy:${actor.workspace}`]);
    const current = await loadActivePolicy(client, actor.workspace);
    const changes = policyDiff(parametersOf(current), v.value);
    if (changes.length === 0) throw new PolicyError("Nothing changed from the active policy.");
    const { rows } = await client.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM policy_version WHERE workspace = $1",
      [actor.workspace],
    );
    const version = `${actor.workspace}-v${rows[0]!.n + 1}`;
    await client.query(
      "UPDATE policy_version SET retired_at = now() WHERE workspace = $1 AND retired_at IS NULL",
      [actor.workspace],
    );
    const parameters = { ...v.value, score: { ...v.value.score, version: `${version}-score` } };
    await client.query(
      `INSERT INTO policy_version (workspace, version, parameters, note, created_by)
       VALUES ($1,$2,$3::jsonb,$4,$5)`,
      [actor.workspace, version, JSON.stringify(parameters), note, actor.userId],
    );
    await recordAudit(client, {
      actor,
      action: "policy.activated",
      entityType: "policy_version",
      entityId: version,
      detail: { previous: current.version, note, changes },
    });
    return { version, changes: changes.length };
  });
}
