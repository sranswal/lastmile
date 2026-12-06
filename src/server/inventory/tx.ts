import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { InventoryError } from "./errors";

/** A pool, or a client that is already inside a transaction. */
export type Db = Pool | PoolClient;

const isClient = (db: Db): db is PoolClient => typeof (db as PoolClient).release === "function";

/**
 * Runs `fn` in one READ COMMITTED transaction. Keep the work inside short and purely transactional.
 * Given a client that is already in a transaction, joins it instead of opening another, so several
 * inventory operations and a status change can commit or roll back together.
 */
export async function withTransaction<T>(
  pool: Db,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (isClient(pool)) return fn(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export type Replayable<T> = { result: T; replayed: boolean };

function hashPayload(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

/**
 * Executes `run` at most once per idempotency key.
 *
 * The first caller inserts the key row. A concurrent duplicate blocks on the unique index until the
 * first transaction finishes, then replays the stored result. If the first attempt rolled back, the
 * key row is gone and the duplicate executes normally. Reusing a key with a different operation or
 * payload is rejected rather than silently replayed.
 */
export async function runIdempotent<T>(
  client: PoolClient,
  key: string,
  operation: string,
  payload: unknown,
  run: () => Promise<T>,
): Promise<Replayable<T>> {
  if (!key || key.length > 200) {
    throw new InventoryError("INVALID_INPUT", "idempotencyKey must be 1-200 characters");
  }
  const requestHash = hashPayload(payload);
  const inserted = await client.query(
    `INSERT INTO idempotency_record (key, operation, request_hash)
     VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING RETURNING key`,
    [key, operation, requestHash],
  );
  if (inserted.rowCount === 1) {
    const result = await run();
    await client.query("UPDATE idempotency_record SET result = $2::jsonb WHERE key = $1", [
      key,
      JSON.stringify(result ?? null),
    ]);
    return { result, replayed: false };
  }
  const existing = await client.query<{ operation: string; request_hash: string; result: T }>(
    "SELECT operation, request_hash, result FROM idempotency_record WHERE key = $1",
    [key],
  );
  const row = existing.rows[0];
  if (!row || row.operation !== operation || row.request_hash !== requestHash) {
    throw new InventoryError(
      "IDEMPOTENCY_CONFLICT",
      "Idempotency key was already used for a different request",
    );
  }
  return { result: row.result, replayed: true };
}
