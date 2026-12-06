import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ProcurementRecommendation } from "../../src/domain/procurement";
import { ForbiddenError, type Actor, type Role } from "../../src/server/auth/permissions";
import { createPool } from "../../src/server/db/pool";
import { reconcileInventory } from "../../src/server/inventory/service";
import {
  cancelOrder,
  confirmOrder,
  markOrderDelayed,
  OrderError,
  receiveOrder,
  requestOrder,
} from "../../src/server/procurement/service";
import { testDatabaseUrl } from "./test-db";

let pool: Pool;
const WS = "exploration";
const k = () => randomUUID();
const REC = { urgency: "order_now", reasons: [] } as unknown as ProcurementRecommendation;

async function user(role: Role, facilityId: string): Promise<Actor> {
  const email = `${role}-${randomUUID().slice(0, 8)}@example.test`;
  const { rows } = await pool.query<{ id: string }>(
    "INSERT INTO app_user (firebase_uid, email) VALUES ($1,$2) RETURNING id",
    [`uid-${randomUUID()}`, email],
  );
  await pool.query(
    "INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,$2,$3,$4)",
    [rows[0]!.id, WS, role, facilityId],
  );
  return { userId: rows[0]!.id, email, workspace: WS, grants: [{ role, facilityId }] };
}

async function world() {
  const tag = randomUUID().slice(0, 8);
  const facility = (
    await pool.query<{ id: string }>(
      "INSERT INTO facility (code, name, type, workspace, is_simulated) VALUES ($1,$1,'district_hospital',$2,true) RETURNING id",
      [`F-${tag}`, WS],
    )
  ).rows[0]!.id;
  const medicine = (
    await pool.query<{ id: string }>(
      "INSERT INTO medicine (workspace, code, name, substance, strength, form, unit, criticality_tier) VALUES ($2,$1,'Med','s','1','tablet','tablet',2) RETURNING id",
      [`M-${tag}`, WS],
    )
  ).rows[0]!.id;
  const supplier = (
    await pool.query<{ id: string }>(
      "INSERT INTO supplier (workspace, code, name) VALUES ($2,$1,'Sup') RETURNING id",
      [`S-${tag}`, WS],
    )
  ).rows[0]!.id;
  return {
    facility,
    medicine,
    supplier,
    officer: await user("procurement_officer", facility),
    lead: await user("procurement_officer", facility),
    operator: await user("inventory_operator", facility),
  };
}

async function request(w: Awaited<ReturnType<typeof world>>, quantity = 100) {
  return (
    await requestOrder(pool, w.officer, {
      facilityId: w.facility,
      medicineId: w.medicine,
      supplierId: w.supplier,
      quantity,
      unitCost: 2,
      leadTimeDays: 7,
      asOf: "2026-01-01",
      recommendation: REC,
      idempotencyKey: k(),
    })
  ).result.orderId;
}
const status = async (id: number) =>
  (
    await pool.query<{ status: string; received_quantity: number }>(
      "SELECT status, received_quantity FROM purchase_order WHERE id = $1",
      [id],
    )
  ).rows[0]!;
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return e instanceof OrderError
      ? e.code
      : e instanceof ForbiddenError
        ? "FORBIDDEN"
        : (e as Error).message;
  }
};

beforeAll(() => {
  pool = createPool(testDatabaseUrl(), 10);
});
afterAll(async () => {
  await pool.end();
});

describe("purchase order workflow", () => {
  it("requires a second person to confirm, then receives into stock in parts", async () => {
    const w = await world();
    const id = await request(w);
    expect((await status(id)).status).toBe("requested");
    expect(
      await code(
        confirmOrder(pool, w.officer, {
          orderId: id,
          expectedOn: "2026-01-08",
          idempotencyKey: k(),
        }),
      ),
    ).toBe("SEPARATION_OF_DUTIES");
    await confirmOrder(pool, w.lead, {
      orderId: id,
      expectedOn: "2026-01-08",
      idempotencyKey: k(),
    });
    expect((await status(id)).status).toBe("confirmed");

    const first = await receiveOrder(pool, w.operator, {
      orderId: id,
      quantity: 60,
      batchNumber: "LOT-A",
      expiryDate: "2028-01-01",
      asOf: "2026-01-08",
      idempotencyKey: k(),
    });
    expect(first.result).toMatchObject({ status: "confirmed", outstanding: 40 });
    expect(
      await code(
        receiveOrder(pool, w.operator, {
          orderId: id,
          quantity: 41,
          batchNumber: "LOT-B",
          expiryDate: "2028-01-01",
          asOf: "2026-01-08",
          idempotencyKey: k(),
        }),
      ),
    ).toBe("INVALID_INPUT");
    const second = await receiveOrder(pool, w.operator, {
      orderId: id,
      quantity: 40,
      batchNumber: "LOT-B",
      expiryDate: "2028-01-01",
      asOf: "2026-01-08",
      idempotencyKey: k(),
    });
    expect(second.result.status).toBe("received");

    const stock = await pool.query<{ n: number }>(
      "SELECT sum(on_hand)::int AS n FROM inventory_batch WHERE facility_id = $1",
      [w.facility],
    );
    expect(stock.rows[0]!.n).toBe(100);
    expect(await reconcileInventory(pool, { facilityId: w.facility })).toEqual([]);
  });

  it("refuses expired deliveries and unauthorized receipt", async () => {
    const w = await world();
    const id = await request(w);
    await confirmOrder(pool, w.lead, {
      orderId: id,
      expectedOn: "2026-01-08",
      idempotencyKey: k(),
    });
    expect(
      await code(
        receiveOrder(pool, w.operator, {
          orderId: id,
          quantity: 10,
          batchNumber: "OLD",
          expiryDate: "2025-12-01",
          asOf: "2026-01-08",
          idempotencyKey: k(),
        }),
      ),
    ).toBe("INVALID_INPUT");
    const analyst = await user("read_only_analyst", w.facility);
    expect(
      await code(
        receiveOrder(pool, analyst, {
          orderId: id,
          quantity: 10,
          batchNumber: "X",
          expiryDate: "2028-01-01",
          asOf: "2026-01-08",
          idempotencyKey: k(),
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await code(
        requestOrder(pool, w.operator, {
          facilityId: w.facility,
          medicineId: w.medicine,
          supplierId: w.supplier,
          quantity: 5,
          unitCost: 1,
          leadTimeDays: 7,
          asOf: "2026-01-01",
          recommendation: REC,
          idempotencyKey: k(),
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  it("does not duplicate a delivery when the receipt is retried", async () => {
    const w = await world();
    const id = await request(w);
    await confirmOrder(pool, w.lead, {
      orderId: id,
      expectedOn: "2026-01-08",
      idempotencyKey: k(),
    });
    const input = {
      orderId: id,
      quantity: 30,
      batchNumber: "LOT-R",
      expiryDate: "2028-01-01",
      asOf: "2026-01-08",
      idempotencyKey: k(),
    };
    await receiveOrder(pool, w.operator, input);
    const again = await receiveOrder(pool, w.operator, input);
    expect(again.replayed).toBe(true);
    expect((await status(id)).received_quantity).toBe(30);
  });

  it("handles delay, re-confirmation, and cancellation", async () => {
    const w = await world();
    const id = await request(w);
    await confirmOrder(pool, w.lead, {
      orderId: id,
      expectedOn: "2026-01-08",
      idempotencyKey: k(),
    });
    await markOrderDelayed(pool, w.officer, {
      orderId: id,
      note: "Supplier strike",
      idempotencyKey: k(),
    });
    expect((await status(id)).status).toBe("delayed");
    // Re-confirming a delayed order with a new date is allowed for any procurement user, including the requester.
    await confirmOrder(pool, w.officer, {
      orderId: id,
      expectedOn: "2026-01-20",
      idempotencyKey: k(),
    });
    expect((await status(id)).status).toBe("confirmed");
    await cancelOrder(pool, w.officer, {
      orderId: id,
      note: "Covered by transfer",
      idempotencyKey: k(),
    });
    expect((await status(id)).status).toBe("cancelled");
    expect(
      await code(
        confirmOrder(pool, w.lead, { orderId: id, expectedOn: "2026-01-20", idempotencyKey: k() }),
      ),
    ).toBe("INVALID_TRANSITION");
  });
});
