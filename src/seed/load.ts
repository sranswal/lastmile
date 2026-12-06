import type { Pool, PoolClient } from "pg";
import { reconcileInventory } from "../server/inventory/service";
import { withTransaction } from "../server/inventory/tx";
import { generateNetwork, type SeedData } from "./generate";

export const SEED_WORKSPACE = "exploration";
const CHUNK = 4000;

export class SeedRefusedError extends Error {}

function chunks<T>(rows: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += CHUNK) out.push(rows.slice(i, i + CHUNK));
  return out;
}

async function insertAll(client: PoolClient, data: SeedData) {
  const facilityIds = new Map<string, string>();
  for (const f of data.facilities) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO facility (code, name, type, timezone, workspace, is_simulated, x_coord, y_coord, inventory_updated_at)
       VALUES ($1,$2,$3,'UTC',$4,true,$5,$6,$7) RETURNING id`,
      [f.code, f.name, f.type, SEED_WORKSPACE, f.x, f.y, f.inventoryUpdatedAt],
    );
    facilityIds.set(f.code, rows[0]!.id);
  }
  // Simulated figures carry a configured currency label so costs are never shown without a unit.
  await client.query(
    "INSERT INTO workspace_setting (workspace, currency) VALUES ($1,'USD') ON CONFLICT DO NOTHING",
    [SEED_WORKSPACE],
  );
  const medicineIds = new Map<string, string>();
  for (const m of data.medicines) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO medicine (workspace, code, name, substance, strength, form, unit, criticality_tier, storage_class)
       VALUES ($9,$1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [m.code, m.name, m.substance, m.strength, m.form, m.unit, m.tier, m.storage, SEED_WORKSPACE],
    );
    medicineIds.set(m.code, rows[0]!.id);
  }
  const supplierIds = new Map<string, string>();
  for (const s of data.suppliers) {
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO supplier (workspace, code, name, is_simulated) VALUES ($3,$1,$2,true) RETURNING id",
      [s.code, s.name, SEED_WORKSPACE],
    );
    supplierIds.set(s.code, rows[0]!.id);
  }
  for (const it of data.supplierItems) {
    await client.query(
      "INSERT INTO supplier_item (supplier_id, medicine_id, lead_time_days, unit_cost) VALUES ($1,$2,$3,$4)",
      [
        supplierIds.get(it.supplierCode),
        medicineIds.get(it.medicineCode),
        it.leadTimeDays,
        it.unitCost,
      ],
    );
  }
  for (const r of data.routes) {
    await client.query(
      `INSERT INTO route (from_facility_id, to_facility_id, travel_hours, transport_cost, cold_chain_capable, available, disruption_note)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        facilityIds.get(r.from),
        facilityIds.get(r.to),
        r.hours,
        r.cost,
        r.coldChain,
        r.available,
        r.note,
      ],
    );
  }

  // Batch balances are the sum of their ledger movements, so the two always reconcile.
  const onHand = new Map<string, number>();
  const bkey = (f: string, m: string, b: string) => `${f}|${m}|${b}`;
  for (const mv of data.movements) {
    const k = bkey(mv.facilityCode, mv.medicineCode, mv.batchNumber);
    onHand.set(k, (onHand.get(k) ?? 0) + mv.delta);
  }
  const batchIds = new Map<string, number>();
  for (const part of chunks(data.batches)) {
    const { rows } = await client.query<{
      id: number;
      facility_id: string;
      medicine_id: string;
      batch_number: string;
    }>(
      `INSERT INTO inventory_batch (facility_id, medicine_id, batch_number, expiry_date, status, unit_cost, on_hand)
       SELECT * FROM UNNEST($1::uuid[], $2::uuid[], $3::text[], $4::date[], $5::text[], $6::numeric[], $7::int[])
       RETURNING id, facility_id, medicine_id, batch_number`,
      [
        part.map((b) => facilityIds.get(b.facilityCode)),
        part.map((b) => medicineIds.get(b.medicineCode)),
        part.map((b) => b.batchNumber),
        part.map((b) => b.expiryDate),
        part.map((b) => b.status),
        part.map((b) => b.unitCost),
        part.map((b) => onHand.get(bkey(b.facilityCode, b.medicineCode, b.batchNumber)) ?? 0),
      ],
    );
    const facilityByUuid = new Map([...facilityIds].map(([code, id]) => [id, code]));
    const medicineByUuid = new Map([...medicineIds].map(([code, id]) => [id, code]));
    for (const r of rows) {
      batchIds.set(
        bkey(
          facilityByUuid.get(r.facility_id)!,
          medicineByUuid.get(r.medicine_id)!,
          r.batch_number,
        ),
        r.id,
      );
    }
  }

  let n = 0;
  for (const part of chunks(data.movements)) {
    await client.query(
      `INSERT INTO inventory_movement (batch_id, kind, quantity_delta, idempotency_key, reason, actor, created_at)
       SELECT * FROM UNNEST($1::bigint[], $2::text[], $3::int[], $4::text[], $5::text[], $6::text[], $7::timestamptz[])`,
      [
        part.map((m) => batchIds.get(bkey(m.facilityCode, m.medicineCode, m.batchNumber))),
        part.map((m) => m.kind),
        part.map((m) => m.delta),
        part.map(() => `seed:${++n}`),
        part.map(() => "Simulated data"),
        part.map(() => "seed"),
        part.map((m) => `${m.day}T12:00:00Z`),
      ],
    );
  }
  for (const part of chunks(data.consumption)) {
    await client.query(
      `INSERT INTO consumption_record (facility_id, medicine_id, day, quantity, status, source)
       SELECT *, 'dispensing' FROM UNNEST($1::uuid[], $2::uuid[], $3::date[], $4::int[], $5::text[])`,
      [
        part.map((c) => facilityIds.get(c.facilityCode)),
        part.map((c) => medicineIds.get(c.medicineCode)),
        part.map((c) => c.day),
        part.map((c) => c.quantity),
        part.map((c) => c.status),
      ],
    );
  }
  for (const po of data.purchaseOrders) {
    await client.query(
      `INSERT INTO purchase_order (po_number, facility_id, medicine_id, supplier_id, quantity, unit_cost, ordered_on, expected_on, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        po.poNumber,
        facilityIds.get(po.facilityCode),
        medicineIds.get(po.medicineCode),
        supplierIds.get(po.supplierCode),
        po.quantity,
        po.unitCost,
        po.orderedOn,
        po.expectedOn,
        po.status,
      ],
    );
  }
}

/**
 * Loads the simulated network. Never modifies or deletes existing rows: it refuses to run when
 * facilities already exist unless `allowExisting` is set, and even then only inserts new rows
 * (a code collision aborts the whole load).
 */
export async function loadSimulatedNetwork(
  pool: Pool,
  options: { seed: number; anchorDate: string; allowExisting?: boolean },
): Promise<{ facilities: number; batches: number; movements: number; consumptionRecords: number }> {
  const existing = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM facility");
  if (existing.rows[0]!.n > 0 && !options.allowExisting) {
    throw new SeedRefusedError(
      "Database already contains facilities. Refusing to seed. Use --allow-existing to add the simulated network alongside existing data.",
    );
  }
  const data = generateNetwork(options.seed, options.anchorDate);
  await withTransaction(pool, (client) => insertAll(client, data));
  const drift = await reconcileInventory(pool);
  if (drift.length > 0) throw new Error(`Seed produced ${drift.length} inventory drift entries`);
  return {
    facilities: data.facilities.length,
    batches: data.batches.length,
    movements: data.movements.length,
    consumptionRecords: data.consumption.length,
  };
}
