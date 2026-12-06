import type { Pool, PoolClient } from "pg";

export interface WorkspaceSettings {
  workspace: string;
  /** ISO 4217 code, or null when none is configured. */
  currency: string | null;
}

/** Reads a workspace's settings. A workspace without a row has no currency configured. */
export async function loadWorkspaceSettings(
  db: Pool | PoolClient,
  workspace: string,
): Promise<WorkspaceSettings> {
  const { rows } = await db.query<{ currency: string | null }>(
    "SELECT currency FROM workspace_setting WHERE workspace = $1",
    [workspace],
  );
  return { workspace, currency: rows[0]?.currency ?? null };
}
