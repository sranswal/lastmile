import fc from "fast-check";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../../src/server/db/pool";
import { InventoryError } from "../../src/server/inventory/errors";
import {
  adjustStock,
  consumeReservation,
  reconcileInventory,
  receiveStock,
  registerBatch,
  releaseReservation,
  reserveStock,
} from "../../src/server/inventory/service";
import { createFixture, testDatabaseUrl, type Fixture } from "./test-db";

let pool: Pool;
let fx: Fixture;
let seq = 0;
const uid = (p: string) => `${p}-${process.pid}-${Date.now()}-${seq++}`;

async function newBatch(onHand: number, expiryDate = "2099-12-31"): Promise<number> {
  const { batchId } = await registerBatch(pool, { ...fx, batchNumber: uid("B"), expiryDate });
  if (onHand > 0) {
    await receiveStock(pool, {
      batchId,
      quantity: onHand,
      idempotencyKey: uid("recv"),
      actor: "test",
    });
  }
  return batchId;
}

async function balances(batchId: number) {
  const { rows } = await pool.query<{ on_hand: number; reserved: number; quarantined: number }>(
    "SELECT on_hand, reserved, quarantined FROM inventory_batch WHERE id = $1",
    [batchId],
  );
  return rows[0]!;
}

const rejection = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  return undefined;
};

beforeAll(async () => {
  pool = createPool(testDatabaseUrl(), 20);
  fx = await createFixture(pool);
});
afterAll(async () => {
  await pool.end();
});

describe("receiving and adjusting stock", () => {
  it("records every unit in the ledger and reconciles", async () => {
    const batchId = await newBatch(100);
    await adjustStock(pool, {
      batchId,
      delta: -10,
      kind: "write_off",
      idempotencyKey: uid("wo"),
      actor: "t",
      reason: "damaged",
    });
    expect((await balances(batchId)).on_hand).toBe(90);
    expect(await reconcileInventory(pool, { facilityId: fx.facilityId })).toEqual([]);
  });

  it("applies a retried receipt once and replays the result", async () => {
    const batchId = await newBatch(0);
    const input = { batchId, quantity: 50, idempotencyKey: uid("dup"), actor: "t" };
    const first = await receiveStock(pool, input);
    const second = await receiveStock(pool, input);
    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.result).toEqual(first.result);
    expect((await balances(batchId)).on_hand).toBe(50);
  });

  it("rejects reuse of a key with a different payload", async () => {
    const batchId = await newBatch(0);
    const idempotencyKey = uid("reuse");
    await receiveStock(pool, { batchId, quantity: 5, idempotencyKey, actor: "t" });
    const err = await rejection(
      receiveStock(pool, { batchId, quantity: 6, idempotencyKey, actor: "t" }),
    );
    expect(err).toBeInstanceOf(InventoryError);
    expect((err as InventoryError).code).toBe("IDEMPOTENCY_CONFLICT");
    expect((await balances(batchId)).on_hand).toBe(5);
  });

  it("never lets a negative adjustment cut into reserved units", async () => {
    const batchId = await newBatch(100);
    await reserveStock(pool, {
      allocations: [{ batchId, quantity: 80 }],
      ownerRef: "T-1",
      idempotencyKey: uid("r"),
      asOfDate: "2026-01-01",
    });
    const err = await rejection(
      adjustStock(pool, {
        batchId,
        delta: -30,
        kind: "adjustment",
        idempotencyKey: uid("a"),
        actor: "t",
        reason: "count",
      }),
    );
    expect((err as InventoryError).code).toBe("INSUFFICIENT_UNCOMMITTED");
    expect((await balances(batchId)).on_hand).toBe(100);
  });

  it("is protected by database constraints even against direct writes", async () => {
    const batchId = await newBatch(10);
    await expect(
      pool.query("UPDATE inventory_batch SET on_hand = -1 WHERE id = $1", [batchId]),
    ).rejects.toThrow();
    await expect(
      pool.query("UPDATE inventory_batch SET reserved = 11 WHERE id = $1", [batchId]),
    ).rejects.toThrow();
  });

  it("keeps the ledger append-only", async () => {
    const batchId = await newBatch(10);
    await expect(
      pool.query("UPDATE inventory_movement SET quantity_delta = 99 WHERE batch_id = $1", [
        batchId,
      ]),
    ).rejects.toThrow(/append-only/);
    await expect(
      pool.query("DELETE FROM inventory_movement WHERE batch_id = $1", [batchId]),
    ).rejects.toThrow(/append-only/);
  });
});

describe("reservation eligibility", () => {
  it("rejects more than the available quantity", async () => {
    const batchId = await newBatch(10);
    const err = await rejection(
      reserveStock(pool, {
        allocations: [{ batchId, quantity: 11 }],
        ownerRef: "T",
        idempotencyKey: uid("r"),
        asOfDate: "2026-01-01",
      }),
    );
    expect((err as InventoryError).code).toBe("INSUFFICIENT_AVAILABLE");
  });

  it("rejects expired batches but accepts a batch on its last usable date", async () => {
    const expired = await newBatch(10, "2025-12-31");
    const lastDay = await newBatch(10, "2026-01-01");
    const err = await rejection(
      reserveStock(pool, {
        allocations: [{ batchId: expired, quantity: 1 }],
        ownerRef: "T",
        idempotencyKey: uid("r"),
        asOfDate: "2026-01-01",
      }),
    );
    expect((err as InventoryError).code).toBe("BATCH_EXPIRED");
    const ok = await reserveStock(pool, {
      allocations: [{ batchId: lastDay, quantity: 1 }],
      ownerRef: "T",
      idempotencyKey: uid("r"),
      asOfDate: "2026-01-01",
    });
    expect(ok.result).toHaveLength(1);
  });

  it.each(["quarantined", "recalled", "damaged"])("rejects %s batches", async (status) => {
    const batchId = await newBatch(10);
    await pool.query("UPDATE inventory_batch SET status = $2 WHERE id = $1", [batchId, status]);
    const err = await rejection(
      reserveStock(pool, {
        allocations: [{ batchId, quantity: 1 }],
        ownerRef: "T",
        idempotencyKey: uid("r"),
        asOfDate: "2026-01-01",
      }),
    );
    expect((err as InventoryError).code).toBe("BATCH_NOT_ELIGIBLE");
  });

  it("excludes quarantined units from availability", async () => {
    const batchId = await newBatch(10);
    await pool.query("UPDATE inventory_batch SET quarantined = 4 WHERE id = $1", [batchId]);
    const err = await rejection(
      reserveStock(pool, {
        allocations: [{ batchId, quantity: 7 }],
        ownerRef: "T",
        idempotencyKey: uid("r"),
        asOfDate: "2026-01-01",
      }),
    );
    expect((err as InventoryError).code).toBe("INSUFFICIENT_AVAILABLE");
  });

  it("reserves multiple batches all-or-nothing", async () => {
    const a = await newBatch(10);
    const b = await newBatch(2);
    const err = await rejection(
      reserveStock(pool, {
        allocations: [
          { batchId: a, quantity: 5 },
          { batchId: b, quantity: 3 },
        ],
        ownerRef: "T",
        idempotencyKey: uid("r"),
        asOfDate: "2026-01-01",
      }),
    );
    expect((err as InventoryError).code).toBe("INSUFFICIENT_AVAILABLE");
    expect((await balances(a)).reserved).toBe(0);
  });
});

describe("reservation lifecycle", () => {
  it("release returns units to availability and a second release is rejected", async () => {
    const batchId = await newBatch(10);
    const { result } = await reserveStock(pool, {
      allocations: [{ batchId, quantity: 6 }],
      ownerRef: "T",
      idempotencyKey: uid("r"),
      asOfDate: "2026-01-01",
    });
    const reservationId = result[0]!.reservationId;
    const out = await releaseReservation(pool, { reservationId, idempotencyKey: uid("rel") });
    expect(out.result).toMatchObject({ remaining: 0, status: "released" });
    expect((await balances(batchId)).reserved).toBe(0);
    const err = await rejection(
      releaseReservation(pool, { reservationId, idempotencyKey: uid("rel") }),
    );
    expect((err as InventoryError).code).toBe("RESERVATION_NOT_ACTIVE");
  });

  it("partial dispatch keeps the outstanding quantity reserved, and accounts for every unit", async () => {
    const batchId = await newBatch(100);
    const { result } = await reserveStock(pool, {
      allocations: [{ batchId, quantity: 40 }],
      ownerRef: "T",
      idempotencyKey: uid("r"),
      asOfDate: "2026-01-01",
    });
    const reservationId = result[0]!.reservationId;
    const part = await consumeReservation(pool, {
      reservationId,
      quantity: 15,
      idempotencyKey: uid("c"),
      actor: "t",
    });
    expect(part.result).toMatchObject({ remaining: 25, status: "active" });
    expect(await balances(batchId)).toMatchObject({ on_hand: 85, reserved: 25 });
    const rest = await releaseReservation(pool, { reservationId, idempotencyKey: uid("rel") });
    expect(rest.result.status).toBe("closed");
    expect(await balances(batchId)).toMatchObject({ on_hand: 85, reserved: 0 });
    expect(await reconcileInventory(pool, { facilityId: fx.facilityId })).toEqual([]);
  });

  it("does not repeat a dispatch when the same request is retried", async () => {
    const batchId = await newBatch(20);
    const { result } = await reserveStock(pool, {
      allocations: [{ batchId, quantity: 10 }],
      ownerRef: "T",
      idempotencyKey: uid("r"),
      asOfDate: "2026-01-01",
    });
    const input = {
      reservationId: result[0]!.reservationId,
      quantity: 10,
      idempotencyKey: uid("c"),
      actor: "t",
    };
    await consumeReservation(pool, input);
    const again = await consumeReservation(pool, input);
    expect(again.replayed).toBe(true);
    expect((await balances(batchId)).on_hand).toBe(10);
  });

  it("rejects consuming more than the reservation holds", async () => {
    const batchId = await newBatch(20);
    const { result } = await reserveStock(pool, {
      allocations: [{ batchId, quantity: 5 }],
      ownerRef: "T",
      idempotencyKey: uid("r"),
      asOfDate: "2026-01-01",
    });
    const err = await rejection(
      consumeReservation(pool, {
        reservationId: result[0]!.reservationId,
        quantity: 6,
        idempotencyKey: uid("c"),
        actor: "t",
      }),
    );
    expect((err as InventoryError).code).toBe("QUANTITY_EXCEEDS_RESERVATION");
  });
});

describe("concurrency", () => {
  it("never overallocates under concurrent reservations", async () => {
    const batchId = await newBatch(100);
    const attempts = Array.from({ length: 40 }, () =>
      rejection(
        reserveStock(pool, {
          allocations: [{ batchId, quantity: 7 }],
          ownerRef: "T",
          idempotencyKey: uid("race"),
          asOfDate: "2026-01-01",
        }),
      ),
    );
    const outcomes = await Promise.all(attempts);
    const succeeded = outcomes.filter((o) => o === undefined).length;
    const failed = outcomes.filter(
      (o) => o instanceof InventoryError && o.code === "INSUFFICIENT_AVAILABLE",
    ).length;
    expect(succeeded).toBe(14); // floor(100 / 7)
    expect(succeeded + failed).toBe(40);
    expect(await balances(batchId)).toMatchObject({ reserved: 98, on_hand: 100 });
    expect(await reconcileInventory(pool, { facilityId: fx.facilityId })).toEqual([]);
  });

  it("creates one reservation when the same request arrives concurrently", async () => {
    const batchId = await newBatch(50);
    const idempotencyKey = uid("same");
    const calls = Array.from({ length: 8 }, () =>
      reserveStock(pool, {
        allocations: [{ batchId, quantity: 10 }],
        ownerRef: "T",
        idempotencyKey,
        asOfDate: "2026-01-01",
      }),
    );
    const results = await Promise.all(calls);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(new Set(results.map((r) => r.result[0]!.reservationId)).size).toBe(1);
    expect((await balances(batchId)).reserved).toBe(10);
  });

  it("does not deadlock when requests lock the same batches in opposite order", async () => {
    const a = await newBatch(1000);
    const b = await newBatch(1000);
    const calls = Array.from({ length: 30 }, (_, i) =>
      reserveStock(pool, {
        allocations:
          i % 2 === 0
            ? [
                { batchId: a, quantity: 1 },
                { batchId: b, quantity: 1 },
              ]
            : [
                { batchId: b, quantity: 1 },
                { batchId: a, quantity: 1 },
              ],
        ownerRef: "T",
        idempotencyKey: uid("dl"),
        asOfDate: "2026-01-01",
      }),
    );
    await expect(Promise.all(calls)).resolves.toHaveLength(30);
    expect((await balances(a)).reserved).toBe(30);
    expect((await balances(b)).reserved).toBe(30);
  });

  it("does not let a dispatch and a release double-spend the same reservation", async () => {
    const batchId = await newBatch(10);
    const { result } = await reserveStock(pool, {
      allocations: [{ batchId, quantity: 10 }],
      ownerRef: "T",
      idempotencyKey: uid("r"),
      asOfDate: "2026-01-01",
    });
    const reservationId = result[0]!.reservationId;
    const outcomes = await Promise.all([
      rejection(
        consumeReservation(pool, {
          reservationId,
          quantity: 10,
          idempotencyKey: uid("c"),
          actor: "t",
        }),
      ),
      rejection(releaseReservation(pool, { reservationId, idempotencyKey: uid("rel") })),
    ]);
    expect(outcomes.filter((o) => o === undefined)).toHaveLength(1);
    const b = await balances(batchId);
    expect(b.reserved).toBe(0);
    expect([0, 10]).toContain(b.on_hand);
    expect(await reconcileInventory(pool, { facilityId: fx.facilityId })).toEqual([]);
  });
});

describe("inventory invariants (property-based)", () => {
  type Op =
    | { t: "receive"; q: number }
    | { t: "reserve"; q: number }
    | { t: "release"; i: number; q: number }
    | { t: "consume"; i: number; q: number }
    | { t: "adjust"; d: number };

  const opArb: fc.Arbitrary<Op> = fc.oneof(
    fc.record({ t: fc.constant("receive" as const), q: fc.integer({ min: 1, max: 50 }) }),
    fc.record({ t: fc.constant("reserve" as const), q: fc.integer({ min: 1, max: 60 }) }),
    fc.record({
      t: fc.constant("release" as const),
      i: fc.nat(5),
      q: fc.integer({ min: 1, max: 60 }),
    }),
    fc.record({
      t: fc.constant("consume" as const),
      i: fc.nat(5),
      q: fc.integer({ min: 1, max: 60 }),
    }),
    fc.record({
      t: fc.constant("adjust" as const),
      d: fc.integer({ min: -40, max: 40 }).filter((n) => n !== 0),
    }),
  );

  it("keeps balances non-negative, bounded, and reconciled to the ledger for any operation sequence", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 25 }), async (ops) => {
        const batchId = await newBatch(30);
        const reservationIds: number[] = [];
        for (const op of ops) {
          try {
            if (op.t === "receive") {
              await receiveStock(pool, {
                batchId,
                quantity: op.q,
                idempotencyKey: uid("p"),
                actor: "t",
              });
            } else if (op.t === "reserve") {
              const r = await reserveStock(pool, {
                allocations: [{ batchId, quantity: op.q }],
                ownerRef: "P",
                idempotencyKey: uid("p"),
                asOfDate: "2026-01-01",
              });
              reservationIds.push(r.result[0]!.reservationId);
            } else if (op.t === "release" && reservationIds.length) {
              await releaseReservation(pool, {
                reservationId: reservationIds[op.i % reservationIds.length]!,
                quantity: op.q,
                idempotencyKey: uid("p"),
              });
            } else if (op.t === "consume" && reservationIds.length) {
              await consumeReservation(pool, {
                reservationId: reservationIds[op.i % reservationIds.length]!,
                quantity: op.q,
                idempotencyKey: uid("p"),
                actor: "t",
              });
            } else if (op.t === "adjust") {
              await adjustStock(pool, {
                batchId,
                delta: op.d,
                kind: "adjustment",
                idempotencyKey: uid("p"),
                actor: "t",
                reason: "property",
              });
            }
          } catch (e) {
            if (!(e instanceof InventoryError)) throw e; // domain rejections are fine; anything else is a defect
          }
          const b = await balances(batchId);
          expect(b.on_hand).toBeGreaterThanOrEqual(0);
          expect(b.reserved).toBeGreaterThanOrEqual(0);
          expect(b.reserved + b.quarantined).toBeLessThanOrEqual(b.on_hand);
        }
        const drift = (await reconcileInventory(pool, { facilityId: fx.facilityId })).filter(
          (d) => d.batchId === batchId,
        );
        expect(drift).toEqual([]);
      }),
      { numRuns: 25 },
    );
  });
});
