import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

/*
 * Quantity semantics: all quantities are whole units in the medicine's base unit (medicine.unit).
 * Timestamps are UTC (timestamptz). Expiry dates are calendar dates interpreted in the owning
 * facility's timezone; the interpretation of "last usable day" is applied by policy in the
 * application layer, not hard-wired here.
 */

export const facility = pgTable(
  "facility",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    type: text("type").notNull(),
    timezone: text("timezone").notNull().default("UTC"),
    /** Product context. Exploration records are isolated from operational records. */
    workspace: text("workspace").notNull().default("operational"),
    isSimulated: boolean("is_simulated").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "facility_type_valid",
      sql`${t.type} in ('tertiary_hospital','district_hospital','community_health_centre','primary_health_centre','regional_warehouse')`,
    ),
    check("facility_workspace_valid", sql`${t.workspace} in ('operational','exploration')`),
  ],
);

export const medicine = pgTable(
  "medicine",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    strength: text("strength").notNull(),
    form: text("form").notNull(),
    /** Base unit for all quantities of this medicine, e.g. "tablet", "vial". */
    unit: text("unit").notNull(),
    /** 1 = life-saving, 2 = essential, 3 = routine. Simulated, configurable classification. */
    criticalityTier: smallint("criticality_tier").notNull(),
    storageClass: text("storage_class").notNull().default("ambient"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("medicine_tier_valid", sql`${t.criticalityTier} between 1 and 3`),
    check("medicine_storage_valid", sql`${t.storageClass} in ('ambient','cold_chain')`),
  ],
);

/** A batch held at a facility together with its authoritative balances. */
export const inventoryBatch = pgTable(
  "inventory_batch",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    facilityId: uuid("facility_id")
      .notNull()
      .references(() => facility.id),
    medicineId: uuid("medicine_id")
      .notNull()
      .references(() => medicine.id),
    batchNumber: text("batch_number").notNull(),
    expiryDate: date("expiry_date", { mode: "string" }).notNull(),
    status: text("status").notNull().default("active"),
    unitCost: numeric("unit_cost", { precision: 12, scale: 4 }),
    /** Physical units present, including reserved and quarantined units. */
    onHand: integer("on_hand").notNull().default(0),
    /** Units promised to open reservations. Still physically on hand. */
    reserved: integer("reserved").notNull().default(0),
    /** Units on hold within on_hand. Never available for allocation. */
    quarantined: integer("quarantined").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("inventory_batch_natural_key").on(t.facilityId, t.medicineId, t.batchNumber),
    index("inventory_batch_lookup").on(t.facilityId, t.medicineId, t.expiryDate),
    check(
      "inventory_batch_status_valid",
      sql`${t.status} in ('active','quarantined','recalled','damaged')`,
    ),
    check("inventory_batch_on_hand_nonneg", sql`${t.onHand} >= 0`),
    check("inventory_batch_reserved_nonneg", sql`${t.reserved} >= 0`),
    check("inventory_batch_quarantined_nonneg", sql`${t.quarantined} >= 0`),
    // Aggregate invariant: row-level checks on the ledger cannot enforce this.
    check(
      "inventory_batch_commitments_within_on_hand",
      sql`${t.reserved} + ${t.quarantined} <= ${t.onHand}`,
    ),
  ],
);

/** Append-only ledger. Rows are never updated or deleted (enforced by trigger). */
export const inventoryMovement = pgTable(
  "inventory_movement",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    batchId: bigint("batch_id", { mode: "number" })
      .notNull()
      .references(() => inventoryBatch.id),
    kind: text("kind").notNull(),
    quantityDelta: integer("quantity_delta").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    reservationId: bigint("reservation_id", { mode: "number" }),
    reason: text("reason"),
    actor: text("actor").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("inventory_movement_idempotent").on(t.idempotencyKey, t.batchId),
    index("inventory_movement_batch").on(t.batchId, t.id),
    check(
      "inventory_movement_kind_valid",
      sql`${t.kind} in ('receipt','dispatch','adjustment','write_off')`,
    ),
    check("inventory_movement_nonzero", sql`${t.quantityDelta} <> 0`),
  ],
);

export const reservation = pgTable(
  "reservation",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    batchId: bigint("batch_id", { mode: "number" })
      .notNull()
      .references(() => inventoryBatch.id),
    quantity: integer("quantity").notNull(),
    consumedQuantity: integer("consumed_quantity").notNull().default(0),
    releasedQuantity: integer("released_quantity").notNull().default(0),
    status: text("status").notNull().default("active"),
    /** Identifies what the reservation is held for, e.g. a transfer order reference. */
    ownerRef: text("owner_ref").notNull(),
    requestKey: text("request_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("reservation_request_batch").on(t.requestKey, t.batchId),
    index("reservation_owner").on(t.ownerRef),
    index("reservation_batch_active")
      .on(t.batchId)
      .where(sql`${t.status} = 'active'`),
    check("reservation_quantity_positive", sql`${t.quantity} > 0`),
    check(
      "reservation_parts_nonneg",
      sql`${t.consumedQuantity} >= 0 and ${t.releasedQuantity} >= 0`,
    ),
    check(
      "reservation_parts_within_quantity",
      sql`${t.consumedQuantity} + ${t.releasedQuantity} <= ${t.quantity}`,
    ),
    check(
      "reservation_status_valid",
      sql`${t.status} in ('active','consumed','released','closed')`,
    ),
  ],
);

/** Remembers the outcome of mutating operations so retries never repeat their effects. */
export const idempotencyRecord = pgTable("idempotency_record", {
  key: text("key").primaryKey(),
  operation: text("operation").notNull(),
  requestHash: text("request_hash").notNull(),
  result: jsonb("result"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
