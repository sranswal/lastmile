import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { ProcurementRecommendation } from "../../domain/procurement";
import { addDays } from "../../lib/dates";
import { recordAudit } from "../auth/audit";
import { assertCan, ForbiddenError, type Actor } from "../auth/permissions";
import { receiveStock, registerBatch } from "../inventory/service";
import { runIdempotent, withTransaction, type Replayable } from "../inventory/tx";

/*
 * Purchase order workflow:
 *   requested (raised from a recommendation; not supply) -> confirmed by a different procurement
 *   user (now counted as supply from its expected date) -> received in one or more deliveries.
 * Requested and confirmed orders can be cancelled; delayed orders can be re-confirmed with a new date.
 */

export class OrderError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "INVALID_TRANSITION" | "SEPARATION_OF_DUTIES" | "INVALID_INPUT",
    message: string,
  ) {
    super(message);
    this.name = "OrderError";
  }
}

interface OrderRow {
  id: number;
  po_number: string;
  facility_id: string;
  medicine_id: string;
  quantity: number;
  received_quantity: number;
  status: string;
  requested_by: string | null;
  unit_cost: string;
  workspace: string;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

async function lockOrder(client: PoolClient, id: number, actor: Actor): Promise<OrderRow> {
  const { rows } = await client.query<OrderRow>(
    `SELECT p.id, p.po_number, p.facility_id, p.medicine_id, p.quantity, p.received_quantity, p.status, p.requested_by, p.unit_cost, f.workspace
       FROM purchase_order p JOIN facility f ON f.id = p.facility_id WHERE p.id = $1 FOR UPDATE OF p`,
    [id],
  );
  const o = rows[0];
  if (!o || o.workspace !== actor.workspace) throw new OrderError("NOT_FOUND", "Order not found");
  return o;
}

export async function requestOrder(
  pool: Pool,
  actor: Actor,
  input: {
    facilityId: string;
    medicineId: string;
    supplierId: string;
    quantity: number;
    unitCost: number | null;
    leadTimeDays: number;
    asOf: string;
    recommendation: ProcurementRecommendation;
    idempotencyKey: string;
  },
): Promise<Replayable<{ orderId: number; poNumber: string }>> {
  const v = z
    .object({
      quantity: z.number().int().positive().max(10_000_000),
      unitCost: z.number().nonnegative().nullable(),
      leadTimeDays: z.number().int().positive(),
      asOf: isoDate,
      idempotencyKey: z.string().min(8).max(200),
    })
    .safeParse(input);
  if (!v.success) throw new OrderError("INVALID_INPUT", "Enter a whole quantity above zero");
  assertCan(actor, "procurement.manage", { facilityId: input.facilityId });
  return withTransaction(pool, (client) =>
    runIdempotent(
      client,
      input.idempotencyKey,
      "requestOrder",
      { f: input.facilityId, m: input.medicineId, q: input.quantity, by: actor.userId },
      async () => {
        const f = await client.query("SELECT 1 FROM facility WHERE id = $1 AND workspace = $2", [
          input.facilityId,
          actor.workspace,
        ]);
        if (!f.rowCount) throw new ForbiddenError();
        const seq = await client.query<{ n: number }>(
          "SELECT count(*)::int + 1 AS n FROM purchase_order WHERE facility_id = $1",
          [input.facilityId],
        );
        const code = await client.query<{ code: string }>(
          "SELECT code FROM facility WHERE id = $1",
          [input.facilityId],
        );
        const poNumber = `PO-${code.rows[0]!.code}-${input.asOf.replace(/-/g, "")}-${seq.rows[0]!.n}`;
        const { rows } = await client.query<{ id: number }>(
          `INSERT INTO purchase_order (po_number, facility_id, medicine_id, supplier_id, quantity, unit_cost, ordered_on, expected_on, status, requested_by, recommendation)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'requested',$9,$10::jsonb) RETURNING id`,
          [
            poNumber,
            input.facilityId,
            input.medicineId,
            input.supplierId,
            input.quantity,
            input.unitCost,
            input.asOf,
            addDays(input.asOf, input.leadTimeDays),
            actor.userId,
            JSON.stringify(input.recommendation),
          ],
        );
        await recordAudit(client, {
          actor,
          action: "order.requested",
          entityType: "purchase_order",
          entityId: String(rows[0]!.id),
          detail: { poNumber, quantity: input.quantity, urgency: input.recommendation.urgency },
        });
        return { orderId: rows[0]!.id, poNumber };
      },
    ),
  );
}

/** Confirms a requested order as placed with the supplier. The requester cannot confirm their own request. */
export async function confirmOrder(
  pool: Pool,
  actor: Actor,
  input: { orderId: number; expectedOn: string; idempotencyKey: string },
): Promise<Replayable<{ status: string }>> {
  if (!isoDate.safeParse(input.expectedOn).success)
    throw new OrderError("INVALID_INPUT", "Enter the supplier's expected delivery date");
  return withTransaction(pool, (client) =>
    runIdempotent(
      client,
      input.idempotencyKey,
      "confirmOrder",
      { id: input.orderId, by: actor.userId },
      async () => {
        const o = await lockOrder(client, input.orderId, actor);
        assertCan(actor, "procurement.manage", { facilityId: o.facility_id });
        if (o.status !== "requested" && o.status !== "delayed")
          throw new OrderError("INVALID_TRANSITION", `A ${o.status} order cannot be confirmed`);
        if (o.status === "requested" && o.requested_by === actor.userId) {
          throw new OrderError(
            "SEPARATION_OF_DUTIES",
            "The person who requested an order cannot confirm it",
          );
        }
        await client.query(
          "UPDATE purchase_order SET status = 'confirmed', confirmed_by = $2, confirmed_at = now(), expected_on = $3 WHERE id = $1",
          [o.id, actor.userId, input.expectedOn],
        );
        await recordAudit(client, {
          actor,
          action: "order.confirmed",
          entityType: "purchase_order",
          entityId: String(o.id),
          detail: { expectedOn: input.expectedOn },
        });
        return { status: "confirmed" };
      },
    ),
  );
}

export async function markOrderDelayed(
  pool: Pool,
  actor: Actor,
  input: { orderId: number; note: string; idempotencyKey: string },
) {
  return withTransaction(pool, (client) =>
    runIdempotent(
      client,
      input.idempotencyKey,
      "delayOrder",
      { id: input.orderId, by: actor.userId },
      async () => {
        const o = await lockOrder(client, input.orderId, actor);
        assertCan(actor, "procurement.manage", { facilityId: o.facility_id });
        if (o.status !== "confirmed")
          throw new OrderError(
            "INVALID_TRANSITION",
            "Only a confirmed order can be marked delayed",
          );
        await client.query(
          "UPDATE purchase_order SET status = 'delayed', note = $2 WHERE id = $1",
          [o.id, input.note],
        );
        await recordAudit(client, {
          actor,
          action: "order.delayed",
          entityType: "purchase_order",
          entityId: String(o.id),
          detail: { note: input.note },
        });
        return { status: "delayed" };
      },
    ),
  );
}

export async function cancelOrder(
  pool: Pool,
  actor: Actor,
  input: { orderId: number; note: string; idempotencyKey: string },
) {
  if (!input.note.trim()) throw new OrderError("INVALID_INPUT", "Give a reason for cancelling");
  return withTransaction(pool, (client) =>
    runIdempotent(
      client,
      input.idempotencyKey,
      "cancelOrder",
      { id: input.orderId, by: actor.userId },
      async () => {
        const o = await lockOrder(client, input.orderId, actor);
        assertCan(actor, "procurement.manage", { facilityId: o.facility_id });
        if (!["requested", "confirmed", "delayed"].includes(o.status) || o.received_quantity > 0) {
          throw new OrderError("INVALID_TRANSITION", "This order can no longer be cancelled");
        }
        await client.query(
          "UPDATE purchase_order SET status = 'cancelled', note = $2 WHERE id = $1",
          [o.id, input.note],
        );
        await recordAudit(client, {
          actor,
          action: "order.cancelled",
          entityType: "purchase_order",
          entityId: String(o.id),
          detail: { note: input.note },
        });
        return { status: "cancelled" };
      },
    ),
  );
}

/**
 * Records a delivery against a confirmed or delayed order. The batch number and expiry come from
 * the delivered goods. Partial deliveries keep the remainder counted as incoming supply.
 */
export async function receiveOrder(
  pool: Pool,
  actor: Actor,
  input: {
    orderId: number;
    quantity: number;
    batchNumber: string;
    expiryDate: string;
    asOf: string;
    idempotencyKey: string;
  },
): Promise<Replayable<{ status: string; received: number; outstanding: number }>> {
  const v = z
    .object({
      quantity: z.number().int().positive(),
      batchNumber: z.string().trim().min(1).max(100),
      expiryDate: isoDate,
      asOf: isoDate,
    })
    .safeParse(input);
  if (!v.success)
    throw new OrderError(
      "INVALID_INPUT",
      "Enter the received quantity, batch number, and expiry date",
    );
  if (input.expiryDate < input.asOf)
    throw new OrderError("INVALID_INPUT", "Expired stock cannot be received into usable inventory");
  return withTransaction(pool, (client) =>
    runIdempotent(
      client,
      input.idempotencyKey,
      "receiveOrder",
      { id: input.orderId, q: input.quantity, b: input.batchNumber, by: actor.userId },
      async () => {
        const o = await lockOrder(client, input.orderId, actor);
        assertCan(actor, "order.receive", { facilityId: o.facility_id });
        if (o.status !== "confirmed" && o.status !== "delayed")
          throw new OrderError("INVALID_TRANSITION", `A ${o.status} order cannot be received`);
        const open = o.quantity - o.received_quantity;
        if (input.quantity > open)
          throw new OrderError(
            "INVALID_INPUT",
            `Only ${open} units remain outstanding on this order`,
          );
        const { batchId } = await registerBatch(client, {
          facilityId: o.facility_id,
          medicineId: o.medicine_id,
          batchNumber: input.batchNumber.trim(),
          expiryDate: input.expiryDate,
          unitCost: o.unit_cost === null ? undefined : Number(o.unit_cost),
        });
        await receiveStock(client, {
          batchId,
          quantity: input.quantity,
          idempotencyKey: `${input.idempotencyKey}:stock`,
          actor: actor.email,
          reason: `${o.po_number} received`,
        });
        const received = o.received_quantity + input.quantity;
        const status = received === o.quantity ? "received" : o.status;
        await client.query(
          "UPDATE purchase_order SET received_quantity = $2, status = $3 WHERE id = $1",
          [o.id, received, status],
        );
        await client.query("UPDATE facility SET inventory_updated_at = now() WHERE id = $1", [
          o.facility_id,
        ]);
        await recordAudit(client, {
          actor,
          action: status === "received" ? "order.received" : "order.partially_received",
          entityType: "purchase_order",
          entityId: String(o.id),
          detail: {
            quantity: input.quantity,
            batchNumber: input.batchNumber,
            expiryDate: input.expiryDate,
          },
        });
        return { status, received, outstanding: o.quantity - received };
      },
    ),
  );
}
