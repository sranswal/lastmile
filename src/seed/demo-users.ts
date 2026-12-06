import type { Auth } from "firebase-admin/auth";
import type { Pool } from "pg";
import type { Role } from "../server/auth/permissions";

/*
 * Accounts for the simulated exploration workspace. They are created only in the Firebase Auth
 * Emulator (a demo- project), never in a real Firebase project, and only receive memberships in the
 * exploration workspace, so they cannot reach operational records.
 */

export const DEMO_PASSWORD = "lastmile-demo";

export interface DemoUser {
  email: string;
  name: string;
  /** Facility code, null for network-wide, or "*" for every facility in the workspace. */
  /** Facility code, null for network-wide, or "*" for every facility in the workspace. */
  grants: { role: Role; facility: string | null }[];
}

export const DEMO_USERS: DemoUser[] = [
  {
    email: "admin@lastmile.demo",
    name: "Network Administrator",
    grants: [{ role: "network_administrator", facility: null }],
  },
  {
    email: "analyst@lastmile.demo",
    name: "Read-only Analyst",
    grants: [{ role: "read_only_analyst", facility: "SIM-HUB" }],
  },
  {
    email: "dh.operator@lastmile.demo",
    name: "District Hospital Pharmacy",
    grants: [{ role: "inventory_operator", facility: "SIM-DH" }],
  },
  {
    email: "dh.approver@lastmile.demo",
    name: "District Hospital Approver",
    grants: [{ role: "transfer_approver", facility: "SIM-DH" }],
  },
  {
    email: "hub.operator@lastmile.demo",
    name: "District Hub Stores",
    grants: [{ role: "inventory_operator", facility: "SIM-HUB" }],
  },
  {
    email: "hub.approver@lastmile.demo",
    name: "District Hub Approver",
    grants: [{ role: "transfer_approver", facility: "SIM-HUB" }],
  },
  {
    email: "riverbend.operator@lastmile.demo",
    name: "Riverbend Pharmacy",
    grants: [{ role: "inventory_operator", facility: "SIM-CHC1" }],
  },
  {
    email: "riverbend.admin@lastmile.demo",
    name: "Riverbend Administrator",
    grants: [{ role: "facility_administrator", facility: "SIM-CHC1" }],
  },
  {
    email: "procurement@lastmile.demo",
    name: "District Procurement",
    grants: [{ role: "procurement_officer", facility: "*" }],
  },
  {
    email: "procurement.lead@lastmile.demo",
    name: "Procurement Lead",
    grants: [{ role: "procurement_officer", facility: "*" }],
  },
];

/** Creates or updates demo accounts in the emulator and grants their exploration memberships. */
export async function seedDemoUsers(auth: Auth, pool: Pool): Promise<number> {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "";
  if (!process.env.FIREBASE_AUTH_EMULATOR_HOST || !projectId.startsWith("demo-")) {
    throw new Error(
      "Demo accounts can only be created in the Firebase Auth Emulator with a demo- project id",
    );
  }
  const facilities = await pool.query<{ id: string; code: string }>(
    "SELECT id, code FROM facility WHERE workspace = 'exploration'",
  );
  const byCode = new Map(facilities.rows.map((f) => [f.code, f.id]));
  for (const u of DEMO_USERS) {
    let uid: string;
    try {
      uid = (await auth.getUserByEmail(u.email)).uid;
    } catch {
      uid = (
        await auth.createUser({
          email: u.email,
          password: DEMO_PASSWORD,
          displayName: u.name,
          emailVerified: true,
        })
      ).uid;
    }
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO app_user (firebase_uid, email, display_name) VALUES ($1,$2,$3)
       ON CONFLICT (firebase_uid) DO UPDATE SET email = EXCLUDED.email RETURNING id`,
      [uid, u.email, u.name],
    );
    // "*" expands to one facility-scoped grant per facility; roles other than network administrator stay facility-bound.
    const expanded = u.grants.flatMap((g) =>
      g.facility === "*" ? [...byCode.keys()].map((code) => ({ ...g, facility: code })) : [g],
    );
    for (const g of expanded) {
      const facilityId = g.facility === null ? null : byCode.get(g.facility);
      if (facilityId === undefined)
        throw new Error(`Facility ${g.facility} is missing; load the simulated network first`);
      await pool.query(
        `INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,'exploration',$2,$3)
         ON CONFLICT ON CONSTRAINT membership_grant DO NOTHING`,
        [rows[0]!.id, g.role, facilityId],
      );
    }
  }
  return DEMO_USERS.length;
}
