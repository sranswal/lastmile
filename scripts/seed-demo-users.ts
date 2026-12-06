import "dotenv/config";
import { createPool } from "../src/server/db/pool";
import { adminAuth } from "../src/server/auth/admin-core";
import { DEMO_PASSWORD, seedDemoUsers } from "../src/seed/demo-users";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}
const pool = createPool(url, 1);
try {
  const n = await seedDemoUsers(adminAuth(), pool);
  console.log(
    `${n} exploration accounts ready in the Auth Emulator (password: ${DEMO_PASSWORD}). Emulator only.`,
  );
} finally {
  await pool.end();
}
