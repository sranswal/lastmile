import "dotenv/config";
import { parseArgs } from "node:util";
import { createPool } from "../src/server/db/pool";
import { adminAuth } from "../src/server/auth/admin-core";
import { AccessError, bootstrapAdministrator } from "../src/server/auth/users";

/*
 * Makes an existing Firebase account the first network administrator of a workspace.
 * The person must have signed up in Firebase and verified their email first. Refuses once the
 * workspace has any network administrator; later administrators are invited from the application.
 */
const { values } = parseArgs({
  options: { email: { type: "string" }, workspace: { type: "string", default: "operational" } },
});
if (!values.email) {
  console.error(
    "Usage: pnpm admin:bootstrap --email <verified-email> [--workspace operational|exploration]",
  );
  process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const pool = createPool(url, 1);
try {
  const record = await adminAuth().getUserByEmail(values.email);
  await bootstrapAdministrator(
    pool,
    {
      uid: record.uid,
      email: record.email ?? null,
      emailVerified: record.emailVerified,
      name: record.displayName ?? null,
    },
    values.workspace!,
  );
  console.log(
    `${record.email} is now the network administrator of the ${values.workspace} workspace.`,
  );
} catch (e) {
  if (e instanceof AccessError) {
    console.error(e.message);
    process.exit(2);
  }
  if ((e as { code?: string }).code === "auth/user-not-found") {
    console.error(
      "No Firebase account exists for that email. Sign up first, verify the email, then retry.",
    );
    process.exit(2);
  }
  throw e;
} finally {
  await pool.end();
}
