import { toCsv } from "@/lib/csv";
import { getSession } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { loadNetworkSnapshot } from "@/server/analytics/network";

export const dynamic = "force-dynamic";

/** CSV exports for the signed-in user's workspace. Cells are escaped against spreadsheet formula injection. */
export async function GET(_: Request, { params }: { params: Promise<{ dataset: string }> }) {
  const { actor } = await getSession();
  if (!actor) return new Response("Unauthorized", { status: 401 });
  if (actor.guest) return new Response("Not available to guests", { status: 403 });
  const { dataset } = await params;
  const pool = getPool();
  let csv: string;
  if (dataset === "inventory.csv") {
    const { rows } = await pool.query(
      `SELECT f.code, f.name, m.code AS medicine, m.name AS medicine_name, m.strength, m.unit, b.batch_number, b.expiry_date, b.status, b.on_hand, b.reserved, b.quarantined
         FROM inventory_batch b JOIN facility f ON f.id = b.facility_id JOIN medicine m ON m.id = b.medicine_id
        WHERE f.workspace = $1 AND b.on_hand > 0 ORDER BY f.code, m.code, b.expiry_date`,
      [actor.workspace],
    );
    csv = toCsv(
      [
        "facility_code",
        "facility_name",
        "medicine_code",
        "medicine_name",
        "strength",
        "unit",
        "batch_number",
        "expiry_date",
        "status",
        "on_hand",
        "reserved",
        "quarantined",
      ],
      rows.map((r) => [
        r.code,
        r.name,
        r.medicine,
        r.medicine_name,
        r.strength,
        r.unit,
        r.batch_number,
        r.expiry_date,
        r.status,
        r.on_hand,
        r.reserved,
        r.quarantined,
      ]),
    );
  } else if (dataset === "forecast.csv") {
    const s = await loadNetworkSnapshot(pool, { workspace: actor.workspace });
    csv = toCsv(
      [
        "as_of",
        "facility_code",
        "medicine_code",
        "tier",
        "severity",
        "usable_stock",
        "daily_demand",
        "evidence",
        "expected_stockout_days",
        "pessimistic_stockout_days",
        "safety_stock",
        "reorder_point",
        "policy_version",
      ],
      s.pairs.map((p) => {
        const a = p.assessment;
        return [
          s.asOf,
          p.facility.code,
          p.medicine.code,
          p.medicine.tier,
          a.severity,
          a.stock.usable,
          a.demand.dailyDemand?.toFixed(2) ?? "",
          a.demand.evidence,
          a.stockoutInDays?.toFixed(1) ?? "",
          a.pessimisticStockoutInDays?.toFixed(1) ?? "",
          a.safetyStock?.toFixed(0) ?? "",
          a.reorderPoint?.toFixed(0) ?? "",
          a.policyVersion,
        ];
      }),
    );
  } else if (dataset === "transfers.csv") {
    const { rows } = await pool.query(
      `SELECT o.seq, o.status, m.code AS medicine, d.code AS donor, r.code AS recipient, o.quantity, o.created_at, o.decided_at, o.dispatched_at,
              coalesce(sum(l.dispatched_quantity),0)::int AS dispatched, coalesce(sum(l.received_quantity),0)::int AS received, coalesce(sum(l.lost_quantity),0)::int AS lost
         FROM transfer_order o JOIN medicine m ON m.id = o.medicine_id JOIN facility d ON d.id = o.donor_facility_id JOIN facility r ON r.id = o.recipient_facility_id
         LEFT JOIN transfer_line l ON l.transfer_id = o.id
        WHERE o.workspace = $1 GROUP BY o.id, m.code, d.code, r.code ORDER BY o.seq`,
      [actor.workspace],
    );
    csv = toCsv(
      [
        "transfer",
        "status",
        "medicine_code",
        "donor_code",
        "recipient_code",
        "planned",
        "dispatched",
        "received",
        "lost",
        "submitted_at",
        "decided_at",
        "dispatched_at",
      ],
      rows.map((r) => [
        r.seq,
        r.status,
        r.medicine,
        r.donor,
        r.recipient,
        r.quantity,
        r.dispatched,
        r.received,
        r.lost,
        r.created_at,
        r.decided_at,
        r.dispatched_at,
      ]),
    );
  } else {
    return new Response("Not found", { status: 404 });
  }
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="lastmile-${actor.workspace}-${dataset}"`,
      "cache-control": "no-store",
    },
  });
}
