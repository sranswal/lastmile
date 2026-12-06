"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DEFAULT_POLICY } from "@/domain/policy";
import { validateTransfer, type Outcome } from "@/domain/redistribution";
import { ForbiddenError } from "@/server/auth/permissions";
import { requireActor } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { InventoryError } from "@/server/inventory/errors";
import { loadNetworkSnapshot } from "@/server/analytics/network";
import { partiesFromSnapshot, planFromSnapshot } from "@/server/analytics/plan";
import { rescueFromSnapshot } from "@/server/analytics/rescue";
import { TransferError } from "@/server/transfers/lifecycle";
import {
  approveTransfer,
  cancelTransfer,
  dispatchTransfer,
  receiveTransfer,
  reconcileTransfer,
  rejectTransfer,
  submitTransfer,
} from "@/server/transfers/service";

export interface ActionState {
  ok: boolean;
  message: string;
  transferId?: string;
}

const uuid = z.string().uuid();
const idemKey = z.string().min(8).max(200);

function failure(e: unknown): ActionState {
  if (e instanceof ForbiddenError)
    return { ok: false, message: "You do not have permission to do this." };
  if (e instanceof TransferError || e instanceof InventoryError)
    return { ok: false, message: e.message };
  if (e instanceof z.ZodError)
    return { ok: false, message: "The request was incomplete or invalid." };
  console.error("Transfer action failed", e instanceof Error ? e.message : e);
  return { ok: false, message: "Something went wrong. Nothing was changed." };
}

function refresh(transferId?: string) {
  revalidatePath("/", "layout");
  if (transferId) revalidatePath(`/lifeline/transfers/${transferId}`);
}

function lineQuantities(form: FormData, prefix: string): { lineId: number; quantity: number }[] {
  const out: { lineId: number; quantity: number }[] = [];
  for (const [k, v] of form.entries()) {
    if (!k.startsWith(prefix)) continue;
    const lineId = Number(k.slice(prefix.length));
    const quantity = Number(v);
    if (!Number.isInteger(lineId) || !Number.isInteger(quantity) || quantity < 0)
      throw new TransferError(
        "INVALID_QUANTITY",
        "Quantities must be whole numbers of zero or more",
      );
    out.push({ lineId, quantity });
  }
  return out;
}

/** Submits a current recommendation for approval. The proposal is rebuilt from current records, never taken from the browser. */
export async function submitProposalAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireActor();
    const proposalId = z.string().min(1).max(300).parse(form.get("proposalId"));
    const key = idemKey.parse(form.get("idempotencyKey"));
    const pool = getPool();
    const snapshot = await loadNetworkSnapshot(pool, { workspace: actor.workspace });
    const plan = planFromSnapshot(snapshot);
    const candidates = [
      ...plan.recipients.flatMap((r) => r.proposals),
      ...(proposalId.includes(":rescue:")
        ? rescueFromSnapshot(snapshot, plan).flatMap((o) => o.proposals)
        : []),
    ];
    const proposal = candidates.find((p) => p.id === proposalId);
    if (!proposal)
      return {
        ok: false,
        message:
          "This recommendation has changed since the page loaded. Review the updated recommendation.",
      };
    const r = await submitTransfer(pool, actor, {
      proposal,
      workspace: actor.workspace,
      medicineId: proposal.medicine.id,
      policyVersion: plan.policyVersion,
      idempotencyKey: key,
    });
    refresh(r.result.transferId);
    return {
      ok: true,
      message: `Transfer ${r.result.seq} submitted for approval.`,
      transferId: r.result.transferId,
    };
  } catch (e) {
    return failure(e);
  }
}

export async function approveAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireActor();
    const transferId = uuid.parse(form.get("transferId"));
    const key = idemKey.parse(form.get("idempotencyKey"));
    const note = z
      .string()
      .max(1000)
      .optional()
      .parse(form.get("note") || undefined);
    const pool = getPool();
    const t = await pool.query<{
      donor_facility_id: string;
      recipient_facility_id: string;
      medicine_id: string;
      workspace: string;
      outcome: Outcome;
    }>(
      "SELECT donor_facility_id, recipient_facility_id, medicine_id, workspace, outcome FROM transfer_order WHERE id = $1",
      [transferId],
    );
    const row = t.rows[0];
    if (!row || row.workspace !== actor.workspace)
      return { ok: false, message: "Transfer not found." };
    const lines = await pool.query<{ donor_batch_id: number; quantity: number }>(
      "SELECT donor_batch_id, quantity FROM transfer_line WHERE transfer_id = $1",
      [transferId],
    );
    // Revalidate against current records before the approval transaction starts.
    const snapshot = await loadNetworkSnapshot(pool, { workspace: actor.workspace });
    const validation = validateTransfer(
      {
        asOf: snapshot.asOf,
        now: snapshot.generatedAt,
        policy: DEFAULT_POLICY,
        parties: partiesFromSnapshot(snapshot),
        routes: snapshot.routes,
      },
      {
        donorFacilityId: row.donor_facility_id,
        recipientFacilityId: row.recipient_facility_id,
        medicineId: row.medicine_id,
        outcome: row.outcome,
        lines: lines.rows.map((l) => ({ batchId: l.donor_batch_id, quantity: l.quantity })),
      },
    );
    await approveTransfer(pool, actor, {
      transferId,
      idempotencyKey: key,
      asOfDate: snapshot.asOf,
      validation,
      note,
    });
    refresh(transferId);
    return { ok: true, message: "Approved. The stock is now reserved at the donor." };
  } catch (e) {
    return failure(e);
  }
}

export async function rejectAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireActor();
    const transferId = uuid.parse(form.get("transferId"));
    const note = z.string().trim().min(1, "Give a reason").max(1000).parse(form.get("note"));
    await rejectTransfer(getPool(), actor, {
      transferId,
      idempotencyKey: idemKey.parse(form.get("idempotencyKey")),
      note,
    });
    refresh(transferId);
    return { ok: true, message: "Transfer rejected." };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, message: "Give a reason for rejecting." };
    return failure(e);
  }
}

export async function cancelAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireActor();
    const transferId = uuid.parse(form.get("transferId"));
    const note = z.string().trim().min(1).max(1000).parse(form.get("note"));
    const r = await cancelTransfer(getPool(), actor, {
      transferId,
      idempotencyKey: idemKey.parse(form.get("idempotencyKey")),
      note,
    });
    refresh(transferId);
    return {
      ok: true,
      message:
        r.result.released > 0
          ? `Cancelled. ${r.result.released} reserved units were released.`
          : "Cancelled.",
    };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, message: "Give a reason for cancelling." };
    return failure(e);
  }
}

export async function dispatchAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireActor();
    const transferId = uuid.parse(form.get("transferId"));
    const shipped = lineQuantities(form, "ship_");
    const r = await dispatchTransfer(getPool(), actor, {
      transferId,
      idempotencyKey: idemKey.parse(form.get("idempotencyKey")),
      shipped,
    });
    refresh(transferId);
    return {
      ok: true,
      message:
        r.result.released > 0
          ? `Dispatched ${r.result.dispatched} units. ${r.result.released} unshipped units returned to available stock.`
          : `Dispatched ${r.result.dispatched} units.`,
    };
  } catch (e) {
    return failure(e);
  }
}

export async function receiveAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireActor();
    const transferId = uuid.parse(form.get("transferId"));
    const received = lineQuantities(form, "recv_").filter((l) => l.quantity > 0);
    const reason = z
      .string()
      .trim()
      .max(500)
      .parse(form.get("lossReason") ?? "");
    const lost = lineQuantities(form, "lost_")
      .filter((l) => l.quantity > 0)
      .map((l) => ({ ...l, reason }));
    if (lost.length > 0 && !reason)
      return { ok: false, message: "Describe what happened to the lost or damaged units." };
    const r = await receiveTransfer(getPool(), actor, {
      transferId,
      idempotencyKey: idemKey.parse(form.get("idempotencyKey")),
      received,
      lost,
    });
    refresh(transferId);
    return {
      ok: true,
      message:
        r.result.outstanding > 0
          ? `Recorded ${r.result.received} received. ${r.result.outstanding} units are still in transit.`
          : `Recorded ${r.result.received} received${r.result.lost ? ` and ${r.result.lost} lost` : ""}. The transfer is delivered.`,
    };
  } catch (e) {
    return failure(e);
  }
}

export async function reconcileAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireActor();
    const transferId = uuid.parse(form.get("transferId"));
    const r = await reconcileTransfer(getPool(), actor, {
      transferId,
      idempotencyKey: idemKey.parse(form.get("idempotencyKey")),
    });
    refresh(transferId);
    return {
      ok: true,
      message: `Reconciled: ${r.result.dispatched} dispatched, ${r.result.received} received, ${r.result.lost} lost. Ledgers balance.`,
    };
  } catch (e) {
    return failure(e);
  }
}
