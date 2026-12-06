import type { Pool, PoolClient } from "pg";
import { can, type Actor } from "../auth/permissions";
import { recordOpeningStock, openingStockSchema } from "../inventory/operations";
import {
  createFacility,
  createMedicine,
  createRoute,
  createSupplier,
  createSupplierItem,
  facilitySchema,
  medicineSchema,
  supplierSchema,
} from "../network/master-data";
import type { ImportKind } from "./contracts";

/*
 * Validation and application of master-data and opening-stock files. Every row is resolved
 * against the actor's workspace. A row that matches an existing record exactly is skipped; a row
 * that differs from an existing record is an error, because imports never overwrite master data.
 */

export type MasterKind = Extract<
  ImportKind,
  "facilities" | "medicines" | "suppliers" | "supplier_items" | "routes" | "opening_stock"
>;
export const MASTER_KINDS: MasterKind[] = [
  "facilities",
  "medicines",
  "suppliers",
  "supplier_items",
  "routes",
  "opening_stock",
];

export interface RowError {
  line: number;
  message: string;
}

export interface MasterRow {
  line: number;
  action: "insert" | "same";
  /** The row as read, for the preview. */
  cells: string[];
  data: Record<string, unknown>;
}

const blank = (s: string | undefined) => s === undefined || s.trim() === "";
const num = (s: string | undefined) => (blank(s) ? null : Number(s));
function yesNo(s: string | undefined): boolean | undefined {
  const v = (s ?? "").trim().toLowerCase();
  if (["yes", "y", "true", "1"].includes(v)) return true;
  if (["no", "n", "false", "0"].includes(v)) return false;
  return undefined;
}
const sameNum = (a: unknown, b: number | null | undefined) =>
  (a === null || a === undefined ? null : Number(a)) === (b ?? null);

function issues(e: { issues: { path: PropertyKey[]; message: string }[] }): string {
  return e.issues
    .map((i) => (i.path.length ? `${String(i.path[0])}: ` : "") + i.message)
    .join("; ");
}

export async function validateMasterRows(
  pool: Pool,
  actor: Actor,
  kind: MasterKind,
  body: string[][],
  asOf: string,
): Promise<{ rows: MasterRow[]; errors: RowError[] }> {
  const ws = actor.workspace;
  const errors: RowError[] = [];
  const rows: MasterRow[] = [];
  const seen = new Set<string>();
  const once = (line: number, k: string) => {
    if (seen.has(k)) {
      errors.push({ line, message: "Duplicate of an earlier row in this file" });
      return false;
    }
    seen.add(k);
    return true;
  };

  const facilities = await pool.query(
    "SELECT id, code, name, type, timezone, x_coord, y_coord, active FROM facility WHERE workspace = $1",
    [ws],
  );
  const fByCode = new Map(facilities.rows.map((f) => [f.code as string, f]));
  const medicines = await pool.query(
    "SELECT id, code, name, substance, strength, form, unit, criticality_tier, storage_class, active FROM medicine WHERE workspace = $1",
    [ws],
  );
  const mByCode = new Map(medicines.rows.map((m) => [m.code as string, m]));

  if (kind === "facilities") {
    body.forEach((raw, i) => {
      const line = i + 2;
      const c = raw.map((x) => x.trim());
      const r = facilitySchema.safeParse({
        code: c[0],
        name: c[1],
        type: c[2],
        timezone: blank(c[3]) ? "UTC" : c[3],
        x: num(c[4]),
        y: num(c[5]),
      });
      if (!r.success) return errors.push({ line, message: issues(r.error) });
      if (!once(line, r.data.code)) return;
      const prior = fByCode.get(r.data.code);
      if (prior) {
        const same =
          prior.name === r.data.name &&
          prior.type === r.data.type &&
          prior.timezone === r.data.timezone &&
          sameNum(prior.x_coord, r.data.x) &&
          sameNum(prior.y_coord, r.data.y);
        if (!same)
          return errors.push({
            line,
            message: `Facility "${r.data.code}" already exists with different details; edit it in Admin instead`,
          });
      }
      rows.push({ line, action: prior ? "same" : "insert", cells: c, data: r.data });
    });
  } else if (kind === "medicines") {
    body.forEach((raw, i) => {
      const line = i + 2;
      const c = raw.map((x) => x.trim());
      const r = medicineSchema.safeParse({
        code: c[0],
        name: c[1],
        substance: c[2],
        strength: c[3],
        form: c[4],
        unit: c[5],
        tier: c[6],
        storage: c[7],
      });
      if (!r.success) return errors.push({ line, message: issues(r.error) });
      if (!once(line, r.data.code)) return;
      const prior = mByCode.get(r.data.code);
      if (prior) {
        const same =
          prior.name === r.data.name &&
          prior.substance === r.data.substance &&
          prior.strength === r.data.strength &&
          prior.form === r.data.form &&
          prior.unit === r.data.unit &&
          prior.criticality_tier === r.data.tier &&
          prior.storage_class === r.data.storage;
        if (!same)
          return errors.push({
            line,
            message: `Medicine "${r.data.code}" already exists with different details; edit it in Admin instead`,
          });
      }
      rows.push({ line, action: prior ? "same" : "insert", cells: c, data: r.data });
    });
  } else if (kind === "suppliers") {
    const existing = await pool.query("SELECT code, name FROM supplier WHERE workspace = $1", [ws]);
    const sByCode = new Map(existing.rows.map((s) => [s.code as string, s]));
    body.forEach((raw, i) => {
      const line = i + 2;
      const c = raw.map((x) => x.trim());
      const r = supplierSchema.safeParse({ code: c[0], name: c[1] });
      if (!r.success) return errors.push({ line, message: issues(r.error) });
      if (!once(line, r.data.code)) return;
      const prior = sByCode.get(r.data.code);
      if (prior && prior.name !== r.data.name)
        return errors.push({
          line,
          message: `Supplier "${r.data.code}" already exists with a different name; edit it in Admin instead`,
        });
      rows.push({ line, action: prior ? "same" : "insert", cells: c, data: r.data });
    });
  } else if (kind === "supplier_items") {
    const sup = await pool.query("SELECT id, code FROM supplier WHERE workspace = $1", [ws]);
    const sByCode = new Map(sup.rows.map((s) => [s.code as string, s.id as string]));
    const items = await pool.query(
      `SELECT si.supplier_id, si.medicine_id, si.lead_time_days, si.unit_cost FROM supplier_item si
         JOIN supplier s ON s.id = si.supplier_id WHERE s.workspace = $1`,
      [ws],
    );
    const have = new Map(items.rows.map((r) => [`${r.supplier_id}|${r.medicine_id}`, r]));
    body.forEach((raw, i) => {
      const line = i + 2;
      const c = raw.map((x) => x.trim());
      const supplierId = sByCode.get(c[0] ?? "");
      const medicineId = mByCode.get(c[1] ?? "")?.id as string | undefined;
      if (!supplierId)
        return errors.push({
          line,
          message: `Unknown supplier code "${c[0]}"; import suppliers first`,
        });
      if (!medicineId)
        return errors.push({
          line,
          message: `Unknown medicine code "${c[1]}"; import medicines first`,
        });
      const lead = Number(c[2]);
      if (!Number.isInteger(lead) || lead < 1 || lead > 365)
        return errors.push({
          line,
          message: "lead_time_days must be a whole number from 1 to 365",
        });
      const cost = num(c[3]);
      if (cost !== null && (!Number.isFinite(cost) || cost < 0))
        return errors.push({
          line,
          message: "unit_cost must be a number of zero or more, or blank",
        });
      if (!once(line, `${supplierId}|${medicineId}`)) return;
      const prior = have.get(`${supplierId}|${medicineId}`);
      if (prior && (prior.lead_time_days !== lead || !sameNum(prior.unit_cost, cost)))
        return errors.push({
          line,
          message:
            "This supplier item already exists with a different lead time or price; edit it in Admin instead",
        });
      rows.push({
        line,
        action: prior ? "same" : "insert",
        cells: c,
        data: { supplierId, medicineId, leadTimeDays: lead, unitCost: cost },
      });
    });
  } else if (kind === "routes") {
    const routes = await pool.query(
      `SELECT r.from_facility_id, r.to_facility_id, r.travel_hours, r.transport_cost, r.cold_chain_capable, r.available, r.disruption_note
         FROM route r JOIN facility f ON f.id = r.from_facility_id WHERE f.workspace = $1`,
      [ws],
    );
    const have = new Map(routes.rows.map((r) => [`${r.from_facility_id}|${r.to_facility_id}`, r]));
    body.forEach((raw, i) => {
      const line = i + 2;
      const c = raw.map((x) => x.trim());
      const from = fByCode.get(c[0] ?? "")?.id as string | undefined;
      const to = fByCode.get(c[1] ?? "")?.id as string | undefined;
      if (!from)
        return errors.push({
          line,
          message: `Unknown facility code "${c[0]}"; import facilities first`,
        });
      if (!to)
        return errors.push({
          line,
          message: `Unknown facility code "${c[1]}"; import facilities first`,
        });
      if (from === to)
        return errors.push({ line, message: "A route must connect two different facilities" });
      const hours = Number(c[2]);
      if (!Number.isFinite(hours) || hours <= 0 || hours > 720)
        return errors.push({
          line,
          message: "travel_hours must be a number above 0 and at most 720",
        });
      const cost = num(c[3]);
      if (cost !== null && (!Number.isFinite(cost) || cost < 0))
        return errors.push({
          line,
          message: "transport_cost must be a number of zero or more, or blank",
        });
      const cold = yesNo(c[4]);
      const available = yesNo(c[5]);
      const both = yesNo(c[6]);
      if (cold === undefined || available === undefined || both === undefined)
        return errors.push({
          line,
          message: "cold_chain, available and both_directions must be yes or no",
        });
      const note = blank(c[7]) ? null : c[7]!.slice(0, 300);
      const legs = both ? [`${from}|${to}`, `${to}|${from}`] : [`${from}|${to}`];
      for (const leg of legs) if (!once(line, leg)) return;
      const legActions: ("insert" | "same")[] = [];
      for (const leg of legs) {
        const prior = have.get(leg);
        if (!prior) {
          legActions.push("insert");
          continue;
        }
        const same =
          Number(prior.travel_hours) === hours &&
          sameNum(prior.transport_cost, cost) &&
          prior.cold_chain_capable === cold &&
          prior.available === available &&
          (prior.disruption_note ?? null) === note;
        if (!same)
          return errors.push({
            line,
            message:
              "A route between these facilities already exists with different details; edit it in Admin instead",
          });
        legActions.push("same");
      }
      rows.push({
        line,
        action: legActions.includes("insert") ? "insert" : "same",
        cells: c,
        data: {
          legs: legs.map((l, j) => ({
            from: l.split("|")[0],
            to: l.split("|")[1],
            action: legActions[j],
          })),
          travelHours: hours,
          transportCost: cost,
          coldChain: cold,
          available,
          note,
        },
      });
    });
  } else {
    const batches = await pool.query(
      `SELECT b.id, b.facility_id, b.medicine_id, b.batch_number, b.expiry_date,
              (SELECT sum(quantity_delta)::int FROM inventory_movement m WHERE m.batch_id = b.id AND m.kind = 'opening') AS opening
         FROM inventory_batch b JOIN facility f ON f.id = b.facility_id WHERE f.workspace = $1`,
      [ws],
    );
    const have = new Map(
      batches.rows.map((b) => [`${b.facility_id}|${b.medicine_id}|${b.batch_number}`, b]),
    );
    body.forEach((raw, i) => {
      const line = i + 2;
      const c = raw.map((x) => x.trim());
      const facility = fByCode.get(c[0] ?? "");
      const medicine = mByCode.get(c[1] ?? "");
      if (!facility)
        return errors.push({
          line,
          message: `Unknown facility code "${c[0]}"; import facilities first`,
        });
      if (!medicine)
        return errors.push({
          line,
          message: `Unknown medicine code "${c[1]}"; import medicines first`,
        });
      if (!facility.active) return errors.push({ line, message: `Facility "${c[0]}" is inactive` });
      if (!medicine.active) return errors.push({ line, message: `Medicine "${c[1]}" is inactive` });
      const quantity = Number(c[4]);
      const r = openingStockSchema.safeParse({
        facilityId: facility.id,
        medicineId: medicine.id,
        batchNumber: c[2],
        expiryDate: c[3],
        quantity,
        unitCost: num(c[5]),
        status: blank(c[6]) ? "active" : c[6]!.toLowerCase(),
      });
      if (!r.success) return errors.push({ line, message: issues(r.error) });
      if (!can(actor, "inventory.adjust", { facilityId: facility.id }))
        return errors.push({
          line,
          message: "You are not permitted to change records for this facility",
        });
      const k = `${facility.id}|${medicine.id}|${r.data.batchNumber}`;
      if (!once(line, k)) return;
      const prior = have.get(k);
      if (prior) {
        if (prior.expiry_date === r.data.expiryDate && prior.opening === r.data.quantity) {
          rows.push({ line, action: "same", cells: c, data: r.data });
          return;
        }
        return errors.push({
          line,
          message: `Batch "${r.data.batchNumber}" is already on record at ${c[0]}; correct it with a stock count instead`,
        });
      }
      rows.push({
        line,
        action: "insert",
        cells: c,
        data: { ...r.data, expiredWhenRecorded: r.data.expiryDate < asOf },
      });
    });
  }
  return { rows, errors };
}

/** Applies validated rows inside the caller's transaction. Returns the number of records created. */
export async function applyMasterRows(
  client: PoolClient,
  actor: Actor,
  kind: MasterKind,
  rows: MasterRow[],
  fileSha: string,
  asOf: string,
): Promise<{ applied: number; unchanged: number }> {
  let applied = 0;
  let unchanged = 0;
  for (const r of rows) {
    if (r.action === "same") {
      unchanged++;
      continue;
    }
    const d = r.data as never;
    switch (kind) {
      case "facilities":
        await createFacility(client, actor, d);
        break;
      case "medicines":
        await createMedicine(client, actor, d);
        break;
      case "suppliers":
        await createSupplier(client, actor, d);
        break;
      case "supplier_items":
        await createSupplierItem(client, actor, d);
        break;
      case "routes": {
        const data = r.data as {
          legs: { from: string; to: string; action: string }[];
          travelHours: number;
          transportCost: number | null;
          coldChain: boolean;
          available: boolean;
          note: string | null;
        };
        for (const leg of data.legs.filter((l) => l.action === "insert"))
          await createRoute(client, actor, {
            fromFacilityId: leg.from,
            toFacilityId: leg.to,
            travelHours: data.travelHours,
            transportCost: data.transportCost,
            coldChain: data.coldChain,
            available: data.available,
            note: data.note,
          });
        break;
      }
      case "opening_stock":
        await recordOpeningStock(client, actor, {
          ...(r.data as Record<string, unknown> as {
            facilityId: string;
            medicineId: string;
            batchNumber: string;
            expiryDate: string;
            quantity: number;
          }),
          idempotencyKey: `import:${fileSha}:${r.line}`,
          asOf,
          source: `Opening stock import (line ${r.line})`,
        });
        break;
    }
    applied++;
  }
  return { applied, unchanged };
}
