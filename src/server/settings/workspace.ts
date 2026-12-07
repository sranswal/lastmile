import type { Pool, PoolClient } from "pg";

/** Provenance of a synthetic dataset loaded into the exploration workspace. */
export interface DatasetProvenance {
  name: string;
  version: string;
  seed: number;
  referenceDate: string;
  generatedAt: string;
  method: string;
  sources: { title: string; url: string; usedFor: string; accessed: string }[];
  assumptions: string[];
}

export interface WorkspaceSettings {
  workspace: string;
  /** ISO 4217 code, or null when none is configured. */
  currency: string | null;
  /** Synthetic datasets only: the time analytics are evaluated at. Null means the live clock. */
  referenceAt?: Date | null;
  dataset?: DatasetProvenance | null;
}

/** Reads a workspace's settings. A workspace without a row has no currency configured. */
export async function loadWorkspaceSettings(
  db: Pool | PoolClient,
  workspace: string,
): Promise<WorkspaceSettings> {
  const { rows } = await db.query<{
    currency: string | null;
    reference_at: Date | null;
    dataset: DatasetProvenance | null;
  }>("SELECT currency, reference_at, dataset FROM workspace_setting WHERE workspace = $1", [
    workspace,
  ]);
  return {
    workspace,
    currency: rows[0]?.currency ?? null,
    referenceAt: rows[0]?.reference_at ?? null,
    dataset: rows[0]?.dataset ?? null,
  };
}
