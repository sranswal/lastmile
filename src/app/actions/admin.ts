"use server";
import { revalidatePath } from "next/cache";
import { todayUtc } from "@/lib/dates";
import { ForbiddenError } from "@/server/auth/permissions";
import { requireMember } from "@/server/auth/session";
import { getPool } from "@/server/db/pool";
import { InventoryError } from "@/server/inventory/errors";
import {
  recordCount,
  recordDispensing,
  recordOpeningStock,
  recordReceipt,
  setBatchStatus,
  writeOffStock,
  type BatchStatus,
} from "@/server/inventory/operations";
import {
  createFacility,
  createMedicine,
  createRoute,
  createSupplier,
  createSupplierItem,
  MasterDataError,
  setFacilityActive,
  setMedicineActive,
  updateFacility,
  updateMedicine,
  updateRoute,
  updateSupplier,
  updateSupplierItem,
  updateWorkspaceCurrency,
} from "@/server/network/master-data";
import type { ActionState } from "./transfers";

/*
 * Server actions for network administration and inventory operations. Each one re-reads the
 * signed-in actor and delegates to a service that validates, authorizes, and audits. Form values
 * are only converted here; the services decide what is valid.
 */

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const optNum = (f: FormData, k: string): number | null => {
  const v = text(f, k);
  return v === "" ? null : Number(v);
};
const num = (f: FormData, k: string) => Number(text(f, k));
const bool = (f: FormData, k: string) => f.get(k) === "on" || f.get(k) === "true";

function failure(e: unknown): ActionState {
  if (e instanceof ForbiddenError)
    return { ok: false, message: "You do not have permission to do this." };
  if (e instanceof MasterDataError || e instanceof InventoryError)
    return { ok: false, message: e.message };
  console.error("Admin action failed", e instanceof Error ? e.message : e);
  return { ok: false, message: "Something went wrong. Nothing was changed." };
}

async function run(message: string, fn: () => Promise<unknown>): Promise<ActionState> {
  try {
    await fn();
    revalidatePath("/", "layout");
    return { ok: true, message };
  } catch (e) {
    return failure(e);
  }
}

export async function createFacilityAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run(`Facility ${text(f, "code")} registered.`, () =>
    createFacility(getPool(), actor, {
      code: text(f, "code"),
      name: text(f, "name"),
      type: text(f, "type") as never,
      timezone: text(f, "timezone") || "UTC",
      x: optNum(f, "x"),
      y: optNum(f, "y"),
    }),
  );
}

export async function updateFacilityAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run("Facility updated.", () =>
    updateFacility(getPool(), actor, text(f, "id"), {
      name: text(f, "name"),
      type: text(f, "type") as never,
      timezone: text(f, "timezone") || "UTC",
      x: optNum(f, "x"),
      y: optNum(f, "y"),
    }),
  );
}

export async function setFacilityActiveAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  const active = text(f, "active") === "true";
  return run(active ? "Facility reactivated." : "Facility deactivated.", () =>
    setFacilityActive(getPool(), actor, text(f, "id"), active),
  );
}

const medicineFields = (f: FormData) => ({
  name: text(f, "name"),
  substance: text(f, "substance"),
  strength: text(f, "strength"),
  form: text(f, "form"),
  unit: text(f, "unit"),
  tier: num(f, "tier"),
  storage: text(f, "storage") as "ambient" | "cold_chain",
});

export async function createMedicineAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run(`Medicine ${text(f, "code")} added to the catalogue.`, () =>
    createMedicine(getPool(), actor, { code: text(f, "code"), ...medicineFields(f) }),
  );
}

export async function updateMedicineAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run("Medicine updated.", () =>
    updateMedicine(getPool(), actor, text(f, "id"), medicineFields(f)),
  );
}

export async function setMedicineActiveAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  const active = text(f, "active") === "true";
  return run(active ? "Medicine reactivated." : "Medicine deactivated.", () =>
    setMedicineActive(getPool(), actor, text(f, "id"), active),
  );
}

export async function createSupplierAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run(`Supplier ${text(f, "code")} registered.`, () =>
    createSupplier(getPool(), actor, { code: text(f, "code"), name: text(f, "name") }),
  );
}

export async function updateSupplierAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run("Supplier updated.", () =>
    updateSupplier(getPool(), actor, text(f, "id"), {
      name: text(f, "name"),
      active: bool(f, "active"),
    }),
  );
}

export async function createSupplierItemAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run("Supplier item added.", () =>
    createSupplierItem(getPool(), actor, {
      supplierId: text(f, "supplierId"),
      medicineId: text(f, "medicineId"),
      leadTimeDays: num(f, "leadTimeDays"),
      unitCost: optNum(f, "unitCost"),
    }),
  );
}

export async function updateSupplierItemAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run("Supplier item updated.", () =>
    updateSupplierItem(getPool(), actor, num(f, "id"), {
      leadTimeDays: num(f, "leadTimeDays"),
      unitCost: optNum(f, "unitCost"),
      active: bool(f, "active"),
    }),
  );
}

export async function createRouteAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run(bool(f, "bothDirections") ? "Routes added in both directions." : "Route added.", () =>
    createRoute(getPool(), actor, {
      fromFacilityId: text(f, "fromFacilityId"),
      toFacilityId: text(f, "toFacilityId"),
      travelHours: num(f, "travelHours"),
      transportCost: optNum(f, "transportCost"),
      coldChain: bool(f, "coldChain"),
      available: bool(f, "available"),
      note: text(f, "note") || null,
      bothDirections: bool(f, "bothDirections"),
    }),
  );
}

export async function updateRouteAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run("Route updated.", () =>
    updateRoute(getPool(), actor, num(f, "id"), {
      travelHours: num(f, "travelHours"),
      transportCost: optNum(f, "transportCost"),
      coldChain: bool(f, "coldChain"),
      available: bool(f, "available"),
      note: text(f, "note") || null,
    }),
  );
}

export async function updateCurrencyAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  const c = text(f, "currency");
  return run(c ? `Currency set to ${c.toUpperCase()}.` : "Currency cleared.", () =>
    updateWorkspaceCurrency(getPool(), actor, c || null),
  );
}

export async function openingStockAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run(`Opening balance recorded for batch ${text(f, "batchNumber")}.`, () =>
    recordOpeningStock(getPool(), actor, {
      facilityId: text(f, "facilityId"),
      medicineId: text(f, "medicineId"),
      batchNumber: text(f, "batchNumber"),
      expiryDate: text(f, "expiryDate"),
      quantity: num(f, "quantity"),
      unitCost: optNum(f, "unitCost"),
      status: (text(f, "status") || "active") as BatchStatus,
      idempotencyKey: text(f, "idempotencyKey"),
      asOf: todayUtc(),
    }),
  );
}

export async function receiptAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run(`Receipt recorded for batch ${text(f, "batchNumber")}.`, () =>
    recordReceipt(getPool(), actor, {
      facilityId: text(f, "facilityId"),
      medicineId: text(f, "medicineId"),
      batchNumber: text(f, "batchNumber"),
      expiryDate: text(f, "expiryDate"),
      quantity: num(f, "quantity"),
      unitCost: optNum(f, "unitCost"),
      source: text(f, "source"),
      idempotencyKey: text(f, "idempotencyKey"),
      asOf: todayUtc(),
    }),
  );
}

export async function dispensingAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run("Dispensing recorded and stock reduced earliest expiry first.", () =>
    recordDispensing(getPool(), actor, {
      facilityId: text(f, "facilityId"),
      medicineId: text(f, "medicineId"),
      day: text(f, "day"),
      quantity: num(f, "quantity"),
      stockRanOut: bool(f, "stockRanOut"),
      idempotencyKey: text(f, "idempotencyKey"),
      asOf: todayUtc(),
    }),
  );
}

export async function countAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run("Count recorded.", () =>
    recordCount(getPool(), actor, {
      batchId: num(f, "batchId"),
      counted: num(f, "counted"),
      reason: text(f, "reason") || "Physical count",
      idempotencyKey: text(f, "idempotencyKey"),
    }),
  );
}

export async function writeOffAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run("Write-off recorded.", () =>
    writeOffStock(getPool(), actor, {
      batchId: num(f, "batchId"),
      quantity: num(f, "quantity"),
      reason: text(f, "reason"),
      idempotencyKey: text(f, "idempotencyKey"),
    }),
  );
}

export async function batchStatusAction(_: ActionState, f: FormData): Promise<ActionState> {
  const actor = await requireMember();
  return run("Batch status changed.", () =>
    setBatchStatus(getPool(), actor, {
      batchId: num(f, "batchId"),
      status: text(f, "status") as BatchStatus,
      reason: text(f, "reason"),
    }),
  );
}
