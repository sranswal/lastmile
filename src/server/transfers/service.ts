import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { TransferProposal, TransferValidation } from "../../domain/redistribution";
import { recordAudit } from "../auth/audit";
import { assertCan, can, ForbiddenError, type Actor } from "../auth/permissions";
import {
  consumeReservation,
  receiveStock,
  reconcileInventory,
  registerBatch,
  releaseReservation,
  reserveStock,
} from "../inventory/service";
import { runIdempotent, withTransaction, type Replayable } from "../inventory/tx";
import { assertTransition, TransferError, type TransferStatus } from "./lifecycle";

/*
 * Transfer workflow. Each operation is one short transaction that changes the transfer, its
 * reservations, and the inventory ledger together, and writes the audit trail in the same commit.
 *
 * Lock order: transfer row, then batch rows (ascending id), then reservation rows. Inventory
 * operations join the surrounding transaction, so a failure anywhere rolls everything back.
 * Expensive analytics (forecasting, revalidation) run before the transaction starts.
 */

const key = z.string().min(1).max(200);
const qty = z.number().int().nonnegative().max(1_000_000_000);

interface TransferRow {
  id: string;
  seq: number;
  workspace: string;
  medicine_id: string;
  donor_facility_id: string;
  recipient_facility_id: string;
  status: TransferStatus;
  quantity: number;
  proposed_by: string;
}

interface LineRow {
  id: number;
  donor_batch_id: number;
  batch_number: string;
  expiry_date: string;
  unit_cost: string | null;
  quantity: number;
  reservation_id: number | null;
  dispatched_quantity: number;
  received_quantity: number;
  lost_quantity: number;
  recipient_batch_id: number | null;
}

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success)
    throw new TransferError("INVALID_QUANTITY", r.error.issues.map((i) => i.message).join("; "));
  return r.data;
}

async function lockTransfer(
  client: PoolClient,
  id: string,
  actor: Actor,
): Promise<{ t: TransferRow; lines: LineRow[] }> {
  const { rows } = await client.query<TransferRow>(
    `SELECT id, seq, workspace, medicine_id, donor_facility_id, recipient_facility_id, status, quantity, proposed_by
       FROM transfer_order WHERE id = $1 FOR UPDATE`,
    [id],
  );
  const t = rows[0];
  // Records in another workspace are reported as missing, not forbidden, so their existence is not disclosed.
  if (!t || t.workspace !== actor.workspace)
    throw new TransferError("NOT_FOUND", "Transfer not found");
  const lines = await client.query<LineRow>(
    `SELECT id, donor_batch_id, batch_number, expiry_date, unit_cost, quantity, reservation_id,
            dispatched_quantity, received_quantity, lost_quantity, recipient_batch_id
       FROM transfer_line WHERE transfer_id = $1 ORDER BY donor_batch_id`,
    [id],
  );
  return { t, lines: lines.rows };
}

async function setStatus(
  client: PoolClient,
  t: TransferRow,
  to: TransferStatus,
  extra = "",
  params: unknown[] = [],
) {
  assertTransition(t.status, to);
  await client.query(
    `UPDATE transfer_order SET status = $2, updated_at = now()${extra} WHERE id = $1`,
    [t.id, to, ...params],
  );
}

async function touchFacility(client: PoolClient, facilityId: string) {
  await client.query("UPDATE facility SET inventory_updated_at = now() WHERE id = $1", [
    facilityId,
  ]);
}

function canEither(actor: Actor, action: Parameters<typeof can>[1], t: TransferRow) {
  return (
    can(actor, action, { facilityId: t.donor_facility_id }) ||
    can(actor, action, { facilityId: t.recipient_facility_id })
  );
}

/**
 * Submits a validated recommendation for approval. Nothing is reserved yet, and the transfer is not
 * counted as supply until it is approved.
 */
export async function submitTransfer(
  pool: Pool,
  actor: Actor,
  input: {
    proposal: TransferProposal;
    workspace: string;
    medicineId: string;
    policyVersion: string;
    idempotencyKey: string;
  },
): Promise<Replayable<{ transferId: string; seq: number }>> {
  const p = input.proposal;
  if (input.workspace !== actor.workspace) throw new ForbiddenError();
  if (
    !can(actor, "transfer.propose", { facilityId: p.recipient.id }) &&
    !can(actor, "transfer.propose", { facilityId: p.donor.id })
  ) {
    throw new ForbiddenError();
  }
  parse(key, input.idempotencyKey);
  if (p.lines.length === 0 || p.quantity <= 0)
    throw new TransferError("INVALID_QUANTITY", "A transfer needs at least one unit");

  return withTransaction(pool, (client) =>
    runIdempotent(
      client,
      input.idempotencyKey,
      "submitTransfer",
      { id: p.id, lines: p.lines, by: actor.userId },
      async () => {
        // Serialize submissions for the same donor, recipient, and medicine so duplicates cannot race in.
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
          `transfer:${p.donor.id}:${p.recipient.id}:${input.medicineId}`,
        ]);
        const dup = await client.query(
          `SELECT 1 FROM transfer_order WHERE donor_facility_id = $1 AND recipient_facility_id = $2 AND medicine_id = $3
            AND status IN ('pending_approval','reserved')`,
          [p.donor.id, p.recipient.id, input.medicineId],
        );
        if (dup.rowCount) {
          throw new TransferError(
            "DUPLICATE_ACTIVE_TRANSFER",
            "A transfer between these facilities for this medicine is already awaiting approval or dispatch",
          );
        }
        const { rows } = await client.query<{ id: string; seq: number }>(
          `INSERT INTO transfer_order (workspace, medicine_id, donor_facility_id, recipient_facility_id, quantity, transit_hours,
                                     transport_cost, expected_arrival, outcome, proposal, policy_version, proposed_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12) RETURNING id, seq`,
          [
            input.workspace,
            input.medicineId,
            p.donor.id,
            p.recipient.id,
            p.quantity,
            p.timing.transitHours,
            p.estimatedCost.transport,
            p.timing.arrivalAt,
            p.outcome,
            JSON.stringify(p),
            input.policyVersion,
            actor.userId,
          ],
        );
        const transferId = rows[0]!.id;
        for (const l of p.lines) {
          const b = await client.query<{
            facility_id: string;
            medicine_id: string;
            unit_cost: string | null;
          }>("SELECT facility_id, medicine_id, unit_cost FROM inventory_batch WHERE id = $1", [
            l.batchId,
          ]);
          const batch = b.rows[0];
          if (
            !batch ||
            batch.facility_id !== p.donor.id ||
            batch.medicine_id !== input.medicineId
          ) {
            throw new TransferError(
              "STALE_PROPOSAL",
              `Batch ${l.batchId} does not belong to the donor for this medicine`,
            );
          }
          await client.query(
            `INSERT INTO transfer_line (transfer_id, donor_batch_id, batch_number, expiry_date, unit_cost, quantity)
           VALUES ($1,$2,$3,$4,$5,$6)`,
            [
              transferId,
              l.batchId,
              l.batchNumber ?? String(l.batchId),
              l.expiryDate,
              batch.unit_cost,
              l.quantity,
            ],
          );
        }
        await recordAudit(client, {
          actor,
          action: "transfer.submitted",
          entityType: "transfer",
          entityId: transferId,
          detail: {
            quantity: p.quantity,
            donor: p.donor.code,
            recipient: p.recipient.code,
            outcome: p.outcome,
            policyVersion: input.policyVersion,
          },
        });
        return { transferId, seq: rows[0]!.seq };
      },
    ),
  );
}

/**
 * Approves a pending transfer and reserves its stock in the same transaction. `validation` must be
 * computed against current records just before calling; a failed validation blocks approval.
 * The approver cannot be the person who submitted the transfer.
 */
export async function approveTransfer(
  pool: Pool,
  actor: Actor,
  input: {
    transferId: string;
    idempotencyKey: string;
    asOfDate: string;
    validation: TransferValidation;
    note?: string;
  },
): Promise<Replayable<{ status: TransferStatus }>> {
  parse(key, input.idempotencyKey);
  return withTransaction(pool, (client) =>
    runIdempotent(
      client,
      input.idempotencyKey,
      "approveTransfer",
      { id: input.transferId, by: actor.userId },
      async () => {
        const { t, lines } = await lockTransfer(client, input.transferId, actor);
        assertCan(actor, "transfer.approve", { facilityId: t.donor_facility_id });
        if (t.proposed_by === actor.userId) {
          throw new TransferError(
            "SEPARATION_OF_DUTIES",
            "The person who submitted a transfer cannot approve it",
          );
        }
        assertTransition(t.status, "reserved");
        if (!input.validation.ok) {
          throw new TransferError(
            "STALE_PROPOSAL",
            `This transfer no longer passes its checks. ${input.validation.reason ?? ""}`.trim(),
          );
        }
        // Reserving re-checks availability and expiry under row locks, so stock used since validation is caught here.
        const reserved = await reserveStock(client, {
          allocations: lines.map((l) => ({ batchId: l.donor_batch_id, quantity: l.quantity })),
          ownerRef: `transfer:${t.id}`,
          idempotencyKey: `${input.idempotencyKey}:reserve`,
          asOfDate: input.asOfDate,
        });
        for (const r of reserved.result) {
          await client.query(
            "UPDATE transfer_line SET reservation_id = $3 WHERE transfer_id = $1 AND donor_batch_id = $2",
            [t.id, r.batchId, r.reservationId],
          );
        }
        await setStatus(
          client,
          t,
          "reserved",
          ", decided_by = $3, decided_at = now(), decision_note = $4",
          [actor.userId, input.note ?? null],
        );
        await recordAudit(client, {
          actor,
          action: "transfer.approved",
          entityType: "transfer",
          entityId: t.id,
          detail: { checks: input.validation.checks.length, note: input.note ?? null },
        });
        await recordAudit(client, {
          actor,
          action: "transfer.reserved",
          entityType: "transfer",
          entityId: t.id,
          detail: { reservations: reserved.result },
        });
        return { status: "reserved" as const };
      },
    ),
  );
}

export async function rejectTransfer(
  pool: Pool,
  actor: Actor,
  input: { transferId: string; idempotencyKey: string; note: string },
): Promise<Replayable<{ status: TransferStatus }>> {
  parse(z.object({ idempotencyKey: key, note: z.string().min(1).max(1000) }), input);
  return withTransaction(pool, (client) =>
    runIdempotent(
      client,
      input.idempotencyKey,
      "rejectTransfer",
      { id: input.transferId, by: actor.userId },
      async () => {
        const { t } = await lockTransfer(client, input.transferId, actor);
        assertCan(actor, "transfer.approve", { facilityId: t.donor_facility_id });
        await setStatus(
          client,
          t,
          "rejected",
          ", decided_by = $3, decided_at = now(), decision_note = $4",
          [actor.userId, input.note],
        );
        await recordAudit(client, {
          actor,
          action: "transfer.rejected",
          entityType: "transfer",
          entityId: t.id,
          detail: { note: input.note },
        });
        return { status: "rejected" as const };
      },
    ),
  );
}

/** Cancels a transfer before dispatch and releases any reserved stock. */
export async function cancelTransfer(
  pool: Pool,
  actor: Actor,
  input: { transferId: string; idempotencyKey: string; note: string },
): Promise<Replayable<{ status: TransferStatus; released: number }>> {
  parse(z.object({ idempotencyKey: key, note: z.string().min(1).max(1000) }), input);
  return withTransaction(pool, (client) =>
    runIdempotent(
      client,
      input.idempotencyKey,
      "cancelTransfer",
      { id: input.transferId, by: actor.userId },
      async () => {
        const { t, lines } = await lockTransfer(client, input.transferId, actor);
        if (!canEither(actor, "transfer.cancel", t)) throw new ForbiddenError();
        assertTransition(t.status, "cancelled");
        let released = 0;
        for (const l of lines) {
          if (l.reservation_id === null) continue;
          const r = await releaseReservation(client, {
            reservationId: l.reservation_id,
            idempotencyKey: `${input.idempotencyKey}:release:${l.id}`,
          });
          released += l.quantity - r.result.remaining;
        }
        await setStatus(client, t, "cancelled", ", decision_note = coalesce(decision_note, $3)", [
          input.note,
        ]);
        await recordAudit(client, {
          actor,
          action: "transfer.cancelled",
          entityType: "transfer",
          entityId: t.id,
          detail: { note: input.note, releasedUnits: released },
        });
        return { status: "cancelled" as const, released };
      },
    ),
  );
}

/**
 * Records that stock left the donor. Lines may ship less than planned; the shortfall is released
 * back to the donor's available stock and only the shipped units remain outstanding.
 */
export async function dispatchTransfer(
  pool: Pool,
  actor: Actor,
  input: {
    transferId: string;
    idempotencyKey: string;
    shipped?: { lineId: number; quantity: number }[];
  },
): Promise<Replayable<{ status: TransferStatus; dispatched: number; released: number }>> {
  parse(key, input.idempotencyKey);
  if (input.shipped)
    parse(
      z.array(z.object({ lineId: z.number().int().positive(), quantity: qty })).max(100),
      input.shipped,
    );
  return withTransaction(pool, (client) =>
    runIdempotent(
      client,
      input.idempotencyKey,
      "dispatchTransfer",
      { id: input.transferId, shipped: input.shipped ?? null, by: actor.userId },
      async () => {
        const { t, lines } = await lockTransfer(client, input.transferId, actor);
        assertCan(actor, "transfer.dispatch", { facilityId: t.donor_facility_id });
        assertTransition(t.status, "dispatched");
        const shipped = new Map(
          (input.shipped ?? lines.map((l) => ({ lineId: l.id, quantity: l.quantity }))).map((s) => [
            s.lineId,
            s.quantity,
          ]),
        );
        for (const id of shipped.keys()) {
          if (!lines.some((l) => l.id === id))
            throw new TransferError("INVALID_QUANTITY", `Line ${id} is not part of this transfer`);
        }
        let dispatched = 0;
        let released = 0;
        for (const l of lines) {
          const q = shipped.get(l.id) ?? 0;
          if (q > l.quantity)
            throw new TransferError(
              "INVALID_QUANTITY",
              `Line ${l.id} cannot ship more than the ${l.quantity} planned`,
            );
          if (l.reservation_id === null)
            throw new TransferError("INVALID_TRANSITION", "Transfer stock is not reserved");
          if (q > 0) {
            await consumeReservation(client, {
              reservationId: l.reservation_id,
              quantity: q,
              idempotencyKey: `${input.idempotencyKey}:dispatch:${l.id}`,
              actor: actor.email,
              reason: `Transfer ${t.seq} dispatched`,
            });
          }
          if (q < l.quantity) {
            await releaseReservation(client, {
              reservationId: l.reservation_id,
              idempotencyKey: `${input.idempotencyKey}:release:${l.id}`,
            });
            released += l.quantity - q;
          }
          await client.query("UPDATE transfer_line SET dispatched_quantity = $2 WHERE id = $1", [
            l.id,
            q,
          ]);
          dispatched += q;
        }
        if (dispatched === 0)
          throw new TransferError(
            "NOTHING_TO_DISPATCH",
            "At least one unit must be shipped; cancel the transfer instead",
          );
        await setStatus(client, t, "dispatched", ", dispatched_at = now()");
        await touchFacility(client, t.donor_facility_id);
        await recordAudit(client, {
          actor,
          action: "transfer.dispatched",
          entityType: "transfer",
          entityId: t.id,
          detail: { dispatched, releasedBackToDonor: released },
        });
        return { status: "dispatched" as const, dispatched, released };
      },
    ),
  );
}

/**
 * Records units counted in at the recipient, and optionally units declared lost or damaged in
 * transit. Units neither received nor lost stay outstanding (in transit). The transfer becomes
 * 'delivered' only when every dispatched unit is accounted for.
 */
export async function receiveTransfer(
  pool: Pool,
  actor: Actor,
  input: {
    transferId: string;
    idempotencyKey: string;
    received: { lineId: number; quantity: number }[];
    lost?: { lineId: number; quantity: number; reason: string }[];
  },
): Promise<
  Replayable<{ status: TransferStatus; received: number; lost: number; outstanding: number }>
> {
  parse(key, input.idempotencyKey);
  parse(
    z.array(z.object({ lineId: z.number().int().positive(), quantity: qty })).max(100),
    input.received,
  );
  if (input.lost)
    parse(
      z
        .array(
          z.object({
            lineId: z.number().int().positive(),
            quantity: qty,
            reason: z.string().min(1).max(500),
          }),
        )
        .max(100),
      input.lost,
    );
  return withTransaction(pool, (client) =>
    runIdempotent(
      client,
      input.idempotencyKey,
      "receiveTransfer",
      {
        id: input.transferId,
        received: input.received,
        lost: input.lost ?? null,
        by: actor.userId,
      },
      async () => {
        const { t, lines } = await lockTransfer(client, input.transferId, actor);
        assertCan(actor, "transfer.receive", { facilityId: t.recipient_facility_id });
        if (t.status !== "dispatched" && t.status !== "in_transit") {
          throw new TransferError(
            "INVALID_TRANSITION",
            `A ${t.status} transfer cannot be received`,
          );
        }
        const recv = new Map(input.received.map((r) => [r.lineId, r.quantity]));
        const lost = new Map((input.lost ?? []).map((r) => [r.lineId, r]));
        for (const id of [...recv.keys(), ...lost.keys()]) {
          if (!lines.some((l) => l.id === id))
            throw new TransferError("INVALID_QUANTITY", `Line ${id} is not part of this transfer`);
        }
        let totalReceived = 0;
        let totalLost = 0;
        let outstanding = 0;
        for (const l of lines) {
          const r = recv.get(l.id) ?? 0;
          const x = lost.get(l.id)?.quantity ?? 0;
          const open = l.dispatched_quantity - l.received_quantity - l.lost_quantity;
          if (r + x > open) {
            throw new TransferError(
              "INVALID_QUANTITY",
              `Line ${l.id} has ${open} units outstanding; ${r + x} were reported`,
            );
          }
          let recipientBatchId = l.recipient_batch_id;
          if (r > 0) {
            if (recipientBatchId === null) {
              const reg = await registerBatch(client, {
                facilityId: t.recipient_facility_id,
                medicineId: t.medicine_id,
                batchNumber: l.batch_number,
                expiryDate: l.expiry_date,
                unitCost: l.unit_cost === null ? undefined : Number(l.unit_cost),
              });
              recipientBatchId = reg.batchId;
            }
            await receiveStock(client, {
              batchId: recipientBatchId,
              quantity: r,
              idempotencyKey: `${input.idempotencyKey}:receive:${l.id}`,
              actor: actor.email,
              reason: `Transfer ${t.seq} received`,
            });
          }
          await client.query(
            "UPDATE transfer_line SET received_quantity = received_quantity + $2, lost_quantity = lost_quantity + $3, recipient_batch_id = $4 WHERE id = $1",
            [l.id, r, x, recipientBatchId],
          );
          totalReceived += r;
          totalLost += x;
          outstanding += open - r - x;
        }
        if (totalReceived + totalLost === 0)
          throw new TransferError("INVALID_QUANTITY", "Report at least one received or lost unit");
        if (outstanding === 0) {
          await setStatus(client, t, "delivered");
        } else if (t.status === "dispatched") {
          await setStatus(client, t, "in_transit");
        } else {
          await client.query("UPDATE transfer_order SET updated_at = now() WHERE id = $1", [t.id]);
        }
        if (totalReceived > 0) await touchFacility(client, t.recipient_facility_id);
        await recordAudit(client, {
          actor,
          action: outstanding === 0 ? "transfer.delivered" : "transfer.partially_received",
          entityType: "transfer",
          entityId: t.id,
          detail: {
            received: totalReceived,
            lost: totalLost,
            outstanding,
            lossReasons: (input.lost ?? []).map((l) => l.reason),
          },
        });
        return {
          status: (outstanding === 0 ? "delivered" : "in_transit") as TransferStatus,
          received: totalReceived,
          lost: totalLost,
          outstanding,
        };
      },
    ),
  );
}

/**
 * Closes a delivered transfer after confirming conservation (dispatched = received + lost on every
 * line) and that both facilities' balances still match their ledgers.
 */
export async function reconcileTransfer(
  pool: Pool,
  actor: Actor,
  input: { transferId: string; idempotencyKey: string },
): Promise<
  Replayable<{
    status: TransferStatus;
    planned: number;
    dispatched: number;
    received: number;
    lost: number;
  }>
> {
  parse(key, input.idempotencyKey);
  return withTransaction(pool, (client) =>
    runIdempotent(
      client,
      input.idempotencyKey,
      "reconcileTransfer",
      { id: input.transferId, by: actor.userId },
      async () => {
        const { t, lines } = await lockTransfer(client, input.transferId, actor);
        if (!canEither(actor, "transfer.reconcile", t)) throw new ForbiddenError();
        assertTransition(t.status, "reconciled");
        const sum = (f: (l: LineRow) => number) => lines.reduce((s, l) => s + f(l), 0);
        const totals = {
          planned: sum((l) => l.quantity),
          dispatched: sum((l) => l.dispatched_quantity),
          received: sum((l) => l.received_quantity),
          lost: sum((l) => l.lost_quantity),
        };
        if (lines.some((l) => l.dispatched_quantity !== l.received_quantity + l.lost_quantity)) {
          throw new TransferError(
            "OUT_OF_BALANCE",
            "Some dispatched units are neither received nor declared lost",
          );
        }
        const drift = [
          ...(await reconcileInventory(client, { facilityId: t.donor_facility_id })),
          ...(await reconcileInventory(client, { facilityId: t.recipient_facility_id })),
        ];
        if (drift.length > 0) {
          throw new TransferError(
            "OUT_OF_BALANCE",
            `Inventory balances do not match the ledger for ${drift.length} batch record(s)`,
          );
        }
        await setStatus(client, t, "reconciled");
        await recordAudit(client, {
          actor,
          action: "transfer.reconciled",
          entityType: "transfer",
          entityId: t.id,
          detail: totals,
        });
        return { status: "reconciled" as const, ...totals };
      },
    ),
  );
}
