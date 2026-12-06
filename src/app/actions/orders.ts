"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ForbiddenError } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { InventoryError } from "@/server/inventory/errors";
import { loadNetworkSnapshot } from "@/server/analytics/network";
import { planFromSnapshot } from "@/server/analytics/plan";
import { procurementFromSnapshot } from "@/server/analytics/procurement";
import {
  cancelOrder,
  confirmOrder,
  markOrderDelayed,
  OrderError,
  receiveOrder,
  requestOrder,
} from "@/server/procurement/service";
import type { ActionState } from "./transfers";

const key = z.string().min(8).max(200);
const orderId = z.coerce.number().int().positive();

function failure(e: unknown): ActionState {
  if (e instanceof ForbiddenError)
    return { ok: false, message: "You do not have permission to do this." };
  if (e instanceof OrderError || e instanceof InventoryError)
    return { ok: false, message: e.message };
  if (e instanceof z.ZodError)
    return { ok: false, message: "The request was incomplete or invalid." };
  console.error("Order action failed", e instanceof Error ? e.message : e);
  return { ok: false, message: "Something went wrong. Nothing was changed." };
}

const done = (message: string): ActionState => {
  revalidatePath("/", "layout");
  return { ok: true, message };
};

/** Raises a purchase order request from a current recommendation. Quantity may be adjusted by the officer. */
export async function requestOrderAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireMember();
    const facilityId = z.string().uuid().parse(form.get("facilityId"));
    const medicineId = z.string().uuid().parse(form.get("medicineId"));
    const quantity = z.coerce.number().int().positive().parse(form.get("quantity"));
    const pool = getPool();
    const snapshot = await loadNetworkSnapshot(pool, { workspace: actor.workspace });
    const item = procurementFromSnapshot(snapshot, planFromSnapshot(snapshot)).find(
      (i) => i.pair.facility.id === facilityId && i.pair.medicine.id === medicineId,
    );
    if (!item)
      return {
        ok: false,
        message: "This recommendation no longer applies. Review the updated list.",
      };
    const supplier = item.recommendation.supplier;
    if (!supplier) return { ok: false, message: "No supplier is on record for this medicine." };
    const r = await requestOrder(pool, actor, {
      facilityId,
      medicineId,
      supplierId: supplier.supplierId,
      quantity,
      unitCost: supplier.unitCost,
      leadTimeDays: supplier.leadTimeDays,
      asOf: snapshot.asOf,
      recommendation: item.recommendation,
      idempotencyKey: key.parse(form.get("idempotencyKey")),
    });
    return done(`${r.result.poNumber} requested. It is not counted as supply until confirmed.`);
  } catch (e) {
    return failure(e);
  }
}

export async function confirmOrderAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireMember();
    await confirmOrder(getPool(), actor, {
      orderId: orderId.parse(form.get("orderId")),
      expectedOn: z.string().parse(form.get("expectedOn")),
      idempotencyKey: key.parse(form.get("idempotencyKey")),
    });
    return done("Order confirmed. It now counts as incoming supply from its expected date.");
  } catch (e) {
    return failure(e);
  }
}

export async function delayOrderAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireMember();
    await markOrderDelayed(getPool(), actor, {
      orderId: orderId.parse(form.get("orderId")),
      note: z.string().trim().min(1).max(500).parse(form.get("note")),
      idempotencyKey: key.parse(form.get("idempotencyKey")),
    });
    return done(
      "Marked delayed. It is no longer counted as supply until re-confirmed with a new date.",
    );
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, message: "Describe the delay." };
    return failure(e);
  }
}

export async function cancelOrderAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireMember();
    await cancelOrder(getPool(), actor, {
      orderId: orderId.parse(form.get("orderId")),
      note: z
        .string()
        .max(500)
        .parse(form.get("note") ?? ""),
      idempotencyKey: key.parse(form.get("idempotencyKey")),
    });
    return done("Order cancelled.");
  } catch (e) {
    return failure(e);
  }
}

export async function receiveOrderAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const actor = await requireMember();
    const pool = getPool();
    const snapshot = await loadNetworkSnapshot(pool, { workspace: actor.workspace });
    const r = await receiveOrder(pool, actor, {
      orderId: orderId.parse(form.get("orderId")),
      quantity: z.coerce.number().int().parse(form.get("quantity")),
      batchNumber: z.string().parse(form.get("batchNumber")),
      expiryDate: z.string().parse(form.get("expiryDate")),
      asOf: snapshot.asOf,
      idempotencyKey: key.parse(form.get("idempotencyKey")),
    });
    return done(
      r.result.outstanding > 0
        ? `Received. ${r.result.outstanding} units still outstanding.`
        : "Received in full.",
    );
  } catch (e) {
    return failure(e);
  }
}
