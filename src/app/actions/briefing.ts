"use server";

import { revalidatePath } from "next/cache";
import { recordAuditPool } from "@/server/auth/audit";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { loadNetworkSnapshot } from "@/server/analytics/network";

/** Records the current risk levels as the baseline for the next briefing. */
export async function markBriefingReviewed(): Promise<void> {
  const actor = await requireMember();
  const pool = getPool();
  const snapshot = await loadNetworkSnapshot(pool, { workspace: actor.workspace });
  const severities: Record<string, string> = {};
  for (const p of snapshot.pairs)
    severities[`${p.facility.id}|${p.medicine.id}`] = p.assessment.severity;
  const { rows } = await pool.query<{ id: number }>(
    "INSERT INTO briefing_review (workspace, as_of, severities, reviewed_by) VALUES ($1,$2,$3::jsonb,$4) RETURNING id",
    [actor.workspace, snapshot.asOf, JSON.stringify(severities), actor.userId],
  );
  await recordAuditPool(pool, {
    actor,
    action: "briefing.reviewed",
    entityType: "briefing_review",
    entityId: String(rows[0]!.id),
  });
  revalidatePath("/briefing");
}
