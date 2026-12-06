import type { PoolClient } from "pg";
import type { Actor } from "./permissions";

export interface AuditInput {
  actor: Actor | { label: string };
  action: string;
  entityType: string;
  entityId: string;
  workspace?: string | null;
  detail?: unknown;
}

/** Writes an audit event inside the caller's transaction so the record commits with the change. */
export async function recordAudit(client: PoolClient, e: AuditInput): Promise<void> {
  const isActor = "userId" in e.actor;
  await client.query(
    `INSERT INTO audit_event (actor_user_id, actor_label, action, entity_type, entity_id, workspace, detail)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [
      isActor ? (e.actor as Actor).userId : null,
      isActor ? (e.actor as Actor).email : (e.actor as { label: string }).label,
      e.action,
      e.entityType,
      e.entityId,
      e.workspace ?? (isActor ? (e.actor as Actor).workspace : null),
      JSON.stringify(e.detail ?? null),
    ],
  );
}

/** Writes an audit event on its own, for actions that change no other records. */
export async function recordAuditPool(pool: import("pg").Pool, e: AuditInput): Promise<void> {
  const client = await pool.connect();
  try {
    await recordAudit(client, e);
  } finally {
    client.release();
  }
}
