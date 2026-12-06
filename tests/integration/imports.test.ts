import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "../../src/server/auth/permissions";
import { createPool } from "../../src/server/db/pool";
import {
  reconcileInventory,
  receiveStock,
  registerBatch,
} from "../../src/server/inventory/service";
import { applyImport, ImportError, previewImport } from "../../src/server/imports/service";
import { testDatabaseUrl } from "./test-db";

let pool: Pool;
const WS = "exploration";
const enc = (s: string) => new TextEncoder().encode(s);

async function world() {
  const tag = randomUUID().slice(0, 6).toUpperCase();
  const facility = (
    await pool.query<{ id: string }>(
      "INSERT INTO facility (code, name, type, workspace, is_simulated) VALUES ($1,$1,'district_hospital',$2,true) RETURNING id",
      [`IMP-${tag}`, WS],
    )
  ).rows[0]!.id;
  const medicine = (
    await pool.query<{ id: string }>(
      "INSERT INTO medicine (workspace, code, name, substance, strength, form, unit, criticality_tier) VALUES ($2,$1,'M','s','1','tablet','tablet',2) RETURNING id",
      [`IM-${tag}`, WS],
    )
  ).rows[0]!.id;
  const { batchId } = await registerBatch(pool, {
    facilityId: facility,
    medicineId: medicine,
    batchNumber: "LOT1",
    expiryDate: "2099-01-01",
  });
  await receiveStock(pool, { batchId, quantity: 100, idempotencyKey: randomUUID(), actor: "t" });
  const user = (
    await pool.query<{ id: string }>(
      "INSERT INTO app_user (firebase_uid, email) VALUES ($1,$2) RETURNING id",
      [`uid-${randomUUID()}`, `${tag}@example.test`],
    )
  ).rows[0]!.id;
  const actor: Actor = {
    userId: user,
    email: `${tag}@example.test`,
    workspace: WS,
    grants: [{ role: "inventory_operator", facilityId: facility }],
  };
  return { facility, medicine, batchId, actor, fcode: `IMP-${tag}`, mcode: `IM-${tag}` };
}
const onHand = async (id: number) =>
  (await pool.query<{ on_hand: number }>("SELECT on_hand FROM inventory_batch WHERE id = $1", [id]))
    .rows[0]!.on_hand;
const err = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return e instanceof ImportError ? e.message : (e as Error).name;
  }
};

beforeAll(() => {
  pool = createPool(testDatabaseUrl(), 6);
});
afterAll(async () => {
  await pool.end();
});

describe("CSV import", () => {
  it("previews a stock count without changing stock, then applies it through the ledger", async () => {
    const w = await world();
    const id = await previewImport(pool, w.actor, {
      kind: "stock_count",
      fileName: "count.csv",
      bytes: enc(
        `facility_code,medicine_code,batch_number,counted_on_hand\n${w.fcode},${w.mcode},LOT1,92\n`,
      ),
      asOf: "2026-12-05",
    });
    expect(await onHand(w.batchId)).toBe(100);
    const r = await applyImport(pool, w.actor, id);
    expect(r.applied).toBe(1);
    expect(await onHand(w.batchId)).toBe(92);
    expect(await reconcileInventory(pool, { facilityId: w.facility })).toEqual([]);
    expect(await err(applyImport(pool, w.actor, id))).toMatch(/already applied/);
  });

  it("refuses to apply the same file twice", async () => {
    const w = await world();
    const bytes = enc(
      `facility_code,medicine_code,batch_number,counted_on_hand\n${w.fcode},${w.mcode},LOT1,90\n`,
    );
    await applyImport(
      pool,
      w.actor,
      await previewImport(pool, w.actor, {
        kind: "stock_count",
        fileName: "a.csv",
        bytes,
        asOf: "2026-12-05",
      }),
    );
    expect(
      await err(
        previewImport(pool, w.actor, {
          kind: "stock_count",
          fileName: "a-copy.csv",
          bytes,
          asOf: "2026-12-05",
        }),
      ),
    ).toMatch(/already been applied/);
    expect(await onHand(w.batchId)).toBe(90);
  });

  it("reports row errors and refuses to apply a file with any", async () => {
    const w = await world();
    const id = await previewImport(pool, w.actor, {
      kind: "consumption",
      fileName: "c.csv",
      bytes: enc(
        `facility_code,medicine_code,date,quantity,status\n${w.fcode},${w.mcode},2026-11-01,5,observed\nNOPE,${w.mcode},2026-11-02,5,observed\n${w.fcode},${w.mcode},2026-11-03,-1,observed\n${w.fcode},${w.mcode},2026-11-01,5,observed\n${w.fcode},${w.mcode},2099-01-01,5,observed\n`,
      ),
      asOf: "2026-12-05",
    });
    const row = (
      await pool.query<{ errors: { line: number; message: string }[] }>(
        "SELECT errors FROM data_import WHERE id = $1",
        [id],
      )
    ).rows[0]!;
    expect(row.errors.map((e) => e.line)).toEqual([3, 4, 5, 6]);
    expect(await err(applyImport(pool, w.actor, id))).toMatch(/errors/);
  });

  it("rejects bad files before parsing rows", async () => {
    const w = await world();
    expect(
      await err(
        previewImport(pool, w.actor, {
          kind: "stock_count",
          fileName: "x.csv",
          bytes: new Uint8Array([0, 1, 2]),
          asOf: "2026-12-05",
        }),
      ),
    ).toMatch(/not a text CSV/);
    expect(
      await err(
        previewImport(pool, w.actor, {
          kind: "stock_count",
          fileName: "x.csv",
          bytes: enc("wrong,header\n1,2\n"),
          asOf: "2026-12-05",
        }),
      ),
    ).toMatch(/first row/);
    expect(
      await err(
        previewImport(pool, w.actor, {
          kind: "stock_count",
          fileName: "x.csv",
          bytes: new Uint8Array(1_000_001).fill(65),
          asOf: "2026-12-05",
        }),
      ),
    ).toMatch(/larger than 1 MB/);
  });

  it("does not let a user change another facility's records", async () => {
    const w = await world();
    const other = await world();
    const id = await previewImport(pool, w.actor, {
      kind: "stock_count",
      fileName: "o.csv",
      bytes: enc(
        `facility_code,medicine_code,batch_number,counted_on_hand\n${other.fcode},${other.mcode},LOT1,1\n`,
      ),
      asOf: "2026-12-05",
    });
    const row = (
      await pool.query<{ errors: { message: string }[] }>(
        "SELECT errors FROM data_import WHERE id = $1",
        [id],
      )
    ).rows[0]!;
    expect(row.errors[0]!.message).toMatch(/not permitted/);
    expect(await onHand(other.batchId)).toBe(100);
  });

  it("applies counts against the balance at apply time, not the preview", async () => {
    const w = await world();
    const id = await previewImport(pool, w.actor, {
      kind: "stock_count",
      fileName: "late.csv",
      bytes: enc(
        `facility_code,medicine_code,batch_number,counted_on_hand\n${w.fcode},${w.mcode},LOT1,80\n`,
      ),
      asOf: "2026-12-05",
    });
    await receiveStock(pool, {
      batchId: w.batchId,
      quantity: 50,
      idempotencyKey: randomUUID(),
      actor: "t",
    });
    await applyImport(pool, w.actor, id);
    expect(await onHand(w.batchId)).toBe(80);
  });
});
