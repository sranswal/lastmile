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
  uniqueIndex,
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
    code: text("code").notNull(),
    name: text("name").notNull(),
    type: text("type").notNull(),
    timezone: text("timezone").notNull().default("UTC"),
    /** Product context. Exploration records are isolated from operational records. */
    workspace: text("workspace").notNull().default("operational"),
    isSimulated: boolean("is_simulated").notNull().default(false),
    /** Schematic map position (0-100 grid). Not geographic coordinates. */
    xCoord: numeric("x_coord", { precision: 6, scale: 2 }),
    yCoord: numeric("y_coord", { precision: 6, scale: 2 }),
    /** When the facility last reported its inventory. Drives data freshness indicators. */
    inventoryUpdatedAt: timestamp("inventory_updated_at", { withTimezone: true }),
    /** Inactive facilities keep their history but take no part in planning or new stock. */
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("facility_workspace_code").on(t.workspace, t.code),
    check(
      "facility_type_valid",
      sql`${t.type} in ('tertiary_hospital','district_hospital','sub_district_hospital','community_health_centre','primary_health_centre','regional_warehouse')`,
    ),
    check("facility_workspace_valid", sql`${t.workspace} in ('operational','exploration')`),
  ],
);

export const medicine = pgTable(
  "medicine",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Medicine catalogues are per workspace; codes are unique within one. */
    workspace: text("workspace").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    /** Active substance. Medicines sharing a substance but differing in form or strength are not interchangeable. */
    substance: text("substance").notNull(),
    strength: text("strength").notNull(),
    form: text("form").notNull(),
    /** Base unit for all quantities of this medicine, e.g. "tablet", "vial". */
    unit: text("unit").notNull(),
    /** 1 = life-saving, 2 = essential, 3 = routine. Simulated, configurable classification. */
    criticalityTier: smallint("criticality_tier").notNull(),
    storageClass: text("storage_class").notNull().default("ambient"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("medicine_workspace_code").on(t.workspace, t.code),
    check("medicine_workspace_valid", sql`${t.workspace} in ('operational','exploration')`),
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
      sql`${t.kind} in ('opening','receipt','dispatch','adjustment','write_off','consumption')`,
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

/**
 * Daily dispensed quantity per facility and medicine.
 *  - 'observed': the facility had stock throughout, so the quantity reflects demand (zero is real zero).
 *  - 'censored': the facility ran out that day, so the quantity is only a lower bound on demand.
 * A day with no row is "missing", which is neither zero demand nor censored.
 */
export const consumptionRecord = pgTable(
  "consumption_record",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    facilityId: uuid("facility_id")
      .notNull()
      .references(() => facility.id),
    medicineId: uuid("medicine_id")
      .notNull()
      .references(() => medicine.id),
    day: date("day", { mode: "string" }).notNull(),
    quantity: integer("quantity").notNull(),
    status: text("status").notNull().default("observed"),
    /**
     * import:     historical figures loaded from a file; physical stock was not changed
     * dispensing: recorded in LASTMILE together with a matching stock decrement
     */
    source: text("source").notNull().default("import"),
  },
  (t) => [
    check("consumption_source_valid", sql`${t.source} in ('import','dispensing')`),
    unique("consumption_record_day").on(t.facilityId, t.medicineId, t.day),
    check("consumption_quantity_nonneg", sql`${t.quantity} >= 0`),
    check("consumption_status_valid", sql`${t.status} in ('observed','censored')`),
  ],
);

export const supplier = pgTable(
  "supplier",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspace: text("workspace").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    isSimulated: boolean("is_simulated").notNull().default(false),
    active: boolean("active").notNull().default(true),
  },
  (t) => [
    unique("supplier_workspace_code").on(t.workspace, t.code),
    check("supplier_workspace_valid", sql`${t.workspace} in ('operational','exploration')`),
  ],
);

/** What a supplier can provide, with its typical lead time and price. */
export const supplierItem = pgTable(
  "supplier_item",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => supplier.id),
    medicineId: uuid("medicine_id")
      .notNull()
      .references(() => medicine.id),
    leadTimeDays: integer("lead_time_days").notNull(),
    /** Null when the price is not known. Never read as zero. */
    unitCost: numeric("unit_cost", { precision: 12, scale: 4 }),
    active: boolean("active").notNull().default(true),
  },
  (t) => [
    unique("supplier_item_pair").on(t.supplierId, t.medicineId),
    check("supplier_item_lead_positive", sql`${t.leadTimeDays} > 0`),
    check("supplier_item_cost_nonneg", sql`${t.unitCost} is null or ${t.unitCost} >= 0`),
  ],
);

/** Directed transport link between two facilities. Times and costs are simulated estimates. */
export const route = pgTable(
  "route",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    fromFacilityId: uuid("from_facility_id")
      .notNull()
      .references(() => facility.id),
    toFacilityId: uuid("to_facility_id")
      .notNull()
      .references(() => facility.id),
    travelHours: numeric("travel_hours", { precision: 6, scale: 2 }).notNull(),
    /** Null when the cost is not known. */
    transportCost: numeric("transport_cost", { precision: 10, scale: 2 }),
    coldChainCapable: boolean("cold_chain_capable").notNull().default(false),
    available: boolean("available").notNull().default(true),
    disruptionNote: text("disruption_note"),
  },
  (t) => [
    unique("route_pair").on(t.fromFacilityId, t.toFacilityId),
    check("route_distinct_ends", sql`${t.fromFacilityId} <> ${t.toFacilityId}`),
    check("route_travel_positive", sql`${t.travelHours} > 0`),
    check("route_cost_nonneg", sql`${t.transportCost} is null or ${t.transportCost} >= 0`),
  ],
);

/**
 * Procurement orders. Only 'confirmed' orders count as incoming supply in forecasts.
 * 'delayed' orders have no reliable arrival date and are excluded until re-confirmed.
 */
export const purchaseOrder = pgTable(
  "purchase_order",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    poNumber: text("po_number").notNull().unique(),
    facilityId: uuid("facility_id")
      .notNull()
      .references(() => facility.id),
    medicineId: uuid("medicine_id")
      .notNull()
      .references(() => medicine.id),
    supplierId: uuid("supplier_id")
      .notNull()
      .references(() => supplier.id),
    quantity: integer("quantity").notNull(),
    unitCost: numeric("unit_cost", { precision: 12, scale: 4 }),
    orderedOn: date("ordered_on", { mode: "string" }).notNull(),
    expectedOn: date("expected_on", { mode: "string" }).notNull(),
    /**
     * requested: raised in LASTMILE, awaiting confirmation by a second person (not counted as supply)
     * confirmed: placed with the supplier; counted as supply from its expected date
     * delayed:   no reliable arrival date (not counted)
     * received / cancelled: closed
     */
    status: text("status").notNull().default("confirmed"),
    requestedBy: uuid("requested_by").references(() => appUser.id),
    confirmedBy: uuid("confirmed_by").references(() => appUser.id),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    receivedQuantity: integer("received_quantity").notNull().default(0),
    /** Recommendation evidence captured when the order was requested from LASTMILE. */
    recommendation: jsonb("recommendation"),
    note: text("note"),
  },
  (t) => [
    index("purchase_order_pair").on(t.facilityId, t.medicineId),
    check("purchase_order_quantity_positive", sql`${t.quantity} > 0`),
    check(
      "purchase_order_status_valid",
      sql`${t.status} in ('requested','confirmed','delayed','received','cancelled')`,
    ),
    check(
      "purchase_order_received_within_quantity",
      sql`${t.receivedQuantity} >= 0 and ${t.receivedQuantity} <= ${t.quantity}`,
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

/*
 * Identity and authorization. Firebase Authentication proves who someone is; these tables decide
 * what they may do. A signed-in account has no access until a membership exists.
 */

export const appUser = pgTable(
  "app_user",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firebaseUid: text("firebase_uid").notNull().unique(),
    /** Lower-cased and verified by Firebase before it is stored. */
    email: text("email").notNull(),
    displayName: text("display_name"),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSignInAt: timestamp("last_sign_in_at", { withTimezone: true }),
  },
  (t) => [check("app_user_status_valid", sql`${t.status} in ('active','disabled')`)],
);

/** A role held in a workspace, either network-wide (facility_id null) or for one facility. */
export const membership = pgTable(
  "membership",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUser.id),
    workspace: text("workspace").notNull(),
    role: text("role").notNull(),
    facilityId: uuid("facility_id").references(() => facility.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("membership_user").on(t.userId),
    // One identical grant per user. NULLS NOT DISTINCT makes the network-wide (null facility) grant unique too.
    unique("membership_grant").on(t.userId, t.workspace, t.role, t.facilityId).nullsNotDistinct(),
    check(
      "membership_role_valid",
      sql`${t.role} in ('network_administrator','facility_administrator','inventory_operator','procurement_officer','transfer_approver','read_only_analyst')`,
    ),
    check("membership_workspace_valid", sql`${t.workspace} in ('operational','exploration')`),
    // Only network administrators are network-wide; every other role is bound to a facility.
    check(
      "membership_scope_consistent",
      sql`(${t.role} = 'network_administrator') = (${t.facilityId} is null)`,
    ),
  ],
);

export const invitation = pgTable(
  "invitation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    workspace: text("workspace").notNull(),
    role: text("role").notNull(),
    facilityId: uuid("facility_id").references(() => facility.id),
    /** SHA-256 of the one-time token. The token itself is never stored. */
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: uuid("invited_by").references(() => appUser.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: uuid("accepted_by").references(() => appUser.id),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "invitation_role_valid",
      sql`${t.role} in ('network_administrator','facility_administrator','inventory_operator','procurement_officer','transfer_approver','read_only_analyst')`,
    ),
    check(
      "invitation_scope_consistent",
      sql`(${t.role} = 'network_administrator') = (${t.facilityId} is null)`,
    ),
  ],
);

/** Append-only record of consequential actions. */
export const auditEvent = pgTable(
  "audit_event",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    actorUserId: uuid("actor_user_id").references(() => appUser.id),
    /** Human-readable actor, kept even if the account is later removed. */
    actorLabel: text("actor_label").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    workspace: text("workspace"),
    detail: jsonb("detail"),
  },
  (t) => [
    index("audit_event_entity").on(t.entityType, t.entityId, t.id),
    index("audit_event_at").on(t.at),
  ],
);

/*
 * Transfers. Status path:
 *   pending_approval -> reserved -> dispatched -> in_transit -> delivered -> reconciled
 * with rejected (from pending_approval) and cancelled (from pending_approval or reserved) as exits.
 * Approval and reservation are one atomic step: there is no state in which a transfer is approved
 * but its stock is not reserved, so 'reserved' is the approved state. The audit trail records both
 * events.
 */
export const transferOrder = pgTable(
  "transfer_order",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    workspace: text("workspace").notNull(),
    medicineId: uuid("medicine_id")
      .notNull()
      .references(() => medicine.id),
    donorFacilityId: uuid("donor_facility_id")
      .notNull()
      .references(() => facility.id),
    recipientFacilityId: uuid("recipient_facility_id")
      .notNull()
      .references(() => facility.id),
    status: text("status").notNull().default("pending_approval"),
    quantity: integer("quantity").notNull(),
    transitHours: numeric("transit_hours", { precision: 6, scale: 2 }).notNull(),
    transportCost: numeric("transport_cost", { precision: 10, scale: 2 }),
    expectedArrival: timestamp("expected_arrival", { withTimezone: true }).notNull(),
    outcome: text("outcome").notNull(),
    /** The validated proposal exactly as it was presented, kept as evidence. */
    proposal: jsonb("proposal").notNull(),
    policyVersion: text("policy_version").notNull(),
    proposedBy: uuid("proposed_by")
      .notNull()
      .references(() => appUser.id),
    decidedBy: uuid("decided_by").references(() => appUser.id),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("transfer_order_status").on(t.workspace, t.status),
    index("transfer_order_recipient").on(t.recipientFacilityId, t.medicineId),
    check(
      "transfer_order_status_valid",
      sql`${t.status} in ('pending_approval','reserved','dispatched','in_transit','delivered','reconciled','rejected','cancelled')`,
    ),
    check("transfer_order_quantity_positive", sql`${t.quantity} > 0`),
    check(
      "transfer_order_distinct_facilities",
      sql`${t.donorFacilityId} <> ${t.recipientFacilityId}`,
    ),
  ],
);

export const transferLine = pgTable(
  "transfer_line",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    transferId: uuid("transfer_id")
      .notNull()
      .references(() => transferOrder.id),
    donorBatchId: bigint("donor_batch_id", { mode: "number" })
      .notNull()
      .references(() => inventoryBatch.id),
    batchNumber: text("batch_number").notNull(),
    expiryDate: date("expiry_date", { mode: "string" }).notNull(),
    unitCost: numeric("unit_cost", { precision: 12, scale: 4 }),
    /** Units planned and reserved. */
    quantity: integer("quantity").notNull(),
    reservationId: bigint("reservation_id", { mode: "number" }).references(() => reservation.id),
    /** Units that left the donor. */
    dispatchedQuantity: integer("dispatched_quantity").notNull().default(0),
    /** Units counted into the recipient's stock. */
    receivedQuantity: integer("received_quantity").notNull().default(0),
    /** Dispatched units declared lost or damaged in transit. */
    lostQuantity: integer("lost_quantity").notNull().default(0),
    recipientBatchId: bigint("recipient_batch_id", { mode: "number" }).references(
      () => inventoryBatch.id,
    ),
  },
  (t) => [
    index("transfer_line_transfer").on(t.transferId),
    check("transfer_line_quantity_positive", sql`${t.quantity} > 0`),
    check(
      "transfer_line_counts_nonneg",
      sql`${t.dispatchedQuantity} >= 0 and ${t.receivedQuantity} >= 0 and ${t.lostQuantity} >= 0`,
    ),
    check("transfer_line_dispatched_within_plan", sql`${t.dispatchedQuantity} <= ${t.quantity}`),
    // Conservation: every dispatched unit is either received, declared lost, or still in transit.
    check(
      "transfer_line_conserved",
      sql`${t.receivedQuantity} + ${t.lostQuantity} <= ${t.dispatchedQuantity}`,
    ),
  ],
);

/** Saved Sandbox runs. Separate from operational records: running a scenario never changes inventory. */
export const simulationRun = pgTable(
  "simulation_run",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    workspace: text("workspace").notNull(),
    name: text("name").notNull(),
    scenario: jsonb("scenario").notNull(),
    asOf: date("as_of", { mode: "string" }).notNull(),
    policyVersion: text("policy_version").notNull(),
    /** Fingerprint of the starting records, used to confirm a rerun started from identical conditions. */
    dataFingerprint: text("data_fingerprint").notNull(),
    result: jsonb("result").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("simulation_run_workspace").on(t.workspace, t.createdAt)],
);

/** A briefing marked as reviewed, with the risk level of every pair at that moment. The next briefing reports changes since then. */
export const briefingReview = pgTable(
  "briefing_review",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    workspace: text("workspace").notNull(),
    asOf: date("as_of", { mode: "string" }).notNull(),
    /** Map of "facilityId|medicineId" to severity. */
    severities: jsonb("severities").notNull(),
    reviewedBy: uuid("reviewed_by")
      .notNull()
      .references(() => appUser.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("briefing_review_workspace").on(t.workspace, t.reviewedAt)],
);

/**
 * CSV imports with provenance. A file is parsed and validated into a preview first; nothing changes
 * until an authorized user applies it. The file hash prevents the same file being applied twice.
 */
export const dataImport = pgTable(
  "data_import",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspace: text("workspace").notNull(),
    kind: text("kind").notNull(),
    fileName: text("file_name").notNull(),
    fileSha256: text("file_sha256").notNull(),
    status: text("status").notNull().default("previewed"),
    rowCount: integer("row_count").notNull(),
    /** Validated rows ready to apply, and per-row problems. */
    rows: jsonb("rows").notNull(),
    errors: jsonb("errors").notNull(),
    summary: jsonb("summary"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => appUser.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
  },
  (t) => [
    index("data_import_workspace").on(t.workspace, t.createdAt),
    check(
      "data_import_kind_valid",
      sql`${t.kind} in ('consumption','stock_count','facilities','medicines','suppliers','supplier_items','routes','opening_stock')`,
    ),
    check("data_import_status_valid", sql`${t.status} in ('previewed','applied','discarded')`),
  ],
);

/** Per-workspace settings. Currency is an ISO 4217 code; null means costs are shown without a currency claim. */
export const workspaceSetting = pgTable(
  "workspace_setting",
  {
    workspace: text("workspace").primaryKey(),
    currency: text("currency"),
    /**
     * Synthetic datasets only: the time the dataset describes. Analytics for the workspace are
     * evaluated as of this time instead of the current clock, so a seeded network keeps its meaning
     * without its history being rewritten. Never set for the operational workspace.
     */
    referenceAt: timestamp("reference_at", { withTimezone: true }),
    /** Synthetic datasets only: provenance (name, version, seed, method, sources). */
    dataset: jsonb("dataset"),
    updatedBy: uuid("updated_by").references(() => appUser.id),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "workspace_setting_workspace_valid",
      sql`${t.workspace} in ('operational','exploration')`,
    ),
    check(
      "workspace_setting_currency_valid",
      sql`${t.currency} is null or ${t.currency} ~ '^[A-Z]{3}$'`,
    ),
    check(
      "workspace_setting_synthetic_only_exploration",
      sql`(${t.referenceAt} is null and ${t.dataset} is null) or ${t.workspace} = 'exploration'`,
    ),
  ],
);

/**
 * A signed-in, verified user's request for access to a workspace. A request grants nothing: a
 * network administrator decides the workspace role and facility scope, and approval creates the
 * membership in the same transaction. The requested role is only a hint.
 */
export const accessRequest = pgTable(
  "access_request",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUser.id),
    workspace: text("workspace").notNull(),
    displayName: text("display_name").notNull(),
    organization: text("organization").notNull(),
    facilityNote: text("facility_note"),
    requestedRole: text("requested_role").notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedBy: uuid("decided_by").references(() => appUser.id),
    decisionNote: text("decision_note"),
    grantedRole: text("granted_role"),
    grantedFacilityId: uuid("granted_facility_id").references(() => facility.id),
  },
  (t) => [
    index("access_request_user").on(t.userId, t.createdAt),
    index("access_request_queue").on(t.workspace, t.status, t.createdAt),
    // At most one open request per person and workspace.
    uniqueIndex("access_request_one_pending")
      .on(t.userId, t.workspace)
      .where(sql`${t.status} = 'pending'`),
    check("access_request_workspace_valid", sql`${t.workspace} in ('operational','exploration')`),
    check(
      "access_request_status_valid",
      sql`${t.status} in ('pending','approved','rejected','withdrawn')`,
    ),
    check(
      "access_request_requested_role_valid",
      sql`${t.requestedRole} in ('facility_administrator','inventory_operator','procurement_officer','transfer_approver','read_only_analyst','unsure')`,
    ),
    check(
      "access_request_text_bounds",
      sql`length(${t.displayName}) between 1 and 120 and length(${t.organization}) between 1 and 160 and length(${t.reason}) between 1 and 1000 and (${t.facilityNote} is null or length(${t.facilityNote}) <= 160) and (${t.decisionNote} is null or length(${t.decisionNote}) <= 500)`,
    ),
    // Decided requests record who decided and when; pending ones record neither.
    check(
      "access_request_decision_consistent",
      sql`(${t.status} = 'pending') = (${t.decidedAt} is null)`,
    ),
    // Approval never grants network administration, and grants follow the membership scope rule.
    check(
      "access_request_grant_consistent",
      sql`(${t.status} = 'approved') = (${t.grantedRole} is not null) and (${t.grantedRole} is null or (${t.grantedRole} in ('facility_administrator','inventory_operator','procurement_officer','transfer_approver','read_only_analyst') and ${t.grantedFacilityId} is not null))`,
    ),
  ],
);

/**
 * Versioned operational policy per workspace. Rows are immutable apart from `retired_at`, which is
 * set once when a newer version is activated (enforced by trigger). At most one active version
 * per workspace; with none, the built-in defaults apply.
 */
export const policyVersion = pgTable(
  "policy_version",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    workspace: text("workspace").notNull(),
    version: text("version").notNull(),
    parameters: jsonb("parameters").notNull(),
    note: text("note").notNull(),
    createdBy: uuid("created_by").references(() => appUser.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
  },
  (t) => [
    unique("policy_version_key").on(t.workspace, t.version),
    check("policy_version_workspace_valid", sql`${t.workspace} in ('operational','exploration')`),
  ],
);
