import Link from "next/link";
import { markBriefingReviewed } from "@/app/actions/briefing";
import { PrintButton } from "@/components/ui/print-button";
import { StatusBadge } from "@/components/ui/status-badge";
import type { Severity } from "@/domain/assess";
import { buildBriefing, type BriefingKind } from "@/server/analytics/briefing";
import { getPlan, getProcurement, getRescue, getSnapshot } from "@/server/analytics/load";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { listOrders } from "@/server/procurement/queries";
import { listTransfers } from "@/server/transfers/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Briefing" };

const KIND: Record<BriefingKind, string> = {
  critical_alert: "Critical alert",
  risk_change: "Risk change",
  deadline: "Deadline",
  pending_approval: "Awaiting approval",
  delay: "Delay",
  procurement: "Procurement",
  expiry: "Expiry rescue",
  data_quality: "Data quality",
  unresolved: "Unresolved shortage",
};

export default async function BriefingPage() {
  const actor = await requireActor();
  const pool = getPool();
  const [snapshot, plan, procurement, rescue, transfers, orders] = await Promise.all([
    getSnapshot(),
    getPlan(),
    getProcurement(),
    getRescue(),
    listTransfers(pool, actor.workspace),
    listOrders(pool, actor.workspace, ["requested", "confirmed", "delayed"]),
  ]);
  const last = await pool.query<{
    reviewed_at: Date;
    email: string;
    severities: Record<string, Severity>;
  }>(
    `SELECT r.reviewed_at, u.email, r.severities FROM briefing_review r JOIN app_user u ON u.id = r.reviewed_by
      WHERE r.workspace = $1 ORDER BY r.reviewed_at DESC LIMIT 1`,
    [actor.workspace],
  );
  const lastReview = last.rows[0]
    ? {
        reviewedAt: last.rows[0].reviewed_at,
        reviewedBy: last.rows[0].email,
        severities: last.rows[0].severities,
      }
    : null;
  const b = buildBriefing({
    snapshot,
    plan,
    procurement,
    rescue,
    transfers,
    orders,
    lastReview,
    now: snapshot.generatedAt,
  });

  return (
    <>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold text-forest-900">Briefing</h1>
          <p className="text-sm text-slate-600">
            What needs attention as of {b.asOf}, built on request from current records.{" "}
            {b.sinceReview
              ? `Changes are compared with the review by ${b.sinceReview.reviewedBy} at ${b.sinceReview.reviewedAt.toISOString().slice(0, 16).replace("T", " ")} UTC.`
              : "No review has been recorded yet, so changes since the last review cannot be shown."}
          </p>
        </div>
        <div className="no-print flex items-center gap-2">
          <PrintButton label="Print briefing" />
          {actor.guest ? null : (
            <form action={markBriefingReviewed}>
              <button
                type="submit"
                className="rounded-control bg-forest-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-forest-800"
              >
                Mark reviewed
              </button>
            </form>
          )}
        </div>
      </header>
      {b.items.length === 0 ? (
        <p className="rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
          Nothing needs attention.
        </p>
      ) : (
        <ol className="divide-y divide-line rounded-panel border border-line bg-surface">
          {b.items.map((i, n) => (
            <li key={`${i.kind}-${n}`} className="flex flex-wrap items-start gap-3 px-4 py-3">
              <StatusBadge severity={i.tone} className="mt-0.5 shrink-0">
                {KIND[i.kind]}
              </StatusBadge>
              <div className="min-w-0 flex-1">
                <Link
                  href={i.href}
                  className="font-semibold text-forest-900 underline underline-offset-2"
                >
                  {i.title}
                </Link>
                <p className="text-sm text-slate-600">{i.detail}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 text-xs text-slate-600">
        The briefing is generated when you open it. LASTMILE does not run scheduled monitoring in
        the background.
      </p>
    </>
  );
}
