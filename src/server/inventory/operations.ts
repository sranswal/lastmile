import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { addDays } from "../../lib/dates";
import { recordAudit } from "../auth/audit";
import { assertCan, type Actor } from "../auth/permissions";
import { InventoryError } from "./errors";
import { adjustStock, registerBatch } from "./service";
import { runIdempotent, withTransaction, type Db } from "./tx";

/*
 * Inventory operations performed by people: opening balances, deliveries that did not come
 * through a LASTMILE order or transfer, daily dispensing, counts, write-offs, and batch status.
 * Each runs in one transaction that changes the batch balance, writes the append-only ledger, and
 * records an audit event. The actor must hold `inventory.adjust` for the facility, and the
 * facility and medicine must belong to the actor's workspace.
 */

export const BATCH_STATUSES = ["active", "quarantined", "recalled", "damaged"] as const;
export type BatchStatus = (typeof BATCH_STATUSES)[number];

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Dates must be YYYY-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), "Not a real date");
const qty = z.number().int().positive().max(100_000_000);
const key = z.string().min(8).max(200);

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success)
    throw new InventoryError(
      "INVALID_INPUT",
      r.error.issues
        .map((i) => (i.path.length ? `${i.path.join(".")}: ` : "") + i.message)
        .join("; "),
    );
  return r.data;
}

/** Confirms the facility and medicine are active records in the actor's workspace. */
async function assertPair(
  client: PoolClient,
  actor: Actor,
  facilityId: string,
  medicineId: string,
): Promise<void> {
  const { rows } = await client.query<{ f: boolean; m: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM facility WHERE id = $1 AND workspace = $3 AND active) AS f,
            EXISTS (SELECT 1 FROM medicine WHERE id = $2 AND workspace = $3 AND active) AS m`,
    [facilityId, medicineId, actor.workspace],
  );
  if (!rows[0]!.f)
    throw new InventoryError(
      "INVALID_INPUT",
      "The facility is not an active facility in this workspace",
    );
  if (!rows[0]!.m)
    throw new InventoryError(
      "INVALID_INPUT",
      "The medicine is not an active medicine in this workspace",
    );
}

async function touchFacility(client: PoolClient, facilityId: string) {
  await client.query("UPDATE facility SET inventory_updated_at = now() WHERE id = $1", [
    facilityId,
  ]);
}

export const openingStockSchema = z.object({
  facilityId: z.string().uuid(),
  medicineId: z.string().uuid(),
  batchNumber: z.string().trim().min(1).max(100),
  expiryDate: isoDate,
  quantity: qty,
  unitCost: z.number().nonnegative().max(1_000_000).nullable().optional(),
  status: z.enum(BATCH_STATUSES).default("active"),
});
export type OpeningStockInput = z.input<typeof openingStockSchema>;

/**
 * Records the balance of a batch held when the facility starts using LASTMILE. The batch must not
 * already exist: an opening balance is the first ledger entry of a batch, never a correction (use a
 * count for that). Expired or held stock may be recorded and keeps its true state, so it is never
 * counted as usable or offered for transfer.
 */
export async function recordOpeningStock(
  pool: Db,
  actor: Actor,
  input: OpeningStockInput & { idempotencyKey: string; asOf: string; source?: string },
): Promise<{ batchId: number; replayed: boolean }> {
  const v = parse(openingStockSchema, input);
  const k = parse(key, input.idempotencyKey);
  assertCan(actor, "inventory.adjust", { facilityId: v.facilityId });
  if (v.expiryDate > addDays(input.asOf, 365 * 15))
    throw new InventoryError("INVALID_INPUT", "Expiry date is more than 15 years away");
  const r = await withTransaction(pool, (client) =>
    runIdempotent(client, k, "recordOpeningStock", v, async () => {
      await assertPair(client, actor, v.facilityId, v.medicineId);
      const exists = await client.query(
        "SELECT 1 FROM inventory_batch WHERE facility_id = $1 AND medicine_id = $2 AND batch_number = $3",
        [v.facilityId, v.medicineId, v.batchNumber],
      );
      if (exists.rowCount)
        throw new InventoryError(
          "DUPLICATE_BATCH",
          `Batch "${v.batchNumber}" is already on record at this facility. Correct it with a stock count instead.`,
        );
      const { rows } = await client.query<{ id: number }>(
        `INSERT INTO inventory_batch (facility_id, medicine_id, batch_number, expiry_date, unit_cost, on_hand)
         VALUES ($1,$2,$3,$4,$5,0) RETURNING id`,
        [v.facilityId, v.medicineId, v.batchNumber, v.expiryDate, v.unitCost ?? null],
      );
      const batchId = rows[0]!.id;
      await client.query(
        `INSERT INTO inventory_movement (batch_id, kind, quantity_delta, idempotency_key, reason, actor)
         VALUES ($1,'opening',$2,$3,$4,$5)`,
        [batchId, v.quantity, k, input.source ?? "Opening balance", actor.email],
      );
      await client.query("UPDATE inventory_batch SET on_hand = $2, status = $3 WHERE id = $1", [
        batchId,
        v.quantity,
        v.status,
      ]);
      await touchFacility(client, v.facilityId);
      await recordAudit(client, {
        actor,
        action: "inventory.opening_recorded",
        entityType: "inventory_batch",
        entityId: String(batchId),
        detail: { ...v, expiredWhenRecorded: v.expiryDate < input.asOf, source: input.source },
      });
      return { batchId };
    }),
  );
  return { batchId: r.result.batchId, replayed: r.replayed };
}

export const receiptSchema = z.object({
  facilityId: z.string().uuid(),
  medicineId: z.string().uuid(),
  batchNumber: z.string().trim().min(1).max(100),
  expiryDate: isoDate,
  quantity: qty,
  unitCost: z.number().nonnegative().max(1_000_000).nullable().optional(),
  source: z.string().trim().min(1).max(200),
});

/**
 * Records a delivery that did not arrive through a LASTMILE purchase order or transfer, for example
 * a central allocation. Adds to an existing batch with the same number and expiry, or registers it.
 */
export async function recordReceipt(
  pool: Pool,
  actor: Actor,
  input: z.input<typeof receiptSchema> & { idempotencyKey: string; asOf: string },
): Promise<{ batchId: number; replayed: boolean }> {
  const v = parse(receiptSchema, input);
  const k = parse(key, input.idempotencyKey);
  assertCan(actor, "inventory.adjust", { facilityId: v.facilityId });
  if (v.expiryDate < input.asOf)
    throw new InventoryError(
      "BATCH_EXPIRED",
      "This batch has already expired. Record expired stock as an opening balance with its true expiry, or do not receive it.",
    );
  const r = await withTransaction(pool, (client) =>
    runIdempotent(client, k, "recordReceipt", v, async () => {
      await assertPair(client, actor, v.facilityId, v.medicineId);
      const prior = await client.query<{ id: number; expiry_date: string; status: string }>(
        "SELECT id, expiry_date, status FROM inventory_batch WHERE facility_id = $1 AND medicine_id = $2 AND batch_number = $3",
        [v.facilityId, v.medicineId, v.batchNumber],
      );
      const p = prior.rows[0];
      if (p && p.expiry_date !== v.expiryDate)
        throw new InventoryError(
          "INVALID_INPUT",
          `Batch "${v.batchNumber}" is on record with expiry ${p.expiry_date}, not ${v.expiryDate}. Check the batch number.`,
        );
      if (p && p.status !== "active")
        throw new InventoryError("BATCH_NOT_ELIGIBLE", `Batch "${v.batchNumber}" is ${p.status}`);
      const { batchId } = await registerBatch(client, {
        facilityId: v.facilityId,
        medicineId: v.medicineId,
        batchNumber: v.batchNumber,
        expiryDate: v.expiryDate,
        unitCost: v.unitCost ?? undefined,
      });
      await client.query("SELECT 1 FROM inventory_batch WHERE id = $1 FOR UPDATE", [batchId]);
      await client.query(
        `INSERT INTO inventory_movement (batch_id, kind, quantity_delta, idempotency_key, reason, actor)
         VALUES ($1,'receipt',$2,$3,$4,$5)`,
        [batchId, v.quantity, k, `Receipt: ${v.source}`, actor.email],
      );
      await client.query(
        "UPDATE inventory_batch SET on_hand = on_hand + $2, updated_at = now() WHERE id = $1",
        [batchId, v.quantity],
      );
      await touchFacility(client, v.facilityId);
      await recordAudit(client, {
        actor,
        action: "inventory.receipt_recorded",
        entityType: "inventory_batch",
        entityId: String(batchId),
        detail: v,
      });
      return { batchId };
    }),
  );
  return { batchId: r.result.batchId, replayed: r.replayed };
}

export const dispensingSchema = z.object({
  facilityId: z.string().uuid(),
  medicineId: z.string().uuid(),
  day: isoDate,
  quantity: z.number().int().min(0).max(10_000_000),
  /** The facility ran out during the day, so the quantity understates demand. */
  stockRanOut: z.boolean().default(false),
});

/**
 * Records the aggregate quantity dispensed at a facility on one day (no patient information). The
 * units leave stock earliest-expiry-first from usable batches, and the day's consumption record is
 * created or increased, so demand history and physical stock stay consistent. A day that already
 * has imported historical figures is refused, because those figures did not change stock and adding
 * to them would mix the two.
 */
export async function recordDispensing(
  pool: Pool,
  actor: Actor,
  input: z.input<typeof dispensingSchema> & { idempotencyKey: string; asOf: string },
): Promise<{ dispensed: number; replayed: boolean }> {
  const v = parse(dispensingSchema, input);
  const k = parse(key, input.idempotencyKey);
  assertCan(actor, "inventory.adjust", { facilityId: v.facilityId });
  if (v.day > input.asOf)
    throw new InventoryError("INVALID_INPUT", "The day cannot be in the future");
  if (v.day < addDays(input.asOf, -7))
    throw new InventoryError(
      "INVALID_INPUT",
      "Dispensing can be recorded for the last 7 days. Import older history as consumption history.",
    );
  const r = await withTransaction(pool, (client) =>
    runIdempotent(client, k, "recordDispensing", v, async () => {
      await assertPair(client, actor, v.facilityId, v.medicineId);
      const existing = await client.query<{ id: number; source: string; status: string }>(
        "SELECT id, source, status FROM consumption_record WHERE facility_id = $1 AND medicine_id = $2 AND day = $3 FOR UPDATE",
        [v.facilityId, v.medicineId, v.day],
      );
      const rec = existing.rows[0];
      if (rec && rec.source === "import")
        throw new InventoryError(
          "INVALID_INPUT",
          "This day already has imported historical consumption, which did not change stock. Record dispensing for days after the imported history.",
        );
      let remaining = v.quantity;
      if (remaining > 0) {
        const { rows: batches } = await client.query<{
          id: number;
          on_hand: number;
          reserved: number;
          quarantined: number;
        }>(
          `SELECT id, on_hand, reserved, quarantined FROM inventory_batch
            WHERE facility_id = $1 AND medicine_id = $2 AND status = 'active' AND expiry_date >= $3
              AND on_hand - reserved - quarantined > 0
            ORDER BY id FOR UPDATE`,
          [v.facilityId, v.medicineId, v.day],
        );
        const fefo = await client.query<{ id: number }>(
          "SELECT id FROM inventory_batch WHERE id = ANY($1::bigint[]) ORDER BY expiry_date, id",
          [batches.map((b) => b.id)],
        );
        const byId = new Map(batches.map((b) => [b.id, b]));
        const available = batches.reduce((s, b) => s + b.on_hand - b.reserved - b.quarantined, 0);
        if (available < v.quantity)
          throw new InventoryError(
            "INSUFFICIENT_AVAILABLE",
            `Only ${available} usable units are on record. Record a stock count or receipt first if the shelf holds more.`,
          );
        for (const { id } of fefo.rows) {
          if (remaining === 0) break;
          const b = byId.get(id)!;
          const take = Math.min(remaining, b.on_hand - b.reserved - b.quarantined);
          await client.query(
            `INSERT INTO inventory_movement (batch_id, kind, quantity_delta, idempotency_key, reason, actor)
             VALUES ($1,'consumption',$2,$3,$4,$5)`,
            [id, -take, k, `Dispensed on ${v.day}`, actor.email],
          );
          await client.query(
            "UPDATE inventory_batch SET on_hand = on_hand - $2, updated_at = now() WHERE id = $1",
            [id, take],
          );
          remaining -= take;
        }
      }
      if (rec) {
        await client.query(
          "UPDATE consumption_record SET quantity = quantity + $2, status = CASE WHEN $3 THEN 'censored' ELSE status END WHERE id = $1",
          [rec.id, v.quantity, v.stockRanOut],
        );
      } else {
        await client.query(
          `INSERT INTO consumption_record (facility_id, medicine_id, day, quantity, status, source)
           VALUES ($1,$2,$3,$4,$5,'dispensing')`,
          [v.facilityId, v.medicineId, v.day, v.quantity, v.stockRanOut ? "censored" : "observed"],
        );
      }
      await touchFacility(client, v.facilityId);
      await recordAudit(client, {
        actor,
        action: "inventory.dispensing_recorded",
        entityType: "consumption_record",
        entityId: `${v.facilityId}|${v.medicineId}|${v.day}`,
        detail: v,
      });
      return { dispensed: v.quantity };
    }),
  );
  return { dispensed: r.result.dispensed, replayed: r.replayed };
}

async function batchInWorkspace(
  db: Db,
  actor: Actor,
  batchId: number,
): Promise<{ facility_id: string; on_hand: number; status: string; reserved: number }> {
  const { rows } = await db.query<{
    facility_id: string;
    on_hand: number;
    status: string;
    reserved: number;
  }>(
    `SELECT b.facility_id, b.on_hand, b.status, b.reserved FROM inventory_batch b JOIN facility f ON f.id = b.facility_id
      WHERE b.id = $1 AND f.workspace = $2`,
    [batchId, actor.workspace],
  );
  if (!rows[0]) throw new InventoryError("BATCH_NOT_FOUND", "No such batch in this workspace");
  return rows[0];
}

/** Sets a batch's physical count. The difference is recorded as an adjustment against the balance at that moment. */
export async function recordCount(
  pool: Pool,
  actor: Actor,
  input: { batchId: number; counted: number; reason: string; idempotencyKey: string },
): Promise<{ delta: number }> {
  const v = parse(
    z.object({
      batchId: z.number().int().positive(),
      counted: z.number().int().min(0).max(100_000_000),
      reason: z.string().trim().min(1).max(300),
      idempotencyKey: key,
    }),
    input,
  );
  const b = await batchInWorkspace(pool, actor, v.batchId);
  assertCan(actor, "inventory.adjust", { facilityId: b.facility_id });
  return withTransaction(pool, async (client) => {
    const cur = await client.query<{ on_hand: number }>(
      "SELECT on_hand FROM inventory_batch WHERE id = $1 FOR UPDATE",
      [v.batchId],
    );
    const delta = v.counted - cur.rows[0]!.on_hand;
    if (delta !== 0) {
      await adjustStock(client, {
        batchId: v.batchId,
        delta,
        kind: "adjustment",
        idempotencyKey: v.idempotencyKey,
        actor: actor.email,
        reason: `Count: ${v.reason}`,
      });
    }
    await touchFacility(client, b.facility_id);
    await recordAudit(client, {
      actor,
      action: "inventory.count_recorded",
      entityType: "inventory_batch",
      entityId: String(v.batchId),
      detail: { counted: v.counted, delta, reason: v.reason },
    });
    return { delta };
  });
}

/** Removes units that are damaged, lost, or expired and will be disposed of. */
export async function writeOffStock(
  pool: Pool,
  actor: Actor,
  input: { batchId: number; quantity: number; reason: string; idempotencyKey: string },
): Promise<void> {
  const v = parse(
    z.object({
      batchId: z.number().int().positive(),
      quantity: qty,
      reason: z.string().trim().min(1).max(300),
      idempotencyKey: key,
    }),
    input,
  );
  const b = await batchInWorkspace(pool, actor, v.batchId);
  assertCan(actor, "inventory.adjust", { facilityId: b.facility_id });
  await withTransaction(pool, async (client) => {
    await adjustStock(client, {
      batchId: v.batchId,
      delta: -v.quantity,
      kind: "write_off",
      idempotencyKey: v.idempotencyKey,
      actor: actor.email,
      reason: v.reason,
    });
    await recordAudit(client, {
      actor,
      action: "inventory.written_off",
      entityType: "inventory_batch",
      entityId: String(v.batchId),
      detail: { quantity: v.quantity, reason: v.reason },
    });
  });
}

/**
 * Places a batch on hold (quarantined, recalled, damaged) or releases it. Held batches are never
 * usable or transferable. A batch with units reserved for a transfer cannot be put on hold until
 * that transfer is cancelled or dispatched.
 */
export async function setBatchStatus(
  pool: Pool,
  actor: Actor,
  input: { batchId: number; status: BatchStatus; reason: string },
): Promise<void> {
  const v = parse(
    z.object({
      batchId: z.number().int().positive(),
      status: z.enum(BATCH_STATUSES),
      reason: z.string().trim().min(1).max(300),
    }),
    input,
  );
  const b = await batchInWorkspace(pool, actor, v.batchId);
  assertCan(actor, "inventory.adjust", { facilityId: b.facility_id });
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query<{ status: string; reserved: number }>(
      "SELECT status, reserved FROM inventory_batch WHERE id = $1 FOR UPDATE",
      [v.batchId],
    );
    const cur = rows[0]!;
    if (cur.status === v.status) return;
    if (v.status !== "active" && cur.reserved > 0)
      throw new InventoryError(
        "BATCH_RESERVED",
        `${cur.reserved} units of this batch are reserved for a transfer. Cancel or dispatch it first.`,
      );
    await client.query("UPDATE inventory_batch SET status = $2, updated_at = now() WHERE id = $1", [
      v.batchId,
      v.status,
    ]);
    await recordAudit(client, {
      actor,
      action: "inventory.batch_status_changed",
      entityType: "inventory_batch",
      entityId: String(v.batchId),
      detail: { before: cur.status, after: v.status, reason: v.reason },
    });
  });
}
