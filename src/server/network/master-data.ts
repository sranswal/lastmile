import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { recordAudit } from "../auth/audit";
import { assertCan, type Actor } from "../auth/permissions";
import { withTransaction } from "../inventory/tx";

/*
 * Network master data: facilities, the medicine catalogue, suppliers, supplier items, routes, and
 * workspace settings. Every mutation is validated here, checked against the actor's workspace and
 * role, and audited in the same transaction. Nothing is deleted: records that other records depend
 * on are deactivated instead, and the database refuses links across workspaces.
 */

export class MasterDataError extends Error {
  constructor(
    readonly code: "INVALID_INPUT" | "DUPLICATE" | "NOT_FOUND" | "IN_USE" | "LOCKED",
    message: string,
  ) {
    super(message);
    this.name = "MasterDataError";
  }
}

export const FACILITY_TYPES = [
  "tertiary_hospital",
  "district_hospital",
  "sub_district_hospital",
  "community_health_centre",
  "primary_health_centre",
  "regional_warehouse",
] as const;

const trimmed = (max: number) => z.string().trim().min(1).max(max);

/** Codes are short, stable identifiers used in files and links. */
export const codeSchema = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/,
    "Code must be 1-40 letters, digits, dot, dash or underscore, starting with a letter or digit",
  );

function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const coord = z.number().min(0).max(100).nullable().optional();

export const facilitySchema = z.object({
  code: codeSchema,
  name: trimmed(120),
  type: z.enum(FACILITY_TYPES),
  timezone: z
    .string()
    .trim()
    .default("UTC")
    .refine(validTimeZone, "Time zone must be an IANA name such as Asia/Kolkata or UTC"),
  x: coord,
  y: coord,
});
export type FacilityInput = z.input<typeof facilitySchema>;

export const medicineSchema = z.object({
  code: codeSchema,
  name: trimmed(120),
  substance: trimmed(120),
  strength: trimmed(60),
  form: trimmed(60),
  unit: trimmed(40),
  tier: z.coerce.number().int().min(1).max(3),
  storage: z.enum(["ambient", "cold_chain"]),
});
export type MedicineInput = z.input<typeof medicineSchema>;

export const supplierSchema = z.object({ code: codeSchema, name: trimmed(120) });

const money = z.number().nonnegative().max(1_000_000_000).nullable();

export const supplierItemSchema = z.object({
  supplierId: z.string().uuid(),
  medicineId: z.string().uuid(),
  leadTimeDays: z.number().int().min(1).max(365),
  unitCost: money,
});

export const routeSchema = z.object({
  fromFacilityId: z.string().uuid(),
  toFacilityId: z.string().uuid(),
  travelHours: z.number().positive().max(720),
  transportCost: money,
  coldChain: z.boolean(),
  available: z.boolean(),
  note: z.string().trim().max(300).nullable().optional(),
});

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) {
    throw new MasterDataError(
      "INVALID_INPUT",
      r.error.issues
        .map((i) => (i.path.length ? `${i.path.join(".")}: ` : "") + i.message)
        .join("; "),
    );
  }
  return r.data;
}

/** Turns a unique-key violation into a readable duplicate error; rethrows anything else. */
function duplicate(e: unknown, what: string): never {
  if ((e as { code?: string }).code === "23505")
    throw new MasterDataError("DUPLICATE", `${what} already exists in this workspace`);
  throw e;
}

type Client = PoolClient;

async function owned(
  client: Client,
  table: "facility" | "medicine" | "supplier",
  id: string,
  workspace: string,
  lock = false,
): Promise<Record<string, unknown>> {
  if (!z.string().uuid().safeParse(id).success)
    throw new MasterDataError("NOT_FOUND", `No such ${table}`);
  const { rows } = await client.query(
    `SELECT * FROM ${table} WHERE id = $1 AND workspace = $2${lock ? " FOR UPDATE" : ""}`,
    [id, workspace],
  );
  if (!rows[0]) throw new MasterDataError("NOT_FOUND", `No such ${table} in this workspace`);
  return rows[0];
}

/* ---------------------------------------------------------------- facilities */

export async function createFacility(
  pool: Pool | Client,
  actor: Actor,
  input: FacilityInput,
): Promise<string> {
  assertCan(actor, "network.manage");
  const v = parse(facilitySchema, input);
  return withTransaction(pool, async (client) => {
    let id: string;
    try {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO facility (code, name, type, timezone, workspace, is_simulated, x_coord, y_coord)
         VALUES ($1,$2,$3,$4,$5,false,$6,$7) RETURNING id`,
        [v.code, v.name, v.type, v.timezone, actor.workspace, v.x ?? null, v.y ?? null],
      );
      id = rows[0]!.id;
    } catch (e) {
      duplicate(e, `Facility code "${v.code}"`);
    }
    await recordAudit(client, {
      actor,
      action: "facility.created",
      entityType: "facility",
      entityId: id,
      detail: v,
    });
    return id;
  });
}

export async function updateFacility(
  pool: Pool,
  actor: Actor,
  id: string,
  input: Omit<FacilityInput, "code">,
): Promise<void> {
  assertCan(actor, "network.manage");
  const v = parse(facilitySchema.omit({ code: true }), input);
  await withTransaction(pool, async (client) => {
    const before = await owned(client, "facility", id, actor.workspace, true);
    await client.query(
      "UPDATE facility SET name = $2, type = $3, timezone = $4, x_coord = $5, y_coord = $6 WHERE id = $1",
      [id, v.name, v.type, v.timezone, v.x ?? null, v.y ?? null],
    );
    await recordAudit(client, {
      actor,
      action: "facility.updated",
      entityType: "facility",
      entityId: id,
      detail: {
        before: {
          name: before.name,
          type: before.type,
          timezone: before.timezone,
          x: before.x_coord,
          y: before.y_coord,
        },
        after: v,
      },
    });
  });
}

/**
 * Deactivating keeps every historical record. It is refused while the facility still holds stock or
 * has open transfers or orders, so no inventory silently drops out of view.
 */
export async function setFacilityActive(
  pool: Pool,
  actor: Actor,
  id: string,
  active: boolean,
): Promise<void> {
  assertCan(actor, "network.manage");
  await withTransaction(pool, async (client) => {
    const f = await owned(client, "facility", id, actor.workspace, true);
    if (f.active === active) return;
    if (!active) {
      const { rows } = await client.query<{ stock: number; transfers: number; orders: number }>(
        `SELECT
           (SELECT coalesce(sum(on_hand),0)::int FROM inventory_batch WHERE facility_id = $1) AS stock,
           (SELECT count(*)::int FROM transfer_order WHERE (donor_facility_id = $1 OR recipient_facility_id = $1)
              AND status IN ('pending_approval','reserved','dispatched','in_transit','delivered')) AS transfers,
           (SELECT count(*)::int FROM purchase_order WHERE facility_id = $1 AND status IN ('requested','confirmed','delayed')) AS orders`,
        [id],
      );
      const r = rows[0]!;
      if (r.stock > 0 || r.transfers > 0 || r.orders > 0)
        throw new MasterDataError(
          "IN_USE",
          `This facility still has ${r.stock} units on hand, ${r.transfers} open transfer(s) and ${r.orders} open order(s). Resolve them before deactivating.`,
        );
    }
    await client.query("UPDATE facility SET active = $2 WHERE id = $1", [id, active]);
    await recordAudit(client, {
      actor,
      action: active ? "facility.reactivated" : "facility.deactivated",
      entityType: "facility",
      entityId: id,
      detail: { code: f.code },
    });
  });
}

/* ---------------------------------------------------------------- medicines */

export async function createMedicine(
  pool: Pool | Client,
  actor: Actor,
  input: MedicineInput,
): Promise<string> {
  assertCan(actor, "network.manage");
  const v = parse(medicineSchema, input);
  return withTransaction(pool, async (client) => {
    let id: string;
    try {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO medicine (workspace, code, name, substance, strength, form, unit, criticality_tier, storage_class)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [
          actor.workspace,
          v.code,
          v.name,
          v.substance,
          v.strength,
          v.form,
          v.unit,
          v.tier,
          v.storage,
        ],
      );
      id = rows[0]!.id;
    } catch (e) {
      duplicate(e, `Medicine code "${v.code}"`);
    }
    await recordAudit(client, {
      actor,
      action: "medicine.created",
      entityType: "medicine",
      entityId: id,
      detail: v,
    });
    return id;
  });
}

/** Whether any stock, history, order, or transfer refers to the medicine. */
async function medicineInUse(client: Client, id: string): Promise<boolean> {
  const { rows } = await client.query<{ used: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM inventory_batch WHERE medicine_id = $1)
         OR EXISTS (SELECT 1 FROM consumption_record WHERE medicine_id = $1)
         OR EXISTS (SELECT 1 FROM purchase_order WHERE medicine_id = $1)
         OR EXISTS (SELECT 1 FROM transfer_order WHERE medicine_id = $1) AS used`,
    [id],
  );
  return rows[0]!.used;
}

/**
 * Name, criticality, and storage can change at any time. Substance, strength, form, and unit define
 * what a quantity means, so they are locked once any stock or history uses the medicine; register a
 * new medicine instead.
 */
export async function updateMedicine(
  pool: Pool,
  actor: Actor,
  id: string,
  input: Omit<MedicineInput, "code">,
): Promise<void> {
  assertCan(actor, "network.manage");
  const v = parse(medicineSchema.omit({ code: true }), input);
  await withTransaction(pool, async (client) => {
    const before = await owned(client, "medicine", id, actor.workspace, true);
    const identityChanged =
      before.substance !== v.substance ||
      before.strength !== v.strength ||
      before.form !== v.form ||
      before.unit !== v.unit;
    if (identityChanged && (await medicineInUse(client, id)))
      throw new MasterDataError(
        "LOCKED",
        "Substance, strength, form and unit cannot change once stock or history uses this medicine. Register a new medicine for a different formulation.",
      );
    await client.query(
      `UPDATE medicine SET name = $2, substance = $3, strength = $4, form = $5, unit = $6,
              criticality_tier = $7, storage_class = $8 WHERE id = $1`,
      [id, v.name, v.substance, v.strength, v.form, v.unit, v.tier, v.storage],
    );
    await recordAudit(client, {
      actor,
      action: "medicine.updated",
      entityType: "medicine",
      entityId: id,
      detail: {
        before: {
          name: before.name,
          substance: before.substance,
          strength: before.strength,
          form: before.form,
          unit: before.unit,
          tier: before.criticality_tier,
          storage: before.storage_class,
        },
        after: v,
      },
    });
  });
}

export async function setMedicineActive(
  pool: Pool,
  actor: Actor,
  id: string,
  active: boolean,
): Promise<void> {
  assertCan(actor, "network.manage");
  await withTransaction(pool, async (client) => {
    const m = await owned(client, "medicine", id, actor.workspace, true);
    if (m.active === active) return;
    if (!active) {
      const { rows } = await client.query<{ stock: number; open: number }>(
        `SELECT (SELECT coalesce(sum(on_hand),0)::int FROM inventory_batch WHERE medicine_id = $1) AS stock,
                (SELECT count(*)::int FROM transfer_order WHERE medicine_id = $1
                   AND status IN ('pending_approval','reserved','dispatched','in_transit','delivered'))
              + (SELECT count(*)::int FROM purchase_order WHERE medicine_id = $1
                   AND status IN ('requested','confirmed','delayed')) AS open`,
        [id],
      );
      if (rows[0]!.stock > 0 || rows[0]!.open > 0)
        throw new MasterDataError(
          "IN_USE",
          `This medicine still has ${rows[0]!.stock} units on hand and ${rows[0]!.open} open transfer(s) or order(s). Resolve them before deactivating.`,
        );
    }
    await client.query("UPDATE medicine SET active = $2 WHERE id = $1", [id, active]);
    await recordAudit(client, {
      actor,
      action: active ? "medicine.reactivated" : "medicine.deactivated",
      entityType: "medicine",
      entityId: id,
      detail: { code: m.code },
    });
  });
}

/* ---------------------------------------------------------------- suppliers */

export async function createSupplier(
  pool: Pool | Client,
  actor: Actor,
  input: z.input<typeof supplierSchema>,
): Promise<string> {
  assertCan(actor, "network.manage");
  const v = parse(supplierSchema, input);
  return withTransaction(pool, async (client) => {
    let id: string;
    try {
      const { rows } = await client.query<{ id: string }>(
        "INSERT INTO supplier (workspace, code, name, is_simulated) VALUES ($1,$2,$3,false) RETURNING id",
        [actor.workspace, v.code, v.name],
      );
      id = rows[0]!.id;
    } catch (e) {
      duplicate(e, `Supplier code "${v.code}"`);
    }
    await recordAudit(client, {
      actor,
      action: "supplier.created",
      entityType: "supplier",
      entityId: id,
      detail: v,
    });
    return id;
  });
}

/** Renames a supplier or changes its availability. Inactive suppliers are not recommended for new orders; existing orders are unaffected. */
export async function updateSupplier(
  pool: Pool,
  actor: Actor,
  id: string,
  input: { name: string; active: boolean },
): Promise<void> {
  assertCan(actor, "network.manage");
  const v = parse(z.object({ name: trimmed(120), active: z.boolean() }), input);
  await withTransaction(pool, async (client) => {
    const before = await owned(client, "supplier", id, actor.workspace, true);
    await client.query("UPDATE supplier SET name = $2, active = $3 WHERE id = $1", [
      id,
      v.name,
      v.active,
    ]);
    await recordAudit(client, {
      actor,
      action: "supplier.updated",
      entityType: "supplier",
      entityId: id,
      detail: { before: { name: before.name, active: before.active }, after: v },
    });
  });
}

export async function createSupplierItem(
  pool: Pool | Client,
  actor: Actor,
  input: z.input<typeof supplierItemSchema>,
): Promise<number> {
  assertCan(actor, "network.manage");
  const v = parse(supplierItemSchema, input);
  return withTransaction(pool, async (client) => {
    await owned(client, "supplier", v.supplierId, actor.workspace);
    await owned(client, "medicine", v.medicineId, actor.workspace);
    let id: number;
    try {
      const { rows } = await client.query<{ id: number }>(
        "INSERT INTO supplier_item (supplier_id, medicine_id, lead_time_days, unit_cost) VALUES ($1,$2,$3,$4) RETURNING id",
        [v.supplierId, v.medicineId, v.leadTimeDays, v.unitCost],
      );
      id = rows[0]!.id;
    } catch (e) {
      duplicate(e, "This supplier already has an entry for this medicine; it");
    }
    await recordAudit(client, {
      actor,
      action: "supplier_item.created",
      entityType: "supplier_item",
      entityId: String(id),
      detail: v,
    });
    return id;
  });
}

export async function updateSupplierItem(
  pool: Pool,
  actor: Actor,
  id: number,
  input: { leadTimeDays: number; unitCost: number | null; active: boolean },
): Promise<void> {
  assertCan(actor, "network.manage");
  const v = parse(
    z.object({
      leadTimeDays: z.number().int().min(1).max(365),
      unitCost: money,
      active: z.boolean(),
    }),
    input,
  );
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      `SELECT si.* FROM supplier_item si JOIN supplier s ON s.id = si.supplier_id
        WHERE si.id = $1 AND s.workspace = $2 FOR UPDATE OF si`,
      [id, actor.workspace],
    );
    const before = rows[0];
    if (!before) throw new MasterDataError("NOT_FOUND", "No such supplier item in this workspace");
    await client.query(
      "UPDATE supplier_item SET lead_time_days = $2, unit_cost = $3, active = $4 WHERE id = $1",
      [id, v.leadTimeDays, v.unitCost, v.active],
    );
    await recordAudit(client, {
      actor,
      action: "supplier_item.updated",
      entityType: "supplier_item",
      entityId: String(id),
      detail: {
        before: {
          leadTimeDays: before.lead_time_days,
          unitCost: before.unit_cost === null ? null : Number(before.unit_cost),
          active: before.active,
        },
        after: v,
      },
    });
  });
}

/* ---------------------------------------------------------------- routes */

/** Creates a directed route, and optionally the return route with the same properties. */
export async function createRoute(
  pool: Pool | Client,
  actor: Actor,
  input: z.input<typeof routeSchema> & { bothDirections?: boolean },
): Promise<number[]> {
  assertCan(actor, "network.manage");
  const v = parse(routeSchema, input);
  if (v.fromFacilityId === v.toFacilityId)
    throw new MasterDataError("INVALID_INPUT", "A route must connect two different facilities");
  return withTransaction(pool, async (client) => {
    await owned(client, "facility", v.fromFacilityId, actor.workspace);
    await owned(client, "facility", v.toFacilityId, actor.workspace);
    const legs = input.bothDirections
      ? [
          [v.fromFacilityId, v.toFacilityId],
          [v.toFacilityId, v.fromFacilityId],
        ]
      : [[v.fromFacilityId, v.toFacilityId]];
    const ids: number[] = [];
    for (const [from, to] of legs) {
      try {
        const { rows } = await client.query<{ id: number }>(
          `INSERT INTO route (from_facility_id, to_facility_id, travel_hours, transport_cost, cold_chain_capable, available, disruption_note)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [from, to, v.travelHours, v.transportCost, v.coldChain, v.available, v.note ?? null],
        );
        ids.push(rows[0]!.id);
      } catch (e) {
        duplicate(e, "A route between these facilities in this direction");
      }
      await recordAudit(client, {
        actor,
        action: "route.created",
        entityType: "route",
        entityId: String(ids.at(-1)),
        detail: { ...v, fromFacilityId: from, toFacilityId: to },
      });
    }
    return ids;
  });
}

/** Updates travel time, cost, cold-chain capability, and availability (for example a road closure). */
export async function updateRoute(
  pool: Pool,
  actor: Actor,
  id: number,
  input: Omit<z.input<typeof routeSchema>, "fromFacilityId" | "toFacilityId">,
): Promise<void> {
  assertCan(actor, "network.manage");
  const v = parse(routeSchema.omit({ fromFacilityId: true, toFacilityId: true }), input);
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      `SELECT r.* FROM route r JOIN facility f ON f.id = r.from_facility_id
        WHERE r.id = $1 AND f.workspace = $2 FOR UPDATE OF r`,
      [id, actor.workspace],
    );
    const before = rows[0];
    if (!before) throw new MasterDataError("NOT_FOUND", "No such route in this workspace");
    await client.query(
      `UPDATE route SET travel_hours = $2, transport_cost = $3, cold_chain_capable = $4, available = $5, disruption_note = $6
        WHERE id = $1`,
      [id, v.travelHours, v.transportCost, v.coldChain, v.available, v.note ?? null],
    );
    await recordAudit(client, {
      actor,
      action: "route.updated",
      entityType: "route",
      entityId: String(id),
      detail: {
        before: {
          travelHours: Number(before.travel_hours),
          transportCost: before.transport_cost === null ? null : Number(before.transport_cost),
          coldChain: before.cold_chain_capable,
          available: before.available,
          note: before.disruption_note,
        },
        after: v,
      },
    });
  });
}

/* ---------------------------------------------------------------- settings */

/** Sets the workspace currency (ISO 4217) or clears it. Requires the policy-editing permission. */
export async function updateWorkspaceCurrency(
  pool: Pool,
  actor: Actor,
  currency: string | null,
): Promise<void> {
  assertCan(actor, "policy.edit");
  const v = parse(
    z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "Currency must be a three-letter ISO 4217 code such as USD or INR")
      .refine((c) => {
        try {
          new Intl.NumberFormat("en", { style: "currency", currency: c });
          return true;
        } catch {
          return false;
        }
      }, "Unknown currency code")
      .nullable(),
    currency === "" ? null : currency,
  );
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query<{ currency: string | null }>(
      "SELECT currency FROM workspace_setting WHERE workspace = $1 FOR UPDATE",
      [actor.workspace],
    );
    await client.query(
      `INSERT INTO workspace_setting (workspace, currency, updated_by, updated_at) VALUES ($1,$2,$3,now())
       ON CONFLICT (workspace) DO UPDATE SET currency = EXCLUDED.currency, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [actor.workspace, v, actor.userId],
    );
    await recordAudit(client, {
      actor,
      action: "settings.currency_changed",
      entityType: "workspace_setting",
      entityId: actor.workspace,
      detail: { before: rows[0]?.currency ?? null, after: v },
    });
  });
}
