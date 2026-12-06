import type { Pool } from "pg";
import { addDays, diffDays } from "../../lib/dates";
import type { NetworkSnapshot } from "./network";

export interface HistoryPoint {
  day: string;
  quantity: number;
  status: "observed" | "censored";
}

export interface BatchDetail {
  id: number;
  batchNumber: string;
  expiryDate: string;
  status: string;
  onHand: number;
  reserved: number;
  quarantined: number;
  daysToExpiry: number;
}

export interface OrderDetail {
  id: number;
  poNumber: string;
  quantity: number;
  expectedOn: string;
  status: string;
  supplier: string;
}

export async function loadPairDetail(
  pool: Pool,
  args: { facilityId: string; medicineId: string; asOf: string; historyDays: number },
) {
  const since = addDays(args.asOf, -args.historyDays);
  const history = await pool.query<HistoryPoint>(
    `SELECT day, quantity, status FROM consumption_record
      WHERE facility_id = $1 AND medicine_id = $2 AND day >= $3::date ORDER BY day`,
    [args.facilityId, args.medicineId, since],
  );
  const batches = await pool.query<{
    id: number;
    batch_number: string;
    expiry_date: string;
    status: string;
    on_hand: number;
    reserved: number;
    quarantined: number;
    days_to_expiry: number;
  }>(
    `SELECT id, batch_number, expiry_date, status, on_hand, reserved, quarantined,
            (expiry_date - $3::date)::int AS days_to_expiry
       FROM inventory_batch WHERE facility_id = $1 AND medicine_id = $2 AND on_hand > 0
      ORDER BY expiry_date, id`,
    [args.facilityId, args.medicineId, args.asOf],
  );
  const orders = await pool.query<{
    id: number;
    po_number: string;
    quantity: number;
    expected_on: string;
    status: string;
    supplier: string;
  }>(
    `SELECT p.id, p.po_number, p.quantity, p.expected_on, p.status, s.name AS supplier
       FROM purchase_order p JOIN supplier s ON s.id = p.supplier_id
      WHERE p.facility_id = $1 AND p.medicine_id = $2 AND p.status IN ('confirmed','delayed')
      ORDER BY p.expected_on`,
    [args.facilityId, args.medicineId],
  );
  return {
    history: history.rows,
    batches: batches.rows.map<BatchDetail>((b) => ({
      id: b.id,
      batchNumber: b.batch_number,
      expiryDate: b.expiry_date,
      status: b.status,
      onHand: b.on_hand,
      reserved: b.reserved,
      quarantined: b.quarantined,
      daysToExpiry: b.days_to_expiry,
    })),
    orders: orders.rows.map<OrderDetail>((o) => ({
      id: o.id,
      poNumber: o.po_number,
      quantity: o.quantity,
      expectedOn: o.expected_on,
      status: o.status,
      supplier: o.supplier,
    })),
  };
}

/** The same detail read from a snapshot's records, for the in-memory guest network. */
export function pairDetailFromSnapshot(
  snapshot: NetworkSnapshot,
  args: { facilityId: string; medicineId: string; historyDays: number },
): Awaited<ReturnType<typeof loadPairDetail>> {
  const key = `${args.facilityId}|${args.medicineId}`;
  const since = addDays(snapshot.asOf, -args.historyDays);
  return {
    history: (snapshot.records.observations.get(key) ?? [])
      .filter((o) => o.day >= since)
      .map((o) => ({ day: o.day, quantity: o.quantity, status: o.status })),
    batches: (snapshot.batches.get(key) ?? [])
      .filter((b) => b.onHand > 0)
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.id - b.id)
      .map((b) => ({
        id: b.id,
        batchNumber: b.batchNumber ?? `#${b.id}`,
        expiryDate: b.expiryDate,
        status: b.status,
        onHand: b.onHand,
        reserved: b.reserved,
        quarantined: b.quarantined,
        daysToExpiry: diffDays(snapshot.asOf, b.expiryDate),
      })),
    orders: (snapshot.records.orders.get(key) ?? [])
      .filter((o) => o.status === "confirmed" || o.status === "delayed")
      .map((o) => ({
        id: o.id,
        poNumber: `PO-${o.id}`,
        quantity: o.quantity,
        expectedOn: o.expectedOn,
        status: o.status,
        supplier: "Simulated supplier",
      })),
  };
}
