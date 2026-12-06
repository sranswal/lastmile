import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ForbiddenError, type Actor } from "../../src/server/auth/permissions";
import { createPool } from "../../src/server/db/pool";
import {
  AccessError,
  acceptInvitation,
  bootstrapAdministrator,
  createInvitation,
  disableUser,
  loadActor,
  loadUserByUid,
  upsertUser,
} from "../../src/server/auth/users";
import { testDatabaseUrl } from "./test-db";

let pool: Pool;
const ident = (email = `${randomUUID().slice(0, 8)}@example.test`) => ({
  uid: `uid-${randomUUID()}`,
  email,
  emailVerified: true,
});

async function facility(workspace = "operational") {
  return (
    await pool.query<{ id: string }>(
      "INSERT INTO facility (code, name, type, workspace) VALUES ($1,$1,'district_hospital',$2) RETURNING id",
      [`F-${randomUUID().slice(0, 8)}`, workspace],
    )
  ).rows[0]!.id;
}

async function actorFor(uid: string, workspace: string): Promise<Actor> {
  const user = (await loadUserByUid(pool, uid))!;
  return (await loadActor(pool, user, workspace))!;
}

const errCode = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    if (e instanceof AccessError) return e.code;
    if (e instanceof ForbiddenError) return "FORBIDDEN";
    return (e as Error).message;
  }
};

beforeAll(async () => {
  pool = createPool(testDatabaseUrl(), 10);
  // The operational workspace starts with no administrator in the test database.
  await pool.query("DELETE FROM membership WHERE workspace = 'operational'");
});
afterAll(async () => {
  await pool.end();
});

describe("access control", () => {
  it("gives a newly signed-in account no access", async () => {
    const id = ident();
    await upsertUser(pool, id);
    const user = (await loadUserByUid(pool, id.uid))!;
    expect(user.workspaces).toEqual([]);
    expect(await loadActor(pool, user, "operational")).toBeNull();
  });

  it("refuses unverified email addresses", async () => {
    expect(await errCode(upsertUser(pool, { ...ident(), emailVerified: false }))).toBe(
      "EMAIL_NOT_VERIFIED",
    );
  });

  it("bootstraps exactly one administrator even under concurrent attempts", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        errCode(bootstrapAdministrator(pool, ident(), "operational")),
      ),
    );
    expect(results.filter((r) => r === "OK")).toHaveLength(1);
    expect(results.filter((r) => r === "BOOTSTRAP_CLOSED")).toHaveLength(4);
    const admins = await pool.query(
      "SELECT 1 FROM membership WHERE workspace = 'operational' AND role = 'network_administrator'",
    );
    expect(admins.rowCount).toBe(1);
  });

  it("issues single-use invitations bound to a verified email", async () => {
    const adminRow = await pool.query<{ firebase_uid: string }>(
      "SELECT u.firebase_uid FROM membership m JOIN app_user u ON u.id = m.user_id WHERE m.workspace = 'operational' AND m.role = 'network_administrator'",
    );
    const admin = await actorFor(adminRow.rows[0]!.firebase_uid, "operational");
    const f = await facility();
    const invitee = ident("Invitee.Person@Example.test");
    const { token } = await createInvitation(pool, admin, {
      email: "invitee.person@example.test",
      role: "inventory_operator",
      facilityId: f,
    });

    expect(await errCode(acceptInvitation(pool, ident("someone.else@example.test"), token))).toBe(
      "INVITATION_EMAIL_MISMATCH",
    );
    expect(await errCode(acceptInvitation(pool, { ...invitee, emailVerified: false }, token))).toBe(
      "EMAIL_NOT_VERIFIED",
    );
    expect(await acceptInvitation(pool, invitee, token)).toEqual({
      workspace: "operational",
      role: "inventory_operator",
    });
    expect(await errCode(acceptInvitation(pool, invitee, token))).toBe("INVITATION_INVALID");

    const a = await actorFor(invitee.uid, "operational");
    expect(a.grants).toEqual([{ role: "inventory_operator", facilityId: f }]);
    const stored = await pool.query("SELECT 1 FROM invitation WHERE token_hash = $1", [token]);
    expect(stored.rowCount).toBe(0); // only the hash is stored
  });

  it("rejects expired invitations", async () => {
    const adminRow = await pool.query<{ firebase_uid: string }>(
      "SELECT u.firebase_uid FROM membership m JOIN app_user u ON u.id = m.user_id WHERE m.workspace = 'operational' AND m.role = 'network_administrator'",
    );
    const admin = await actorFor(adminRow.rows[0]!.firebase_uid, "operational");
    const id = ident();
    const { invitationId, token } = await createInvitation(pool, admin, {
      email: id.email,
      role: "read_only_analyst",
      facilityId: await facility(),
    });
    await pool.query(
      "UPDATE invitation SET expires_at = now() - interval '1 minute' WHERE id = $1",
      [invitationId],
    );
    expect(await errCode(acceptInvitation(pool, id, token))).toBe("INVITATION_INVALID");
  });

  it("does not let facility administrators grant administrator roles or other facilities", async () => {
    const f = await facility();
    const other = await facility();
    const id = ident();
    await upsertUser(pool, id);
    const user = (await loadUserByUid(pool, id.uid))!;
    await pool.query(
      "INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,'operational','facility_administrator',$2)",
      [user.userId, f],
    );
    const fa = await actorFor(id.uid, "operational");
    expect(
      await errCode(
        createInvitation(pool, fa, {
          email: "x@example.test",
          role: "network_administrator",
          facilityId: null,
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await errCode(
        createInvitation(pool, fa, {
          email: "x@example.test",
          role: "facility_administrator",
          facilityId: f,
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await errCode(
        createInvitation(pool, fa, {
          email: "x@example.test",
          role: "inventory_operator",
          facilityId: other,
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await errCode(
        createInvitation(pool, fa, {
          email: "x@example.test",
          role: "inventory_operator",
          facilityId: f,
        }),
      ),
    ).toBe("OK");
  });

  it("removes access immediately when an account is disabled", async () => {
    const adminRow = await pool.query<{ firebase_uid: string }>(
      "SELECT u.firebase_uid FROM membership m JOIN app_user u ON u.id = m.user_id WHERE m.workspace = 'operational' AND m.role = 'network_administrator'",
    );
    const admin = await actorFor(adminRow.rows[0]!.firebase_uid, "operational");
    const id = ident();
    const { token } = await createInvitation(pool, admin, {
      email: id.email,
      role: "read_only_analyst",
      facilityId: await facility(),
    });
    await acceptInvitation(pool, id, token);
    const target = (await loadUserByUid(pool, id.uid))!;
    await disableUser(pool, admin, target.userId);
    const after = (await loadUserByUid(pool, id.uid))!;
    expect(await loadActor(pool, after, "operational")).toBeNull();
  });

  it("keeps workspaces isolated: an exploration grant gives no operational access", async () => {
    const id = ident();
    await upsertUser(pool, id);
    const user = (await loadUserByUid(pool, id.uid))!;
    await pool.query(
      "INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,'exploration','read_only_analyst',$2)",
      [user.userId, await facility("exploration")],
    );
    const fresh = (await loadUserByUid(pool, id.uid))!;
    expect(await loadActor(pool, fresh, "operational")).toBeNull();
    expect(await loadActor(pool, fresh, "exploration")).not.toBeNull();
  });

  it("rejects inconsistent grants at the database level", async () => {
    const id = ident();
    await upsertUser(pool, id);
    const user = (await loadUserByUid(pool, id.uid))!;
    await expect(
      pool.query(
        "INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,'operational','inventory_operator',NULL)",
        [user.userId],
      ),
    ).rejects.toThrow();
    await expect(
      pool.query(
        "INSERT INTO membership (user_id, workspace, role, facility_id) VALUES ($1,'operational','network_administrator',$2)",
        [user.userId, await facility()],
      ),
    ).rejects.toThrow();
  });
});
