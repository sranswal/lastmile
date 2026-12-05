import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { InventoryError } from "./errors";
import { runIdempotent, withTransaction, type Replayable } from "./tx";

/*
 * Inventory core. Every mutation runs in one short transaction that updates the batch balance,
 * the reservation, and the append-only ledger together.
 *
 * Lock order: batch rows first, in ascending id; reservation rows only after their batch is locked.
 * Following one global order prevents deadlocks between concurrent multi-batch operations.
 *
 * Quantity vocabulary:
 *   on_hand       physical units present
 *   reserved      units promised to open reservations (still on hand)
 *   quarantined   units on hold (still on hand)
 *   available     on_hand - reserved - quarantined
 */

const quantity = z.number().int().positive().max(1_000_000_000);
const key = z.string().min(1).max(200);
const actor = z.string().min(1).max(200);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

type BatchRow = {
  id: number;
  status: string;
  expiry_date: string;
  on_hand: number;
  reserved: number;
  quarantined: number;
};

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new InventoryError("INVALID_INPUT", result.error.issues.map((i) => i.message).join("; "));
  }
  return result.data;
}

async function lockBatches(client: PoolClient, ids: number[]): Promise<Map<number, BatchRow>> {
  const sorted = [...new Set(ids)].sort((a, b) => a - b);
  const { rows } = await client.query<BatchRow>(
    `SELECT id, status, expiry_date, on_hand, reserved, quarantined
       FROM inventory_batch WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE`,
    [sorted],
  );
  const map = new Map(rows.map((r) => [r.id, r]));
  for (const id of sorted) {
    if (!map.has(id)) throw new InventoryError("BATCH_NOT_FOUND", `Batch ${id} does not exist`);
  }
  return map;
}

async function insertMovement(
  client: PoolClient,
  m: {
    batchId: number;
    kind: "receipt" | "dispatch" | "adjustment" | "write_off";
    delta: number;
    key: string;
    reservationId?: number;
    reason?: string;
    actor: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO inventory_movement (batch_id, kind, quantity_delta, idempotency_key, reservation_id, reason, actor)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [m.batchId, m.kind, m.delta, m.key, m.reservationId ?? null, m.reason ?? null, m.actor],
  );
}

/**
 * Registers a batch with zero balances. Stock enters only through receiveStock so the ledger is
 * always the origin of every on-hand unit. Re-registering the same natural key returns the batch.
 */
export async function registerBatch(
  pool: Pool,
  input: {
    facilityId: string;
    medicineId: string;
    batchNumber: string;
    expiryDate: string;
    unitCost?: number;
  },
): Promise<{ batchId: number; created: boolean }> {
  const v = parse(
    z.object({
      facilityId: z.string().uuid(),
      medicineId: z.string().uuid(),
      batchNumber: z.string().min(1).max(100),
      expiryDate: isoDate,
      unitCost: z.number().nonnegative().optional(),
    }),
    input,
  );
  const { rows } = await pool.query<{ id: number; inserted: boolean }>(
    `INSERT INTO inventory_batch (facility_id, medicine_id, batch_number, expiry_date, unit_cost)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (facility_id, medicine_id, batch_number)
     DO UPDATE SET updated_at = inventory_batch.updated_at
     RETURNING id, (xmax = 0) AS inserted`,
    [v.facilityId, v.medicineId, v.batchNumber, v.expiryDate, v.unitCost ?? null],
  );
  return { batchId: rows[0]!.id, created: rows[0]!.inserted };
}

export type StockChange = { batchId: number; onHand: number };

/** Adds received units to an existing batch. */
export async function receiveStock(
  pool: Pool,
  input: {
    batchId: number;
    quantity: number;
    idempotencyKey: string;
    actor: string;
    reason?: string;
  },
): Promise<Replayable<StockChange>> {
  const v = parse(
    z.object({
      batchId: z.number().int().positive(),
      quantity,
      idempotencyKey: key,
      actor,
      reason: z.string().max(500).optional(),
    }),
    input,
  );
  return withTransaction(pool, (client) =>
    runIdempotent(client, v.idempotencyKey, "receiveStock", v, async () => {
      const batches = await lockBatches(client, [v.batchId]);
      const batch = batches.get(v.batchId)!;
      if (batch.status !== "active") {
        throw new InventoryError("BATCH_NOT_ELIGIBLE", `Batch ${v.batchId} is ${batch.status}`);
      }
      await insertMovement(client, {
        batchId: v.batchId,
        kind: "receipt",
        delta: v.quantity,
        key: v.idempotencyKey,
        reason: v.reason,
        actor: v.actor,
      });
      const { rows } = await client.query<{ on_hand: number }>(
        "UPDATE inventory_batch SET on_hand = on_hand + $2, updated_at = now() WHERE id = $1 RETURNING on_hand",
        [v.batchId, v.quantity],
      );
      return { batchId: v.batchId, onHand: rows[0]!.on_hand };
    }),
  );
}

/**
 * Corrects physical stock (count variance, damage, loss). A negative delta may never cut into
 * units that are reserved or quarantined; release those first.
 */
export async function adjustStock(
  pool: Pool,
  input: {
    batchId: number;
    delta: number;
    kind: "adjustment" | "write_off";
    idempotencyKey: string;
    actor: string;
    reason: string;
  },
): Promise<Replayable<StockChange>> {
  const v = parse(
    z.object({
      batchId: z.number().int().positive(),
      delta: z
        .number()
        .int()
        .refine((n) => n !== 0, "delta must be non-zero")
        .refine((n) => Math.abs(n) <= 1_000_000_000),
      kind: z.enum(["adjustment", "write_off"]),
      idempotencyKey: key,
      actor,
      reason: z.string().min(1).max(500),
    }),
    input,
  );
  if (v.kind === "write_off" && v.delta > 0) {
    throw new InventoryError("INVALID_INPUT", "write_off must reduce stock");
  }
  return withTransaction(pool, (client) =>
    runIdempotent(client, v.idempotencyKey, "adjustStock", v, async () => {
      const batch = (await lockBatches(client, [v.batchId])).get(v.batchId)!;
      if (batch.on_hand + v.delta < batch.reserved + batch.quarantined) {
        throw new InventoryError(
          "INSUFFICIENT_UNCOMMITTED",
          `Adjustment would cut into reserved or quarantined units of batch ${v.batchId}`,
        );
      }
      await insertMovement(client, {
        batchId: v.batchId,
        kind: v.kind,
        delta: v.delta,
        key: v.idempotencyKey,
        reason: v.reason,
        actor: v.actor,
      });
      const { rows } = await client.query<{ on_hand: number }>(
        "UPDATE inventory_batch SET on_hand = on_hand + $2, updated_at = now() WHERE id = $1 RETURNING on_hand",
        [v.batchId, v.delta],
      );
      return { batchId: v.batchId, onHand: rows[0]!.on_hand };
    }),
  );
}

export type ReservationRef = { reservationId: number; batchId: number; quantity: number };

/**
 * Reserves units across one or more batches atomically: either every allocation is reserved or
 * none is. A batch is eligible only if it is active and not expired on `asOfDate`
 * (expiry_date >= asOfDate, i.e. usable through its expiry date; the facility-local date is the
 * caller's responsibility).
 */
export async function reserveStock(
  pool: Pool,
  input: {
    allocations: { batchId: number; quantity: number }[];
    ownerRef: string;
    idempotencyKey: string;
    asOfDate: string;
  },
): Promise<Replayable<ReservationRef[]>> {
  const v = parse(
    z.object({
      allocations: z
        .array(z.object({ batchId: z.number().int().positive(), quantity }))
        .min(1)
        .max(100),
      ownerRef: z.string().min(1).max(200),
      idempotencyKey: key,
      asOfDate: isoDate,
    }),
    input,
  );
  const ids = v.allocations.map((a) => a.batchId);
  if (new Set(ids).size !== ids.length) {
    throw new InventoryError("INVALID_INPUT", "Each batch may appear once per reservation request");
  }
  return withTransaction(pool, (client) =>
    runIdempotent(client, v.idempotencyKey, "reserveStock", v, async () => {
      const batches = await lockBatches(client, ids);
      const ordered = [...v.allocations].sort((a, b) => a.batchId - b.batchId);
      const refs: ReservationRef[] = [];
      for (const alloc of ordered) {
        const b = batches.get(alloc.batchId)!;
        if (b.status !== "active") {
          throw new InventoryError("BATCH_NOT_ELIGIBLE", `Batch ${b.id} is ${b.status}`);
        }
        if (b.expiry_date < v.asOfDate) {
          throw new InventoryError("BATCH_EXPIRED", `Batch ${b.id} expired on ${b.expiry_date}`);
        }
        const available = b.on_hand - b.reserved - b.quarantined;
        if (alloc.quantity > available) {
          throw new InventoryError(
            "INSUFFICIENT_AVAILABLE",
            `Batch ${b.id} has ${available} available, ${alloc.quantity} requested`,
          );
        }
        const { rows } = await client.query<{ id: number }>(
          `INSERT INTO reservation (batch_id, quantity, owner_ref, request_key)
           VALUES ($1,$2,$3,$4) RETURNING id`,
          [b.id, alloc.quantity, v.ownerRef, v.idempotencyKey],
        );
        await client.query(
          "UPDATE inventory_batch SET reserved = reserved + $2, updated_at = now() WHERE id = $1",
          [b.id, alloc.quantity],
        );
        refs.push({ reservationId: rows[0]!.id, batchId: b.id, quantity: alloc.quantity });
      }
      return refs;
    }),
  );
}

type ReservationRow = {
  id: number;
  batch_id: number;
  quantity: number;
  consumed_quantity: number;
  released_quantity: number;
  status: string;
};

/** Locks the batch first, then the reservation, per the global lock order. */
async function lockReservation(client: PoolClient, reservationId: number): Promise<ReservationRow> {
  const peek = await client.query<{ batch_id: number }>(
    "SELECT batch_id FROM reservation WHERE id = $1",
    [reservationId],
  );
  if (peek.rowCount === 0) {
    throw new InventoryError(
      "RESERVATION_NOT_FOUND",
      `Reservation ${reservationId} does not exist`,
    );
  }
  await lockBatches(client, [peek.rows[0]!.batch_id]);
  const { rows } = await client.query<ReservationRow>(
    `SELECT id, batch_id, quantity, consumed_quantity, released_quantity, status
       FROM reservation WHERE id = $1 FOR UPDATE`,
    [reservationId],
  );
  return rows[0]!;
}

function closedStatus(r: { consumed: number; released: number }): string {
  if (r.released === 0) return "consumed";
  if (r.consumed === 0) return "released";
  return "closed";
}

export type ReservationOutcome = { reservationId: number; remaining: number; status: string };

/** Releases reserved units back to availability. Omit `quantity` to release the whole remainder. */
export async function releaseReservation(
  pool: Pool,
  input: { reservationId: number; quantity?: number; idempotencyKey: string },
): Promise<Replayable<ReservationOutcome>> {
  const v = parse(
    z.object({
      reservationId: z.number().int().positive(),
      quantity: quantity.optional(),
      idempotencyKey: key,
    }),
    input,
  );
  return withTransaction(pool, (client) =>
    runIdempotent(client, v.idempotencyKey, "releaseReservation", v, async () => {
      const r = await lockReservation(client, v.reservationId);
      const remaining = r.quantity - r.consumed_quantity - r.released_quantity;
      if (r.status !== "active" || remaining === 0) {
        throw new InventoryError(
          "RESERVATION_NOT_ACTIVE",
          `Reservation ${r.id} has nothing left to release`,
        );
      }
      const qty = v.quantity ?? remaining;
      if (qty > remaining) {
        throw new InventoryError(
          "QUANTITY_EXCEEDS_RESERVATION",
          `Reservation ${r.id} has ${remaining} remaining`,
        );
      }
      const released = r.released_quantity + qty;
      const left = remaining - qty;
      const status =
        left === 0 ? closedStatus({ consumed: r.consumed_quantity, released }) : "active";
      await client.query(
        "UPDATE reservation SET released_quantity = $2, status = $3, updated_at = now() WHERE id = $1",
        [r.id, released, status],
      );
      await client.query(
        "UPDATE inventory_batch SET reserved = reserved - $2, updated_at = now() WHERE id = $1",
        [r.batch_id, qty],
      );
      return { reservationId: r.id, remaining: left, status };
    }),
  );
}

/**
 * Converts reserved units into a physical issue (for example when a transfer is dispatched).
 * The units leave on_hand and reserved together and a dispatch movement is recorded.
 */
export async function consumeReservation(
  pool: Pool,
  input: {
    reservationId: number;
    quantity: number;
    idempotencyKey: string;
    actor: string;
    reason?: string;
  },
): Promise<Replayable<ReservationOutcome>> {
  const v = parse(
    z.object({
      reservationId: z.number().int().positive(),
      quantity,
      idempotencyKey: key,
      actor,
      reason: z.string().max(500).optional(),
    }),
    input,
  );
  return withTransaction(pool, (client) =>
    runIdempotent(client, v.idempotencyKey, "consumeReservation", v, async () => {
      const r = await lockReservation(client, v.reservationId);
      const remaining = r.quantity - r.consumed_quantity - r.released_quantity;
      if (r.status !== "active" || remaining === 0) {
        throw new InventoryError("RESERVATION_NOT_ACTIVE", `Reservation ${r.id} is not active`);
      }
      if (v.quantity > remaining) {
        throw new InventoryError(
          "QUANTITY_EXCEEDS_RESERVATION",
          `Reservation ${r.id} has ${remaining} remaining`,
        );
      }
      const consumed = r.consumed_quantity + v.quantity;
      const left = remaining - v.quantity;
      const status =
        left === 0 ? closedStatus({ consumed, released: r.released_quantity }) : "active";
      await insertMovement(client, {
        batchId: r.batch_id,
        kind: "dispatch",
        delta: -v.quantity,
        key: v.idempotencyKey,
        reservationId: r.id,
        reason: v.reason,
        actor: v.actor,
      });
      await client.query(
        "UPDATE reservation SET consumed_quantity = $2, status = $3, updated_at = now() WHERE id = $1",
        [r.id, consumed, status],
      );
      await client.query(
        "UPDATE inventory_batch SET on_hand = on_hand - $2, reserved = reserved - $2, updated_at = now() WHERE id = $1",
        [r.batch_id, v.quantity],
      );
      return { reservationId: r.id, remaining: left, status };
    }),
  );
}

export type Drift = {
  batchId: number;
  kind: "on_hand" | "reserved";
  recorded: number;
  derived: number;
};

/**
 * Recomputes balances from the authoritative records and reports any difference. Read-only:
 * correcting drift is a separate, authorized action. Optionally scoped to one facility.
 *   on_hand  derived from the sum of ledger movements
 *   reserved derived from open reservations' remaining quantities
 */
export async function reconcileInventory(
  pool: Pool,
  scope: { facilityId?: string } = {},
): Promise<Drift[]> {
  const { rows } = await pool.query<{
    id: number;
    kind: "on_hand" | "reserved";
    recorded: number;
    derived: number;
  }>(
    `WITH ledger AS (
       SELECT batch_id, COALESCE(sum(quantity_delta), 0)::int AS total FROM inventory_movement GROUP BY batch_id
     ), open_res AS (
       SELECT batch_id, COALESCE(sum(quantity - consumed_quantity - released_quantity), 0)::int AS total
         FROM reservation WHERE status = 'active' GROUP BY batch_id
     )
     SELECT b.id, 'on_hand' AS kind, b.on_hand AS recorded, COALESCE(l.total, 0) AS derived
       FROM inventory_batch b LEFT JOIN ledger l ON l.batch_id = b.id
      WHERE ($1::uuid IS NULL OR b.facility_id = $1) AND b.on_hand <> COALESCE(l.total, 0)
     UNION ALL
     SELECT b.id, 'reserved', b.reserved, COALESCE(r.total, 0)
       FROM inventory_batch b LEFT JOIN open_res r ON r.batch_id = b.id
      WHERE ($1::uuid IS NULL OR b.facility_id = $1) AND b.reserved <> COALESCE(r.total, 0)
     ORDER BY 1, 2`,
    [scope.facilityId ?? null],
  );
  return rows.map((r) => ({
    batchId: r.id,
    kind: r.kind,
    recorded: r.recorded,
    derived: r.derived,
  }));
}
