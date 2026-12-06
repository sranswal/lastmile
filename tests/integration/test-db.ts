import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

/** Refuses to hand out a connection string unless it clearly points at a test database. */
export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set. See .env.example.");
  const dbName = new URL(url).pathname.replace(/^\//, "");
  if (!dbName.endsWith("_test")) {
    throw new Error(`Refusing to run tests against database "${dbName}": name must end in _test`);
  }
  if (
    process.env.DATABASE_URL &&
    new URL(process.env.DATABASE_URL).pathname === new URL(url).pathname
  ) {
    throw new Error("TEST_DATABASE_URL must not equal DATABASE_URL");
  }
  return url;
}

export type Fixture = { facilityId: string; medicineId: string };

/** Creates an isolated facility and medicine so tests never depend on each other's rows. */
export async function createFixture(pool: Pool): Promise<Fixture> {
  const tag = randomUUID().slice(0, 8);
  const facility = await pool.query<{ id: string }>(
    `INSERT INTO facility (code, name, type, workspace, is_simulated)
     VALUES ($1, $2, 'district_hospital', 'exploration', true) RETURNING id`,
    [`T-${tag}`, `Test facility ${tag}`],
  );
  const medicine = await pool.query<{ id: string }>(
    `INSERT INTO medicine (workspace, code, name, substance, strength, form, unit, criticality_tier)
     VALUES ('exploration', $1, 'Test medicine', 'test substance', '10 mg', 'tablet', 'tablet', 1) RETURNING id`,
    [`M-${tag}`],
  );
  return { facilityId: facility.rows[0]!.id, medicineId: medicine.rows[0]!.id };
}
