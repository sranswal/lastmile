import type { Pool } from "pg";

/* Read models for the administration pages. All are scoped to one workspace and include inactive records. */

export interface FacilityRow {
  id: string;
  code: string;
  name: string;
  type: string;
  timezone: string;
  x: number | null;
  y: number | null;
  active: boolean;
  isSimulated: boolean;
  onHand: number;
  routes: number;
  inventoryUpdatedAt: Date | null;
  /** Hours since the last inventory report, computed by the database clock. */
  inventoryAgeHours: number | null;
}

export async function listFacilities(pool: Pool, workspace: string): Promise<FacilityRow[]> {
  const { rows } = await pool.query(
    `SELECT f.id, f.code, f.name, f.type, f.timezone, f.x_coord::float8 AS x, f.y_coord::float8 AS y, f.active, f.is_simulated,
            f.inventory_updated_at, extract(epoch FROM now() - f.inventory_updated_at)::float8 / 3600 AS age_hours,
            (SELECT coalesce(sum(on_hand),0)::int FROM inventory_batch b WHERE b.facility_id = f.id) AS on_hand,
            (SELECT count(*)::int FROM route r WHERE r.from_facility_id = f.id OR r.to_facility_id = f.id) AS routes
       FROM facility f WHERE f.workspace = $1 ORDER BY f.active DESC, f.code`,
    [workspace],
  );
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    type: r.type,
    timezone: r.timezone,
    x: r.x,
    y: r.y,
    active: r.active,
    isSimulated: r.is_simulated,
    onHand: r.on_hand,
    routes: r.routes,
    inventoryUpdatedAt: r.inventory_updated_at,
    inventoryAgeHours: r.age_hours,
  }));
}

export interface MedicineRow {
  id: string;
  code: string;
  name: string;
  substance: string;
  strength: string;
  form: string;
  unit: string;
  tier: number;
  storage: "ambient" | "cold_chain";
  active: boolean;
  /** Stock, history, orders, or transfers refer to it, so its identity fields are locked. */
  inUse: boolean;
  suppliers: number;
}

export async function listMedicines(pool: Pool, workspace: string): Promise<MedicineRow[]> {
  const { rows } = await pool.query(
    `SELECT m.id, m.code, m.name, m.substance, m.strength, m.form, m.unit, m.criticality_tier, m.storage_class, m.active,
            (EXISTS (SELECT 1 FROM inventory_batch WHERE medicine_id = m.id)
              OR EXISTS (SELECT 1 FROM consumption_record WHERE medicine_id = m.id)
              OR EXISTS (SELECT 1 FROM purchase_order WHERE medicine_id = m.id)
              OR EXISTS (SELECT 1 FROM transfer_order WHERE medicine_id = m.id)) AS in_use,
            (SELECT count(*)::int FROM supplier_item si WHERE si.medicine_id = m.id AND si.active) AS suppliers
       FROM medicine m WHERE m.workspace = $1 ORDER BY m.active DESC, m.name, m.strength`,
    [workspace],
  );
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    substance: r.substance,
    strength: r.strength,
    form: r.form,
    unit: r.unit,
    tier: r.criticality_tier,
    storage: r.storage_class,
    active: r.active,
    inUse: r.in_use,
    suppliers: r.suppliers,
  }));
}

export interface SupplierRow {
  id: string;
  code: string;
  name: string;
  active: boolean;
  items: {
    id: number;
    medicineId: string;
    medicine: string;
    leadTimeDays: number;
    unitCost: number | null;
    active: boolean;
  }[];
}

export async function listSuppliers(pool: Pool, workspace: string): Promise<SupplierRow[]> {
  const { rows: suppliers } = await pool.query(
    "SELECT id, code, name, active FROM supplier WHERE workspace = $1 ORDER BY active DESC, name",
    [workspace],
  );
  const { rows: items } = await pool.query(
    `SELECT si.id, si.supplier_id, si.medicine_id, m.name || ' ' || m.strength || ' ' || m.form AS medicine,
            si.lead_time_days, si.unit_cost::float8 AS unit_cost, si.active
       FROM supplier_item si JOIN supplier s ON s.id = si.supplier_id JOIN medicine m ON m.id = si.medicine_id
      WHERE s.workspace = $1 ORDER BY m.name`,
    [workspace],
  );
  return suppliers.map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    active: s.active,
    items: items
      .filter((i) => i.supplier_id === s.id)
      .map((i) => ({
        id: i.id,
        medicineId: i.medicine_id,
        medicine: i.medicine,
        leadTimeDays: i.lead_time_days,
        unitCost: i.unit_cost,
        active: i.active,
      })),
  }));
}

export interface RouteRow {
  id: number;
  from: { id: string; code: string; name: string };
  to: { id: string; code: string; name: string };
  travelHours: number;
  transportCost: number | null;
  coldChain: boolean;
  available: boolean;
  note: string | null;
}

export async function listRoutes(pool: Pool, workspace: string): Promise<RouteRow[]> {
  const { rows } = await pool.query(
    `SELECT r.id, a.id AS a_id, a.code AS a_code, a.name AS a_name, b.id AS b_id, b.code AS b_code, b.name AS b_name,
            r.travel_hours::float8 AS travel_hours, r.transport_cost::float8 AS transport_cost, r.cold_chain_capable, r.available, r.disruption_note
       FROM route r JOIN facility a ON a.id = r.from_facility_id JOIN facility b ON b.id = r.to_facility_id
      WHERE a.workspace = $1 ORDER BY a.code, b.code`,
    [workspace],
  );
  return rows.map((r) => ({
    id: r.id,
    from: { id: r.a_id, code: r.a_code, name: r.a_name },
    to: { id: r.b_id, code: r.b_code, name: r.b_name },
    travelHours: r.travel_hours,
    transportCost: r.transport_cost,
    coldChain: r.cold_chain_capable,
    available: r.available,
    note: r.disruption_note,
  }));
}

export interface BatchRow {
  id: number;
  medicineId: string;
  medicine: string;
  unit: string;
  batchNumber: string;
  expiryDate: string;
  status: string;
  onHand: number;
  reserved: number;
  quarantined: number;
  unitCost: number | null;
}

export async function listBatches(
  pool: Pool,
  workspace: string,
  facilityId: string,
  options: { includeEmpty?: boolean } = {},
): Promise<BatchRow[]> {
  const { rows } = await pool.query(
    `SELECT b.id, b.medicine_id, m.name || ' ' || m.strength AS medicine, m.unit, b.batch_number, b.expiry_date, b.status,
            b.on_hand, b.reserved, b.quarantined, b.unit_cost::float8 AS unit_cost
       FROM inventory_batch b JOIN facility f ON f.id = b.facility_id JOIN medicine m ON m.id = b.medicine_id
      WHERE f.workspace = $1 AND f.id = $2 AND ($3::boolean OR b.on_hand > 0)
      ORDER BY m.name, b.expiry_date, b.id`,
    [workspace, facilityId, options.includeEmpty ?? false],
  );
  return rows.map((r) => ({
    id: r.id,
    medicineId: r.medicine_id,
    medicine: r.medicine,
    unit: r.unit,
    batchNumber: r.batch_number,
    expiryDate: r.expiry_date,
    status: r.status,
    onHand: r.on_hand,
    reserved: r.reserved,
    quarantined: r.quarantined,
    unitCost: r.unit_cost,
  }));
}

export interface BatchHistory {
  batch: BatchRow & { facility: { id: string; code: string; name: string } };
  movements: {
    id: number;
    kind: string;
    delta: number;
    reason: string | null;
    actor: string;
    at: Date;
  }[];
  audit: { id: number; at: Date; actor: string; action: string; detail: unknown }[];
}

export async function loadBatchHistory(
  pool: Pool,
  workspace: string,
  batchId: number,
): Promise<BatchHistory | null> {
  const { rows } = await pool.query(
    `SELECT b.id, b.medicine_id, m.name || ' ' || m.strength AS medicine, m.unit, b.batch_number, b.expiry_date, b.status,
            b.on_hand, b.reserved, b.quarantined, b.unit_cost::float8 AS unit_cost, f.id AS f_id, f.code AS f_code, f.name AS f_name
       FROM inventory_batch b JOIN facility f ON f.id = b.facility_id JOIN medicine m ON m.id = b.medicine_id
      WHERE b.id = $1 AND f.workspace = $2`,
    [batchId, workspace],
  );
  const r = rows[0];
  if (!r) return null;
  const movements = await pool.query(
    "SELECT id, kind, quantity_delta, reason, actor, created_at FROM inventory_movement WHERE batch_id = $1 ORDER BY id DESC LIMIT 500",
    [batchId],
  );
  const audit = await pool.query(
    `SELECT id, at, actor_label, action, detail FROM audit_event
      WHERE entity_type = 'inventory_batch' AND entity_id = $1 AND workspace = $2 ORDER BY id DESC LIMIT 200`,
    [String(batchId), workspace],
  );
  return {
    batch: {
      id: r.id,
      medicineId: r.medicine_id,
      medicine: r.medicine,
      unit: r.unit,
      batchNumber: r.batch_number,
      expiryDate: r.expiry_date,
      status: r.status,
      onHand: r.on_hand,
      reserved: r.reserved,
      quarantined: r.quarantined,
      unitCost: r.unit_cost,
      facility: { id: r.f_id, code: r.f_code, name: r.f_name },
    },
    movements: movements.rows.map((m) => ({
      id: m.id,
      kind: m.kind,
      delta: m.quantity_delta,
      reason: m.reason,
      actor: m.actor,
      at: m.created_at,
    })),
    audit: audit.rows.map((a) => ({
      id: a.id,
      at: a.at,
      actor: a.actor_label,
      action: a.action,
      detail: a.detail,
    })),
  };
}

/** Recent master-data and inventory audit events for the workspace. */
export async function recentAdminAudit(pool: Pool, workspace: string, limit = 25) {
  const { rows } = await pool.query(
    `SELECT id, at, actor_label, action, entity_type, entity_id FROM audit_event
      WHERE workspace = $1 AND entity_type IN ('facility','medicine','supplier','supplier_item','route','workspace_setting','inventory_batch','consumption_record','data_import')
      ORDER BY id DESC LIMIT $2`,
    [workspace, limit],
  );
  return rows.map((r) => ({
    id: r.id as number,
    at: r.at as Date,
    actor: r.actor_label as string,
    action: r.action as string,
    entityType: r.entity_type as string,
    entityId: r.entity_id as string,
  }));
}
