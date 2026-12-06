import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { parseCsv } from "../../lib/csv";
import { recordAudit } from "../auth/audit";
import { can, ForbiddenError, type Actor } from "../auth/permissions";
import { adjustStock } from "../inventory/service";
import { withTransaction } from "../inventory/tx";
import { todayUtc } from "../../lib/dates";
import { IMPORT_CONTRACTS, type ImportKind } from "./contracts";
import {
  applyMasterRows,
  MASTER_KINDS,
  validateMasterRows,
  type MasterKind,
  type MasterRow,
} from "./master";

/*
 * CSV imports. Two kinds:
 *   consumption  facility_code, medicine_code, date, quantity, status (observed | censored)
 *   stock_count  facility_code, medicine_code, batch_number, counted_on_hand
 * Every row is validated against the workspace's facilities, medicines, and batches before
 * anything is applied. Applying uses the same transactional inventory service as the rest of the
 * application, with idempotency keys derived from the file, so a retry cannot apply a row twice.
 */

export type { ImportKind } from "./contracts";
const isMaster = (k: ImportKind): k is MasterKind => (MASTER_KINDS as string[]).includes(k);

export const IMPORT_LIMITS = { maxBytes: 1_000_000, maxRows: 20_000 };

const header = (k: ImportKind) => IMPORT_CONTRACTS[k].columns.map((c) => c.name);

export interface RowError {
  line: number;
  message: string;
}

export type ConsumptionRow = {
  line: number;
  facilityId: string;
  medicineId: string;
  day: string;
  quantity: number;
  status: "observed" | "censored";
  action: "insert" | "same";
};
export type StockRow = {
  line: number;
  facilityId: string;
  batchId: number;
  batchNumber: string;
  current: number;
  counted: number;
  delta: number;
};

export class ImportError extends Error {}

const isDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** Validates a file and stores a preview. Returns the import id. Nothing operational changes. */
export async function previewImport(
  pool: Pool,
  actor: Actor,
  input: { kind: ImportKind; fileName: string; bytes: Uint8Array; asOf: string },
): Promise<string> {
  if (input.bytes.byteLength === 0) throw new ImportError("The file is empty.");
  if (input.bytes.byteLength > IMPORT_LIMITS.maxBytes)
    throw new ImportError("The file is larger than 1 MB.");
  // Content is checked rather than trusting the file extension.
  if (input.bytes.includes(0)) throw new ImportError("The file is not a text CSV file.");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(input.bytes).replace(/^\uFEFF/, "");
  } catch {
    throw new ImportError("The file is not valid UTF-8 text.");
  }
  let table: string[][];
  try {
    table = parseCsv(text);
  } catch (e) {
    throw new ImportError(`The file could not be read as CSV: ${(e as Error).message}.`);
  }
  if (isMaster(input.kind) && input.kind !== "opening_stock" && !can(actor, "network.manage"))
    throw new ImportError("Only network administrators can import master data.");
  const expected = header(input.kind);
  const got = (table[0] ?? []).map((h) => h.trim().toLowerCase());
  if (expected.some((h, i) => got[i] !== h))
    throw new ImportError(`The first row must be: ${expected.join(",")}`);
  const body = table.slice(1);
  if (body.length === 0) throw new ImportError("The file has no data rows.");
  if (body.length > IMPORT_LIMITS.maxRows)
    throw new ImportError(`The file has more than ${IMPORT_LIMITS.maxRows} rows.`);

  const sha = createHash("sha256").update(input.bytes).digest("hex");
  const dup = await pool.query(
    "SELECT 1 FROM data_import WHERE workspace = $1 AND file_sha256 = $2 AND status = 'applied'",
    [actor.workspace, sha],
  );
  if (dup.rowCount) throw new ImportError("This exact file has already been applied.");

  const facilities = await pool.query<{ id: string; code: string }>(
    "SELECT id, code FROM facility WHERE workspace = $1",
    [actor.workspace],
  );
  const fByCode = new Map(facilities.rows.map((f) => [f.code, f.id]));
  const medicines = await pool.query<{ id: string; code: string }>(
    "SELECT id, code FROM medicine WHERE workspace = $1",
    [actor.workspace],
  );
  const mByCode = new Map(medicines.rows.map((m) => [m.code, m.id]));

  let errors: RowError[] = [];
  let rows: (ConsumptionRow | StockRow | MasterRow)[] = [];
  const seen = new Set<string>();
  const checkScope = (line: number, facilityId: string) => {
    if (!can(actor, "inventory.adjust", { facilityId })) {
      errors.push({ line, message: "You are not permitted to change records for this facility" });
      return false;
    }
    return true;
  };

  if (isMaster(input.kind)) {
    ({ rows, errors } = await validateMasterRows(pool, actor, input.kind, body, input.asOf));
  } else if (input.kind === "consumption") {
    const existing = await pool.query<{
      facility_id: string;
      medicine_id: string;
      day: string;
      quantity: number;
      status: string;
    }>(
      "SELECT facility_id, medicine_id, day, quantity, status FROM consumption_record WHERE facility_id = ANY($1::uuid[])",
      [[...fByCode.values()]],
    );
    const have = new Map(
      existing.rows.map((r) => [`${r.facility_id}|${r.medicine_id}|${r.day}`, r]),
    );
    body.forEach((cols, i) => {
      const line = i + 2;
      const [fc, mc, day, qty, status] = cols.map((c) => c.trim());
      const facilityId = fByCode.get(fc ?? "");
      const medicineId = mByCode.get(mc ?? "");
      const quantity = Number(qty);
      if (!facilityId) return errors.push({ line, message: `Unknown facility code "${fc}"` });
      if (!medicineId) return errors.push({ line, message: `Unknown medicine code "${mc}"` });
      if (!day || !isDate(day)) return errors.push({ line, message: "Date must be YYYY-MM-DD" });
      if (day >= input.asOf)
        return errors.push({ line, message: "Consumption can only be recorded for past days" });
      if (!Number.isInteger(quantity) || quantity < 0)
        return errors.push({ line, message: "Quantity must be a whole number of zero or more" });
      if (status !== "observed" && status !== "censored")
        return errors.push({
          line,
          message: 'Status must be "observed" or "censored" (stock ran out that day)',
        });
      if (!checkScope(line, facilityId)) return;
      const key = `${facilityId}|${medicineId}|${day}`;
      if (seen.has(key))
        return errors.push({ line, message: "Duplicate of an earlier row in this file" });
      seen.add(key);
      const prior = have.get(key);
      if (prior && (prior.quantity !== quantity || prior.status !== status)) {
        return errors.push({
          line,
          message: `Conflicts with the existing record (${prior.quantity}, ${prior.status}); existing records are not overwritten`,
        });
      }
      rows.push({
        line,
        facilityId,
        medicineId,
        day,
        quantity,
        status,
        action: prior ? "same" : "insert",
      });
    });
  } else {
    const batches = await pool.query<{
      id: number;
      facility_id: string;
      medicine_id: string;
      batch_number: string;
      on_hand: number;
      reserved: number;
      quarantined: number;
    }>(
      "SELECT id, facility_id, medicine_id, batch_number, on_hand, reserved, quarantined FROM inventory_batch WHERE facility_id = ANY($1::uuid[])",
      [[...fByCode.values()]],
    );
    const byKey = new Map(
      batches.rows.map((b) => [`${b.facility_id}|${b.medicine_id}|${b.batch_number}`, b]),
    );
    body.forEach((cols, i) => {
      const line = i + 2;
      const [fc, mc, bn, counted] = cols.map((c) => c.trim());
      const facilityId = fByCode.get(fc ?? "");
      const medicineId = mByCode.get(mc ?? "");
      const n = Number(counted);
      if (!facilityId) return errors.push({ line, message: `Unknown facility code "${fc}"` });
      if (!medicineId) return errors.push({ line, message: `Unknown medicine code "${mc}"` });
      if (!Number.isInteger(n) || n < 0)
        return errors.push({
          line,
          message: "Counted on hand must be a whole number of zero or more",
        });
      const b = byKey.get(`${facilityId}|${medicineId}|${bn}`);
      if (!b)
        return errors.push({
          line,
          message: `Batch "${bn}" is not on record at this facility; receive new batches through orders or transfers`,
        });
      if (!checkScope(line, facilityId)) return;
      if (seen.has(String(b.id)))
        return errors.push({ line, message: "Duplicate of an earlier row in this file" });
      seen.add(String(b.id));
      if (n < b.reserved + b.quarantined)
        return errors.push({
          line,
          message: `Count ${n} is below the ${b.reserved + b.quarantined} units reserved or on hold; resolve those first`,
        });
      rows.push({
        line,
        facilityId,
        batchId: b.id,
        batchNumber: b.batch_number,
        current: b.on_hand,
        counted: n,
        delta: n - b.on_hand,
      });
    });
  }

  const { rows: created } = await pool.query<{ id: string }>(
    `INSERT INTO data_import (workspace, kind, file_name, file_sha256, row_count, rows, errors, created_by)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8) RETURNING id`,
    [
      actor.workspace,
      input.kind,
      input.fileName.slice(0, 200),
      sha,
      body.length,
      JSON.stringify(rows),
      JSON.stringify(errors),
      actor.userId,
    ],
  );
  return created[0]!.id;
}

/**
 * Applies a previewed import. Refused if any row had an error, so a file is applied completely or
 * not at all. Retrying after a partial failure is safe because each row carries its own key.
 */
export async function applyImport(
  pool: Pool,
  actor: Actor,
  importId: string,
): Promise<{ applied: number; unchanged: number }> {
  const { rows } = await pool.query<{
    id: string;
    workspace: string;
    kind: ImportKind;
    status: string;
    rows: (ConsumptionRow | StockRow | MasterRow)[];
    errors: RowError[];
    file_sha256: string;
    created_by: string;
  }>(
    "SELECT id, workspace, kind, status, rows, errors, file_sha256, created_by FROM data_import WHERE id = $1",
    [importId],
  );
  const imp = rows[0];
  if (!imp || imp.workspace !== actor.workspace) throw new ImportError("Import not found.");
  if (imp.status !== "previewed") throw new ImportError(`This import is already ${imp.status}.`);
  if (imp.errors.length > 0)
    throw new ImportError(
      "Fix the errors in the file and upload it again; files with errors are not applied.",
    );
  const kind = imp.kind;
  if (isMaster(kind)) {
    if (kind !== "opening_stock" && !can(actor, "network.manage")) throw new ForbiddenError();
  } else {
    for (const r of imp.rows as (ConsumptionRow | StockRow)[])
      if (!can(actor, "inventory.adjust", { facilityId: r.facilityId })) throw new ForbiddenError();
  }

  let applied = 0;
  let unchanged = 0;
  if (isMaster(kind)) {
    await withTransaction(pool, async (client) => {
      ({ applied, unchanged } = await applyMasterRows(
        client,
        actor,
        kind,
        imp.rows as MasterRow[],
        imp.file_sha256,
        todayUtc(),
      ));
      await finish(client);
    });
  } else if (imp.kind === "consumption") {
    await withTransaction(pool, async (client) => {
      for (const r of imp.rows as ConsumptionRow[]) {
        if (r.action === "same") {
          unchanged++;
          continue;
        }
        const res = await client.query(
          "INSERT INTO consumption_record (facility_id, medicine_id, day, quantity, status) VALUES ($1,$2,$3,$4,$5) ON CONFLICT ON CONSTRAINT consumption_record_day DO NOTHING",
          [r.facilityId, r.medicineId, r.day, r.quantity, r.status],
        );
        if (res.rowCount) applied++;
        else unchanged++;
      }
      await finish(client);
    });
  } else {
    await withTransaction(pool, async (client) => {
      for (const r of [...(imp.rows as StockRow[])].sort((a, b) => a.batchId - b.batchId)) {
        // The difference is taken against the balance at apply time, under the batch lock, not the preview.
        const cur = await client.query<{ on_hand: number }>(
          "SELECT on_hand FROM inventory_batch WHERE id = $1 FOR UPDATE",
          [r.batchId],
        );
        const delta = r.counted - cur.rows[0]!.on_hand;
        if (delta === 0) {
          unchanged++;
          continue;
        }
        await adjustStock(client, {
          batchId: r.batchId,
          delta,
          kind: "adjustment",
          idempotencyKey: `import:${imp.file_sha256}:${r.batchId}`,
          actor: actor.email,
          reason: `Stock count import (line ${r.line})`,
        });
        applied++;
      }
      for (const f of new Set((imp.rows as StockRow[]).map((r) => r.facilityId))) {
        await client.query("UPDATE facility SET inventory_updated_at = now() WHERE id = $1", [f]);
      }
      await finish(client);
    });
  }
  return { applied, unchanged };

  async function finish(client: import("pg").PoolClient) {
    const upd = await client.query(
      "UPDATE data_import SET status = 'applied', applied_at = now(), summary = $2::jsonb WHERE id = $1 AND status = 'previewed'",
      [importId, JSON.stringify({ applied, unchanged })],
    );
    if (upd.rowCount !== 1) throw new ImportError("This import was applied by someone else.");
    await recordAudit(client, {
      actor,
      action: "import.applied",
      entityType: "data_import",
      entityId: importId,
      detail: { kind: imp!.kind, applied, unchanged },
    });
  }
}
