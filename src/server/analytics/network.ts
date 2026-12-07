import type { Pool } from "pg";
import {
  assessStockout,
  type Assessment,
  type BatchRecord,
  type OrderRecord,
} from "../../domain/assess";
import type { Observation } from "../../domain/demand";
import { DEFAULT_POLICY, type Policy, type Tier } from "../../domain/policy";
import type { SupplierOption } from "../../domain/procurement";
import type { RouteRecord } from "../../domain/redistribution";
import { addDays, todayUtc } from "../../lib/dates";
import { loadActivePolicy } from "../policy/service";

export interface FacilityInfo {
  id: string;
  code: string;
  name: string;
  type: string;
  x: number | null;
  y: number | null;
  inventoryUpdatedAt: Date | null;
}

export interface MedicineInfo {
  id: string;
  code: string;
  name: string;
  substance: string;
  strength: string;
  form: string;
  unit: string;
  tier: Tier;
  storage: "ambient" | "cold_chain";
}

export interface PairAssessment {
  facility: FacilityInfo;
  medicine: MedicineInfo;
  assessment: Assessment;
}

export interface NetworkSnapshot {
  workspace: string;
  asOf: string;
  generatedAt: Date;
  policyVersion: string;
  /** The policy every figure in this snapshot was computed with. */
  policy: Policy;
  facilities: FacilityInfo[];
  medicines: MedicineInfo[];
  pairs: PairAssessment[];
  /** Batch records keyed by acilityId|medicineId. Server-side only. */
  batches: Map<string, BatchRecord[]>;
  routes: RouteRecord[];
  /** Supplier options by medicine id. */
  suppliers: Map<string, SupplierOption[]>;
  /** Units on purchase orders awaiting confirmation, keyed by `facilityId|medicineId`. Not supply. */
  requestedUnits: Map<string, number>;
  /** The records this snapshot was computed from. */
  records: NetworkRecords;
}

/** The fixed evaluation time of a synthetic workspace, or null for the live clock. */
export async function workspaceReferenceTime(pool: Pool, workspace: string): Promise<Date | null> {
  const { rows } = await pool.query<{ reference_at: Date | null }>(
    "SELECT reference_at FROM workspace_setting WHERE workspace = $1",
    [workspace],
  );
  return rows[0]?.reference_at ?? null;
}

/**
 * Computes a fresh assessment for every facility-medicine pair in a workspace.
 * Pure read: it never writes. Results are derived on demand from current records.
 */
export async function loadNetworkSnapshot(
  pool: Pool,
  options: { workspace: string; now?: Date; policy?: Policy },
): Promise<NetworkSnapshot> {
  // A synthetic dataset is evaluated as of the time it describes (workspace_setting.reference_at,
  // allowed only for the exploration workspace); every other workspace uses the current clock.
  const now = options.now ?? (await workspaceReferenceTime(pool, options.workspace)) ?? new Date();
  // The workspace's active policy version unless the caller supplies one (for example a rerun).
  const policy = options.policy ?? (await loadActivePolicy(pool, options.workspace));
  const asOf = todayUtc(now);
  const since = addDays(asOf, -policy.historyWindowDays);

  const facilityRows = await pool.query<{
    id: string;
    code: string;
    name: string;
    type: string;
    x_coord: string | null;
    y_coord: string | null;
    inventory_updated_at: Date | null;
  }>(
    "SELECT id, code, name, type, x_coord, y_coord, inventory_updated_at FROM facility WHERE workspace = $1 AND active ORDER BY code",
    [options.workspace],
  );
  const facilities: FacilityInfo[] = facilityRows.rows.map((f) => ({
    id: f.id,
    code: f.code,
    name: f.name,
    type: f.type,
    x: f.x_coord === null ? null : Number(f.x_coord),
    y: f.y_coord === null ? null : Number(f.y_coord),
    inventoryUpdatedAt: f.inventory_updated_at,
  }));
  const facilityIds = facilities.map((f) => f.id);

  const medicineRows = await pool.query<{
    id: string;
    code: string;
    name: string;
    substance: string;
    strength: string;
    form: string;
    unit: string;
    criticality_tier: number;
    storage_class: "ambient" | "cold_chain";
  }>(
    "SELECT id, code, name, substance, strength, form, unit, criticality_tier, storage_class FROM medicine WHERE workspace = $1 AND active ORDER BY code",
    [options.workspace],
  );
  const medicines: MedicineInfo[] = medicineRows.rows.map((m) => ({
    id: m.id,
    code: m.code,
    name: m.name,
    substance: m.substance,
    strength: m.strength,
    form: m.form,
    unit: m.unit,
    tier: m.criticality_tier as Tier,
    storage: m.storage_class,
  }));

  const batchRows = await pool.query<{
    id: number;
    batch_number: string;
    unit_cost: number | null;
    facility_id: string;
    medicine_id: string;
    expiry_date: string;
    status: BatchRecord["status"];
    on_hand: number;
    reserved: number;
    quarantined: number;
  }>(
    `SELECT id, facility_id, medicine_id, batch_number, unit_cost::float8 AS unit_cost, expiry_date, status, on_hand, reserved, quarantined
       FROM inventory_batch WHERE facility_id = ANY($1::uuid[])`,
    [facilityIds],
  );
  const routeRows = await pool.query<{
    from_facility_id: string;
    to_facility_id: string;
    travel_hours: string;
    transport_cost: string | null;
    cold_chain_capable: boolean;
    available: boolean;
    disruption_note: string | null;
  }>(
    `SELECT from_facility_id, to_facility_id, travel_hours, transport_cost, cold_chain_capable, available, disruption_note
       FROM route WHERE from_facility_id = ANY($1::uuid[]) AND to_facility_id = ANY($1::uuid[])`,
    [facilityIds],
  );
  const routes: RouteRecord[] = routeRows.rows.map((r) => ({
    fromFacilityId: r.from_facility_id,
    toFacilityId: r.to_facility_id,
    hours: Number(r.travel_hours),
    cost: r.transport_cost === null ? null : Number(r.transport_cost),
    coldChain: r.cold_chain_capable,
    available: r.available,
    note: r.disruption_note,
  }));
  const consumptionRows = await pool.query<{
    facility_id: string;
    medicine_id: string;
    day: string;
    quantity: number;
    status: "observed" | "censored";
  }>(
    `SELECT facility_id, medicine_id, day, quantity, status FROM consumption_record
      WHERE facility_id = ANY($1::uuid[]) AND day >= $2::date`,
    [facilityIds, since],
  );
  const orderRows = await pool.query<{
    id: number;
    facility_id: string;
    medicine_id: string;
    quantity: number;
    expected_on: string;
    status: OrderRecord["status"];
  }>(
    // Only the undelivered remainder of an order is incoming supply.
    `SELECT id, facility_id, medicine_id, (quantity - received_quantity) AS quantity, expected_on, status FROM purchase_order
      WHERE facility_id = ANY($1::uuid[]) AND status IN ('confirmed','delayed') AND quantity > received_quantity`,
    [facilityIds],
  );
  const requestedRows = await pool.query<{
    facility_id: string;
    medicine_id: string;
    units: number;
  }>(
    `SELECT facility_id, medicine_id, sum(quantity)::int AS units FROM purchase_order
      WHERE facility_id = ANY($1::uuid[]) AND status = 'requested' GROUP BY facility_id, medicine_id`,
    [facilityIds],
  );
  const requestedUnits = new Map(
    requestedRows.rows.map((r) => [`${r.facility_id}|${r.medicine_id}`, r.units]),
  );
  const supplierRows = await pool.query<{
    medicine_id: string;
    supplier_id: string;
    name: string;
    lead_time_days: number;
    unit_cost: number | null;
  }>(
    `SELECT si.medicine_id, s.id AS supplier_id, s.name, si.lead_time_days, si.unit_cost::float8 AS unit_cost
       FROM supplier_item si JOIN supplier s ON s.id = si.supplier_id
      WHERE s.workspace = $1 AND s.active AND si.active ORDER BY s.name`,
    [options.workspace],
  );
  const suppliers = new Map<string, SupplierOption[]>();
  for (const s of supplierRows.rows) {
    (suppliers.get(s.medicine_id) ?? suppliers.set(s.medicine_id, []).get(s.medicine_id)!).push({
      supplierId: s.supplier_id,
      supplierName: s.name,
      leadTimeDays: s.lead_time_days,
      unitCost: s.unit_cost,
    });
  }
  const leadRows = await pool.query<{ medicine_id: string; lead: number }>(
    `SELECT si.medicine_id, min(si.lead_time_days)::int AS lead FROM supplier_item si JOIN supplier s ON s.id = si.supplier_id
      WHERE s.workspace = $1 AND s.active AND si.active GROUP BY si.medicine_id`,
    [options.workspace],
  );
  const leadByMedicine = new Map(leadRows.rows.map((r) => [r.medicine_id, r.lead]));

  // Approved transfers count as incoming supply for the recipient: everything still reserved,
  // plus dispatched units not yet received or declared lost. Proposals do not exist as rows.
  const transferRows = await pool.query<{
    id: string;
    recipient_facility_id: string;
    medicine_id: string;
    outstanding: number;
    expected_on: string;
  }>(
    `SELECT o.id, o.recipient_facility_id, o.medicine_id,
            sum(CASE WHEN o.status = 'reserved' THEN l.quantity
                     ELSE l.dispatched_quantity - l.received_quantity - l.lost_quantity END)::int AS outstanding,
            (o.expected_arrival AT TIME ZONE 'UTC')::date::text AS expected_on
       FROM transfer_order o JOIN transfer_line l ON l.transfer_id = o.id
      WHERE o.workspace = $1 AND o.status IN ('reserved','dispatched','in_transit')
      GROUP BY o.id`,
    [options.workspace],
  );
  const incomingTransfers = new Map<
    string,
    { id: string; quantity: number; expectedOn: string }[]
  >();
  for (const r of transferRows.rows) {
    const k = `${r.recipient_facility_id}|${r.medicine_id}`;
    (incomingTransfers.get(k) ?? incomingTransfers.set(k, []).get(k)!).push({
      id: r.id,
      quantity: r.outstanding,
      expectedOn: r.expected_on,
    });
  }

  const key = (f: string, m: string) => `${f}|${m}`;
  const batches = new Map<string, BatchRecord[]>();
  for (const b of batchRows.rows) {
    const k = key(b.facility_id, b.medicine_id);
    (batches.get(k) ?? batches.set(k, []).get(k)!).push({
      id: b.id,
      batchNumber: b.batch_number,
      unitCost: b.unit_cost,
      expiryDate: b.expiry_date,
      status: b.status,
      onHand: b.on_hand,
      reserved: b.reserved,
      quarantined: b.quarantined,
    });
  }
  const observations = new Map<string, Observation[]>();
  for (const c of consumptionRows.rows) {
    const k = key(c.facility_id, c.medicine_id);
    (observations.get(k) ?? observations.set(k, []).get(k)!).push({
      day: c.day,
      quantity: c.quantity,
      status: c.status,
    });
  }
  const orders = new Map<string, OrderRecord[]>();
  for (const o of orderRows.rows) {
    const k = key(o.facility_id, o.medicine_id);
    (orders.get(k) ?? orders.set(k, []).get(k)!).push({
      id: o.id,
      quantity: o.quantity,
      expectedOn: o.expected_on,
      status: o.status,
    });
  }

  const records: NetworkRecords = {
    workspace: options.workspace,
    asOf,
    now,
    facilities,
    medicines,
    batches,
    observations,
    orders,
    incomingTransfers,
    leadByMedicine,
    routes,
    suppliers,
    requestedUnits,
  };
  return assessRecords(records, policy);
}

/** The raw records behind a snapshot. Simulations copy and modify these, never the database. */
export interface NetworkRecords {
  workspace: string;
  asOf: string;
  now: Date;
  facilities: FacilityInfo[];
  medicines: MedicineInfo[];
  batches: Map<string, BatchRecord[]>;
  observations: Map<string, Observation[]>;
  orders: Map<string, OrderRecord[]>;
  incomingTransfers: Map<string, { id: string; quantity: number; expectedOn: string }[]>;
  leadByMedicine: Map<string, number>;
  routes: RouteRecord[];
  suppliers: Map<string, SupplierOption[]>;
  requestedUnits: Map<string, number>;
}

/** Runs the forecasting engine over a set of records. Pure. */
export function assessRecords(r: NetworkRecords, policy: Policy = DEFAULT_POLICY): NetworkSnapshot {
  const key = (f: string, m: string) => `${f}|${m}`;
  const pairs: PairAssessment[] = [];
  for (const facility of r.facilities) {
    for (const medicine of r.medicines) {
      const k = key(facility.id, medicine.id);
      if (!r.batches.has(k) && !r.observations.has(k)) continue;
      const assessment = assessStockout({
        asOf: r.asOf,
        now: r.now,
        tier: medicine.tier,
        observations: r.observations.get(k) ?? [],
        batches: r.batches.get(k) ?? [],
        orders: r.orders.get(k) ?? [],
        incomingTransfers: r.incomingTransfers.get(k) ?? [],
        leadTimeDays: r.leadByMedicine.get(medicine.id) ?? null,
        inventoryUpdatedAt: facility.inventoryUpdatedAt,
        policy,
      });
      pairs.push({ facility, medicine, assessment });
    }
  }
  return {
    workspace: r.workspace,
    asOf: r.asOf,
    generatedAt: r.now,
    policyVersion: policy.version,
    policy,
    facilities: r.facilities,
    medicines: r.medicines,
    pairs,
    batches: r.batches,
    routes: r.routes,
    suppliers: r.suppliers,
    requestedUnits: r.requestedUnits,
    records: r,
  };
}
