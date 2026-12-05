import { Pool, types } from "pg";

// bigint identity columns fit safely in a JS number for this product's scale.
types.setTypeParser(20, (v) => Number(v));
// Keep calendar dates as plain "YYYY-MM-DD" strings. The default parser applies the server timezone.
types.setTypeParser(1082, (v) => v);

export function createPool(connectionString: string, max = 10): Pool {
  return new Pool({ connectionString, max });
}

let shared: Pool | undefined;

/** Process-wide pool for application code. Tests create their own pools. */
export function getPool(): Pool {
  if (!shared) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    shared = createPool(url);
  }
  return shared;
}
