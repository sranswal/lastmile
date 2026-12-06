import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TransferProposal, TransferValidation } from "../../src/domain/redistribution";
import { ForbiddenError, type Actor, type Role } from "../../src/server/auth/permissions";
import { createPool } from "../../src/server/db/pool";
import {
  reconcileInventory,
  receiveStock,
  registerBatch,
  reserveStock,
} from "../../src/server/inventory/service";
import { TransferError } from "../../src/server/transfers/lifecycle";
import {
  approveTransfer,
  cancelTransfer,
  dispatchTransfer,
  receiveTransfer,
  reconcileTransfer,
  rejectTransfer,
  submitTransfer,
} from "../../src/server/transfers/service";
import { testDatabaseUrl } from "./test-db";

let pool: Pool;
const WS = "exploration";
const ASOF = "2026-01-01";
const OK: TransferValidation = { ok: true, checks: [], reason: null };
const k = () => randomUUID();

interface World {
  donor: string;
  recipient: string;
  medicine: string;
  batchId: number;
  operator: Actor;
  approver: Actor;
  recipientOperator: Actor;
  analyst: Actor;
}

async function user(
  email: string,
  grants: { role: Role; facilityId: string | null }[],
): Promise<Actor> {
  const { rows } = await pool.query<{ id: string }>(
    "INSERT INTO app_user (firebase_uid, email) VALUES ($1, $2) RETURNING id",
    [`uid-${randomUUID()}`, email],
  );
  for (const g of grants) {
    await pool.query(
      "INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,$2,$3,$4)",
      [rows[0]!.id, WS, g.role, g.facilityId],
    );
  }
  return { userId: rows[0]!.id, email, workspace: WS, grants };
}

async function world(onHand = 500): Promise<World> {
  const tag = randomUUID().slice(0, 8);
  const fac = async (code: string) =>
    (
      await pool.query<{ id: string }>(
        "INSERT INTO facility (code, name, type, workspace, is_simulated) VALUES ($1,$1,'district_hospital',$2,true) RETURNING id",
        [`${code}-${tag}`, WS],
      )
    ).rows[0]!.id;
  const donor = await fac("D");
  const recipient = await fac("R");
  const medicine = (
    await pool.query<{ id: string }>(
      "INSERT INTO medicine (workspace, code, name, substance, strength, form, unit, criticality_tier) VALUES ($2,$1,'Med','sub','1 mg','tablet','tablet',1) RETURNING id",
      [`M-${tag}`, WS],
    )
  ).rows[0]!.id;
  const { batchId } = await registerBatch(pool, {
    facilityId: donor,
    medicineId: medicine,
    batchNumber: `LOT-${tag}`,
    expiryDate: "2099-01-01",
    unitCost: 2,
  });
  await receiveStock(pool, { batchId, quantity: onHand, idempotencyKey: k(), actor: "test" });
  return {
    donor,
    recipient,
    medicine,
    batchId,
    operator: await user(`op-${tag}@example.test`, [
      { role: "inventory_operator", facilityId: donor },
    ]),
    approver: await user(`ap-${tag}@example.test`, [
      { role: "transfer_approver", facilityId: donor },
    ]),
    recipientOperator: await user(`rop-${tag}@example.test`, [
      { role: "inventory_operator", facilityId: recipient },
    ]),
    analyst: await user(`an-${tag}@example.test`, [
      { role: "read_only_analyst", facilityId: donor },
    ]),
  };
}

function proposal(w: World, quantity: number): TransferProposal {
  return {
    id: `p-${randomUUID()}`,
    donor: { id: w.donor, code: "D", name: "Donor" },
    recipient: { id: w.recipient, code: "R", name: "Recipient" },
    lines: [{ batchId: w.batchId, batchNumber: "LOT", expiryDate: "2099-01-01", quantity }],
    quantity,
    outcome: "prevents_stockout",
    timing: { transitHours: 3, arrivalAt: new Date("2026-01-01T12:00:00Z") },
    estimatedCost: { transport: 50, stockValue: null },
  } as unknown as TransferProposal;
}

async function submit(w: World, quantity = 100, by = w.operator) {
  const r = await submitTransfer(pool, by, {
    proposal: proposal(w, quantity),
    workspace: WS,
    medicineId: w.medicine,
    policyVersion: "test",
    idempotencyKey: k(),
  });
  return r.result.transferId;
}

async function batch(id: number) {
  return (
    await pool.query<{ on_hand: number; reserved: number }>(
      "SELECT on_hand, reserved FROM inventory_batch WHERE id = $1",
      [id],
    )
  ).rows[0]!;
}
async function status(id: string) {
  return (
    await pool.query<{ status: string }>("SELECT status FROM transfer_order WHERE id = $1", [id])
  ).rows[0]!.status;
}
async function recipientOnHand(w: World) {
  return (
    await pool.query<{ n: number }>(
      "SELECT coalesce(sum(on_hand),0)::int AS n FROM inventory_batch WHERE facility_id = $1",
      [w.recipient],
    )
  ).rows[0]!.n;
}
const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof TransferError
      ? e.code
      : e instanceof ForbiddenError
        ? "FORBIDDEN"
        : (e as Error).message;
  }
  return "OK";
};

beforeAll(() => {
  pool = createPool(testDatabaseUrl(), 20);
});
afterAll(async () => {
  await pool.end();
});

describe("transfer lifecycle", () => {
  it("runs submit, approve-and-reserve, dispatch, receive, and reconcile with conservation", async () => {
    const w = await world();
    const id = await submit(w);
    expect(await status(id)).toBe("pending_approval");
    expect((await batch(w.batchId)).reserved).toBe(0); // a submission reserves nothing

    await approveTransfer(pool, w.approver, {
      transferId: id,
      idempotencyKey: k(),
      asOfDate: ASOF,
      validation: OK,
    });
    expect(await status(id)).toBe("reserved");
    expect(await batch(w.batchId)).toMatchObject({ on_hand: 500, reserved: 100 });

    await dispatchTransfer(pool, w.operator, { transferId: id, idempotencyKey: k() });
    expect(await batch(w.batchId)).toMatchObject({ on_hand: 400, reserved: 0 });

    const line = (
      await pool.query<{ id: number }>("SELECT id FROM transfer_line WHERE transfer_id = $1", [id])
    ).rows[0]!.id;
    const r = await receiveTransfer(pool, w.recipientOperator, {
      transferId: id,
      idempotencyKey: k(),
      received: [{ lineId: line, quantity: 100 }],
    });
    expect(r.result).toMatchObject({ status: "delivered", outstanding: 0 });
    expect(await recipientOnHand(w)).toBe(100);

    const rec = await reconcileTransfer(
      pool,
      w.approver.grants[0]
        ? await user(`fa-${randomUUID()}@example.test`, [
            { role: "facility_administrator", facilityId: w.recipient },
          ])
        : w.approver,
      { transferId: id, idempotencyKey: k() },
    );
    expect(rec.result).toMatchObject({
      status: "reconciled",
      planned: 100,
      dispatched: 100,
      received: 100,
      lost: 0,
    });
    expect(await reconcileInventory(pool, { facilityId: w.donor })).toEqual([]);
    expect(await reconcileInventory(pool, { facilityId: w.recipient })).toEqual([]);

    const audit = await pool.query<{ action: string }>(
      "SELECT action FROM audit_event WHERE entity_id = $1 ORDER BY id",
      [id],
    );
    expect(audit.rows.map((a) => a.action)).toEqual([
      "transfer.submitted",
      "transfer.approved",
      "transfer.reserved",
      "transfer.dispatched",
      "transfer.delivered",
      "transfer.reconciled",
    ]);
  });

  it("enforces separation of duties", async () => {
    const w = await world();
    const both = await user(`both-${randomUUID()}@example.test`, [
      { role: "inventory_operator", facilityId: w.donor },
      { role: "transfer_approver", facilityId: w.donor },
    ]);
    const id = await submit(w, 50, both);
    expect(
      await code(
        approveTransfer(pool, both, {
          transferId: id,
          idempotencyKey: k(),
          asOfDate: ASOF,
          validation: OK,
        }),
      ),
    ).toBe("SEPARATION_OF_DUTIES");
    expect(await status(id)).toBe("pending_approval");
  });

  it("rejects unauthorized and cross-facility actions", async () => {
    const w = await world();
    const id = await submit(w);
    expect(
      await code(
        approveTransfer(pool, w.analyst, {
          transferId: id,
          idempotencyKey: k(),
          asOfDate: ASOF,
          validation: OK,
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await code(
        approveTransfer(pool, w.operator, {
          transferId: id,
          idempotencyKey: k(),
          asOfDate: ASOF,
          validation: OK,
        }),
      ),
    ).toBe("FORBIDDEN");
    const otherApprover = await user(`oa-${randomUUID()}@example.test`, [
      { role: "transfer_approver", facilityId: w.recipient },
    ]);
    expect(
      await code(
        approveTransfer(pool, otherApprover, {
          transferId: id,
          idempotencyKey: k(),
          asOfDate: ASOF,
          validation: OK,
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await code(
        submitTransfer(pool, w.analyst, {
          proposal: proposal(w, 10),
          workspace: WS,
          medicineId: w.medicine,
          policyVersion: "t",
          idempotencyKey: k(),
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  it("hides transfers from another workspace", async () => {
    const w = await world();
    const id = await submit(w);
    const outsider: Actor = { ...w.approver, workspace: "operational" };
    expect(
      await code(
        approveTransfer(pool, outsider, {
          transferId: id,
          idempotencyKey: k(),
          asOfDate: ASOF,
          validation: OK,
        }),
      ),
    ).toBe("NOT_FOUND");
  });

  it("blocks approval of a stale proposal and leaves stock untouched", async () => {
    const w = await world();
    const id = await submit(w);
    const stale: TransferValidation = { ok: false, checks: [], reason: "Route closed" };
    expect(
      await code(
        approveTransfer(pool, w.approver, {
          transferId: id,
          idempotencyKey: k(),
          asOfDate: ASOF,
          validation: stale,
        }),
      ),
    ).toBe("STALE_PROPOSAL");
    expect(await status(id)).toBe("pending_approval");
    expect((await batch(w.batchId)).reserved).toBe(0);
  });

  it("does not report approval when the reservation fails", async () => {
    const w = await world(500);
    const id = await submit(w, 300);
    await reserveStock(pool, {
      allocations: [{ batchId: w.batchId, quantity: 400 }],
      ownerRef: "other",
      idempotencyKey: k(),
      asOfDate: ASOF,
    });
    const result = await code(
      approveTransfer(pool, w.approver, {
        transferId: id,
        idempotencyKey: k(),
        asOfDate: ASOF,
        validation: OK,
      }),
    );
    expect(result).toMatch(/available/);
    expect(await status(id)).toBe("pending_approval");
    const audit = await pool.query(
      "SELECT 1 FROM audit_event WHERE entity_id = $1 AND action = 'transfer.approved'",
      [id],
    );
    expect(audit.rowCount).toBe(0);
  });

  it("never overallocates when two transfers are approved concurrently", async () => {
    const w = await world(500);
    const other = await pool.query<{ id: string }>(
      "INSERT INTO facility (code, name, type, workspace, is_simulated) VALUES ($1,$1,'district_hospital',$2,true) RETURNING id",
      [`R2-${randomUUID().slice(0, 8)}`, WS],
    );
    const a = await submit(w, 300);
    const p2 = proposal(w, 300);
    p2.recipient = { id: other.rows[0]!.id, code: "R2", name: "R2" };
    const b = (
      await submitTransfer(pool, w.operator, {
        proposal: p2,
        workspace: WS,
        medicineId: w.medicine,
        policyVersion: "t",
        idempotencyKey: k(),
      })
    ).result.transferId;
    const approver2 = await user(`ap2-${randomUUID()}@example.test`, [
      { role: "transfer_approver", facilityId: w.donor },
    ]);
    const results = await Promise.all([
      code(
        approveTransfer(pool, w.approver, {
          transferId: a,
          idempotencyKey: k(),
          asOfDate: ASOF,
          validation: OK,
        }),
      ),
      code(
        approveTransfer(pool, approver2, {
          transferId: b,
          idempotencyKey: k(),
          asOfDate: ASOF,
          validation: OK,
        }),
      ),
    ]);
    expect(results.filter((r) => r === "OK")).toHaveLength(1);
    expect((await batch(w.batchId)).reserved).toBe(300);
  });

  it("approves once when the same approval is retried", async () => {
    const w = await world();
    const id = await submit(w);
    const idempotencyKey = k();
    await approveTransfer(pool, w.approver, {
      transferId: id,
      idempotencyKey,
      asOfDate: ASOF,
      validation: OK,
    });
    const again = await approveTransfer(pool, w.approver, {
      transferId: id,
      idempotencyKey,
      asOfDate: ASOF,
      validation: OK,
    });
    expect(again.replayed).toBe(true);
    expect((await batch(w.batchId)).reserved).toBe(100);
  });

  it("prevents a duplicate active transfer for the same route and medicine", async () => {
    const w = await world();
    await submit(w);
    expect(await code(submit(w))).toBe("DUPLICATE_ACTIVE_TRANSFER");
  });

  it("releases the reservation when a reserved transfer is cancelled", async () => {
    const w = await world();
    const id = await submit(w);
    await approveTransfer(pool, w.approver, {
      transferId: id,
      idempotencyKey: k(),
      asOfDate: ASOF,
      validation: OK,
    });
    const r = await cancelTransfer(pool, w.approver, {
      transferId: id,
      idempotencyKey: k(),
      note: "No longer needed",
    });
    expect(r.result).toMatchObject({ status: "cancelled", released: 100 });
    expect(await batch(w.batchId)).toMatchObject({ on_hand: 500, reserved: 0 });
    expect(
      await code(dispatchTransfer(pool, w.operator, { transferId: id, idempotencyKey: k() })),
    ).toBe("INVALID_TRANSITION");
  });

  it("rejects a pending transfer without touching stock", async () => {
    const w = await world();
    const id = await submit(w);
    await rejectTransfer(pool, w.approver, {
      transferId: id,
      idempotencyKey: k(),
      note: "Donor needs it",
    });
    expect(await status(id)).toBe("rejected");
    expect(
      await code(
        approveTransfer(pool, w.approver, {
          transferId: id,
          idempotencyKey: k(),
          asOfDate: ASOF,
          validation: OK,
        }),
      ),
    ).toBe("INVALID_TRANSITION");
  });

  it("returns undispatched units to the donor on a short shipment", async () => {
    const w = await world();
    const id = await submit(w, 100);
    await approveTransfer(pool, w.approver, {
      transferId: id,
      idempotencyKey: k(),
      asOfDate: ASOF,
      validation: OK,
    });
    const line = (
      await pool.query<{ id: number }>("SELECT id FROM transfer_line WHERE transfer_id = $1", [id])
    ).rows[0]!.id;
    const r = await dispatchTransfer(pool, w.operator, {
      transferId: id,
      idempotencyKey: k(),
      shipped: [{ lineId: line, quantity: 70 }],
    });
    expect(r.result).toMatchObject({ dispatched: 70, released: 30 });
    expect(await batch(w.batchId)).toMatchObject({ on_hand: 430, reserved: 0 });
  });

  it("keeps the outstanding quantity in transit after a partial receipt and accounts for losses", async () => {
    const w = await world();
    const id = await submit(w, 100);
    await approveTransfer(pool, w.approver, {
      transferId: id,
      idempotencyKey: k(),
      asOfDate: ASOF,
      validation: OK,
    });
    await dispatchTransfer(pool, w.operator, { transferId: id, idempotencyKey: k() });
    const line = (
      await pool.query<{ id: number }>("SELECT id FROM transfer_line WHERE transfer_id = $1", [id])
    ).rows[0]!.id;

    const first = await receiveTransfer(pool, w.recipientOperator, {
      transferId: id,
      idempotencyKey: k(),
      received: [{ lineId: line, quantity: 60 }],
    });
    expect(first.result).toMatchObject({ status: "in_transit", outstanding: 40 });
    expect(await status(id)).toBe("in_transit");
    const admin = await user(`fa-${randomUUID()}@example.test`, [
      { role: "facility_administrator", facilityId: w.recipient },
    ]);
    expect(
      await code(reconcileTransfer(pool, admin, { transferId: id, idempotencyKey: k() })),
    ).toBe("INVALID_TRANSITION");

    expect(
      await code(
        receiveTransfer(pool, w.recipientOperator, {
          transferId: id,
          idempotencyKey: k(),
          received: [{ lineId: line, quantity: 41 }],
        }),
      ),
    ).toBe("INVALID_QUANTITY");

    const second = await receiveTransfer(pool, w.recipientOperator, {
      transferId: id,
      idempotencyKey: k(),
      received: [{ lineId: line, quantity: 35 }],
      lost: [{ lineId: line, quantity: 5, reason: "Broken in transit" }],
    });
    expect(second.result).toMatchObject({ status: "delivered", outstanding: 0, lost: 5 });
    expect(await recipientOnHand(w)).toBe(95);
    const rec = await reconcileTransfer(pool, admin, { transferId: id, idempotencyKey: k() });
    expect(rec.result).toMatchObject({ dispatched: 100, received: 95, lost: 5 });
  });

  it("does not repeat a receipt when the request is retried", async () => {
    const w = await world();
    const id = await submit(w, 100);
    await approveTransfer(pool, w.approver, {
      transferId: id,
      idempotencyKey: k(),
      asOfDate: ASOF,
      validation: OK,
    });
    await dispatchTransfer(pool, w.operator, { transferId: id, idempotencyKey: k() });
    const line = (
      await pool.query<{ id: number }>("SELECT id FROM transfer_line WHERE transfer_id = $1", [id])
    ).rows[0]!.id;
    const input = {
      transferId: id,
      idempotencyKey: k(),
      received: [{ lineId: line, quantity: 50 }],
    };
    await receiveTransfer(pool, w.recipientOperator, input);
    const again = await receiveTransfer(pool, w.recipientOperator, input);
    expect(again.replayed).toBe(true);
    expect(await recipientOnHand(w)).toBe(50);
  });

  it("only lets the recipient record receipt and only the donor dispatch", async () => {
    const w = await world();
    const id = await submit(w, 100);
    await approveTransfer(pool, w.approver, {
      transferId: id,
      idempotencyKey: k(),
      asOfDate: ASOF,
      validation: OK,
    });
    expect(
      await code(
        dispatchTransfer(pool, w.recipientOperator, { transferId: id, idempotencyKey: k() }),
      ),
    ).toBe("FORBIDDEN");
    await dispatchTransfer(pool, w.operator, { transferId: id, idempotencyKey: k() });
    const line = (
      await pool.query<{ id: number }>("SELECT id FROM transfer_line WHERE transfer_id = $1", [id])
    ).rows[0]!.id;
    expect(
      await code(
        receiveTransfer(pool, w.operator, {
          transferId: id,
          idempotencyKey: k(),
          received: [{ lineId: line, quantity: 10 }],
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  it("keeps the audit trail append-only", async () => {
    const w = await world();
    const id = await submit(w);
    await expect(
      pool.query("UPDATE audit_event SET action = 'x' WHERE entity_id = $1", [id]),
    ).rejects.toThrow(/append-only/);
    await expect(pool.query("DELETE FROM audit_event WHERE entity_id = $1", [id])).rejects.toThrow(
      /append-only/,
    );
  });

  it("rejects line quantities that break conservation even with direct writes", async () => {
    const w = await world();
    const id = await submit(w);
    await expect(
      pool.query("UPDATE transfer_line SET received_quantity = 5 WHERE transfer_id = $1", [id]),
    ).rejects.toThrow();
  });
});
